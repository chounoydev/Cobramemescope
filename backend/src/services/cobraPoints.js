import { pool, query } from '../db.js'

export const COBRA_POINTS_SUPPLY = 17000000

let rewardsTableSetup

export async function ensureRewardsTables() {
  if (!rewardsTableSetup) {
    rewardsTableSetup = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_point_pool (
          id SMALLINT PRIMARY KEY CHECK (id = 1),
          total_supply BIGINT NOT NULL,
          remaining_supply BIGINT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await query(`INSERT INTO cobra_point_pool (id, total_supply, remaining_supply)
                   VALUES (1, ${COBRA_POINTS_SUPPLY}, ${COBRA_POINTS_SUPPLY})
                   ON CONFLICT (id) DO NOTHING`)
      await query(`UPDATE cobra_point_pool
                   SET total_supply = $1,
                       remaining_supply = LEAST(remaining_supply, $1),
                       updated_at = NOW()
                   WHERE id = 1
                     AND (total_supply <> $1 OR remaining_supply > $1)`,
      [COBRA_POINTS_SUPPLY])
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await query(`ALTER TABLE cobra_tasks ADD COLUMN IF NOT EXISTS task_type TEXT NOT NULL DEFAULT 'general'`)
      await query(`ALTER TABLE cobra_tasks ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT ''`)
      await query(`ALTER TABLE cobra_tasks ADD COLUMN IF NOT EXISTS action_url TEXT NOT NULL DEFAULT ''`)
      await query(`ALTER TABLE cobra_tasks ADD COLUMN IF NOT EXISTS verification TEXT NOT NULL DEFAULT 'manual'`)
      await query(`ALTER TABLE cobra_tasks ADD COLUMN IF NOT EXISTS proof_label TEXT NOT NULL DEFAULT 'Proof link or username'`)
      await query(`UPDATE cobra_tasks SET verification = 'manual' WHERE verification = 'automatic'`)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_point_ledger (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          amount BIGINT NOT NULL CHECK (amount > 0),
          reason TEXT NOT NULL,
          reason_key TEXT NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_game_transactions (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          amount BIGINT NOT NULL CHECK (amount <> 0),
          reason TEXT NOT NULL,
          reason_key TEXT NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_src_conversions (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          points_amount BIGINT NOT NULL CHECK (points_amount >= 30),
          src_amount BIGINT NOT NULL CHECK (src_amount > 0),
          request_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (identity_key, request_id)
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_src_reversals (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          src_amount BIGINT NOT NULL CHECK (src_amount > 0),
          points_amount BIGINT NOT NULL CHECK (points_amount >= 30),
          request_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (identity_key, request_id)
        )
      `)
      await query(`
        ALTER TABLE cobra_src_conversions
        DROP CONSTRAINT IF EXISTS cobra_src_conversions_points_amount_check
      `)
      await query(`
        ALTER TABLE cobra_src_conversions
        ADD CONSTRAINT cobra_src_conversions_points_amount_check CHECK (points_amount >= 30)
      `)
      await query(`
        ALTER TABLE cobra_src_reversals
        DROP CONSTRAINT IF EXISTS cobra_src_reversals_points_amount_check
      `)
      await query(`
        ALTER TABLE cobra_src_reversals
        ADD CONSTRAINT cobra_src_reversals_points_amount_check CHECK (points_amount >= 30)
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_src_withdrawals (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          src_amount BIGINT NOT NULL CHECK (src_amount > 0),
          destination TEXT NOT NULL,
          request_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'preparing', 'submitted', 'confirmed', 'failed')),
          signature TEXT UNIQUE,
          blockhash TEXT,
          last_valid_block_height BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (identity_key, request_id)
        )
      `)
      await query(`
        ALTER TABLE cobra_src_withdrawals
        DROP CONSTRAINT IF EXISTS cobra_src_withdrawals_status_check
      `)
      await query(`
        ALTER TABLE cobra_src_withdrawals
        ADD CONSTRAINT cobra_src_withdrawals_status_check
        CHECK (status IN ('reserved', 'preparing', 'submitted', 'confirmed', 'failed'))
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_game_config (
          game_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          min_bet INTEGER NOT NULL CHECK (min_bet > 0),
          max_bet INTEGER NOT NULL CHECK (max_bet >= min_bet),
          normal_chance_bp INTEGER NOT NULL CHECK (normal_chance_bp BETWEEN 0 AND 10000),
          normal_multiplier INTEGER NOT NULL CHECK (normal_multiplier BETWEEN 1 AND 1000),
          mini_jackpot_chance_bp INTEGER NOT NULL CHECK (mini_jackpot_chance_bp BETWEEN 0 AND 10000),
          mini_jackpot_multiplier INTEGER NOT NULL CHECK (mini_jackpot_multiplier BETWEEN 1 AND 1000),
          jackpot_chance_bp INTEGER NOT NULL CHECK (jackpot_chance_bp BETWEEN 0 AND 10000),
          jackpot_multiplier INTEGER NOT NULL CHECK (jackpot_multiplier BETWEEN 1 AND 1000),
          daily_winner_cap INTEGER NOT NULL CHECK (daily_winner_cap >= 0),
          daily_payout_cap BIGINT NOT NULL CHECK (daily_payout_cap >= 0),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CHECK (normal_chance_bp + mini_jackpot_chance_bp + jackpot_chance_bp <= 10000)
        )
      `)
      await query(`
        INSERT INTO cobra_game_config
          (game_id, name, min_bet, max_bet, normal_chance_bp, normal_multiplier,
           mini_jackpot_chance_bp, mini_jackpot_multiplier, jackpot_chance_bp,
           jackpot_multiplier, daily_winner_cap, daily_payout_cap)
        VALUES
          ('wheel', 'Spin Wheel', 10, 1000, 4500, 2, 100, 3, 10, 5, 100, 100000),
          ('dice', 'Dice Roll', 10, 1000, 4500, 2, 100, 3, 10, 5, 100, 100000),
          ('slots', 'Slots', 10, 1000, 4500, 2, 100, 3, 10, 5, 100, 100000),
          ('scratch', 'Scatter Scratch', 10, 1000, 4500, 2, 100, 3, 10, 5, 100, 100000),
          ('cards', 'High Card', 10, 1000, 4500, 2, 100, 3, 10, 5, 100, 100000)
        ON CONFLICT (game_id) DO NOTHING
      `)
      await query(`
        UPDATE cobra_game_config
        SET normal_chance_bp = 4500,
            mini_jackpot_multiplier = 3,
            jackpot_multiplier = 5,
            updated_at = NOW()
        WHERE game_id IN ('wheel', 'dice', 'slots', 'scratch', 'cards')
          AND normal_chance_bp = 2000 AND normal_multiplier = 2
          AND mini_jackpot_chance_bp = 100 AND mini_jackpot_multiplier = 10
          AND jackpot_chance_bp = 10 AND jackpot_multiplier = 100
      `)
      await query(`
        UPDATE cobra_game_config
        SET normal_multiplier = LEAST(normal_multiplier, 2),
            mini_jackpot_multiplier = LEAST(mini_jackpot_multiplier, 3),
            jackpot_multiplier = LEAST(jackpot_multiplier, 5),
            updated_at = NOW()
        WHERE normal_multiplier > 2
           OR mini_jackpot_multiplier > 3
           OR jackpot_multiplier > 5
      `)
      await query(`
        UPDATE cobra_game_config
        SET normal_chance_bp = FLOOR(normal_chance_bp * 9500.0 /
              (normal_chance_bp * normal_multiplier
               + mini_jackpot_chance_bp * mini_jackpot_multiplier
               + jackpot_chance_bp * jackpot_multiplier))::INTEGER,
            mini_jackpot_chance_bp = FLOOR(mini_jackpot_chance_bp * 9500.0 /
              (normal_chance_bp * normal_multiplier
               + mini_jackpot_chance_bp * mini_jackpot_multiplier
               + jackpot_chance_bp * jackpot_multiplier))::INTEGER,
            jackpot_chance_bp = FLOOR(jackpot_chance_bp * 9500.0 /
              (normal_chance_bp * normal_multiplier
               + mini_jackpot_chance_bp * mini_jackpot_multiplier
               + jackpot_chance_bp * jackpot_multiplier))::INTEGER,
            updated_at = NOW()
        WHERE normal_chance_bp * normal_multiplier
            + mini_jackpot_chance_bp * mini_jackpot_multiplier
            + jackpot_chance_bp * jackpot_multiplier > 9500
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_game_plays (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          game_id TEXT NOT NULL REFERENCES cobra_game_config(game_id),
          request_id TEXT NOT NULL,
          wager INTEGER NOT NULL CHECK (wager > 0),
          roll INTEGER NOT NULL CHECK (roll BETWEEN 0 AND 9999),
          outcome TEXT NOT NULL CHECK (outcome IN ('loss', 'normal', 'mini_jackpot', 'jackpot')),
          payout BIGINT NOT NULL DEFAULT 0 CHECK (payout >= 0),
          suppressed_reason TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (identity_key, request_id)
        )
      `)
      await query('CREATE INDEX IF NOT EXISTS cobra_game_plays_daily_idx ON cobra_game_plays (game_id, created_at)')
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_task_completions (
          identity_key TEXT NOT NULL,
          task_id TEXT NOT NULL REFERENCES cobra_tasks(id) ON DELETE CASCADE,
          completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (identity_key, task_id)
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_task_submissions (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          task_id TEXT NOT NULL REFERENCES cobra_tasks(id) ON DELETE CASCADE,
          proof TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
          reviewed_at TIMESTAMPTZ,
          review_note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (identity_key, task_id)
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_daily_login_streaks (
          identity_key TEXT PRIMARY KEY,
          current_streak INTEGER NOT NULL DEFAULT 0,
          longest_streak INTEGER NOT NULL DEFAULT 0,
          last_claim_date DATE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await query(`
        CREATE TABLE IF NOT EXISTS cobra_admin_point_awards (
          id BIGSERIAL PRIMARY KEY,
          reason_key TEXT NOT NULL UNIQUE REFERENCES cobra_point_ledger(reason_key),
          recipient_identity_key TEXT NOT NULL,
          recipient_username TEXT NOT NULL,
          amount BIGINT NOT NULL CHECK (amount > 0),
          note TEXT NOT NULL,
          admin_identity_key TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      await reconcileExistingReferrals()
    })().catch((error) => {
      rewardsTableSetup = undefined
      throw error
    })
  }

  async function reconcileExistingReferrals() {
    const referrals = await query(`
      SELECT identity_key AS invited_identity, referred_by_identity_key AS inviter_identity
      FROM user_profiles
      WHERE referred_by_identity_key IS NOT NULL
        AND referred_by_identity_key <> identity_key
    `)
    for (const referral of referrals.rows) {
      const inviteReasonKey = `invite:${referral.inviter_identity}:${referral.invited_identity}`
      const legacyAdjustmentKey = `invite-500-adjustment:${referral.inviter_identity}:${referral.invited_identity}`
      const upgradeAdjustmentKey = `invite-1000-adjustment:${referral.inviter_identity}:${referral.invited_identity}`
      const existingRewards = await query(
        `SELECT COALESCE(SUM(amount), 0)::BIGINT AS awarded
         FROM cobra_point_ledger
         WHERE reason_key IN ($1, $2, $3)`,
        [inviteReasonKey, legacyAdjustmentKey, upgradeAdjustmentKey],
      )
      const awardedAmount = Number(existingRewards.rows[0]?.awarded || 0)
      if (awardedAmount >= 1000) continue
      const amount = 1000 - awardedAmount
      const reasonKey = awardedAmount === 0 ? inviteReasonKey : upgradeAdjustmentKey
      await query(
        `WITH adjustment AS (
           INSERT INTO cobra_point_ledger (identity_key, amount, reason, reason_key)
           SELECT $1, $3, $4, $2
           WHERE NOT EXISTS (
             SELECT 1 FROM cobra_point_ledger
             WHERE reason_key = $2
           )
           AND (SELECT remaining_supply FROM cobra_point_pool WHERE id = 1) >= $3
           ON CONFLICT (reason_key) DO NOTHING
           RETURNING amount
         )
         UPDATE cobra_point_pool
         SET remaining_supply = remaining_supply - COALESCE((SELECT amount FROM adjustment), 0),
             updated_at = NOW()
         WHERE id = 1 AND EXISTS (SELECT 1 FROM adjustment)`,
         [
           referral.inviter_identity,
           reasonKey,
           amount,
           awardedAmount > 0 ? 'Referral reward adjustment to 1,000 points' : 'Successful invite reconciliation',
         ],
      )
    }
  }
  await rewardsTableSetup
}

export async function awardCobraPoints(identityKey, amount, reason, reasonKey, client = pool) {
  await ensureRewardsTables()
  if (!identityKey || !Number.isInteger(amount) || amount <= 0) return null
  const result = await client.query(
    `WITH pool AS (
       SELECT remaining_supply FROM cobra_point_pool WHERE id = 1 FOR UPDATE
     ),
     eligible AS (
       SELECT 1 FROM pool WHERE remaining_supply >= $2
       AND NOT EXISTS (SELECT 1 FROM cobra_point_ledger WHERE reason_key = $4)
     ),
     inserted AS (
       INSERT INTO cobra_point_ledger (identity_key, amount, reason, reason_key)
       SELECT $1, $2, $3, $4 FROM eligible
       ON CONFLICT (reason_key) DO NOTHING
       RETURNING amount
     ),
     updated_pool AS (
       UPDATE cobra_point_pool
       SET remaining_supply = remaining_supply - COALESCE((SELECT amount FROM inserted), 0),
           updated_at = NOW()
       WHERE id = 1 AND EXISTS (SELECT 1 FROM inserted)
       RETURNING remaining_supply
     )
     SELECT COALESCE((SELECT amount FROM inserted), 0)::BIGINT AS awarded,
            (SELECT remaining_supply FROM updated_pool)::BIGINT AS remaining_supply`,
    [identityKey, amount, reason, reasonKey],
  )
  return result.rows[0]?.awarded ? result.rows[0] : null
}

export async function getCobraPoints(identityKey) {
  await ensureRewardsTables()
  const result = await query(
    `SELECT COALESCE(SUM(amount), 0)::BIGINT AS total_points
     FROM (
       SELECT amount FROM cobra_point_ledger WHERE identity_key = $1
       UNION ALL
       SELECT amount FROM cobra_game_transactions WHERE identity_key = $1
     ) AS point_entries`,
    [identityKey],
  )
  return Number(result.rows[0]?.total_points || 0)
}

export async function claimDailyLogin(identityKey) {
  await ensureRewardsTables()
  if (!identityKey) return null

  const result = await query(`
    WITH today AS (
      SELECT CURRENT_DATE AS claim_date
    ),
    existing AS (
      SELECT streaks.*
      FROM cobra_daily_login_streaks streaks, today
      WHERE streaks.identity_key = $1
        AND streaks.last_claim_date = today.claim_date
    ),
    previous AS (
      SELECT streaks.*
      FROM cobra_daily_login_streaks streaks, today
      WHERE streaks.identity_key = $1
        AND streaks.last_claim_date = today.claim_date - 1
    ),
    calculated AS (
      SELECT CASE
        WHEN EXISTS (SELECT 1 FROM existing) THEN 0
        ELSE LEAST(COALESCE((SELECT current_streak FROM previous), 0) + 1, 100)
      END AS streak
    ),
    updated AS (
      UPDATE cobra_daily_login_streaks
      SET current_streak = CASE WHEN EXISTS (SELECT 1 FROM existing)
                                THEN cobra_daily_login_streaks.current_streak
                                ELSE (SELECT streak FROM calculated) END,
          longest_streak = CASE WHEN EXISTS (SELECT 1 FROM existing)
                                THEN cobra_daily_login_streaks.longest_streak
                                ELSE GREATEST(cobra_daily_login_streaks.longest_streak, (SELECT streak FROM calculated)) END,
          last_claim_date = (SELECT claim_date FROM today),
          updated_at = NOW()
      WHERE identity_key = $1 AND NOT EXISTS (SELECT 1 FROM existing)
      RETURNING current_streak
    ),
    inserted AS (
      INSERT INTO cobra_daily_login_streaks (identity_key, current_streak, longest_streak, last_claim_date)
      SELECT $1, streak, streak, claim_date
      FROM calculated CROSS JOIN today
      WHERE (SELECT streak FROM calculated) > 0
        AND NOT EXISTS (SELECT 1 FROM cobra_daily_login_streaks WHERE identity_key = $1)
      RETURNING current_streak
    ),
    streak AS (
      SELECT current_streak FROM updated
      UNION ALL
      SELECT current_streak FROM inserted
      UNION ALL
      SELECT current_streak FROM existing
    )
    SELECT current_streak, EXISTS (SELECT 1 FROM existing) AS already_claimed
    FROM streak LIMIT 1`,
    [String(identityKey)],
  )

  if (!result.rows[0] || result.rows[0].already_claimed) return { awarded: 0, alreadyClaimed: true, streak: Number(result.rows[0]?.current_streak || 0) }
  const streak = Number(result.rows[0].current_streak)
  const points = Math.min(100, 50 + Math.floor(((streak - 1) * 50) / 99))
  const awarded = await awardCobraPoints(String(identityKey), points, 'Daily login reward', `daily-login:${String(identityKey)}:${new Date().toISOString().slice(0, 10)}`)
  return {
    awarded: awarded ? points : 0,
    alreadyClaimed: false,
    streak,
    points,
  }
}
