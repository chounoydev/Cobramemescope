import express, { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { rateLimit } from 'express-rate-limit'
import { createHash, randomBytes } from 'node:crypto'
import { pool, query } from '../db.js'
import { isPasswordResetEmailConfigured, sendPasswordResetEmail } from '../services/passwordResetEmail.js'
import { createEvmWalletChallenge, createWalletChallenge, verifyEvmWalletChallenge, verifyWalletChallenge } from '../services/walletAuth.js'
import { isAllowedFrontendOrigin } from '../utils/frontendOrigins.js'
import { requireAuth, requireAuthAllowPendingDeletion, requireEmailAuth } from '../middleware/auth.js'
import { awardCobraPoints, ensureRewardsTables, getCobraPoints } from '../services/cobraPoints.js'
import { ensureUserProfileAvatarColumn } from '../services/userProfileAvatars.js'
import { hasValidChatAttachment } from '../utils/chatAttachments.js'

const router = Router()
const profileAvatarUpload = express.raw({ type: 'image/jpeg', limit: '128kb' })

function requireJwtSecret(_request, response, next) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    return response.status(503).json({
      error: 'Sign-in is unavailable because JWT_SECRET is not configured as a random string of at least 32 characters.',
    })
  }
  next()
}

async function recordLoginEvent({ userId = null, walletAddress = null, authType }) {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS user_login_events (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        wallet_address TEXT,
        auth_type TEXT NOT NULL CHECK (auth_type IN ('email', 'wallet')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await query(
      'INSERT INTO user_login_events (user_id, wallet_address, auth_type) VALUES ($1, $2, $3)',
      [userId, walletAddress, authType],
    )
  } catch (error) {
    console.warn('Login tracking failed:', error.message)
  }
}
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler(_request, response) {
    response.status(429).json({ error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' })
  },
})
const usernameAvailabilityLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
})
const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please wait 15 minutes and try again.' },
})
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts. Please wait 15 minutes and try again.' },
})
let profileTableSetup
let passwordResetTableSetup

async function ensurePasswordResetTable() {
  if (!passwordResetTableSetup) {
    passwordResetTableSetup = query(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).then(() => query(`
      CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx
      ON password_reset_tokens (user_id)
    `)).then(() => query(`
      CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_at_idx
      ON password_reset_tokens (expires_at)
    `)).catch((error) => {
      passwordResetTableSetup = undefined
      throw error
    })
  }
  await passwordResetTableSetup
}

async function ensureProfileTable() {
  if (!profileTableSetup) {
    profileTableSetup = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS user_profiles (
          identity_key TEXT PRIMARY KEY,
          email TEXT,
          username TEXT,
          avatar_seed INTEGER NOT NULL DEFAULT floor(random() * 2147483647)::INTEGER,
          tracked_wallet_address TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await ensureUserProfileAvatarColumn()
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS tracked_wallet_address TEXT')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS ban_reason TEXT')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS banned_by TEXT')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS invite_code TEXT')
      await query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS referred_by_identity_key TEXT REFERENCES user_profiles(identity_key) ON DELETE SET NULL')
      await query('CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_username_lower_idx ON user_profiles (LOWER(username)) WHERE username IS NOT NULL')
      await query('CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_invite_code_idx ON user_profiles (invite_code) WHERE invite_code IS NOT NULL')
      await query('CREATE INDEX IF NOT EXISTS user_profiles_referred_by_idx ON user_profiles (referred_by_identity_key) WHERE referred_by_identity_key IS NOT NULL')
    })().catch((error) => {
      profileTableSetup = undefined
      throw error
    })
  }
  await profileTableSetup
}

function createInviteCode() {
  return randomBytes(12).toString('hex')
}

router.get('/username-availability', usernameAvailabilityLimiter, async (request, response, next) => {
  const username = String(request.query.username || '').trim()
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return response.status(400).json({ error: 'Username must be 3–24 characters using letters, numbers, and underscores.' })
  }
  try {
    await ensureProfileTable()
    const result = await query(
      'SELECT EXISTS (SELECT 1 FROM user_profiles WHERE LOWER(username) = LOWER($1)) AS taken',
      [username],
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({ available: !result.rows[0].taken })
  } catch (error) {
    next(error)
  }
})

async function findInviterIdentity(inviteCode) {
  if (!inviteCode) return null
  const result = await query(
    `SELECT identity_key
     FROM user_profiles
     WHERE invite_code = $1 AND banned_at IS NULL AND deletion_scheduled_at IS NULL`,
    [inviteCode],
  )
  return result.rows[0]?.identity_key || null
}

