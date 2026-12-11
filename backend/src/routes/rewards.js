import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool, query } from '../db.js'
import { requireAuth } from '../middleware/auth.js'
import { awardCobraPoints, claimDailyLogin, ensureRewardsTables, getCobraPoints } from '../services/cobraPoints.js'
import { checkSrcTransfer, getSrcWithdrawalReadiness, isValidSolanaAddress, prepareSrcTransfer, submitSrcTransfer } from '../services/srcWithdrawals.js'
import { ensureUserProfileAvatarColumn } from '../services/userProfileAvatars.js'

const router = Router()
const srcWithdrawLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false })
const appDownloadRewardPoints = 50_000

async function getAppDownloadRewardStatus(identityKey) {
  await ensureRewardsTables()
  const result = await query(
    `SELECT
       COALESCE((SELECT amount FROM cobra_point_ledger WHERE reason_key = $1), 0)::BIGINT AS legacy_awarded,
       COALESCE((SELECT amount FROM cobra_point_ledger WHERE reason_key = $2), 0)::BIGINT AS previous_campaign_awarded,
       COALESCE((SELECT amount FROM cobra_point_ledger WHERE reason_key = $3), 0)::BIGINT AS current_reward_awarded`,
    [
      `app-download:${identityKey}`,
      `app-download-20k:${identityKey}`,
      `app-download-50k:${identityKey}`,
    ],
  )
  const previouslyAwarded = Number(result.rows[0]?.legacy_awarded || 0)
    + Number(result.rows[0]?.previous_campaign_awarded || 0)
  const currentRewardAwarded = Number(result.rows[0]?.current_reward_awarded || 0)
  const claimAmount = Math.max(0, appDownloadRewardPoints - currentRewardAwarded)
  return {
    claimed: claimAmount === 0,
    rewardPoints: appDownloadRewardPoints,
    claimAmount,
    previouslyAwarded,
  }
}

async function getSrcBalance(identityKey, database = pool) {
  const result = await database.query(
    `SELECT
       COALESCE((SELECT SUM(src_amount) FROM cobra_src_conversions WHERE identity_key = $1), 0)
       - COALESCE((SELECT SUM(src_amount) FROM cobra_src_reversals WHERE identity_key = $1), 0)
       - COALESCE((SELECT SUM(src_amount) FROM cobra_src_withdrawals
                   WHERE identity_key = $1 AND status IN ('reserved', 'submitted', 'confirmed')), 0)
       AS src_balance`,
    [identityKey],
  )
  return Math.max(Number(result.rows[0]?.src_balance || 0), 0)
}

