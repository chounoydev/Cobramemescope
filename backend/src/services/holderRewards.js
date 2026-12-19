import bs58 from 'bs58'
import { pool, query } from '../db.js'

export const holderRewardChains = [
  { id: 'solana', name: 'Solana' },
  { id: 'ethereum', name: 'Ethereum' },
  { id: 'base', name: 'Base' },
  { id: 'bsc', name: 'BNB Chain' },
  { id: 'polygon', name: 'Polygon' },
  { id: 'arbitrum', name: 'Arbitrum' },
  { id: 'avalanche', name: 'Avalanche' },
  { id: 'optimism', name: 'Optimism' },
]

const holderRewardsSettingKey = 'holder_rewards_config'
const minimumHolderRewardTokens = 3_000_000
export const holderRewardReferenceMarketCapUsd = 10_000
export const holderRewardReferenceTokens = 500_000
export const holderRewardHolderAllocationPercent = 15
export const holderRewardBonusMinimumTokens = 5_000_000
export const holderRewardBonusPercent = 10
const defaultHolderRewardsConfig = {
  enabled: false,
  chainId: 'solana',
  tokenAddress: '',
  fundingWalletAddress: '',
  minimumTokens: minimumHolderRewardTokens,
  maximumTokens: null,
  weeklyCreatorRewardsUsd: 100,
}

function isValidTokenAddress(chainId, address) {
  if (chainId !== 'solana') return /^0x[a-f\d]{40}$/i.test(address)
  try {
    const decoded = bs58.decode(address)
    return decoded.length === 32 && bs58.encode(decoded) === address
  } catch {
    return false
  }
}

export function isValidHolderWalletAddress(chainId, address) {
  return isValidTokenAddress(chainId, address)
}

export function normalizeHolderRewardsConfig(input) {
  const enabled = input?.enabled
  const chainId = String(input?.chainId || '').trim().toLowerCase()
  const tokenAddress = String(input?.tokenAddress || '').trim()
  const fundingWalletAddress = String(input?.fundingWalletAddress || '').trim()
  const weeklyCreatorRewardsUsd = Number(input?.weeklyCreatorRewardsUsd ?? 100)
  if (typeof enabled !== 'boolean'
    || !holderRewardChains.some((chain) => chain.id === chainId)
    || tokenAddress.length > 128
    || (tokenAddress && !isValidTokenAddress(chainId, tokenAddress))
    || fundingWalletAddress.length > 128
    || (fundingWalletAddress && (chainId !== 'solana' || !isValidTokenAddress('solana', fundingWalletAddress)))
    || (enabled && !tokenAddress)
    || !Number.isFinite(weeklyCreatorRewardsUsd)
    || weeklyCreatorRewardsUsd < 0
    || weeklyCreatorRewardsUsd > 1_000_000_000_000) {
    throw new Error('Enter a supported chain, valid token address, and non-negative weekly creator rewards budget.')
  }
  return {
    enabled,
    chainId,
    tokenAddress,
    fundingWalletAddress,
    minimumTokens: minimumHolderRewardTokens,
    maximumTokens: null,
    weeklyCreatorRewardsUsd: Math.round(weeklyCreatorRewardsUsd * 100) / 100,
  }
}

export async function getHolderRewardsConfig() {
  const result = await query(
    'SELECT setting_value FROM site_settings WHERE setting_key = $1',
    [holderRewardsSettingKey],
  )
  if (!result.rows[0]) return { ...defaultHolderRewardsConfig }
  let saved
  try {
    saved = JSON.parse(result.rows[0].setting_value)
  } catch (error) {
    throw new Error(`Saved holder reward settings are invalid: ${error.message}`)
  }
  return normalizeHolderRewardsConfig(saved)
}

export function getHolderRewardMarketCapMultiplier(marketCapUsd) {
  const currentMarketCap = Number(marketCapUsd)
  if (!Number.isFinite(currentMarketCap) || currentMarketCap <= 0) return null
  const multiplier = currentMarketCap / holderRewardReferenceMarketCapUsd
  return Number.isFinite(multiplier) ? multiplier : null
}

