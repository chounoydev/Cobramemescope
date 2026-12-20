import { Router } from 'express'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import bs58 from 'bs58'
import { ADMIN_WALLET_ADDRESS, requireAdminWalletAuth, requireOwnerOrStaffWalletAuth, requireOwnerWalletAuth } from '../middleware/auth.js'
import { pool, query } from '../db.js'
import { clearAdminChatConversation, createAdminChatMessage, getAdminChatAttachment, listAdminChatMessages } from '../services/adminChat.js'
import { getDonorDashboard } from '../services/donorActivity.js'
import { addStaffWallet, deleteLandingEvent, deleteLandingPartnership, deleteStaffWallet, listLandingEvents, listLandingPartnerships, listStaffWallets, saveLandingEvent, saveLandingEventImage, saveLandingPartnership } from '../services/landingContent.js'
import { saveSeasonalTheme, seasonalThemes } from '../services/siteTheme.js'
import { awardCobraPoints, COBRA_POINTS_SUPPLY, ensureRewardsTables, getCobraPoints } from '../services/cobraPoints.js'
import { listCobraGameConfigs } from '../services/cobraGames.js'
import { approvePaidPromotion, getPaidPromotionsAwaitingApproval } from '../services/promotions.js'
import {
  getHolderRewardsConfig,
  holderRewardChains,
  listHolderRewardClaims,
  normalizeHolderRewardsConfig,
  saveHolderRewardsConfig,
  updateHolderRewardClaimStatus,
} from '../services/holderRewards.js'

const router = Router()
const dashboardLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false })
const eventImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const eventImageUpload = express.raw({ type: [...eventImageTypes], limit: '5mb' })
const adminChatAttachmentTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv'])
const adminChatAttachmentUpload = express.raw({ type: [...adminChatAttachmentTypes], limit: '8mb' })
const adminChatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false })
const adminPointAwardFields = `
  id::TEXT AS id, recipient_identity_key, recipient_username, amount,
  note, admin_identity_key, created_at
`

function mapAdminPointAward(row) {
  return {
    id: String(row.id),
    identityKey: row.recipient_identity_key,
    username: row.recipient_username,
    points: Number(row.amount),
    note: row.note,
    adminIdentityKey: row.admin_identity_key,
    createdAt: row.created_at,
  }
}

function percentToBasisPoints(value) {
  const percentage = Number(value)
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return null
  const basisPoints = Math.round(percentage * 100)
  return Math.abs(basisPoints / 100 - percentage) < 0.000001 ? basisPoints : null
}

router.get('/rewards', requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    await ensureRewardsTables()
    const tasks = await query('SELECT id, title, description, points, active, task_type, platform, action_url, verification, proof_label, created_at FROM cobra_tasks ORDER BY created_at DESC')
    const pool = await query('SELECT total_supply, remaining_supply FROM cobra_point_pool WHERE id = 1')
    response.json({
      totalSupply: Number(pool.rows[0]?.total_supply ?? COBRA_POINTS_SUPPLY),
      remainingSupply: Number(pool.rows[0]?.remaining_supply ?? COBRA_POINTS_SUPPLY),
      tasks: tasks.rows.map((task) => ({ ...task, points: Number(task.points) })),
    })
  } catch (error) { next(error) }
})

router.get('/games', requireOwnerWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ games: await listCobraGameConfigs() })
  } catch (error) { next(error) }
})

router.put('/games/:gameId', requireOwnerWalletAuth, async (request, response, next) => {
  const gameId = String(request.params.gameId || '')
  const active = request.body?.active
  const minBet = Number(request.body?.minBet)
  const maxBet = Number(request.body?.maxBet)
  const normalChance = percentToBasisPoints(request.body?.normalChance)
  const normalMultiplier = Number(request.body?.normalMultiplier)
  const miniJackpotChance = percentToBasisPoints(request.body?.miniJackpotChance)
  const miniJackpotMultiplier = Number(request.body?.miniJackpotMultiplier)
  const jackpotChance = percentToBasisPoints(request.body?.jackpotChance)
  const jackpotMultiplier = Number(request.body?.jackpotMultiplier)
  const dailyWinnerCap = Number(request.body?.dailyWinnerCap)
  const dailyPayoutCap = Number(request.body?.dailyPayoutCap)
  const expectedPayoutBasisPoints = normalChance === null || miniJackpotChance === null || jackpotChance === null
    ? Number.POSITIVE_INFINITY
    : normalChance * normalMultiplier
      + miniJackpotChance * miniJackpotMultiplier
      + jackpotChance * jackpotMultiplier

  if (
    typeof active !== 'boolean'
    || !Number.isSafeInteger(minBet) || minBet < 1 || minBet > 100000
    || !Number.isSafeInteger(maxBet) || maxBet < minBet || maxBet > 100000
    || normalChance === null
    || !Number.isSafeInteger(normalMultiplier) || normalMultiplier < 1 || normalMultiplier > 2
    || miniJackpotChance === null
    || !Number.isSafeInteger(miniJackpotMultiplier) || miniJackpotMultiplier < 1 || miniJackpotMultiplier > 3
    || jackpotChance === null
    || !Number.isSafeInteger(jackpotMultiplier) || jackpotMultiplier < 1 || jackpotMultiplier > 5
    || normalChance + miniJackpotChance + jackpotChance > 10000
    || expectedPayoutBasisPoints > 9500
    || !Number.isSafeInteger(dailyWinnerCap) || dailyWinnerCap < 0 || dailyWinnerCap > 100000
    || !Number.isSafeInteger(dailyPayoutCap) || dailyPayoutCap < 0 || dailyPayoutCap > COBRA_POINTS_SUPPLY
  ) {
    return response.status(400).json({ error: 'Check the game limits and odds. Multipliers are capped at 2x, 3x, and 5x, and expected payouts cannot exceed 95%.' })
  }

  try {
    await ensureRewardsTables()
    const updated = await query(
      `UPDATE cobra_game_config
       SET active = $2, min_bet = $3, max_bet = $4,
           normal_chance_bp = $5, normal_multiplier = $6,
           mini_jackpot_chance_bp = $7, mini_jackpot_multiplier = $8,
           jackpot_chance_bp = $9, jackpot_multiplier = $10,
           daily_winner_cap = $11, daily_payout_cap = $12,
           updated_at = NOW()
       WHERE game_id = $1
       RETURNING game_id`,
      [
        gameId, active, minBet, maxBet, normalChance, normalMultiplier,
        miniJackpotChance, miniJackpotMultiplier, jackpotChance, jackpotMultiplier,
        dailyWinnerCap, dailyPayoutCap,
      ],
    )
    if (!updated.rowCount) return response.status(404).json({ error: 'Game configuration not found.' })
    const game = (await listCobraGameConfigs()).find((entry) => entry.id === gameId)
    if (!game) throw new Error('The saved game configuration could not be reloaded.')
    response.set('Cache-Control', 'private, no-store')
    response.json({ game })
  } catch (error) { next(error) }
})