router.get('/daily-login', requireAuth, async (request, response, next) => {
  try {
    await ensureRewardsTables()
    const result = await query(
      `SELECT current_streak, longest_streak, last_claim_date,
              last_claim_date = CURRENT_DATE AS claimed_today
       FROM cobra_daily_login_streaks
       WHERE identity_key = $1`,
      [String(request.user.id)],
    )
    const streak = result.rows[0]
    const claimedToday = Boolean(streak?.claimed_today)
    const currentStreak = Number(streak?.current_streak || 0)
    const nextStreak = claimedToday ? Math.min(currentStreak, 100) : Math.min(currentStreak + 1, 100)
    response.json({
      totalPoints: await getCobraPoints(String(request.user.id)),
      streak: currentStreak,
      longestStreak: Number(streak?.longest_streak || 0),
      claimedToday,
      nextPoints: Math.min(100, 50 + Math.floor(((nextStreak - 1) * 50) / 99)),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/daily-login/claim', requireAuth, async (request, response, next) => {
  try {
    const reward = await claimDailyLogin(String(request.user.id))
    response.json({
      ...reward,
      totalPoints: await getCobraPoints(String(request.user.id)),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/app-download/status', requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  try {
    const status = await getAppDownloadRewardStatus(identityKey)
    response.set('Cache-Control', 'private, no-store')
    response.json({
      ...status,
      totalPoints: await getCobraPoints(identityKey),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/app-download/claim', requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  try {
    const status = await getAppDownloadRewardStatus(identityKey)
    if (status.claimed) {
      response.set('Cache-Control', 'private, no-store')
      return response.json({
        awarded: 0,
        alreadyClaimed: true,
        ...status,
        totalPoints: await getCobraPoints(identityKey),
      })
    }

    const reward = await awardCobraPoints(
      identityKey,
      status.claimAmount,
      'App install reward',
      `app-download-50k:${identityKey}`,
    )
    if (!reward) {
      const latestStatus = await getAppDownloadRewardStatus(identityKey)
      if (!latestStatus.claimed) {
        return response.status(409).json({ error: 'The app download reward is temporarily unavailable.' })
      }
      response.set('Cache-Control', 'private, no-store')
      return response.json({
        awarded: 0,
        alreadyClaimed: true,
        ...latestStatus,
        totalPoints: await getCobraPoints(identityKey),
      })
    }

    response.set('Cache-Control', 'private, no-store')
    response.json({
      awarded: Number(reward.awarded),
      alreadyClaimed: false,
      rewardPoints: status.rewardPoints,
      claimAmount: 0,
      previouslyAwarded: status.previouslyAwarded,
      claimed: true,
      totalPoints: await getCobraPoints(identityKey),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/src-conversion', requireAuth, async (request, response, next) => {
  try {
    await ensureRewardsTables()
    const identityKey = String(request.user.id)
    const [srcBalance, points, withdrawal] = await Promise.all([
      getSrcBalance(identityKey),
      getCobraPoints(identityKey),
      getSrcWithdrawalReadiness(),
    ])
    response.set('Cache-Control', 'private, no-store')
    response.json({
      srcBalance,
      totalPoints: points,
      minimumPoints: 30,
      pointsPerSrc: 30,
      withdrawalEnabled: withdrawal.enabled,
      withdrawalNetwork: withdrawal.network,
      withdrawalMessage: withdrawal.message,
    })
  } catch (error) {
    next(error)
  }
})

router.post('/src-conversion/convert', requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  const points = Number(request.body?.points)
  const requestId = String(request.body?.requestId || '').trim()
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    return response.status(400).json({ error: 'The conversion request is invalid. Refresh and try again.' })
  }
  if (!Number.isSafeInteger(points) || points < 30 || points % 30 !== 0) {
    return response.status(400).json({ error: 'Convert points in whole $SRC units of 30 points each.' })
  }

  let client
  let transactionStarted = false
  try {
    await ensureRewardsTables()
    client = await pool.connect()
    await client.query('BEGIN')
    transactionStarted = true
    await client.query('SELECT id FROM cobra_point_pool WHERE id = 1 FOR UPDATE')

    const existing = await client.query(
      'SELECT points_amount, src_amount FROM cobra_src_conversions WHERE identity_key = $1 AND request_id = $2',
      [identityKey, requestId],
    )
    if (existing.rows[0]) {
      if (Number(existing.rows[0].points_amount) !== points) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This conversion request was already used with a different amount.' })
      }
    } else {
      const balanceResult = await client.query(
        `SELECT COALESCE(SUM(amount), 0)::BIGINT AS balance
         FROM (
           SELECT amount FROM cobra_point_ledger WHERE identity_key = $1
           UNION ALL
           SELECT amount FROM cobra_game_transactions WHERE identity_key = $1
         ) AS point_entries`,
        [identityKey],
      )
      const balance = Number(balanceResult.rows[0]?.balance || 0)
      if (balance < points) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: `Not enough points. Your balance is ${balance.toLocaleString()} points.` })
      }

      const srcAmount = points / 30
      await client.query(
        `INSERT INTO cobra_game_transactions (identity_key, amount, reason, reason_key)
         VALUES ($1, $2, 'Points converted to $SRC', $3)
         ON CONFLICT (reason_key) DO NOTHING`,
        [identityKey, -points, `src-convert:${identityKey}:${requestId}`],
      )
      await client.query(
        `INSERT INTO cobra_src_conversions (identity_key, points_amount, src_amount, request_id)
         VALUES ($1, $2, $3, $4)`,
        [identityKey, points, srcAmount, requestId],
      )
    }

    await client.query('COMMIT')
    transactionStarted = false

    const [srcBalance, totalPoints] = await Promise.all([
      getSrcBalance(identityKey),
      getCobraPoints(identityKey),
    ])
    response.set('Cache-Control', 'private, no-store')
    response.status(201).json({
      convertedPoints: points,
      convertedSrc: points / 30,
      srcBalance,
      totalPoints,
      message: 'Conversion complete.',
    })
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

router.post('/src-conversion/reverse', requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  const srcAmount = Number(request.body?.srcAmount)
  const requestId = String(request.body?.requestId || '').trim()
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    return response.status(400).json({ error: 'The swap request is invalid. Refresh and try again.' })
  }
  if (!Number.isSafeInteger(srcAmount) || srcAmount < 1) {
    return response.status(400).json({ error: 'Enter a whole $SRC amount of at least 1.' })
  }
  const pointsAmount = srcAmount * 30
  if (!Number.isSafeInteger(pointsAmount)) {
    return response.status(400).json({ error: 'This $SRC amount is too large.' })
  }

  let client
  let transactionStarted = false
  try {
    await ensureRewardsTables()
    client = await pool.connect()
    await client.query('BEGIN')
    transactionStarted = true
    await client.query('SELECT id FROM cobra_point_pool WHERE id = 1 FOR UPDATE')

    const existing = await client.query(
      'SELECT src_amount, points_amount FROM cobra_src_reversals WHERE identity_key = $1 AND request_id = $2',
      [identityKey, requestId],
    )
    if (existing.rows[0]) {
      if (Number(existing.rows[0].src_amount) !== srcAmount) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This swap request was already used with a different amount.' })
      }
    } else {
      const srcBalance = await getSrcBalance(identityKey, client)
      if (srcBalance < srcAmount) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: `Not enough $SRC. Your balance is ${srcBalance.toLocaleString()} $SRC.` })
      }

      const reward = await awardCobraPoints(
        identityKey,
        pointsAmount,
        '$SRC swapped for points',
        `src-reverse:${identityKey}:${requestId}`,
        client,
      )
      if (!reward) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'The SHIBA points pool cannot cover this swap right now.' })
      }
      await client.query(
        `INSERT INTO cobra_src_reversals (identity_key, src_amount, points_amount, request_id)
         VALUES ($1, $2, $3, $4)`,
        [identityKey, srcAmount, pointsAmount, requestId],
      )
    }

    await client.query('COMMIT')
    transactionStarted = false

    const [srcBalance, totalPoints] = await Promise.all([
      getSrcBalance(identityKey),
      getCobraPoints(identityKey),
    ])
    response.set('Cache-Control', 'private, no-store')
    response.status(201).json({
      reversedSrc: srcAmount,
      convertedPoints: pointsAmount,
      srcBalance,
      totalPoints,
      message: 'Swap complete. $SRC has been exchanged for SHIBA points.',
    })
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

async function updateSrcWithdrawal(id, status, signature = null, blockhash = null, lastValidBlockHeight = null) {
  const result = await query(
    `UPDATE cobra_src_withdrawals
     SET status = $2, signature = COALESCE($3, signature),
         blockhash = COALESCE($4, blockhash),
         last_valid_block_height = COALESCE($5, last_valid_block_height),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status, signature, blockhash, lastValidBlockHeight],
  )
  return result.rows[0]
}

async function refreshSrcWithdrawal(row) {
  if (row.status === 'preparing' && Date.now() - new Date(row.updated_at).getTime() > 120_000) {
    const reset = await query(
      `UPDATE cobra_src_withdrawals SET status = 'reserved', updated_at = NOW()
       WHERE id = $1 AND status = 'preparing' AND updated_at < NOW() - INTERVAL '2 minutes'
       RETURNING *`,
      [row.id],
    )
    if (reset.rows[0]) row = reset.rows[0]
  }
  if (row.status === 'submitted') {
    const status = await checkSrcTransfer(
      row.signature,
      row.blockhash,
      Number(row.last_valid_block_height),
    )
    if (status !== 'pending') row = await updateSrcWithdrawal(row.id, status)
  } else if (row.status === 'reserved') {
    const claimed = await query(
      `UPDATE cobra_src_withdrawals
       SET status = 'preparing', updated_at = NOW()
       WHERE id = $1 AND status = 'reserved'
       RETURNING *`,
      [row.id],
    )
    if (!claimed.rows[0]) {
      const current = await query('SELECT * FROM cobra_src_withdrawals WHERE id = $1', [row.id])
      return current.rows[0]
    }
    row = claimed.rows[0]
    let prepared
    try {
      prepared = await prepareSrcTransfer(row.destination, Number(row.src_amount))
    } catch (error) {
      row = await updateSrcWithdrawal(row.id, 'failed')
      throw error
    }

    row = await updateSrcWithdrawal(
      row.id,
      'submitted',
      prepared.signature,
      prepared.blockhash,
      prepared.lastValidBlockHeight,
    )
    try {
      await submitSrcTransfer(
        prepared.connection,
        prepared.rawTransaction,
        prepared.signature,
        {
          signature: prepared.signature,
          blockhash: prepared.blockhash,
          lastValidBlockHeight: prepared.lastValidBlockHeight,
        },
      )
      row = await updateSrcWithdrawal(row.id, 'confirmed')
    } catch {
      const status = await checkSrcTransfer(
        prepared.signature,
        prepared.blockhash,
        prepared.lastValidBlockHeight,
      )
      if (status !== 'pending') row = await updateSrcWithdrawal(row.id, status)
    }
  }
  return row
}

function sendSrcWithdrawalResponse(response, row, srcBalance, network) {
  response.set('Cache-Control', 'private, no-store')
  if (row.status === 'failed') {
    return response.status(409).json({ error: 'This withdrawal failed. Your SRC balance has been restored.' })
  }
  const confirmed = row.status === 'confirmed'
  response.status(confirmed ? 200 : 202).json({
    status: row.status,
    srcAmount: Number(row.src_amount),
    destination: row.destination,
    signature: row.signature,
    srcBalance,
    network,
    message: confirmed
      ? 'SRC withdrawal confirmed on Solana.'
      : 'Your SRC withdrawal is processing. Your SRC balance is reserved until the transaction confirms or expires.',
  })
}

router.post('/src-conversion/withdraw', srcWithdrawLimiter, requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  const srcAmount = Number(request.body?.srcAmount)
  const destination = String(request.body?.destination || '').trim()
  const requestId = String(request.body?.requestId || '').trim()
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    return response.status(400).json({ error: 'The withdrawal request is invalid. Refresh and try again.' })
  }
  if (!Number.isSafeInteger(srcAmount) || srcAmount < 1) {
    return response.status(400).json({ error: 'Enter a whole $SRC withdrawal amount of at least 1.' })
  }
  if (!isValidSolanaAddress(destination)) return response.status(400).json({ error: 'Enter a valid Solana wallet address to receive your SRC.' })

  let client
  let transactionStarted = false
  try {
    await ensureRewardsTables()
    const readiness = await getSrcWithdrawalReadiness()
    if (!readiness.enabled) {
      return response.status(503).json({ error: readiness.message })
    }

    client = await pool.connect()
    await client.query('BEGIN')
    transactionStarted = true
    await client.query('SELECT id FROM cobra_point_pool WHERE id = 1 FOR UPDATE')

    const existing = await client.query(
      'SELECT * FROM cobra_src_withdrawals WHERE identity_key = $1 AND request_id = $2 FOR UPDATE',
      [identityKey, requestId],
    )
    let withdrawal = existing.rows[0]
    if (withdrawal) {
      if (Number(withdrawal.src_amount) !== srcAmount || withdrawal.destination !== destination) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This withdrawal request was already used with different details.' })
      }
      if (withdrawal.status === 'failed') {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This withdrawal failed. Your SRC balance has been restored; start a new withdrawal.' })
      }
    } else {
      const srcBalance = await getSrcBalance(identityKey, client)
      if (srcBalance < srcAmount) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: `Not enough $SRC. Your available balance is ${srcBalance.toLocaleString()} $SRC.` })
      }
      const inserted = await client.query(
        `INSERT INTO cobra_src_withdrawals (identity_key, src_amount, destination, request_id)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [identityKey, srcAmount, destination, requestId],
      )
      withdrawal = inserted.rows[0]
    }
    await client.query('COMMIT')
    transactionStarted = false

    try {
      withdrawal = await refreshSrcWithdrawal(withdrawal)
    } catch (error) {
      const current = await query('SELECT * FROM cobra_src_withdrawals WHERE id = $1', [withdrawal.id])
      withdrawal = current.rows[0]
      if (withdrawal.status === 'failed') {
        return response.status(503).json({ error: error.message || 'The SRC withdrawal could not be completed.' })
      }
      if (withdrawal.status !== 'submitted') throw error
    }
    sendSrcWithdrawalResponse(
      response,
      withdrawal,
      await getSrcBalance(identityKey),
      readiness.network,
    )
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

router.get('/src-conversion/withdraw/:requestId', requireAuth, async (request, response, next) => {
  const identityKey = String(request.user.id)
  const requestId = String(request.params.requestId || '').trim()
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    return response.status(400).json({ error: 'The withdrawal request is invalid.' })
  }
  try {
    await ensureRewardsTables()
    const result = await query(
      'SELECT * FROM cobra_src_withdrawals WHERE identity_key = $1 AND request_id = $2',
      [identityKey, requestId],
    )
    const withdrawal = result.rows[0]
    if (!withdrawal) return response.status(404).json({ error: 'This withdrawal was not found.' })
    if (withdrawal.status === 'failed') {
      return response.status(409).json({ error: 'This withdrawal failed. Your SRC balance has been restored.' })
    }
    const readiness = await getSrcWithdrawalReadiness()
    const updated = await refreshSrcWithdrawal(withdrawal)
    sendSrcWithdrawalResponse(
      response,
      updated,
      await getSrcBalance(identityKey),
      readiness.network,
    )
  } catch (error) {
    next(error)
  }
})

