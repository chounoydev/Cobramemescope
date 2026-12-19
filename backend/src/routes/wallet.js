import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import bs58 from 'bs58'
import { requireAuth, requireWalletAuth } from '../middleware/auth.js'
import { query } from '../db.js'
import { getSolanaEligibleHolderTotals, getTokenMarketMetrics, getWalletHoldings, getWalletTokenAmount } from '../services/walletHoldings.js'
import {
  calculateHolderRewardEstimate,
  createHolderRewardClaim,
  getCurrentHolderRewardPeriodStart,
  getHolderRewardClaim,
  getHolderRewardClaimTotals,
  getHolderRewardAllocationEstimate,
  getHolderRewardPeriodSnapshot,
  getHolderRewardTokenPoolEstimate,
  getHolderRewardsConfig,
  holderRewardHolderAllocationPercent,
  getHolderRewardMarketCapMultiplier,
  holderRewardReferenceMarketCapUsd,
  isHolderEligible,
  isValidHolderWalletAddress,
  listHolderRewardDistributions,
} from '../services/holderRewards.js'

const router = Router()
const balanceLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false })
const holdingsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler(_request, response) {
    response.status(429).json({ error: 'Holdings refreshed too often. Please wait a moment and try again.' })
  },
})
const blockhashLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false })
const holderRewardsLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false })
const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
const holderMarketMetricsCacheTtlMs = 30_000
let holderMarketMetricsCache = null
let holderMarketMetricsRequest = null
let cachedBlockhash = null
let cachedBlockhashAt = 0

async function getHolderMarketMetrics(config) {
  const cacheKey = `${config.chainId}:${config.tokenAddress}`
  if (holderMarketMetricsCache?.key === cacheKey
    && Date.now() - holderMarketMetricsCache.cachedAt < holderMarketMetricsCacheTtlMs) {
    return holderMarketMetricsCache.metrics
  }
  if (holderMarketMetricsRequest?.key === cacheKey) return holderMarketMetricsRequest.promise

  const promise = getTokenMarketMetrics(config.chainId, config.tokenAddress)
    .then((metrics) => {
      const cachedMetrics = { ...metrics, updatedAt: new Date().toISOString() }
      holderMarketMetricsCache = { key: cacheKey, metrics: cachedMetrics, cachedAt: Date.now() }
      return cachedMetrics
    })
  holderMarketMetricsRequest = { key: cacheKey, promise }
  try {
    return await promise
  } finally {
    if (holderMarketMetricsRequest?.promise === promise) holderMarketMetricsRequest = null
  }
}

async function getHolderMarketTracking(config) {
  const tracking = {
    priceUsd: null,
    marketCapUsd: null,
    baselineMarketCapUsd: null,
    marketCapChangePercent: null,
    marketCapMultiplier: null,
    marketCapUpdatedAt: null,
    marketCapTrackingError: null,
  }
  if (!config.enabled || !config.tokenAddress) return tracking

  try {
    const metrics = await getHolderMarketMetrics(config)
    tracking.priceUsd = metrics.priceUsd
    tracking.marketCapUsd = metrics.marketCapUsd
    if (!Number.isFinite(metrics.marketCapUsd) || metrics.marketCapUsd <= 0) {
      tracking.marketCapUsd = null
      tracking.marketCapTrackingError = 'Live market-cap data is not available for the configured contract yet.'
      return tracking
    }

    const multiplier = getHolderRewardMarketCapMultiplier(metrics.marketCapUsd)
    if (multiplier === null || multiplier <= 0) {
      tracking.marketCapTrackingError = 'The live market-cap change is outside the supported estimate range.'
      return tracking
    }
    tracking.baselineMarketCapUsd = holderRewardReferenceMarketCapUsd
    tracking.marketCapChangePercent = (multiplier - 1) * 100
    tracking.marketCapMultiplier = multiplier
    tracking.marketCapUpdatedAt = metrics.updatedAt
  } catch (error) {
    console.warn('Holder rewards market-cap tracking is temporarily unavailable:', error.message)
    tracking.marketCapTrackingError = 'Live market-cap tracking is temporarily unavailable. No live estimate is shown until tracking resumes.'
  }
  return tracking
}