router.get('/holder-rewards', requireOwnerWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ config: await getHolderRewardsConfig(), chains: holderRewardChains })
  } catch (error) { next(error) }
})

router.put('/holder-rewards', requireOwnerWalletAuth, async (request, response, next) => {
  let config
  try {
    config = normalizeHolderRewardsConfig(request.body)
  } catch (error) {
    return response.status(400).json({ error: error.message })
  }
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ config: await saveHolderRewardsConfig(config), chains: holderRewardChains })
  } catch (error) { next(error) }
})

router.get('/holder-rewards/claims', requireOwnerWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ claims: await listHolderRewardClaims() })
  } catch (error) { next(error) }
})

router.put('/holder-rewards/claims/:claimId/status', requireOwnerWalletAuth, async (request, response, next) => {
  const claimId = Number(request.params.claimId)
  const status = String(request.body?.status || '')
  const transactionSignature = String(request.body?.transactionSignature || '').trim()
  if (!Number.isSafeInteger(claimId) || claimId < 1) {
    return response.status(400).json({ error: 'The holder claim ID is invalid.' })
  }
  if (!['processing', 'successful', 'rejected'].includes(status)) {
    return response.status(400).json({ error: 'Choose processing, successful, or rejected.' })
  }
  if (transactionSignature.length > 128) {
    return response.status(400).json({ error: 'The transaction signature is too long.' })
  }
  try {
    const claim = await updateHolderRewardClaimStatus(claimId, status, transactionSignature, request.user.id)
    if (!claim) return response.status(404).json({ error: 'Holder claim not found.' })
    response.set('Cache-Control', 'private, no-store')
    response.json({ claim })
  } catch (error) {
    if (error.message.includes('cannot be moved') || error.message.includes('changed while')) {
      return response.status(409).json({ error: error.message })
    }
    if (error.code === 'HOLDER_REWARD_TRANSFER_UNVERIFIED' || error.message.includes('transaction signature')) {
      return response.status(400).json({ error: error.message })
    }
    if (error.code === '23505' && error.constraint === 'holder_reward_claims_transaction_signature_unique_idx') {
      return response.status(409).json({ error: 'This transaction has already been recorded for another holder claim.' })
    }
    next(error)
  }
})