router.get('/leaderboard', requireAuth, async (request, response, next) => {
  const parsedLimit = Number.parseInt(String(request.query.limit || '50'), 10)
  const parsedOffset = Number.parseInt(String(request.query.offset || '0'), 10)
  const limit = Math.min(Math.max(Number.isNaN(parsedLimit) ? 50 : parsedLimit, 1), 50)
  const offset = Math.max(Number.isNaN(parsedOffset) ? 0 : parsedOffset, 0)
  const sort = request.query.sort === 'invites' ? 'invites' : 'points'
  const orderBy = sort === 'invites'
    ? 'invited_count DESC, points DESC, identity_key'
    : 'points DESC, invited_count DESC, identity_key'
  try {
    await ensureRewardsTables()
    await ensureUserProfileAvatarColumn()
    const result = await query(
      `WITH point_balances AS (
         SELECT identity_key, SUM(amount)::BIGINT AS points
         FROM (
           SELECT identity_key, amount FROM cobra_point_ledger
           UNION ALL
           SELECT identity_key, amount FROM cobra_game_transactions
         ) AS point_entries
         GROUP BY identity_key
         HAVING SUM(amount) > 0
       ),
       referral_counts AS (
         SELECT referred_by_identity_key AS identity_key,
                COUNT(*)::INTEGER AS invited_count
         FROM user_profiles
         WHERE referred_by_identity_key IS NOT NULL
         GROUP BY referred_by_identity_key
       ),
       scored AS (
         SELECT balances.identity_key,
                COALESCE(NULLIF(BTRIM(profiles.username), ''), 'SHIBA MEMBER') AS username,
                profiles.avatar_seed,
                (profiles.avatar_data IS NOT NULL AND NULLIF(BTRIM(profiles.username), '') IS NOT NULL) AS has_avatar,
                profiles.updated_at AS avatar_version,
                balances.points,
                COALESCE(referral_counts.invited_count, 0)::INTEGER AS invited_count
         FROM point_balances AS balances
         LEFT JOIN user_profiles AS profiles ON profiles.identity_key = balances.identity_key
         LEFT JOIN referral_counts ON referral_counts.identity_key = balances.identity_key
       ),
       leaderboard AS (
         SELECT ROW_NUMBER() OVER (ORDER BY ${orderBy})::INTEGER AS rank,
                username,
                avatar_seed,
                has_avatar,
                avatar_version,
                points,
                invited_count
         FROM scored
       )
       SELECT leaderboard.*,
              (SELECT COUNT(*)::INTEGER FROM leaderboard) AS total_count,
              (SELECT COALESCE(SUM(points), 0)::BIGINT FROM leaderboard) AS total_points_held
       FROM leaderboard
       ORDER BY rank
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    )
    response.set('Cache-Control', 'private, no-store')
    response.json({
      leaders: result.rows.map((row) => ({
        rank: Number(row.rank),
        username: row.username,
        avatarSeed: Number(row.avatar_seed || 0),
        hasAvatar: Boolean(row.has_avatar),
        avatarVersion: row.avatar_version ? new Date(row.avatar_version).toISOString() : null,
        points: Number(row.points),
        invitedCount: Number(row.invited_count),
      })),
      total: Number(result.rows[0]?.total_count || 0),
      totalPointsHeld: Number(result.rows[0]?.total_points_held || 0),
      limit,
      offset,
      sort,
    })
  } catch (error) {
    next(error)
  }
})

router.get('/tasks', requireAuth, async (request, response, next) => {
  try {
    await ensureRewardsTables()
    const result = await query(
      `      SELECT t.id, t.title, t.description, t.points, t.task_type, t.platform,
             t.action_url, t.verification, t.proof_label,
             (c.identity_key IS NOT NULL) AS completed,
             s.status AS submission_status,
             s.review_note AS submission_review_note
      FROM cobra_tasks t
      LEFT JOIN cobra_task_completions c
        ON c.task_id = t.id AND c.identity_key = $1
      LEFT JOIN cobra_task_submissions s
        ON s.task_id = t.id AND s.identity_key = $1
      WHERE t.active = TRUE
      ORDER BY t.created_at DESC`,
      [request.user.id],
    )
    response.json({
      totalPoints: await getCobraPoints(request.user.id),
      tasks: result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        points: Number(row.points),
        taskType: row.task_type,
        platform: row.platform,
        actionUrl: row.action_url,
        verification: row.verification,
        proofLabel: row.proof_label,
        completed: Boolean(row.completed),
        submissionStatus: row.submission_status,
        submissionReviewNote: row.submission_review_note || '',
      })),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/tasks/:taskId/complete', requireAuth, async (request, response, next) => {
  const client = await pool.connect()
  try {
    await ensureRewardsTables()
    await client.query('BEGIN')
    const taskResult = await client.query(
      'SELECT id, title, points, verification, task_type, platform FROM cobra_tasks WHERE id = $1 AND active = TRUE',
      [request.params.taskId],
    )
    const task = taskResult.rows[0]
    if (!task) {
      await client.query('ROLLBACK')
      return response.status(404).json({ error: 'This task is no longer available.' })
    }

    const proof = String(request.body?.proof || request.query?.proof || '').trim()
    if (proof.length < 3 || proof.length > 500) {
      await client.query('ROLLBACK')
      return response.status(400).json({ error: 'Enter valid proof, such as a link or social username.' })
    }
    if (task.task_type === 'social' && /x|twitter/i.test(String(task.platform || ''))) {
      const username = proof.replace(/^@/, '')
      if (!/^[A-Za-z0-9_]{1,15}$/.test(username)) {
        await client.query('ROLLBACK')
        return response.status(400).json({ error: 'Enter your X / Twitter username, for example @cobraalpha.' })
      }
    }
    const existingSubmission = await client.query(
      `SELECT status FROM cobra_task_submissions
       WHERE identity_key = $1 AND task_id = $2`,
      [request.user.id, task.id],
    )
    const submissionStatus = existingSubmission.rows[0]?.status
    if (submissionStatus === 'pending' || submissionStatus === 'approved') {
      await client.query('ROLLBACK')
      return response.status(409).json({
        error: submissionStatus === 'approved' ? 'This task is already approved.' : 'Your proof is already waiting for review.',
      })
    }
    await client.query(
      `INSERT INTO cobra_task_submissions (identity_key, task_id, proof, status)
       VALUES ($1, $2, $3, 'pending')
       ON CONFLICT (identity_key, task_id) DO UPDATE
       SET proof = EXCLUDED.proof, status = 'pending', review_note = '',
           reviewed_at = NULL, created_at = NOW()`,
      [request.user.id, task.id, proof],
    )
    await client.query('COMMIT')
    response.status(202).json({
      submitted: true,
      pending: true,
      totalPoints: await getCobraPoints(request.user.id),
    })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client.release()
  }
})

export default router