async function ensureUserProfile(identityKey, email = null, inviterIdentity = null) {
  await ensureProfileTable()
  const existing = await query('SELECT 1 FROM user_profiles WHERE identity_key = $1', [identityKey])
  const result = await query(
    `INSERT INTO user_profiles (identity_key, email, invite_code, referred_by_identity_key)
     VALUES ($1, $2, $3, CASE WHEN $4 = $1 THEN NULL ELSE $4 END)
     ON CONFLICT (identity_key) DO UPDATE
     SET email = COALESCE(user_profiles.email, EXCLUDED.email),
         invite_code = COALESCE(user_profiles.invite_code, EXCLUDED.invite_code)
     RETURNING identity_key, email, username, avatar_seed, tracked_wallet_address, created_at, updated_at,
               deletion_scheduled_at, banned_at, ban_reason, invite_code, referred_by_identity_key,
               avatar_data IS NOT NULL AS has_avatar`,
    [identityKey, email, createInviteCode(), inviterIdentity],
  )
  if (!existing.rowCount && inviterIdentity) {
    await ensureRewardsTables()
    await awardCobraPoints(inviterIdentity, 1000, 'Successful invite', `invite:${inviterIdentity}:${identityKey}`)
  }
  return result.rows[0]
}

function identityProfile(profile) {
  return {
    username: profile.username,
    avatarSeed: profile.avatar_seed,
    hasAvatar: Boolean(profile.has_avatar),
    avatarVersion: profile.updated_at ? new Date(profile.updated_at).toISOString() : null,
    trackedWalletAddress: profile.tracked_wallet_address || null,
    deletionScheduledAt: profile.deletion_scheduled_at || null,
  }
}

async function walletProfile(identityKey, inviterIdentity = null) {
  try {
    const profile = await ensureUserProfile(identityKey, null, inviterIdentity)
    return {
      profile: identityProfile(profile),
      profileAvailable: true,
      profileCreatedAt: new Date(profile.created_at).getTime(),
      deletionScheduledAt: profile.deletion_scheduled_at,
      bannedAt: profile.banned_at,
      banReason: profile.ban_reason,
    }
  } catch (error) {
    console.warn('Wallet profile storage unavailable:', error.message)
    return {
      profile: { username: null, avatarSeed: Math.floor(Math.random() * 2147483647) },
      profileAvailable: false,
      profileCreatedAt: null,
      deletionScheduledAt: null,
      bannedAt: null,
      banReason: null,
    }
  }
}

function createToken(user) {
  return jwt.sign({ email: user.email }, process.env.JWT_SECRET, { subject: String(user.id), expiresIn: '7d' })
}

router.post('/register', requireJwtSecret, authLimiter, async (request, response, next) => {
  const email = String(request.body?.email || '').trim().toLowerCase()
  const password = String(request.body?.password || '')
  const username = String(request.body?.username || '').trim()
  const inviteCode = String(request.body?.inviteCode || '').trim()
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 10 || password.length > 128 || !/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return response.status(400).json({ error: 'Enter a valid email, a username of 3–24 letters/numbers/underscores, and a password of 10–128 characters.' })
  }
  if (inviteCode && !/^[a-f0-9]{24}$/.test(inviteCode)) {
    return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
  }

  try {
    await ensureProfileTable()
    const inviterIdentity = inviteCode ? await findInviterIdentity(inviteCode) : null
    if (inviteCode && !inviterIdentity) return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
    const passwordHash = await bcrypt.hash(password, 12)
    const inviteCodeForUser = createInviteCode()
    const result = await query(
      `WITH new_user AS (
         INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email
       ),
       new_profile AS (
         INSERT INTO user_profiles (identity_key, email, username, invite_code, referred_by_identity_key)
         SELECT id::TEXT, email, $3, $4, $5 FROM new_user
         RETURNING username, avatar_seed, updated_at, avatar_data IS NOT NULL AS has_avatar
       )
       SELECT new_user.id, new_user.email, new_profile.username, new_profile.avatar_seed,
              new_profile.updated_at, new_profile.has_avatar
       FROM new_user CROSS JOIN new_profile`,
      [email, passwordHash, username, inviteCodeForUser, inviterIdentity],
    )
    const user = result.rows[0]
    await ensureRewardsTables()
    if (inviterIdentity) await awardCobraPoints(inviterIdentity, 1000, 'Successful invite', `invite:${inviterIdentity}:${user.id}`)
    await recordLoginEvent({ userId: user.id, authType: 'email' })
    response.status(201).json({
      token: createToken(user),
      user: { id: user.id, email: user.email },
      profile: identityProfile(user),
    })
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'user_profiles_username_lower_idx') {
      return response.status(409).json({ error: 'That username is already taken. Choose another one.' })
    }
    if (error.code === '23505') return response.status(409).json({ error: 'An account with this email already exists.' })
    next(error)
  }
})