router.get('/rewards/awards', requireOwnerWalletAuth, async (_request, response, next) => {
  try {
    await ensureRewardsTables()
    const result = await query(
      `SELECT ${adminPointAwardFields}
       FROM cobra_admin_point_awards
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({ awards: result.rows.map(mapAdminPointAward) })
  } catch (error) { next(error) }
})

router.post('/rewards/awards', requireOwnerWalletAuth, async (request, response, next) => {
  const username = String(request.body?.username || '').trim()
  const points = Number(request.body?.points)
  const note = String(request.body?.note || '').trim()
  const requestId = String(request.body?.requestId || '').trim()
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return response.status(400).json({ error: 'Enter the user’s exact username (3–24 letters, numbers, or underscores).' })
  }
  if (!Number.isSafeInteger(points) || points < 1 || points > 100000) {
    return response.status(400).json({ error: 'Enter a whole-number award from 1 to 100,000 points.' })
  }
  if (!note || note.length > 300) {
    return response.status(400).json({ error: 'Enter an award reason of up to 300 characters.' })
  }
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    return response.status(400).json({ error: 'The award request ID is invalid. Refresh and try again.' })
  }

  const reasonKey = `admin-award:${request.user.id}:${requestId}`
  let client
  let transactionStarted = false
  try {
    client = await pool.connect()
    await ensureRewardsTables()
    await client.query('BEGIN')
    transactionStarted = true

    const existing = await client.query(
      `SELECT ${adminPointAwardFields}
       FROM cobra_admin_point_awards
       WHERE reason_key = $1
       FOR UPDATE`,
      [reasonKey],
    )
    if (existing.rows[0]) {
      const previous = existing.rows[0]
      if (
        previous.recipient_username.toLowerCase() !== username.toLowerCase()
        || Number(previous.amount) !== points
        || previous.note !== note
      ) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This award request ID was already used for different details.' })
      }
      await client.query('COMMIT')
      transactionStarted = false
      const totalPoints = await getCobraPoints(previous.recipient_identity_key)
      const poolState = await query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1')
      response.set('Cache-Control', 'private, no-store')
      return response.json({
        award: mapAdminPointAward(previous),
        alreadyProcessed: true,
        totalPoints,
        remainingSupply: Number(poolState.rows[0]?.remaining_supply ?? 0),
      })
    }

    const recipientResult = await client.query(
      `SELECT identity_key, username
       FROM user_profiles
       WHERE LOWER(username) = LOWER($1)
       FOR UPDATE`,
      [username],
    )
    const recipient = recipientResult.rows[0]
    if (!recipient) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(404).json({ error: 'No account was found with that exact username.' })
    }

    const awarded = await awardCobraPoints(
      recipient.identity_key,
      points,
      `Admin award to @${recipient.username}: ${note}`,
      reasonKey,
      client,
    )
    if (!awarded) {
      const concurrentGrant = await client.query(
        `SELECT ${adminPointAwardFields}
         FROM cobra_admin_point_awards
         WHERE reason_key = $1`,
        [reasonKey],
      )
      if (concurrentGrant.rows[0]) {
        const previous = concurrentGrant.rows[0]
        const detailsMatch = previous.recipient_username.toLowerCase() === username.toLowerCase()
          && Number(previous.amount) === points
          && previous.note === note
        if (!detailsMatch) {
          await client.query('ROLLBACK')
          transactionStarted = false
          return response.status(409).json({ error: 'This award request ID was already used for different details.' })
        }
        await client.query('COMMIT')
        transactionStarted = false
        const totalPoints = await getCobraPoints(previous.recipient_identity_key)
        const poolState = await query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1')
        response.set('Cache-Control', 'private, no-store')
        return response.json({
          award: mapAdminPointAward(previous),
          alreadyProcessed: true,
          totalPoints,
          remainingSupply: Number(poolState.rows[0]?.remaining_supply ?? 0),
        })
      }

      const poolState = await client.query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1')
      await client.query('ROLLBACK')
      transactionStarted = false
      if (Number(poolState.rows[0]?.remaining_supply || 0) < points) {
        return response.status(409).json({ error: 'There are not enough SHIBA RUG CHECKER points remaining in the reward pool.' })
      }
      return response.status(409).json({ error: 'This award could not be recorded. Refresh the award history before trying again.' })
    }

    const awardResult = await client.query(
      `INSERT INTO cobra_admin_point_awards
         (reason_key, recipient_identity_key, recipient_username, amount, note, admin_identity_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${adminPointAwardFields}`,
      [reasonKey, recipient.identity_key, recipient.username, points, note, request.user.id],
    )
    await client.query('COMMIT')
    transactionStarted = false

    const totalPoints = await getCobraPoints(recipient.identity_key)
    const poolState = await query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1')
    response.set('Cache-Control', 'private, no-store')
    response.status(201).json({
      award: mapAdminPointAward(awardResult.rows[0]),
      alreadyProcessed: false,
      totalPoints,
      remainingSupply: Number(poolState.rows[0]?.remaining_supply ?? 0),
    })
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

router.post('/rewards/tasks', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  try {
    const title = String(request.body?.title || '').trim()
    const description = String(request.body?.description || '').trim()
    const points = Math.floor(Number(request.body?.points))
    const taskType = ['general', 'social'].includes(String(request.body?.taskType)) ? String(request.body.taskType) : 'general'
    const platform = String(request.body?.platform || '').trim().slice(0, 40)
    const actionUrl = String(request.body?.actionUrl || '').trim().slice(0, 500)
    const verification = 'manual'
    const proofLabel = String(request.body?.proofLabel || (taskType === 'social' ? 'Proof link or username' : 'Proof')).trim().slice(0, 80) || 'Proof link or username'
    if (!title || title.length > 120 || !description || description.length > 500 || !Number.isInteger(points) || points < 1 || points > 100000) {
      return response.status(400).json({ error: 'Enter a task title, description, and reward from 1 to 100,000 points.' })
    }
    await ensureRewardsTables()
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    const result = await query(
      `INSERT INTO cobra_tasks
         (id, title, description, points, active, task_type, platform, action_url, verification, proof_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, title, description, points, active, task_type, platform, action_url, verification, proof_label, created_at`,
      [id, title, description, points, request.body?.active !== false, taskType, platform, actionUrl, verification, proofLabel],
    )
    response.status(201).json({ task: { ...result.rows[0], points: Number(result.rows[0].points) } })
  } catch (error) { next(error) }
})

router.put('/rewards/tasks/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  try {
    const title = String(request.body?.title || '').trim()
    const description = String(request.body?.description || '').trim()
    const points = Math.floor(Number(request.body?.points))
    const taskType = ['general', 'social'].includes(String(request.body?.taskType)) ? String(request.body.taskType) : 'general'
    const platform = String(request.body?.platform || '').trim().slice(0, 40)
    const actionUrl = String(request.body?.actionUrl || '').trim().slice(0, 500)
    const verification = 'manual'
    const proofLabel = String(request.body?.proofLabel || (taskType === 'social' ? 'Proof link or username' : 'Proof')).trim().slice(0, 80) || 'Proof link or username'
    if (!title || title.length > 120 || !description || description.length > 500 || !Number.isInteger(points) || points < 1 || points > 100000) {
      return response.status(400).json({ error: 'Enter a task title, description, and reward from 1 to 100,000 points.' })
    }
    await ensureRewardsTables()
    const result = await query(
      `UPDATE cobra_tasks
       SET title = $2, description = $3, points = $4, active = $5, task_type = $6,
           platform = $7, action_url = $8, verification = $9, proof_label = $10
       WHERE id = $1
       RETURNING id, title, description, points, active, task_type, platform, action_url, verification, proof_label, created_at`,
      [request.params.id, title, description, points, request.body?.active !== false, taskType, platform, actionUrl, verification, proofLabel],
    )
    if (!result.rows[0]) return response.status(404).json({ error: 'Mission not found.' })
    response.json({ task: { ...result.rows[0], points: Number(result.rows[0].points) } })
  } catch (error) { next(error) }
})

router.delete('/rewards/tasks/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  try {
    await ensureRewardsTables()
    const result = await query('DELETE FROM cobra_tasks WHERE id = $1 RETURNING id', [request.params.id])
    if (!result.rows[0]) return response.status(404).json({ error: 'Mission not found.' })
    response.status(204).end()
  } catch (error) { next(error) }
})

router.get('/rewards/submissions', requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    await ensureRewardsTables()
    const result = await query(`
      SELECT s.id, s.identity_key, s.task_id, s.proof, s.status, s.review_note, s.created_at,
             t.title AS task_title, t.action_url AS task_action_url, t.platform, t.points
      FROM cobra_task_submissions s
      JOIN cobra_tasks t ON t.id = s.task_id
      WHERE s.status = 'pending'
      ORDER BY s.created_at ASC
    `)
    response.json({ submissions: result.rows.map((row) => ({ ...row, points: Number(row.points) })) })
  } catch (error) { next(error) }
})

router.post('/rewards/submissions/:submissionId/:decision', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  const client = await pool.connect()
  try {
    await ensureRewardsTables()
    const decision = request.params.decision
    if (!['approve', 'reject'].includes(decision)) return response.status(400).json({ error: 'Choose approve or reject.' })
    await client.query('BEGIN')
    const submissionResult = await client.query(`
      SELECT s.id, s.identity_key, s.task_id, s.status, t.title, t.points
      FROM cobra_task_submissions s
      JOIN cobra_tasks t ON t.id = s.task_id
      WHERE s.id = $1 FOR UPDATE`,
    [request.params.submissionId])
    const submission = submissionResult.rows[0]
    if (!submission || submission.status !== 'pending') {
      await client.query('ROLLBACK')
      return response.status(404).json({ error: 'This submission is no longer pending.' })
    }
    const note = String(request.body?.note || '').trim().slice(0, 300)
    if (decision === 'reject') {
      await client.query(
        `UPDATE cobra_task_submissions
         SET status = 'rejected', reviewed_at = NOW(), review_note = $2
         WHERE id = $1`,
        [submission.id, note],
      )
    } else {
      await client.query(
        `INSERT INTO cobra_task_completions (identity_key, task_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [submission.identity_key, submission.task_id],
      )
      const awarded = await awardCobraPoints(
        submission.identity_key,
        Number(submission.points),
        `Task: ${submission.title}`,
        `task:${submission.identity_key}:${submission.task_id}`,
        client,
      )
      if (!awarded) throw new Error('The Cobra points reward pool is empty.')
      await client.query(
        `UPDATE cobra_task_submissions
         SET status = 'approved', reviewed_at = NOW(), review_note = $2
         WHERE id = $1`,
        [submission.id, note],
      )
    }
    await client.query('COMMIT')
    response.json({ decision, totalPoints: await getCobraPoints(submission.identity_key) })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally { client.release() }
})

function hasValidChatAttachment(contentType, file) {
  if (!Buffer.isBuffer(file) || !file.length) return false
  if (contentType === 'image/jpeg') return file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff
  if (contentType === 'image/png') return file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (contentType === 'image/webp') return file.length >= 12 && file.toString('ascii', 0, 4) === 'RIFF' && file.toString('ascii', 8, 12) === 'WEBP'
  if (contentType === 'image/gif') return file.toString('ascii', 0, 3) === 'GIF'
  if (contentType === 'application/pdf') return file.subarray(0, 5).toString('ascii') === '%PDF-'
  if (contentType === 'text/plain' || contentType === 'text/csv') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(file)
      return !file.includes(0)
    } catch {
      return false
    }
  }
  return false
}

function extensionMatchesContentType(contentType, name) {
  const extension = name.split('.').pop()?.toLowerCase()
  const allowedExtensions = {
    'image/jpeg': ['jpg', 'jpeg'],
    'image/png': ['png'],
    'image/webp': ['webp'],
    'image/gif': ['gif'],
    'application/pdf': ['pdf'],
    'text/plain': ['txt'],
    'text/csv': ['csv'],
  }
  return allowedExtensions[contentType]?.includes(extension) === true
}

function cleanAttachmentName(value) {
  let name
  try {
    name = decodeURIComponent(String(value || ''))
  } catch {
    return ''
  }
  return name.replace(/[\\/\u0000-\u001f\u007f"]/g, '_').trim().slice(0, 180)
}

router.get('/chat/messages', adminChatLimiter, requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ messages: await listAdminChatMessages() })
  } catch (error) { next(error) }
})

