import { randomInt } from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool, query } from '../db.js'
import { requireAuth } from '../middleware/auth.js'
import { listCobraGameConfigs } from '../services/cobraGames.js'
import { awardCobraPoints, ensureRewardsTables, getCobraPoints } from '../services/cobraPoints.js'

const router = Router()
const playLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false })
const requestIdPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

function mapPlay(row) {
  return {
    id: String(row.id),
    gameId: row.game_id,
    wager: Number(row.wager),
    outcome: row.outcome,
    payout: Number(row.payout),
    suppressedReason: row.suppressed_reason,
    createdAt: row.created_at,
  }
}

function drawOutcome(config, roll) {
  const jackpot = Number(config.jackpot_chance_bp)
  const miniJackpot = jackpot + Number(config.mini_jackpot_chance_bp)
  const normal = miniJackpot + Number(config.normal_chance_bp)
  if (roll < jackpot) return { tier: 'jackpot', multiplier: Number(config.jackpot_multiplier) }
  if (roll < miniJackpot) return { tier: 'mini_jackpot', multiplier: Number(config.mini_jackpot_multiplier) }
  if (roll < normal) return { tier: 'normal', multiplier: Number(config.normal_multiplier) }
  return { tier: 'loss', multiplier: 0 }
}

async function getPlayerGameState(identityKey, gameId, play) {
  const [totalPoints, poolResult, games] = await Promise.all([
    getCobraPoints(identityKey),
    query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1'),
    listCobraGameConfigs(),
  ])
  return {
    play: mapPlay(play),
    totalPoints,
    poolRemaining: Number(poolResult.rows[0]?.remaining_supply ?? 0),
    game: games.find((game) => game.id === gameId) || null,
  }
}