async function getHolderFundingState(config, marketCapMultiplier) {
  if (!config.fundingWalletAddress) {
    return {
      actualFundedRewardsTokens: null,
      actualFundedTokenAmount: null,
      claimableRewardsTokens: null,
      fundingTrackingError: 'Configure a public funding wallet to verify funded and claimable rewards.',
    }
  }
  try {
    const [fundedBalance, claimTotals] = await Promise.all([
      getWalletTokenAmount(config.fundingWalletAddress, config.chainId, config.tokenAddress),
      getHolderRewardClaimTotals(),
    ])
    const actualFundedRewardsTokens = Number(fundedBalance)
    if (!Number.isFinite(actualFundedRewardsTokens) || actualFundedRewardsTokens < 0) {
      throw new Error('The configured funding wallet returned an invalid SRC balance.')
    }
    const holderAllocationTokens = getHolderRewardAllocationEstimate(marketCapMultiplier)
    if (holderAllocationTokens === null) {
      return {
        actualFundedRewardsTokens,
        actualFundedTokenAmount: fundedBalance,
        claimableRewardsTokens: null,
        fundingTrackingError: 'A valid live market-cap estimate is required to calculate claimable rewards.',
      }
    }
    return {
      actualFundedRewardsTokens,
      actualFundedTokenAmount: fundedBalance,
      claimableRewardsTokens: Math.max(0, Math.min(
        actualFundedRewardsTokens - claimTotals.reservedTokens,
        holderAllocationTokens - claimTotals.committedTokens,
      )),
      fundingTrackingError: null,
    }
  } catch (error) {
    console.warn('Holder reward funding balance is temporarily unavailable:', error.message)
    return {
      actualFundedRewardsTokens: null,
      actualFundedTokenAmount: null,
      claimableRewardsTokens: null,
      fundingTrackingError: 'The configured funding wallet balance could not be verified on Solana.',
    }
  }
}

async function buildHolderRewardEstimate(config, walletAddress, amount) {
  if (config.chainId !== 'solana') {
    return { estimate: null, estimateError: 'Weekly reward estimates are currently available for Solana tokens only.' }
  }
  const [holderTotalsResult, marketTrackingResult] = await Promise.allSettled([
    getHolderRewardPeriodSnapshot(
      config.tokenAddress,
      () => getSolanaEligibleHolderTotals(config.tokenAddress),
    ),
    getHolderMarketTracking(config),
  ])
  if (holderTotalsResult.status === 'rejected') {
    console.warn('Holder reward estimate could not load eligible holder balances:', holderTotalsResult.reason?.message || holderTotalsResult.reason)
    return {
      estimate: null,
      estimateError: 'Your eligibility was checked, but the live eligible-holder snapshot is temporarily unavailable.',
    }
  }
  const marketTracking = marketTrackingResult.status === 'fulfilled'
    ? marketTrackingResult.value
    : {
      priceUsd: null,
      marketCapUsd: null,
      baselineMarketCapUsd: null,
      marketCapChangePercent: null,
      marketCapMultiplier: null,
      marketCapUpdatedAt: null,
      marketCapTrackingError: 'Live market-cap tracking is temporarily unavailable.',
    }
  if (marketTrackingResult.status === 'rejected') {
    console.warn('Holder reward estimate could not load token market tracking:', marketTrackingResult.reason?.message || marketTrackingResult.reason)
  }
  if (marketTracking.marketCapMultiplier === null
    || !Number.isFinite(marketTracking.priceUsd)
    || marketTracking.priceUsd <= 0) {
    return {
      estimate: null,
      estimateError: marketTracking.marketCapTrackingError || 'A live $SRC price is unavailable, so no token estimate can be shown.',
    }
  }
  const snapshotBalance = holderTotalsResult.value.eligibleHolders.find(
    (holder) => holder.walletAddress === walletAddress,
  )?.balance
  if (!snapshotBalance) {
    return {
      estimate: null,
      estimateError: 'This wallet was not eligible when this period’s all-holder balance snapshot was recorded. A new snapshot is taken for the next reward period.',
    }
  }
  try {
    const estimate = {
      ...calculateHolderRewardEstimate(
        snapshotBalance,
        holderTotalsResult.value.totalEligibleBalance,
        holderTotalsResult.value.totalWeightedEligibleBalance,
        config.minimumTokens,
        marketTracking.priceUsd,
        marketTracking.marketCapMultiplier,
        holderTotalsResult.value.decimals,
      ),
      eligibleHolderCount: holderTotalsResult.value.eligibleHolderCount,
      bonusEligibleHolderCount: holderTotalsResult.value.bonusEligibleHolderCount,
      totalEligibleBalance: holderTotalsResult.value.totalEligibleBalance,
      totalWeightedEligibleBalance: holderTotalsResult.value.totalWeightedEligibleBalance,
      snapshotHolderBalance: snapshotBalance,
      marketCapUsd: marketTracking.marketCapUsd,
      baselineMarketCapUsd: marketTracking.baselineMarketCapUsd,
      marketCapChangePercent: marketTracking.marketCapChangePercent,
      tokenPriceUsd: marketTracking.priceUsd,
      snapshotUpdatedAt: holderTotalsResult.value.updatedAt,
      tokenDecimals: holderTotalsResult.value.decimals,
    }
    return {
      estimate,
      estimateError: estimate.estimatedRewardTokenAmount === null
        ? 'A live $SRC price is unavailable, so no token estimate can be shown.'
        : marketTracking.marketCapTrackingError,
    }
  } catch (error) {
    console.warn('Holder reward estimate could not be calculated:', error.message)
    return {
      estimate: null,
      estimateError: 'Your eligibility was checked, but the holder snapshot needs to refresh before an estimate is available.',
    }
  }
}