router.delete('/chat/messages', adminChatLimiter, requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    const deletedCount = await clearAdminChatConversation()
    response.json({ cleared: true, deletedCount })
  } catch (error) { next(error) }
})

router.post('/chat/messages', adminChatLimiter, requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  const message = String(request.body?.message || '').trim()
  if (!message || message.length > 2000) {
    return response.status(400).json({ error: 'Write a message of 1–2,000 characters.' })
  }
  try {
    response.status(201).json({
      message: await createAdminChatMessage({
        identityKey: request.user.id,
        walletAddress: request.user.walletAddress,
        message,
      }),
    })
  } catch (error) { next(error) }
})

router.post('/chat/attachments', adminChatLimiter, requireOwnerOrStaffWalletAuth, adminChatAttachmentUpload, async (request, response, next) => {
  const contentType = request.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
  const name = cleanAttachmentName(request.get('X-File-Name'))
  const message = String(request.query.message || '').trim()
  if (
    !adminChatAttachmentTypes.has(contentType)
    || !hasValidChatAttachment(contentType, request.body)
    || !name
    || !extensionMatchesContentType(contentType, name)
  ) {
    return response.status(400).json({ error: 'Upload a valid JPEG, PNG, WebP, GIF, PDF, TXT, or CSV file.' })
  }
  if (message.length > 2000) return response.status(400).json({ error: 'Message text must be 2,000 characters or fewer.' })
  try {
    response.status(201).json({
      message: await createAdminChatMessage({
        identityKey: request.user.id,
        walletAddress: request.user.walletAddress,
        message,
        attachment: { name, contentType, data: request.body },
      }),
    })
  } catch (error) { next(error) }
})