router.post('/login', requireJwtSecret, authLimiter, async (request, response, next) => {
  const email = String(request.body?.email || '').trim().toLowerCase()
  const password = String(request.body?.password || '')

  try {
    const result = await query(
      `SELECT users.id, users.email, users.password_hash, profiles.banned_at, profiles.ban_reason
       FROM users
       LEFT JOIN user_profiles AS profiles ON profiles.identity_key = users.id::TEXT
       WHERE users.email = $1`,
      [email],
    )
    const user = result.rows[0]
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ error: 'Email or password is incorrect.' })
    }
    if (user.banned_at) return response.status(403).json({ error: `This account is banned. Reason: ${user.ban_reason || 'No reason provided.'}` })
    await recordLoginEvent({ userId: user.id, authType: 'email' })
    response.json({ token: createToken(user), user: { id: user.id, email: user.email } })
  } catch (error) {
    next(error)
  }
})

router.post('/password/forgot', passwordResetRequestLimiter, async (request, response, next) => {
  const email = String(request.body?.email || '').trim().toLowerCase()
  const origin = request.get('origin')
  if (!origin || !isAllowedFrontendOrigin(origin)) {
    return response.status(403).json({ error: 'Password reset is not allowed from this origin.' })
  }
  const publicAppUrl = process.env.PASSWORD_RESET_PUBLIC_URL?.trim() || origin
  let publicAppOrigin
  try {
    const parsedPublicUrl = new URL(publicAppUrl)
    if (
      parsedPublicUrl.username
      || parsedPublicUrl.password
      || parsedPublicUrl.pathname !== '/'
      || parsedPublicUrl.search
      || parsedPublicUrl.hash
      || (process.env.NODE_ENV === 'production' && parsedPublicUrl.protocol !== 'https:')
    ) {
      throw new Error('Invalid public app URL.')
    }
    publicAppOrigin = parsedPublicUrl.origin
  } catch {
    return response.status(503).json({ error: 'Password reset email is temporarily unavailable. Please try again later.' })
  }
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    return response.status(400).json({ error: 'Enter the email address associated with your account.' })
  }
  if (!isPasswordResetEmailConfigured()) {
    return response.status(503).json({ error: 'Password reset email is temporarily unavailable. Please try again later.' })
  }

  try {
    await ensurePasswordResetTable()
    await query("DELETE FROM password_reset_tokens WHERE expires_at <= NOW() OR used_at <= NOW() - INTERVAL '1 day'")
    const userResult = await query('SELECT id FROM users WHERE LOWER(email) = $1', [email])
    const user = userResult.rows[0]
    if (user) {
      const token = randomBytes(32).toString('hex')
      const tokenHash = createHash('sha256').update(token).digest('hex')
      await query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [user.id, tokenHash],
      )
      const resetUrl = new URL('/markets', publicAppOrigin)
      resetUrl.hash = new URLSearchParams({ 'password-reset': token }).toString()
      try {
        await sendPasswordResetEmail(email, resetUrl.toString())
      } catch (error) {
        await query('DELETE FROM password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL', [tokenHash])
        console.error('Password reset email delivery failed:', error.message)
        return response.status(503).json({ error: 'Could not deliver the password reset email. Please try again later.' })
      }
    }
    response.status(202).json({ message: 'If an account exists for that email, a password reset link has been sent.' })
  } catch (error) {
    next(error)
  }
})

