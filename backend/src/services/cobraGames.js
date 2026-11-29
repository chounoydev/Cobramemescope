import { query } from '../db.js'
import { ensureRewardsTables } from './cobraPoints.js'

const gameOrder = `CASE game_id
  WHEN 'wheel' THEN 1
  WHEN 'dice' THEN 2
  WHEN 'slots' THEN 3
  WHEN 'scratch' THEN 4
  WHEN 'cards' THEN 5
  ELSE 6
END`

export async function listCobraGameConfigs() {
  await ensureRewardsTables()
  const result = await query(`
    SELECT games.*,
           COALESCE(today.winner_count, 0)::INTEGER AS today_winners,
           COALESCE(today.payout_total, 0)::BIGINT AS today_paid
    FROM cobra_game_config games
    LEFT JOIN LATERAL (
      SELECT COUNT(DISTINCT identity_key) FILTER (WHERE payout > 0) AS winner_count,
             COALESCE(SUM(payout), 0)::BIGINT AS payout_total
      FROM cobra_game_plays
      WHERE game_id = games.game_id
        AND created_at::DATE = CURRENT_DATE
    ) today ON TRUE
    ORDER BY ${gameOrder}
  `)
  return result.rows.map((row) => ({
    id: row.game_id,
    name: row.name,
    active: Boolean(row.active),
    minBet: Number(row.min_bet),
    maxBet: Number(row.max_bet),
    normalChance: Number(row.normal_chance_bp) / 100,
    normalMultiplier: Number(row.normal_multiplier),
    miniJackpotChance: Number(row.mini_jackpot_chance_bp) / 100,
    miniJackpotMultiplier: Number(row.mini_jackpot_multiplier),
    jackpotChance: Number(row.jackpot_chance_bp) / 100,
    jackpotMultiplier: Number(row.jackpot_multiplier),
    dailyWinnerCap: Number(row.daily_winner_cap),
    dailyPayoutCap: Number(row.daily_payout_cap),
    todayWinners: Number(row.today_winners),
    todayPaid: Number(row.today_paid),
  }))
}