router.get('/chat/messages/:id/attachment', adminChatLimiter, requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid message id.' })
  try {
    const attachment = await getAdminChatAttachment(request.params.id)
    if (!attachment) return response.status(404).json({ error: 'Chat attachment not found.' })
    const safeName = attachment.attachment_name.replace(/[\\/\u0000-\u001f\u007f"]/g, '_')
    const asciiName = safeName.replace(/[^\x20-\x7e]/g, '_')
    response.set({
      'Cache-Control': 'private, no-store',
      'Content-Type': attachment.attachment_content_type,
      'Content-Length': attachment.attachment_data.length,
      'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.attachment_name)}`,
      'X-Content-Type-Options': 'nosniff',
    })
    response.send(attachment.attachment_data)
  } catch (error) { next(error) }
})

function hasValidImageSignature(contentType, image) {
  if (!Buffer.isBuffer(image)) return false
  if (contentType === 'image/jpeg') return image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
  if (contentType === 'image/png') return image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (contentType === 'image/webp') return image.length >= 12 && image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
  if (contentType === 'image/gif') return image.toString('ascii', 0, 3) === 'GIF'
  return false
}

router.get('/donors', dashboardLimiter, requireAdminWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json(await getDonorDashboard())
  } catch (error) {
    next(error)
  }
})

function normalizeLandingEvent(input) {
  const event = {
    badge: String(input?.badge || '').trim(),
    title: String(input?.title || '').trim(),
    description: String(input?.description || '').trim(),
    eventDate: String(input?.eventDate || '').trim(),
    cta: String(input?.cta || '').trim(),
    linkUrl: String(input?.linkUrl || '').trim(),
    imageUrl: String(input?.imageUrl || '').trim(),
  }
  if (!event.badge || event.badge.length > 60) throw new Error('Enter a badge (up to 60 characters).')
  if (!event.title || event.title.length > 140) throw new Error('Enter a title (up to 140 characters).')
  if (!event.description || event.description.length > 1000) throw new Error('Enter a description (up to 1,000 characters).')
  if (event.eventDate.length > 100) throw new Error('Event date must be 100 characters or fewer.')
  if (!event.cta || event.cta.length > 80) throw new Error('Enter button text (up to 80 characters).')
  if (event.linkUrl) {
    if (event.linkUrl.length > 2048) throw new Error('Button link must be 2,048 characters or fewer.')
    let linkUrl
    try { linkUrl = new URL(event.linkUrl) } catch { throw new Error('Button link must be a valid HTTPS URL.') }
    if (linkUrl.protocol !== 'https:' || linkUrl.username || linkUrl.password) {
      throw new Error('Button link must use HTTPS and cannot contain embedded credentials.')
    }
  }
  if (event.imageUrl) {
    const uploadedImagePath = /^\/api\/content\/event-images\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
    if (uploadedImagePath.test(event.imageUrl)) return event
    let imageUrl
    try { imageUrl = new URL(event.imageUrl) } catch { throw new Error('Image URL must be a valid HTTPS link.') }
    const isLocalDevelopmentUrl = imageUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(imageUrl.hostname)
    if (imageUrl.protocol !== 'https:' && !isLocalDevelopmentUrl) throw new Error('Image URL must use HTTPS.')
  }
  return event
}