router.post('/password/reset', passwordResetLimiter, async (request, response, next) => {
  const token = String(request.body?.token || '')
  const password = String(request.body?.password || '')
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return response.status(400).json({ error: 'This password reset link is invalid or expired. Request a new one.' })
  }
  if (password.length < 10 || password.length > 128) {
    return response.status(400).json({ error: 'Choose a password between 10 and 128 characters.' })
  }

  let client
  try {
    await ensurePasswordResetTable()
    client = await pool.connect()
    const passwordHash = await bcrypt.hash(password, 12)
    const tokenHash = createHash('sha256').update(token).digest('hex')
    await client.query('BEGIN')
    const result = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING user_id`,
      [tokenHash],
    )
    const userId = result.rows[0]?.user_id
    if (!userId) {
      await client.query('ROLLBACK')
      return response.status(400).json({ error: 'This password reset link is invalid or expired. Request a new one.' })
    }
    await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash])
    await client.query(
      'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    )
    await client.query('COMMIT')
    response.json({ message: 'Your password has been updated. You can now sign in.' })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

router.post('/wallet/challenge', authLimiter, (request, response) => {
  const address = String(request.body?.address || '')
  const origin = request.get('origin')
  if (!origin || !isAllowedFrontendOrigin(origin)) return response.status(403).json({ error: 'Wallet sign-in is not allowed from this origin.' })

  try {
    response.json(createWalletChallenge(address, origin))
  } catch {
    response.status(400).json({ error: 'Enter a valid Solana wallet address.' })
  }
})

router.post('/wallet/verify', requireJwtSecret, authLimiter, async (request, response, next) => {
  const address = String(request.body?.address || '')
  const nonce = String(request.body?.nonce || '')
  const signature = request.body?.signature
  const inviteCode = String(request.body?.inviteCode || '').trim()
  if (!verifyWalletChallenge(address, nonce, signature)) {
    return response.status(401).json({ error: 'Wallet signature is invalid or expired. Request a new sign-in message.' })
  }

  await recordLoginEvent({ walletAddress: address, authType: 'wallet' })
  let inviterIdentity = null
  try {
    await ensureProfileTable()
    const existing = await query('SELECT 1 FROM user_profiles WHERE identity_key = $1', [address])
    if (!existing.rowCount && inviteCode) {
      if (!/^[a-f0-9]{24}$/.test(inviteCode)) return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
      inviterIdentity = await findInviterIdentity(inviteCode)
      if (!inviterIdentity) return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
    }
  } catch (error) {
    return next(error)
  }
  const result = await walletProfile(address, inviterIdentity)
  if (result.bannedAt) return response.status(403).json({ error: `This wallet is banned. Reason: ${result.banReason || 'No reason provided.'}` })
  const token = jwt.sign(
    { authType: 'wallet', walletAddress: address, walletType: 'solana', profileCreatedAt: result.profileCreatedAt, iat: Math.floor(Date.now() / 1000) },
    process.env.JWT_SECRET,
    { subject: address, expiresIn: '12h' },
  )
  const { profileCreatedAt: _profileCreatedAt, bannedAt: _bannedAt, banReason: _banReason, ...publicResult } = result
  response.json({ token, walletAddress: address, ...publicResult })
})

router.post('/wallet/evm-challenge', authLimiter, (request, response) => {
  const address = String(request.body?.address || '')
  const chainId = Number(request.body?.chainId)
  const origin = request.get('origin')
  if (!origin || !isAllowedFrontendOrigin(origin)) return response.status(403).json({ error: 'Wallet sign-in is not allowed from this origin.' })
  try {
    response.json(createEvmWalletChallenge(address, chainId, origin))
  } catch {
    response.status(400).json({ error: 'Could not start sign-in for this EVM wallet.' })
  }
})

router.post('/wallet/evm-verify', requireJwtSecret, authLimiter, async (request, response, next) => {
  const address = String(request.body?.address || '')
  const nonce = String(request.body?.nonce || '')
  const signature = request.body?.signature
  const inviteCode = String(request.body?.inviteCode || '').trim()
  if (!verifyEvmWalletChallenge(address, nonce, signature)) {
    return response.status(401).json({ error: 'Wallet signature is invalid or expired. Request a new sign-in message.' })
  }

  const normalizedAddress = address.toLowerCase()
  const subject = `evm:${normalizedAddress}`
  await recordLoginEvent({ walletAddress: address, authType: 'wallet' })
  let inviterIdentity = null
  try {
    await ensureProfileTable()
    const existing = await query('SELECT 1 FROM user_profiles WHERE identity_key = $1', [subject])
    if (!existing.rowCount && inviteCode) {
      if (!/^[a-f0-9]{24}$/.test(inviteCode)) return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
      inviterIdentity = await findInviterIdentity(inviteCode)
      if (!inviterIdentity) return response.status(400).json({ error: 'This invite link is invalid. Ask your friend for a fresh invite link.' })
    }
  } catch (error) {
    return next(error)
  }
  const result = await walletProfile(subject, inviterIdentity)
  if (result.bannedAt) return response.status(403).json({ error: `This wallet is banned. Reason: ${result.banReason || 'No reason provided.'}` })
  const token = jwt.sign(
    { authType: 'wallet', walletAddress: address, walletType: 'evm', profileCreatedAt: result.profileCreatedAt, iat: Math.floor(Date.now() / 1000) },
    process.env.JWT_SECRET,
    { subject, expiresIn: '12h' },
  )
  const { profileCreatedAt: _profileCreatedAt, bannedAt: _bannedAt, banReason: _banReason, ...publicResult } = result
  response.json({ token, walletAddress: address, ...publicResult })
})

router.get('/public-profiles/:username/avatar', async (request, response, next) => {
  const username = String(request.params.username || '')
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) return response.status(404).end()
  try {
    await ensureProfileTable()
    const result = await query(
      `SELECT avatar_data
       FROM user_profiles
       WHERE LOWER(username) = LOWER($1) AND avatar_data IS NOT NULL`,
      [username],
    )
    if (!result.rows[0]) return response.status(404).end()
    response.set({
      'Cache-Control': 'public, max-age=300',
      'Content-Type': 'image/jpeg',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    })
    response.send(result.rows[0].avatar_data)
  } catch (error) {
    next(error)
  }
})

router.put('/profile/avatar', requireAuth, profileAvatarUpload, async (request, response, next) => {
  const image = request.body
  if (!hasValidChatAttachment('image/jpeg', image) || image.length > 128 * 1024) {
    return response.status(400).json({ error: 'Upload a valid JPEG profile picture smaller than 128 KB.' })
  }
  try {
    await ensureUserProfile(request.user.id, request.user.email || null)
    const result = await query(
      `UPDATE user_profiles
       SET avatar_data = $2, updated_at = NOW()
       WHERE identity_key = $1
       RETURNING username, avatar_seed, tracked_wallet_address, updated_at,
                 avatar_data IS NOT NULL AS has_avatar`,
      [request.user.id, image],
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({ profile: identityProfile(result.rows[0]) })
  } catch (error) {
    next(error)
  }
})

router.delete('/profile/avatar', requireAuth, async (request, response, next) => {
  try {
    await ensureUserProfile(request.user.id, request.user.email || null)
    const result = await query(
      `UPDATE user_profiles
       SET avatar_data = NULL, updated_at = NOW()
       WHERE identity_key = $1
       RETURNING username, avatar_seed, tracked_wallet_address, updated_at,
                 avatar_data IS NOT NULL AS has_avatar`,
      [request.user.id],
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({ profile: identityProfile(result.rows[0]) })
  } catch (error) {
    next(error)
  }
})

router.get('/profile', requireAuthAllowPendingDeletion, async (request, response, next) => {
  try {
    const profile = await ensureUserProfile(request.user.id, request.user.email || null)
    response.json({
      profile: identityProfile(profile),
      deletionScheduledAt: profile.deletion_scheduled_at,
    })
  } catch (error) {
    next(error)
  }
})

router.get('/profile/invites', requireAuth, async (request, response, next) => {
  try {
    const profile = await ensureUserProfile(request.user.id, request.user.email || null)
    const result = await query(
      'SELECT COUNT(*)::INTEGER AS invited_count FROM user_profiles WHERE referred_by_identity_key = $1',
      [request.user.id],
    )
    response.set('Cache-Control', 'private, no-store')
    const invitedCount = result.rows[0].invited_count
    const referralPoints = invitedCount * 1000
    const totalPoints = await getCobraPoints(request.user.id)
    response.json({
      inviteCode: profile.invite_code,
      invitedCount,
      referralPoints: Math.max(referralPoints, totalPoints),
      totalPoints,
    })
  } catch (error) {
    next(error)
  }
})

router.put('/profile', requireAuth, async (request, response, next) => {
  const username = String(request.body?.username || '').trim()
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return response.status(400).json({ error: 'Username must be 3–24 characters using only letters, numbers, and underscores.' })
  }

  try {
    const profile = await ensureUserProfile(request.user.id, request.user.email || null)
    const result = await query(
      `UPDATE user_profiles
       SET username = $2, updated_at = NOW()
       WHERE identity_key = $1
       RETURNING username, avatar_seed, tracked_wallet_address, updated_at,
                 avatar_data IS NOT NULL AS has_avatar`,
      [request.user.id, username],
    )
    response.json({ profile: identityProfile(result.rows[0]) })
  } catch (error) {
    if (error.code === '23505') return response.status(409).json({ error: 'That username is already taken. Choose another one.' })
    next(error)
  }
})

router.post('/profile/tracked-wallet/challenge', requireEmailAuth, (request, response) => {
  const walletAddress = String(request.body?.walletAddress || '').trim()
  const walletType = request.body?.walletType
  const origin = request.get('origin')
  if (!origin || !isAllowedFrontendOrigin(origin)) return response.status(403).json({ error: 'Wallet linking is not allowed from this origin.' })

  try {
    if (walletType === 'evm') {
      const chainId = Number(request.body?.chainId)
      return response.json(createEvmWalletChallenge(
        walletAddress,
        chainId,
        origin,
        'Link this wallet to your Cobra MemeScope email account. No transaction will be sent.',
      ))
    }
    if (walletType === 'solana') {
      return response.json(createWalletChallenge(
        walletAddress,
        origin,
        'Link this wallet to your Cobra MemeScope email account. No transaction will be sent.',
      ))
    }
    return response.status(400).json({ error: 'Choose a supported Solana or EVM wallet.' })
  } catch {
    return response.status(400).json({ error: 'Enter a valid wallet address and network.' })
  }
})

router.post('/profile/tracked-wallet/verify', requireEmailAuth, async (request, response, next) => {
  const walletAddress = String(request.body?.walletAddress || '').trim()
  const nonce = String(request.body?.nonce || '')
  const walletType = request.body?.walletType
  const signature = request.body?.signature
  const verified = walletType === 'evm'
    ? verifyEvmWalletChallenge(walletAddress, nonce, signature)
    : walletType === 'solana'
      ? verifyWalletChallenge(walletAddress, nonce, signature)
      : false
  if (!verified) return response.status(401).json({ error: 'Wallet signature is invalid or expired. Request a new linking message.' })

  try {
    await ensureUserProfile(request.user.id, request.user.email || null)
    const trackedWalletAddress = walletType === 'evm' ? walletAddress.toLowerCase() : walletAddress
    await query(
      `UPDATE user_profiles
       SET tracked_wallet_address = $2, updated_at = NOW()
       WHERE identity_key = $1`,
      [request.user.id, trackedWalletAddress],
    )
    response.json({ trackedWalletAddress })
  } catch (error) {
    next(error)
  }
})

router.delete('/profile/tracked-wallet', requireEmailAuth, async (request, response, next) => {
  try {
    await ensureUserProfile(request.user.id, request.user.email || null)
    await query(
      `UPDATE user_profiles
       SET tracked_wallet_address = NULL, updated_at = NOW()
       WHERE identity_key = $1`,
      [request.user.id],
    )
    response.json({ trackedWalletAddress: null })
  } catch (error) {
    next(error)
  }
})

router.delete('/account', requireAuth, async (request, response, next) => {
  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    const result = await client.query(
      `UPDATE user_profiles
       SET deletion_scheduled_at = NOW() + INTERVAL '3 days', updated_at = NOW()
       WHERE identity_key = $1 AND deletion_scheduled_at IS NULL
       RETURNING deletion_scheduled_at`,
      [request.user.id],
    )
    if (!result.rowCount) {
      await client.query('ROLLBACK')
      return response.status(404).json({ error: 'The account profile could not be found.' })
    }
    await client.query('COMMIT')
    response.json({ deletionScheduledAt: result.rows[0].deletion_scheduled_at })
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackError) {
        console.error('Account deletion rollback failed:', rollbackError)
      }
    }
    next(error)
  } finally {
    client?.release()
  }
})

router.post('/account/cancel-deletion', requireAuthAllowPendingDeletion, async (request, response, next) => {
  try {
    const result = await query(
      `UPDATE user_profiles
       SET deletion_scheduled_at = NULL, updated_at = NOW()
       WHERE identity_key = $1
         AND deletion_scheduled_at IS NOT NULL
         AND deletion_scheduled_at > NOW()
       RETURNING identity_key`,
      [request.user.id],
    )
    if (!result.rowCount) return response.status(409).json({ error: 'This account does not have a cancellable scheduled deletion.' })
    response.json({ cancelled: true })
  } catch (error) {
    next(error)
  }
})

export default router