router.get('/holdings', holdingsLimiter, requireAuth, async (request, response, next) => {
  if (!process.env.GOLDRUSH_API_KEY) {
    return response.status(503).json({ error: 'Wallet holdings are not configured. Set GOLDRUSH_API_KEY in the backend environment.' })
  }

  try {
    let walletAddress = request.user.walletAddress
    let walletType = request.user.walletType
    if (request.user.authType === 'email') {
      const profile = await query('SELECT tracked_wallet_address FROM user_profiles WHERE identity_key = $1', [request.user.id])
      walletAddress = profile.rows[0]?.tracked_wallet_address
      if (!walletAddress) return response.status(400).json({ error: 'Add a wallet address to your profile to track its holdings.' })
      walletType = /^0x[a-fA-F0-9]{40}$/.test(walletAddress) ? 'evm' : 'solana'
    }
    if (!walletAddress) return response.status(400).json({ error: 'A wallet address is required to load holdings.' })
    if (request.user.authType !== 'email' && request.user.authType !== 'wallet') {
      return response.status(403).json({ error: 'A signed-in account is required.' })
    }
    const result = await getWalletHoldings(walletAddress, walletType)
    response.set('Cache-Control', 'no-store')
    response.json(result)
  } catch (error) {
    next(error)
  }
})