function normalizeLandingPartnership(input) {
  const partnership = {
    name: String(input?.name || '').trim(),
    logoUrl: String(input?.logoUrl || '').trim(),
    displayOrder: Number(input?.displayOrder ?? 0),
    active: input?.active !== false,
  }
  if (!partnership.name || partnership.name.length > 100) {
    throw new Error('Enter a partner name (up to 100 characters).')
  }
  if (!partnership.logoUrl || partnership.logoUrl.length > 2048) {
    throw new Error('Upload a logo or provide a valid logo image URL.')
  }
  const uploadedImagePath = /^\/api\/content\/event-images\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
  if (!uploadedImagePath.test(partnership.logoUrl)) {
    let logoUrl
    try { logoUrl = new URL(partnership.logoUrl) } catch { throw new Error('Logo URL must be a valid HTTPS link.') }
    const isLocalDevelopmentUrl = logoUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(logoUrl.hostname)
    if ((logoUrl.protocol !== 'https:' && !isLocalDevelopmentUrl) || logoUrl.username || logoUrl.password) {
      throw new Error('Logo URL must use HTTPS and cannot contain embedded credentials.')
    }
  }
  if (!Number.isSafeInteger(partnership.displayOrder) || partnership.displayOrder < 0 || partnership.displayOrder > 9999) {
    throw new Error('Display order must be a whole number from 0 to 9,999.')
  }
  return partnership
}

function isSolanaWalletAddress(address) {
  try {
    const bytes = bs58.decode(address)
    return bytes.length === 32 && bs58.encode(bytes) === address
  } catch {
    return false
  }
}

router.get('/access', requireOwnerOrStaffWalletAuth, (request, response) => {
  response.set('Cache-Control', 'private, no-store')
  response.json({ role: request.user.role, walletAddress: request.user.walletAddress })
})

router.get('/promotions', requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ promotions: await getPaidPromotionsAwaitingApproval() })
  } catch (error) { next(error) }
})

router.post('/promotions/:id/approve', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid promotion id.' })
  try {
    const promotion = await approvePaidPromotion(request.params.id)
    if (!promotion) return response.status(409).json({ error: 'This paid promotion is no longer awaiting approval.' })
    response.set('Cache-Control', 'private, no-store')
    response.json({ promotion })
  } catch (error) { next(error) }
})

router.put('/theme', requireOwnerWalletAuth, async (request, response, next) => {
  const theme = request.body?.theme
  if (!seasonalThemes.includes(theme)) {
    return response.status(400).json({ error: 'Choose a supported seasonal theme.' })
  }
  try {
    response.set('Cache-Control', 'no-store')
    response.json(await saveSeasonalTheme(theme))
  } catch (error) {
    next(error)
  }
})

router.get('/events', requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ events: await listLandingEvents() })
  } catch (error) { next(error) }
})

router.get('/partnerships', requireOwnerOrStaffWalletAuth, async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'private, no-store')
    response.json({ partnerships: await listLandingPartnerships(true) })
  } catch (error) { next(error) }
})

router.post('/partnerships', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  try {
    response.status(201).json(await saveLandingPartnership(normalizeLandingPartnership(request.body)))
  } catch (error) {
    if (error instanceof Error && !error.code) return response.status(400).json({ error: error.message })
    next(error)
  }
})

router.put('/partnerships/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid partnership id.' })
  try {
    const partnership = await saveLandingPartnership(normalizeLandingPartnership(request.body), request.params.id)
    if (!partnership) return response.status(404).json({ error: 'Partnership not found.' })
    response.json(partnership)
  } catch (error) {
    if (error instanceof Error && !error.code) return response.status(400).json({ error: error.message })
    next(error)
  }
})

router.delete('/partnerships/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid partnership id.' })
  try {
    if (!await deleteLandingPartnership(request.params.id)) return response.status(404).json({ error: 'Partnership not found.' })
    response.status(204).end()
  } catch (error) { next(error) }
})

router.post('/event-images', requireOwnerOrStaffWalletAuth, eventImageUpload, async (request, response, next) => {
  const contentType = request.get('Content-Type')?.toLowerCase()
  if (!eventImageTypes.has(contentType) || !hasValidImageSignature(contentType, request.body)) {
    return response.status(400).json({ error: 'Choose a valid JPEG, PNG, WebP, or GIF image to upload.' })
  }
  try {
    const id = await saveLandingEventImage(contentType, request.body)
    response.status(201).json({ id })
  } catch (error) {
    next(error)
  }
})

router.post('/events', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  try {
    response.status(201).json(await saveLandingEvent(normalizeLandingEvent(request.body)))
  } catch (error) {
    if (error instanceof Error && !error.code) return response.status(400).json({ error: error.message })
    next(error)
  }
})