router.get('/', requireAuth, async (request, response, next) => {
  try {
    await ensureRewardsTables()
    const [games, totalPoints, poolResult] = await Promise.all([
      listCobraGameConfigs(),
      getCobraPoints(String(request.user.id)),
      query('SELECT remaining_supply FROM cobra_point_pool WHERE id = 1'),
    ])
    response.set('Cache-Control', 'private, no-store')
    response.json({
      games,
      totalPoints,
      poolRemaining: Number(poolResult.rows[0]?.remaining_supply ?? 0),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/:gameId/play', playLimiter, requireAuth, async (request, response, next) => {
  const gameId = String(request.params.gameId || '')
  const requestId = String(request.body?.requestId || '').trim()
  const wager = Number(request.body?.wager)
  if (!requestIdPattern.test(requestId)) return response.status(400).json({ error: 'The play request is invalid. Refresh and try again.' })
  if (!Number.isSafeInteger(wager) || wager <= 0) return response.status(400).json({ error: 'Enter a whole-number wager greater than zero.' })

  let client
  let transactionStarted = false
  try {
    await ensureRewardsTables()
    client = await pool.connect()
    await client.query('BEGIN')
    transactionStarted = true

    const poolLock = await client.query(
      'SELECT total_supply, remaining_supply FROM cobra_point_pool WHERE id = 1 FOR UPDATE',
    )
    if (!poolLock.rows[0]) throw new Error('The SHIBA RUG CHECKER point pool is unavailable.')

    const existing = await client.query(
      `SELECT id::TEXT AS id, game_id, request_id, wager, roll, outcome, payout,
              suppressed_reason, created_at
       FROM cobra_game_plays
       WHERE identity_key = $1 AND request_id = $2
       FOR UPDATE`,
      [String(request.user.id), requestId],
    )
    if (existing.rows[0]) {
      const previous = existing.rows[0]
      if (previous.game_id !== gameId || Number(previous.wager) !== wager) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return response.status(409).json({ error: 'This play request was already used with different game details.' })
      }
      await client.query('COMMIT')
      transactionStarted = false
      response.set('Cache-Control', 'private, no-store')
      return response.json(await getPlayerGameState(String(request.user.id), gameId, previous))
    }

    const configResult = await client.query(
      'SELECT * FROM cobra_game_config WHERE game_id = $1 FOR UPDATE',
      [gameId],
    )
    const config = configResult.rows[0]
    if (!config) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(404).json({ error: 'This game is not available.' })
    }
    if (!config.active) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: 'This game is paused by the admin.' })
    }
    if (wager < Number(config.min_bet) || wager > Number(config.max_bet)) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(400).json({
        error: `Enter a wager from ${Number(config.min_bet).toLocaleString()} to ${Number(config.max_bet).toLocaleString()} points.`,
      })
    }

    const dailyStatsResult = await client.query(
      `SELECT COUNT(DISTINCT identity_key) FILTER (WHERE payout > 0)::INTEGER AS winners,
              COALESCE(SUM(payout), 0)::BIGINT AS paid
       FROM cobra_game_plays
       WHERE game_id = $1 AND created_at::DATE = CURRENT_DATE`,
      [gameId],
    )
    const dailyWinners = Number(dailyStatsResult.rows[0]?.winners || 0)
    const dailyPaid = Number(dailyStatsResult.rows[0]?.paid || 0)
    if (dailyWinners >= Number(config.daily_winner_cap)) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: "This game has reached today's winner limit. No points were wagered." })
    }

    const activeMultipliers = [
      [Number(config.normal_chance_bp), Number(config.normal_multiplier)],
      [Number(config.mini_jackpot_chance_bp), Number(config.mini_jackpot_multiplier)],
      [Number(config.jackpot_chance_bp), Number(config.jackpot_multiplier)],
    ].filter(([chance]) => chance > 0).map(([, multiplier]) => multiplier)
    const maxMultiplier = Math.max(0, ...activeMultipliers)
    if (maxMultiplier === 0) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: 'This game has no active prize tiers. No points were wagered.' })
    }
    const poolRemaining = Number(poolLock.rows[0].remaining_supply)
    const poolAfterStake = poolRemaining + wager
    const totalSupply = Number(poolLock.rows[0].total_supply)
    if (poolAfterStake > totalSupply) throw new Error('The point pool balance is inconsistent; this wager was not completed.')
    const maxPayout = wager * maxMultiplier
    if (dailyPaid + maxPayout > Number(config.daily_payout_cap)) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: "That wager is above today's remaining prize limit. Try a smaller wager. No points were wagered." })
    }
    if (maxPayout > poolAfterStake) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: 'That wager is above the available prize-pool coverage. Try a smaller wager. No points were wagered.' })
    }

    const balanceResult = await client.query(
      `SELECT COALESCE(SUM(amount), 0)::BIGINT AS balance
       FROM (
         SELECT amount FROM cobra_point_ledger WHERE identity_key = $1
         UNION ALL
         SELECT amount FROM cobra_game_transactions WHERE identity_key = $1
       ) AS point_entries`,
      [String(request.user.id)],
    )
    const balance = Number(balanceResult.rows[0]?.balance || 0)
    if (balance < wager) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return response.status(409).json({ error: `Not enough points for this wager. Your balance is ${balance.toLocaleString()}.` })
    }

    const stakeReasonKey = `game-bet:${request.user.id}:${requestId}`
    const stake = await client.query(
      `INSERT INTO cobra_game_transactions (identity_key, amount, reason, reason_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (reason_key) DO NOTHING
       RETURNING id`,
      [String(request.user.id), -wager, `Wager: ${config.name}`, stakeReasonKey],
    )
    if (!stake.rows[0]) throw new Error('This wager was already recorded without a matching game result.')

    await client.query(
      `UPDATE cobra_point_pool
       SET remaining_supply = remaining_supply + $1, updated_at = NOW()
       WHERE id = 1`,
      [wager],
    )

    const roll = randomInt(10000)
    const result = drawOutcome(config, roll)
    const potentialPayout = wager * result.multiplier
    let payout = 0

    if (result.tier !== 'loss') {
      const reward = await awardCobraPoints(
        String(request.user.id),
        potentialPayout,
        `Game payout: ${config.name} (${result.tier})`,
        `game-payout:${request.user.id}:${requestId}`,
        client,
      )
      if (!reward) throw new Error('The game payout could not be recorded; the wager was rolled back.')
      payout = potentialPayout
    }

    const playResult = await client.query(
      `INSERT INTO cobra_game_plays
         (identity_key, game_id, request_id, wager, roll, outcome, payout, suppressed_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id::TEXT AS id, game_id, request_id, wager, roll, outcome, payout,
                 suppressed_reason, created_at`,
      [String(request.user.id), gameId, requestId, wager, roll, result.tier, payout, null],
    )
    await client.query('COMMIT')
    transactionStarted = false
    response.set('Cache-Control', 'private, no-store')
    response.status(201).json(await getPlayerGameState(String(request.user.id), gameId, playResult.rows[0]))
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined)
    next(error)
  } finally {
    client?.release()
  }
})

export default router