router.get('/holder-rewards', async (_request, response, next) => {
  try {
    const config = await getHolderRewardsConfig()
    const marketTracking = await getHolderMarketTracking(config)
    const fundingState = await getHolderFundingState(config, marketTracking.marketCapMultiplier)
    const { actualFundedTokenAmount: _fundedTokenAmount, ...publicFundingState } = fundingState
    const baseWeeklyHolderRewardsUsd = Math.round(
      config.weeklyCreatorRewardsUsd * holderRewardHolderAllocationPercent / 100 * 100,
    ) / 100
    const weeklyRewardsPoolTokens = getHolderRewardTokenPoolEstimate(marketTracking.marketCapMultiplier)
    const weeklyHolderRewardsTokens = getHolderRewardAllocationEstimate(marketTracking.marketCapMultiplier)
    const weeklyHolderRewardsUsd = weeklyHolderRewardsTokens !== null
      && Number.isFinite(weeklyHolderRewardsTokens)
      && Number.isFinite(marketTracking.priceUsd)
      && marketTracking.priceUsd > 0
      ? weeklyHolderRewardsTokens * marketTracking.priceUsd
      : null
    const weeklyRewardsPoolUsd = weeklyRewardsPoolTokens !== null
      && Number.isFinite(weeklyRewardsPoolTokens)
      && Number.isFinite(marketTracking.priceUsd)
      && marketTracking.priceUsd > 0
      ? weeklyRewardsPoolTokens * marketTracking.priceUsd
      : null
    response.set('Cache-Control', 'no-store')
    response.json({
      ...config,
      holderRewardsPercent: holderRewardHolderAllocationPercent,
      referenceMarketCapUsd: holderRewardReferenceMarketCapUsd,
      baseWeeklyHolderRewardsUsd,
      weeklyHolderRewardsUsd,
      weeklyHolderRewardsTokens: Number.isFinite(weeklyHolderRewardsTokens) ? weeklyHolderRewardsTokens : null,
      weeklyRewardsPoolTokens,
      weeklyRewardsPoolUsd,
      weeklyHolderAllocationTokens: weeklyHolderRewardsTokens,
      weeklyHolderAllocationUsd: weeklyHolderRewardsUsd,
      remainingRewardsPoolTokens: weeklyRewardsPoolTokens !== null
        ? weeklyRewardsPoolTokens - (weeklyHolderRewardsTokens ?? 0)
        : null,
      ...publicFundingState,
      ...marketTracking,
      configured: config.enabled && Boolean(config.tokenAddress),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/holder-rewards/distributions', async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'no-store')
    response.json({ distributions: await listHolderRewardDistributions(20) })
  } catch (error) {
    next(error)
  }
})

router.post('/holder-rewards/check', holderRewardsLimiter, async (request, response, next) => {
  const walletAddress = String(request.body?.walletAddress || '').trim()
  try {
    const config = await getHolderRewardsConfig()
    if (!config.enabled || !config.tokenAddress) {
      return response.status(409).json({ error: 'Holder checks are not enabled yet. The owner must configure the live token mint first.' })
    }
    if (!isValidHolderWalletAddress(config.chainId, walletAddress)) {
      return response.status(400).json({ error: `Enter a valid ${config.chainId === 'solana' ? 'Solana' : 'EVM'} wallet address.` })
    }
    if (config.chainId !== 'solana' && !process.env.GOLDRUSH_API_KEY) {
      return response.status(503).json({ error: 'Holder balance checks are temporarily unavailable. The balance provider is not configured.' })
    }
    const amount = await getWalletTokenAmount(walletAddress, config.chainId, config.tokenAddress)
    const eligible = isHolderEligible(amount, config.minimumTokens, config.maximumTokens)
    const { estimate, estimateError } = eligible
      ? await buildHolderRewardEstimate(config, walletAddress, amount)
      : { estimate: null, estimateError: null }
    response.set('Cache-Control', 'no-store')
    response.json({
      walletAddress,
      chainId: config.chainId,
      tokenAddress: config.tokenAddress,
      amount,
      minimumTokens: config.minimumTokens,
      maximumTokens: config.maximumTokens,
      weeklyCreatorRewardsUsd: config.weeklyCreatorRewardsUsd,
      holderRewardsPercent: holderRewardHolderAllocationPercent,
      eligible,
      estimate,
      estimateError,
      checkedAt: new Date().toISOString(),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/holder-rewards/claims/current', requireWalletAuth, async (request, response, next) => {
  try {
    const config = await getHolderRewardsConfig()
    const walletAddress = String(request.user.walletAddress || '').trim()
    if (!isValidHolderWalletAddress(config.chainId, walletAddress)) {
      return response.status(403).json({ error: 'Your signed-in wallet does not match the configured holder rewards network.' })
    }
    const periodStart = getCurrentHolderRewardPeriodStart()
    const claim = await getHolderRewardClaim(walletAddress, config.chainId, periodStart)
    response.set('Cache-Control', 'private, no-store')
    response.json({ claim, periodStart })
  } catch (error) {
    next(error)
  }
})

router.post('/holder-rewards/claims', holderRewardsLimiter, requireWalletAuth, async (request, response, next) => {
  try {
    const config = await getHolderRewardsConfig()
    if (!config.enabled || !config.tokenAddress) {
      return response.status(409).json({ error: 'Holder reward claims are not open yet.' })
    }
    const walletAddress = String(request.user.walletAddress || '').trim()
    if (!isValidHolderWalletAddress(config.chainId, walletAddress)) {
      return response.status(403).json({ error: 'Your signed-in wallet does not match the configured holder rewards network.' })
    }
    const existing = await getHolderRewardClaim(walletAddress, config.chainId)
    if (existing) {
      response.set('Cache-Control', 'private, no-store')
      return response.json({ claim: existing, created: false })
    }
    const amount = await getWalletTokenAmount(walletAddress, config.chainId, config.tokenAddress)
    if (!isHolderEligible(amount, config.minimumTokens, config.maximumTokens)) {
      return response.status(409).json({ error: `Your wallet must hold at least ${config.minimumTokens.toLocaleString()} tokens to claim.` })
    }
    const { estimate, estimateError } = await buildHolderRewardEstimate(config, walletAddress, amount)
    if (!estimate || estimate.estimatedRewardTokens === null || estimate.estimatedRewardTokens <= 0) {
      return response.status(503).json({ error: estimateError || 'A live reward estimate is not available yet. Try again shortly.' })
    }
    const claimMarketCapMultiplier = estimate.marketCapUsd === null
      ? null
      : estimate.marketCapUsd / holderRewardReferenceMarketCapUsd
    if (claimMarketCapMultiplier === null || !Number.isFinite(claimMarketCapMultiplier) || claimMarketCapMultiplier <= 0) {
      return response.status(503).json({ error: 'A valid live market-cap estimate is required before a holder claim can be reserved.' })
    }
    const fundingState = await getHolderFundingState(config, claimMarketCapMultiplier)
    if (fundingState.actualFundedTokenAmount === null || fundingState.claimableRewardsTokens === null) {
      return response.status(503).json({ error: fundingState.fundingTrackingError || 'Verified reward funding is unavailable.' })
    }
    const created = await createHolderRewardClaim({
      identityKey: request.user.id,
      walletAddress,
      chainId: config.chainId,
      tokenAddress: config.tokenAddress,
      fundingWalletAddress: config.fundingWalletAddress,
      tokenBalance: amount,
      weeklyCreatorRewardsUsd: config.weeklyCreatorRewardsUsd,
      estimatedRewardUsd: estimate.estimatedRewardUsd,
      estimatedRewardTokens: estimate.estimatedRewardTokenAmount,
      holderSharePercent: estimate.holderSharePercent,
      tokenDecimals: estimate.tokenDecimals,
      fundedTokens: fundingState.actualFundedTokenAmount,
      holderAllocationTokens: String(estimate.weeklyHolderAllocationTokens),
    })
    response.set('Cache-Control', 'private, no-store')
    response.status(created.created ? 201 : 200).json(created)
  } catch (error) {
    if (error.code === 'HOLDER_REWARD_CAP') {
      return response.status(409).json({ error: error.message })
    }
    next(error)
  }
})

router.get('/solana/blockhash', blockhashLimiter, async (_request, response, next) => {
  try {
    if (!cachedBlockhash || Date.now() - cachedBlockhashAt > 5_000) {
      const rpcResponse = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] }),
        signal: AbortSignal.timeout(12_000),
      })
      if (!rpcResponse.ok) throw new Error('Solana RPC request failed.')
      const rpcPayload = await rpcResponse.json()
      const value = rpcPayload.result?.value
      if (rpcPayload.error || typeof value?.blockhash !== 'string') throw new Error('Solana RPC returned an invalid blockhash.')
      cachedBlockhash = { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight }
      cachedBlockhashAt = Date.now()
    }
    response.set('Cache-Control', 'no-store')
    response.json(cachedBlockhash)
  } catch (error) {
    next(error)
  }
})