router.put('/events/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid event id.' })
  try {
    const event = await saveLandingEvent(normalizeLandingEvent(request.body), request.params.id)
    if (!event) return response.status(404).json({ error: 'Event not found.' })
    response.json(event)
  } catch (error) {
    if (error instanceof Error && !error.code) return response.status(400).json({ error: error.message })
    next(error)
  }
})

router.delete('/events/:id', requireOwnerOrStaffWalletAuth, async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(400).json({ error: 'Invalid event id.' })
  try {
    if (!await deleteLandingEvent(request.params.id)) return response.status(404).json({ error: 'Event not found.' })
    response.status(204).end()
  } catch (error) { next(error) }
})

router.get('/staff', requireOwnerWalletAuth, async (_request, response, next) => {
  try { response.json({ staff: await listStaffWallets() }) } catch (error) { next(error) }
})

router.get('/invites/leaderboard', requireOwnerWalletAuth, async (request, response, next) => {
  const search = String(request.query.search || '').trim().slice(0, 100)
  const limit = Math.min(Math.max(Number.parseInt(String(request.query.limit || '50'), 10) || 50, 1), 100)
  const offset = Math.max(Number.parseInt(String(request.query.offset || '0'), 10) || 0, 0)
  try {
    const result = await query(
      `WITH all_accounts AS (
         SELECT users.id::TEXT AS identity_key,
                COALESCE(profiles.email, users.email) AS email,
                profiles.username,
                'email' AS auth_type,
                COALESCE(users.created_at, profiles.created_at) AS created_at
         FROM users
         LEFT JOIN user_profiles AS profiles ON profiles.identity_key = users.id::TEXT
         UNION ALL
         SELECT profiles.identity_key,
                profiles.email,
                profiles.username,
                'wallet' AS auth_type,
                profiles.created_at
         FROM user_profiles AS profiles
         LEFT JOIN users ON profiles.identity_key = users.id::TEXT
         WHERE users.id IS NULL
       ),
       leaderboard AS (
         SELECT accounts.identity_key,
                accounts.email,
                accounts.username,
                accounts.auth_type,
                accounts.created_at,
                COUNT(referrals.identity_key)::INTEGER AS invited_count
         FROM all_accounts AS accounts
         LEFT JOIN user_profiles AS referrals ON referrals.referred_by_identity_key = accounts.identity_key
         WHERE $1 = ''
            OR POSITION(LOWER($1) IN LOWER(COALESCE(accounts.email, ''))) > 0
            OR POSITION(LOWER($1) IN LOWER(COALESCE(accounts.username, ''))) > 0
            OR POSITION(LOWER($1) IN LOWER(accounts.identity_key)) > 0
         GROUP BY accounts.identity_key, accounts.email, accounts.username, accounts.auth_type, accounts.created_at
         HAVING COUNT(referrals.identity_key) > 0
       )
       SELECT leaderboard.*, COUNT(*) OVER() AS total_count
       FROM leaderboard
       ORDER BY invited_count DESC, created_at ASC, identity_key
       LIMIT $2 OFFSET $3`,
      [search, limit, offset],
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({
      leaders: result.rows.map((row) => ({
        identityKey: row.identity_key,
        email: row.email,
        username: row.username,
        authType: row.auth_type,
        createdAt: row.created_at,
        invitedCount: row.invited_count,
      })),
      total: Number(result.rows[0]?.total_count || 0),
      limit,
      offset,
    })
  } catch (error) { next(error) }
})

router.get('/users', requireOwnerWalletAuth, async (request, response, next) => {
  const search = String(request.query.search || '').trim().slice(0, 100)
  const status = request.query.status === 'banned' ? 'banned' : 'all'
  const limit = Math.min(Math.max(Number.parseInt(String(request.query.limit || '50'), 10) || 50, 1), 100)
  const offset = Math.max(Number.parseInt(String(request.query.offset || '0'), 10) || 0, 0)
  try {
    const values = [search, status === 'banned', limit, offset]
    const result = await query(
      `WITH all_accounts AS (
         SELECT users.id::TEXT AS identity_key,
                COALESCE(profiles.email, users.email) AS email,
                profiles.username,
                'email' AS auth_type,
                COALESCE(users.created_at, profiles.created_at) AS created_at,
                profiles.banned_at,
                profiles.ban_reason,
                (SELECT COUNT(*)::INTEGER FROM user_profiles AS referrals WHERE referrals.referred_by_identity_key = users.id::TEXT) AS invited_count
         FROM users
         LEFT JOIN user_profiles AS profiles ON profiles.identity_key = users.id::TEXT
         UNION ALL
         SELECT profiles.identity_key,
                profiles.email,
                profiles.username,
                'wallet' AS auth_type,
                profiles.created_at,
                profiles.banned_at,
                profiles.ban_reason,
                (SELECT COUNT(*)::INTEGER FROM user_profiles AS referrals WHERE referrals.referred_by_identity_key = profiles.identity_key) AS invited_count
         FROM user_profiles AS profiles
         LEFT JOIN users ON profiles.identity_key = users.id::TEXT
         WHERE users.id IS NULL
       ),
       filtered_users AS (
         SELECT profiles.identity_key,
                profiles.email,
                profiles.username,
                profiles.auth_type,
                profiles.created_at,
                profiles.banned_at,
                profiles.ban_reason,
                profiles.invited_count
         FROM all_accounts AS profiles
         WHERE (NOT $2::BOOLEAN OR profiles.banned_at IS NOT NULL)
           AND (
             $1 = ''
             OR POSITION(LOWER($1) IN LOWER(COALESCE(profiles.email, ''))) > 0
             OR POSITION(LOWER($1) IN LOWER(COALESCE(profiles.username, ''))) > 0
             OR POSITION(LOWER($1) IN LOWER(profiles.identity_key)) > 0
           )
       )
       SELECT filtered_users.*, COUNT(*) OVER() AS total_count
       FROM filtered_users
       ORDER BY created_at DESC, identity_key
       LIMIT $3 OFFSET $4`,
      values,
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({
      users: result.rows.map((row) => ({
        identityKey: row.identity_key,
        email: row.email,
        username: row.username,
        authType: row.auth_type,
        createdAt: row.created_at,
        bannedAt: row.banned_at,
        banReason: row.ban_reason,
        invitedCount: row.invited_count,
      })),
      total: Number(result.rows[0]?.total_count || 0),
      limit,
      offset,
    })
  } catch (error) { next(error) }
})

router.put('/users/:identityKey/ban', requireOwnerWalletAuth, async (request, response, next) => {
  const identityKey = String(request.params.identityKey || '').trim()
  const reason = String(request.body?.reason || '').trim()
  if (!identityKey || identityKey.length > 256) return response.status(400).json({ error: 'Choose a valid user account.' })
  if (!reason || reason.length > 500) return response.status(400).json({ error: 'Enter a violation reason of up to 500 characters.' })
  if (identityKey === request.user.id || identityKey === ADMIN_WALLET_ADDRESS) {
    return response.status(409).json({ error: 'The developer account cannot be banned.' })
  }
  try {
    const result = await query(
      `WITH target_account AS (
         SELECT users.id::TEXT AS identity_key, users.email
         FROM users
         WHERE users.id::TEXT = $1
         UNION ALL
         SELECT profiles.identity_key, profiles.email
         FROM user_profiles AS profiles
         WHERE profiles.identity_key = $1
           AND NOT EXISTS (SELECT 1 FROM users WHERE users.id::TEXT = $1)
       )
       INSERT INTO user_profiles (identity_key, email, banned_at, ban_reason, banned_by)
       SELECT identity_key, email, NOW(), $2, $3
       FROM target_account
       LIMIT 1
       ON CONFLICT (identity_key) DO UPDATE
       SET banned_at = NOW(), ban_reason = EXCLUDED.ban_reason, banned_by = EXCLUDED.banned_by, updated_at = NOW()
       RETURNING identity_key, email, username, banned_at, ban_reason`,
      [identityKey, reason, request.user.walletAddress],
    )
    if (!result.rowCount) return response.status(404).json({ error: 'User account not found.' })
    response.json({
      identityKey: result.rows[0].identity_key,
      email: result.rows[0].email,
      username: result.rows[0].username,
      bannedAt: result.rows[0].banned_at,
      banReason: result.rows[0].ban_reason,
    })
  } catch (error) { next(error) }
})

router.delete('/users/:identityKey/ban', requireOwnerWalletAuth, async (request, response, next) => {
  const identityKey = String(request.params.identityKey || '').trim()
  if (!identityKey || identityKey.length > 256) return response.status(400).json({ error: 'Choose a valid user account.' })
  if (identityKey === request.user.id || identityKey === ADMIN_WALLET_ADDRESS) {
    return response.status(409).json({ error: 'The developer account cannot be unbanned.' })
  }
  try {
    const result = await query(
      `UPDATE user_profiles
       SET banned_at = NULL, ban_reason = NULL, banned_by = NULL, updated_at = NOW()
       WHERE identity_key = $1 AND banned_at IS NOT NULL
       RETURNING identity_key`,
      [identityKey],
    )
    if (!result.rowCount) return response.status(404).json({ error: 'Banned user account not found.' })
    response.status(204).end()
  } catch (error) { next(error) }
})

router.post('/staff', requireOwnerWalletAuth, async (request, response, next) => {
  const walletAddress = String(request.body?.walletAddress || '').trim()
  if (!isSolanaWalletAddress(walletAddress)) return response.status(400).json({ error: 'Enter a valid Solana wallet address.' })
  if (walletAddress === request.user.walletAddress) return response.status(409).json({ error: 'The developer wallet already has owner access.' })
  try {
    const staff = await addStaffWallet(walletAddress, request.user.walletAddress)
    if (!staff) return response.status(409).json({ error: 'That wallet already has staff access.' })
    response.status(201).json(staff)
  } catch (error) { next(error) }
})

router.delete('/staff/:walletAddress', requireOwnerWalletAuth, async (request, response, next) => {
  const walletAddress = String(request.params.walletAddress || '').trim()
  if (!isSolanaWalletAddress(walletAddress)) return response.status(400).json({ error: 'Invalid Solana wallet address.' })
  try {
    if (!await deleteStaffWallet(walletAddress)) return response.status(404).json({ error: 'Staff wallet not found.' })
    response.status(204).end()
  } catch (error) { next(error) }
})

export default router