export function getHolderRewardTokenPoolEstimate(marketCapMultiplier) {
  if (marketCapMultiplier === null) return null
  if (!Number.isFinite(marketCapMultiplier) || marketCapMultiplier < 0) {
    throw new Error('The market-cap reward multiplier must be a non-negative number.')
  }
  const estimate = holderRewardReferenceTokens * marketCapMultiplier
  if (!Number.isFinite(estimate)) {
    throw new Error('The market-cap reward estimate is outside the supported range.')
  }
  return estimate
}

export function getHolderRewardAllocationEstimate(marketCapMultiplier) {
  const totalPool = getHolderRewardTokenPoolEstimate(marketCapMultiplier)
  return totalPool === null ? null : totalPool * holderRewardHolderAllocationPercent / 100
}

export async function saveHolderRewardsConfig(input) {
  const config = normalizeHolderRewardsConfig(input)
  await query(
    `INSERT INTO site_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (setting_key)
     DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
    [holderRewardsSettingKey, JSON.stringify(config)],
  )
  return config
}

let holderRewardClaimsTableSetup
let holderRewardSnapshotsTableSetup
const holderRewardPeriodSnapshotCache = new Map()

export async function ensureHolderRewardClaimsTable() {
  if (!holderRewardClaimsTableSetup) {
    holderRewardClaimsTableSetup = query(`
      CREATE TABLE IF NOT EXISTS holder_reward_claims (
        id BIGSERIAL PRIMARY KEY,
        identity_key TEXT NOT NULL,
        wallet_key TEXT NOT NULL,
        wallet_address TEXT NOT NULL,
        chain_id TEXT NOT NULL,
        reward_period_start DATE NOT NULL,
        token_address TEXT NOT NULL,
        funding_wallet_address TEXT NOT NULL DEFAULT '',
        token_balance TEXT NOT NULL,
        weekly_creator_rewards_usd NUMERIC(24, 2) NOT NULL,
        estimated_reward_usd NUMERIC(24, 8) NOT NULL,
        estimated_reward_tokens TEXT NOT NULL,
        holder_share_percent NUMERIC(24, 12) NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'processing', 'successful', 'rejected')),
        transaction_signature TEXT,
        verified_at TIMESTAMPTZ,
        reviewed_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (wallet_key, reward_period_start)
      )
    `).then(() => query(`
      CREATE INDEX IF NOT EXISTS holder_reward_claims_status_created_idx
      ON holder_reward_claims (status, created_at DESC)
    `)).then(() => query(`
      ALTER TABLE holder_reward_claims
      ADD COLUMN IF NOT EXISTS funding_wallet_address TEXT NOT NULL DEFAULT ''
    `)).then(() => query(`
      ALTER TABLE holder_reward_claims
      ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ
    `)).then(() => query(`
      CREATE UNIQUE INDEX IF NOT EXISTS holder_reward_claims_transaction_signature_unique_idx
      ON holder_reward_claims (transaction_signature)
      WHERE transaction_signature IS NOT NULL AND verified_at IS NOT NULL
    `)).catch((error) => {
      holderRewardClaimsTableSetup = null
      throw error
    })
  }
  await holderRewardClaimsTableSetup
}

export function getCurrentHolderRewardPeriodStart(now = new Date()) {
  const start = new Date(now)
  const daysSinceMonday = (start.getUTCDay() + 6) % 7
  start.setUTCHours(0, 0, 0, 0)
  start.setUTCDate(start.getUTCDate() - daysSinceMonday)
  return start.toISOString().slice(0, 10)
}

async function ensureHolderRewardPeriodSnapshotsTable() {
  if (!holderRewardSnapshotsTableSetup) {
    holderRewardSnapshotsTableSetup = query(`
      CREATE TABLE IF NOT EXISTS holder_reward_period_snapshots (
        reward_period_start DATE NOT NULL,
        token_address TEXT NOT NULL,
        token_decimals INTEGER NOT NULL,
        total_eligible_balance TEXT NOT NULL,
        total_weighted_eligible_balance TEXT NOT NULL,
        eligible_holder_count INTEGER NOT NULL,
        bonus_eligible_holder_count INTEGER NOT NULL,
        eligible_holders JSONB NOT NULL,
        snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (reward_period_start, token_address)
      )
    `).catch((error) => {
      holderRewardSnapshotsTableSetup = null
      throw error
    })
  }
  await holderRewardSnapshotsTableSetup
}

function mapHolderRewardPeriodSnapshot(row) {
  return {
    totalEligibleBalance: String(row.total_eligible_balance),
    totalWeightedEligibleBalance: String(row.total_weighted_eligible_balance),
    eligibleHolderCount: Number(row.eligible_holder_count),
    bonusEligibleHolderCount: Number(row.bonus_eligible_holder_count),
    eligibleHolders: typeof row.eligible_holders === 'string'
      ? JSON.parse(row.eligible_holders)
      : row.eligible_holders,
    decimals: Number(row.token_decimals),
    updatedAt: new Date(row.snapshot_at).toISOString(),
    periodStart: row.reward_period_start instanceof Date
      ? row.reward_period_start.toISOString().slice(0, 10)
      : String(row.reward_period_start).slice(0, 10),
  }
}

export async function getHolderRewardPeriodSnapshot(tokenAddress, loadSnapshot) {
  await ensureHolderRewardPeriodSnapshotsTable()
  const periodStart = getCurrentHolderRewardPeriodStart()
  const cacheKey = `${periodStart}:${tokenAddress}`
  if (holderRewardPeriodSnapshotCache.has(cacheKey)) return holderRewardPeriodSnapshotCache.get(cacheKey)
  const existing = await query(
    'SELECT * FROM holder_reward_period_snapshots WHERE reward_period_start = $1 AND token_address = $2',
    [periodStart, tokenAddress],
  )
  if (existing.rows[0]) {
    const snapshot = mapHolderRewardPeriodSnapshot(existing.rows[0])
    holderRewardPeriodSnapshotCache.set(cacheKey, snapshot)
    return snapshot
  }

  const liveSnapshot = await loadSnapshot()
  const inserted = await query(
    `INSERT INTO holder_reward_period_snapshots (
       reward_period_start, token_address, token_decimals, total_eligible_balance,
       total_weighted_eligible_balance, eligible_holder_count, bonus_eligible_holder_count,
       eligible_holders
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::JSONB)
     ON CONFLICT (reward_period_start, token_address) DO NOTHING
     RETURNING *`,
    [
      periodStart,
      tokenAddress,
      liveSnapshot.decimals,
      liveSnapshot.totalEligibleBalance,
      liveSnapshot.totalWeightedEligibleBalance,
      liveSnapshot.eligibleHolderCount,
      liveSnapshot.bonusEligibleHolderCount,
      JSON.stringify(liveSnapshot.eligibleHolders),
    ],
  )
  const snapshotResult = inserted.rows[0]
    ? inserted
    : await query(
      'SELECT * FROM holder_reward_period_snapshots WHERE reward_period_start = $1 AND token_address = $2',
      [periodStart, tokenAddress],
    )
  if (!snapshotResult.rows[0]) throw new Error('The weekly holder balance snapshot could not be saved.')
  const snapshot = mapHolderRewardPeriodSnapshot(snapshotResult.rows[0])
  holderRewardPeriodSnapshotCache.set(cacheKey, snapshot)
  return snapshot
}

export async function getHolderRewardClaimTotals(periodStart = getCurrentHolderRewardPeriodStart()) {
  await ensureHolderRewardClaimsTable()
  const result = await query(
    `SELECT
       COALESCE(SUM(estimated_reward_tokens::NUMERIC) FILTER (WHERE status IN ('pending', 'processing')), 0)::TEXT AS reserved_tokens,
       COALESCE(SUM(estimated_reward_tokens::NUMERIC) FILTER (WHERE status IN ('pending', 'processing', 'successful')), 0)::TEXT AS committed_tokens,
       COALESCE(SUM(estimated_reward_tokens::NUMERIC) FILTER (WHERE status = 'successful'), 0)::TEXT AS distributed_tokens
     FROM holder_reward_claims
     WHERE reward_period_start = $1`,
    [periodStart],
  )
  const row = result.rows[0]
  return {
    reservedTokens: Number(row.reserved_tokens),
    committedTokens: Number(row.committed_tokens),
    distributedTokens: Number(row.distributed_tokens),
  }
}

function mapHolderRewardClaim(row) {
  return {
    id: String(row.id),
    walletAddress: String(row.wallet_address),
    chainId: String(row.chain_id),
    periodStart: row.reward_period_start instanceof Date
      ? row.reward_period_start.toISOString().slice(0, 10)
      : String(row.reward_period_start).slice(0, 10),
    tokenAddress: String(row.token_address),
    fundingWalletAddress: String(row.funding_wallet_address || ''),
    tokenBalance: String(row.token_balance),
    weeklyCreatorRewardsUsd: Number(row.weekly_creator_rewards_usd),
    estimatedRewardUsd: Number(row.estimated_reward_usd),
    estimatedRewardTokens: String(row.estimated_reward_tokens),
    holderSharePercent: Number(row.holder_share_percent),
    status: String(row.status),
    transactionSignature: row.transaction_signature ? String(row.transaction_signature) : null,
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

export async function getHolderRewardClaim(walletAddress, chainId, periodStart = getCurrentHolderRewardPeriodStart()) {
  await ensureHolderRewardClaimsTable()
  const walletKey = chainId === 'solana' ? walletAddress : walletAddress.toLowerCase()
  const result = await query(
    'SELECT * FROM holder_reward_claims WHERE wallet_key = $1 AND reward_period_start = $2',
    [walletKey, periodStart],
  )
  return result.rows[0] ? mapHolderRewardClaim(result.rows[0]) : null
}

export async function createHolderRewardClaim(input) {
  await ensureHolderRewardClaimsTable()
  const walletAddress = String(input.walletAddress || '').trim()
  const chainId = String(input.chainId || '')
  const walletKey = chainId === 'solana' ? walletAddress : walletAddress.toLowerCase()
  const periodStart = getCurrentHolderRewardPeriodStart()
  const tokenDecimals = input.tokenDecimals
  const estimateUnits = parseTokenUnits(String(input.estimatedRewardTokens), tokenDecimals)
  const fundedUnits = parseTokenUnits(String(input.fundedTokens), tokenDecimals)
  const allocationUnits = parseTokenUnits(String(input.holderAllocationTokens), tokenDecimals)
  const client = await pool.connect()
  let createdClaim
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['holder_reward_claim_reservations'])
    const totals = await client.query(
      `SELECT
         COALESCE(SUM(estimated_reward_tokens::NUMERIC) FILTER (WHERE status IN ('pending', 'processing')), 0)::TEXT AS reserved_tokens,
         COALESCE(SUM(estimated_reward_tokens::NUMERIC), 0)::TEXT AS committed_tokens
       FROM holder_reward_claims
       WHERE reward_period_start = $1 AND status IN ('pending', 'processing', 'successful')`,
      [periodStart],
    )
    const reservedUnits = parseTokenUnits(String(totals.rows[0].reserved_tokens), tokenDecimals)
    const committedUnits = parseTokenUnits(String(totals.rows[0].committed_tokens), tokenDecimals)
    if (estimateUnits <= 0n
      || reservedUnits + estimateUnits > fundedUnits
      || committedUnits + estimateUnits > allocationUnits) {
      const error = new Error('Verified funding or this week’s holder allocation cannot cover this estimated reward.')
      error.code = 'HOLDER_REWARD_CAP'
      throw error
    }
    const result = await client.query(
    `INSERT INTO holder_reward_claims (
       identity_key, wallet_key, wallet_address, chain_id, reward_period_start,
       token_address, funding_wallet_address, token_balance, weekly_creator_rewards_usd,
       estimated_reward_usd, estimated_reward_tokens, holder_share_percent
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (wallet_key, reward_period_start) DO NOTHING
     RETURNING *`,
      [
        String(input.identityKey),
        walletKey,
        walletAddress,
        chainId,
        periodStart,
        String(input.tokenAddress),
        String(input.fundingWalletAddress),
        String(input.tokenBalance),
        input.weeklyCreatorRewardsUsd,
        input.estimatedRewardUsd,
        String(input.estimatedRewardTokens),
        input.holderSharePercent,
      ],
    )
    if (result.rows[0]) {
      createdClaim = { claim: mapHolderRewardClaim(result.rows[0]), created: true }
    } else {
      const existing = await client.query(
        'SELECT * FROM holder_reward_claims WHERE wallet_key = $1 AND reward_period_start = $2',
        [walletKey, periodStart],
      )
      if (!existing.rows[0]) throw new Error('The weekly holder claim could not be saved.')
      createdClaim = { claim: mapHolderRewardClaim(existing.rows[0]), created: false }
    }
    await client.query('COMMIT')
    return createdClaim
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function listHolderRewardClaims(limit = 100) {
  await ensureHolderRewardClaimsTable()
  const result = await query(
    'SELECT * FROM holder_reward_claims ORDER BY created_at DESC, id DESC LIMIT $1',
    [limit],
  )
  return result.rows.map(mapHolderRewardClaim)
}

export async function listHolderRewardDistributions(limit = 20) {
  await ensureHolderRewardClaimsTable()
  const result = await query(
    `SELECT * FROM holder_reward_claims
     WHERE status = 'successful' AND transaction_signature IS NOT NULL AND verified_at IS NOT NULL
     ORDER BY updated_at DESC, id DESC
     LIMIT $1`,
    [limit],
  )
  return result.rows.map(mapHolderRewardClaim)
}

function isValidClaimTransactionSignature(chainId, signature) {
  if (chainId !== 'solana') return /^0x[a-f\d]{64}$/i.test(signature)
  try {
    return bs58.decode(signature).length === 64
  } catch {
    return false
  }
}

async function getSolanaTransactionResult(method, params) {
  const response = await fetch(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`Solana RPC returned HTTP ${response.status}.`)
  const payload = await response.json()
  if (payload?.error) throw new Error(`Solana RPC could not verify the reward transfer with ${method}.`)
  return payload.result
}

export function verifyHolderRewardTransactionData(transaction, claim, decimals) {
  if (!transaction || !Number.isSafeInteger(transaction.slot)) {
    throw new Error('The transfer is not finalized on Solana yet.')
  }
  if (transaction.meta?.err) {
    throw new Error('The Solana transaction failed and cannot complete this claim.')
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('Solana returned invalid decimals for the configured reward token.')
  }
  const expectedAmount = parseTokenUnits(String(claim.estimated_reward_tokens), decimals)
  const accountKeys = transaction.transaction?.message?.accountKeys
  if (!Array.isArray(accountKeys)) {
    throw new Error('Solana returned an invalid transaction message for this transfer.')
  }
  const accountAddresses = accountKeys.map((key) => String(key.pubkey || key))
  const tokenAccounts = new Map()
  for (const balance of [
    ...(transaction.meta?.preTokenBalances || []),
    ...(transaction.meta?.postTokenBalances || []),
  ]) {
    const address = accountAddresses[balance.accountIndex]
    if (!address) continue
    const current = tokenAccounts.get(address) || {}
    tokenAccounts.set(address, {
      mint: balance.mint || current.mint,
      owner: balance.owner || current.owner,
    })
  }
  const instructions = [
    ...(transaction.transaction.message.instructions || []),
    ...(transaction.meta?.innerInstructions || []).flatMap((entry) => entry.instructions || []),
  ]
  let transferredAmount = 0n
  for (const instruction of instructions) {
    if (!['spl-token', 'spl-token-2022'].includes(instruction.program)
      || !['transfer', 'transferChecked'].includes(instruction.parsed?.type)) continue
    const info = instruction.parsed.info
    const source = tokenAccounts.get(String(info.source))
    const destination = tokenAccounts.get(String(info.destination))
    const mint = info.mint || source?.mint
    const amount = info.tokenAmount?.amount || info.amount
    if (source?.owner !== claim.funding_wallet_address
      || destination?.owner !== claim.wallet_address
      || mint !== claim.token_address
      || source.mint !== claim.token_address
      || destination.mint !== claim.token_address
      || typeof amount !== 'string'
      || !/^\d+$/.test(amount)) continue
    transferredAmount += BigInt(amount)
  }
  if (transferredAmount !== expectedAmount) {
    throw new Error('The finalized transaction does not transfer the exact estimated SRC amount from the configured funding wallet to this claimant.')
  }
  return true
}

async function verifyHolderRewardTransfer(claim, signature) {
  if (claim.chain_id !== 'solana' || !claim.funding_wallet_address) {
    throw new Error('A configured Solana funding wallet is required to verify this payout.')
  }
  const [transaction, supply] = await Promise.all([
    getSolanaTransactionResult('getTransaction', [
      signature,
      { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
    ]),
    getSolanaTransactionResult('getTokenSupply', [claim.token_address]),
  ])
  return verifyHolderRewardTransactionData(transaction, claim, supply?.value?.decimals)
}

export async function updateHolderRewardClaimStatus(id, status, transactionSignature, reviewedBy) {
  await ensureHolderRewardClaimsTable()
  const existingResult = await query('SELECT * FROM holder_reward_claims WHERE id = $1', [id])
  if (!existingResult.rows[0]) return null
  const existing = existingResult.rows[0]
  const allowedPreviousStatuses = {
    processing: ['pending'],
    successful: ['processing'],
    rejected: ['pending', 'processing'],
  }
  if (!allowedPreviousStatuses[status]?.includes(existing.status)) {
    throw new Error(`A claim in ${existing.status} status cannot be moved to ${status}.`)
  }
  if (status === 'successful' && !isValidClaimTransactionSignature(existing.chain_id, transactionSignature)) {
    throw new Error('Enter the transaction signature for the completed reward transfer.')
  }
  if (status === 'successful') {
    try {
      await verifyHolderRewardTransfer(existing, transactionSignature)
    } catch (error) {
      error.code = 'HOLDER_REWARD_TRANSFER_UNVERIFIED'
      throw error
    }
  }
  const result = await query(
    `UPDATE holder_reward_claims
     SET status = $2,
         transaction_signature = COALESCE($3, transaction_signature),
         verified_at = CASE WHEN $2 = 'successful' THEN NOW() ELSE verified_at END,
         reviewed_by = $4,
         updated_at = NOW()
     WHERE id = $1 AND status = ANY($5::TEXT[])
     RETURNING *`,
    [id, status, transactionSignature || null, String(reviewedBy), allowedPreviousStatuses[status]],
  )
  if (!result.rows[0]) throw new Error('This claim changed while you were reviewing it. Refresh the queue.')
  return mapHolderRewardClaim(result.rows[0])
}

export function isHolderEligible(amount, minimumTokens, maximumTokens) {
  if (typeof amount !== 'string' || !/^\d+(?:\.\d+)?$/.test(amount)) return false
  const [wholePart, fractionalPart = ''] = amount.split('.')
  const whole = BigInt(wholePart)
  const minimum = BigInt(minimumTokens)
  if (whole < minimum) return false
  if (maximumTokens === null || maximumTokens === undefined) return true
  const maximum = BigInt(maximumTokens)
  return whole < maximum || (whole === maximum && /^0*$/.test(fractionalPart))
}

function parseTokenUnits(amount, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36
    || typeof amount !== 'string' || !/^\d+(?:\.\d+)?$/.test(amount)) {
    throw new Error('The holder snapshot contains an invalid token amount.')
  }
  const [whole, fraction = ''] = amount.split('.')
  if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) {
    throw new Error('The holder snapshot has more precision than the token mint supports.')
  }
  const scale = 10n ** BigInt(decimals)
  return BigInt(whole) * scale + BigInt((fraction.slice(0, decimals)).padEnd(decimals, '0') || '0')
}

function formatTokenUnits(units, decimals) {
  const padded = units.toString().padStart(decimals + 1, '0')
  if (decimals === 0) return padded
  const whole = padded.slice(0, -decimals)
  const fraction = padded.slice(-decimals).replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole
}

function floorTokenUnits(amount, decimals) {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('The holder reward amount exceeds supported token precision.')
  }
  const [mantissa, exponentText = '0'] = amount.toString().toLowerCase().split('e')
  const exponent = Number(exponentText)
  const [whole, fraction = ''] = mantissa.split('.')
  const digits = BigInt(`${whole}${fraction}`)
  const decimalShift = exponent + decimals - fraction.length
  return decimalShift >= 0
    ? digits * (10n ** BigInt(decimalShift))
    : digits / (10n ** BigInt(-decimalShift))
}

export function calculateHolderRewardEstimate(
  amount,
  totalEligibleAmount,
  totalWeightedEligibleAmount,
  minimumTokens,
  tokenPriceUsd,
  marketCapMultiplier = 1,
  tokenDecimals = 6,
) {
  if (!Number.isFinite(marketCapMultiplier) || marketCapMultiplier < 0) {
    throw new Error('The market-cap reward multiplier must be a non-negative number.')
  }
  if (!Number.isFinite(tokenPriceUsd) || tokenPriceUsd <= 0) {
    throw new Error('A valid live token price is required to calculate the reward estimate.')
  }
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 36) {
    throw new Error('The token mint returned unsupported decimal precision.')
  }
  const eligible = isHolderEligible(amount, minimumTokens, null)
  const weeklyRewardsPoolTokens = getHolderRewardTokenPoolEstimate(marketCapMultiplier)
  const weeklyHolderAllocationTokens = getHolderRewardAllocationEstimate(marketCapMultiplier)
  const weeklyRewardsPoolUsd = weeklyRewardsPoolTokens * tokenPriceUsd
  const weeklyHolderAllocationUsd = weeklyHolderAllocationTokens * tokenPriceUsd
  if (!Number.isFinite(weeklyRewardsPoolUsd) || !Number.isFinite(weeklyHolderAllocationUsd)) {
    throw new Error('The market-cap reward estimate is outside the supported range.')
  }
  if (!eligible) {
    return {
      holderSharePercent: 0,
      estimatedRewardUsd: 0,
      estimatedRewardTokens: 0,
      baseEstimatedRewardTokens: 0,
      bonusPercent: 0,
      bonusRewardTokens: 0,
      bonusMultiplier: 1,
      weeklyRewardsPoolTokens,
      weeklyHolderAllocationTokens,
      weeklyRewardsPoolUsd,
      weeklyHolderAllocationUsd,
    }
  }
  const walletUnits = parseTokenUnits(amount, tokenDecimals)
  const totalEligibleUnits = parseTokenUnits(totalEligibleAmount, tokenDecimals)
  const totalWeightedEligibleUnits = parseTokenUnits(totalWeightedEligibleAmount, tokenDecimals + 1)
  if (totalEligibleUnits <= 0n || totalWeightedEligibleUnits <= 0n) {
    throw new Error('No current eligible holder balances are available for the weekly estimate.')
  }
  if (walletUnits > totalEligibleUnits) {
    throw new Error('The eligible holder snapshot is older than this wallet balance. Refresh the estimate shortly.')
  }
  const bonusPercent = isHolderEligible(amount, holderRewardBonusMinimumTokens, null)
    ? holderRewardBonusPercent
    : 0
  const bonusMultiplier = 1 + bonusPercent / 100
  const walletWeightUnits = walletUnits * BigInt(bonusPercent + 100) / 10n
  const allocationUnits = floorTokenUnits(weeklyHolderAllocationTokens, tokenDecimals)
  const baseRewardUnits = allocationUnits * walletUnits * 10n / totalWeightedEligibleUnits
  const bonusRewardUnits = bonusPercent > 0
    ? allocationUnits * walletUnits / totalWeightedEligibleUnits
    : 0n
  const estimatedRewardUnits = baseRewardUnits + bonusRewardUnits
  const estimatedRewardTokenAmount = formatTokenUnits(estimatedRewardUnits, tokenDecimals)
  const estimatedRewardTokens = Number(estimatedRewardTokenAmount)
  const baseEstimatedRewardTokens = Number(formatTokenUnits(baseRewardUnits, tokenDecimals))
  const bonusRewardTokens = Number(formatTokenUnits(bonusRewardUnits, tokenDecimals))
  const holderSharePercent = Number(walletWeightUnits) / Number(totalWeightedEligibleUnits) * 100
  return {
    holderSharePercent,
    estimatedRewardUsd: estimatedRewardTokens * tokenPriceUsd,
    estimatedRewardTokens,
    estimatedRewardTokenAmount,
    baseEstimatedRewardTokens,
    bonusPercent,
    bonusRewardTokens,
    bonusMultiplier,
    weeklyRewardsPoolTokens,
    weeklyHolderAllocationTokens,
    weeklyRewardsPoolUsd,
    weeklyHolderAllocationUsd,
  }
}