router.get('/solana/balance/:address', balanceLimiter, async (request, response, next) => {
  const address = String(request.params.address || '')
  try {
    const decoded = bs58.decode(address)
    if (decoded.length !== 32 || bs58.encode(decoded) !== address) return response.status(400).json({ error: 'Enter a valid Solana wallet address.' })
  } catch {
    return response.status(400).json({ error: 'Enter a valid Solana wallet address.' })
  }

  try {
    const rpcResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [address, { commitment: 'confirmed' }] }),
      signal: AbortSignal.timeout(12_000),
    })
    if (!rpcResponse.ok) throw new Error('Solana RPC request failed.')
    const rpcPayload = await rpcResponse.json()
    const lamports = rpcPayload.result?.value
    if (rpcPayload.error || !Number.isSafeInteger(lamports) || lamports < 0) throw new Error('Solana RPC returned an invalid balance.')
    response.set('Cache-Control', 'no-store')
    response.json({ address, lamports, sol: lamports / 1_000_000_000, feeReserveLamports: 5_000 })
  } catch (error) {
    next(error)
  }
})

router.get('/balance', balanceLimiter, requireWalletAuth, async (request, response, next) => {
  try {
    const walletAddress = request.user.walletAddress
    const rpcResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [walletAddress, { commitment: 'confirmed' }] }),
    })
    if (!rpcResponse.ok) throw new Error('Solana RPC request failed.')
    const rpcPayload = await rpcResponse.json()
    const lamports = rpcPayload.result?.value
    if (rpcPayload.error || !Number.isSafeInteger(lamports) || lamports < 0) throw new Error('Solana RPC returned an invalid balance.')
    response.set('Cache-Control', 'no-store')
    response.json({ walletAddress, lamports, sol: lamports / 1_000_000_000 })
  } catch (error) {
    next(error)
  }
})

export default router