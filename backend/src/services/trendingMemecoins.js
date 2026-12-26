import { scanContract } from './contractScanner.js'
import { getServerTrackedMarketHistory, recordViewedMarketQuote } from './marketHistoryStore.js'
import { mergePartialPairFeed } from './marketFeedCache.js'

const profilesUrl = 'https://api.dexscreener.com/token-profiles/latest/v1'
const pairsUrl = 'https://api.dexscreener.com/tokens/v1/'
const chainNames = {
  solana: 'Solana',
  ethereum: 'Ethereum',
  base: 'Base',
  bsc: 'BNB Chain',
  fantom: 'Fantom',
  optimism: 'Optimism',
  arbitrum: 'Arbitrum',
  polygon: 'Polygon',
  avalanche: 'Avalanche',
  sui: 'Sui',
  cronos: 'Cronos',
  linea: 'Linea',
  mantle: 'Mantle',
  zksync: 'zkSync',
  celo: 'Celo',
  gnosis: 'Gnosis',
  moonbeam: 'Moonbeam',
  sonic: 'Sonic',
  robinhood: 'Robinhood',
}
const geckoTerminalNetworks = {
  solana: 'solana',
  ethereum: 'eth',
  base: 'base',
  bsc: 'bsc',
  arbitrum: 'arbitrum',
  polygon: 'polygon_pos',
  avalanche: 'avax',
  sui: 'sui-network',
  cronos: 'cro',
  linea: 'linea',
  mantle: 'mantle',
  zksync: 'zksync',
  celo: 'celo',
  gnosis: 'xdai',
  moonbeam: 'glmr',
  fantom: 'ftm',
  optimism: 'optimism',
  sonic: 'sonic',
}
const maxTrendingCoins = 400
const maxNewPairCoins = 400
const maxNewPairRiskScans = 24
const maxTrendingRiskScans = 24
const riskReviewCacheTtlMs = 10 * 60_000
const maxRiskReviewCacheEntries = 2_000
const newPairChainTargets = { solana: 200, bsc: 60, ethereum: 60, base: 60 }
const newPoolMaxAgeMs = 30 * 24 * 60 * 60 * 1000
const geckoDiscoveryPageCounts = { solana: 3, bsc: 1 }
const geckoNewPoolPageCounts = { solana: 3, bsc: 1, ethereum: 1, base: 1 }
const minimumLiquidityUsd = 5_000
const minimumVolume24hUsd = 1_000
const minimumSolanaLiquidityUsd = 500
const minimumSolanaVolume24hUsd = 25
const dumpThreshold24h = -20
const cacheTtlMs = 30_000
const staleCacheTtlMs = 10 * 60_000
const pairRefreshTtlMs = 60_000
const geckoDiscoveryCacheTtlMs = 5 * 60_000
const geckoPoolPageCacheTtlMs = 60_000
const geckoNewPoolCacheTtlMs = 60_000
const geckoNewPoolFailureCacheTtlMs = 120_000
const chartCacheTtlMs = 60_000
const maxHistoricalChartPages = 240
const chartHistoryPagesPerRefresh = 2
const maxChartPointCacheEntries = 100
const promotedMarketSnapshotCacheTtlMs = 30_000
const detailSecurityCacheTtlMs = 5 * 60_000
const maxDetailSecurityCacheEntries = 250
const chartPointsCache = new Map()
const geckoDiscoveryCache = new Map()
const geckoDiscoveryPending = new Map()
const geckoNewPoolCache = new Map()
const geckoNewPoolPending = new Map()
const geckoPoolPageCache = new Map()
const geckoPoolPagePending = new Map()
const geckoTokenPoolCache = new Map()
const geckoTokenPoolPending = new Map()
const geckoDiscoveryChains = ['solana', 'bsc', 'ethereum', 'base', 'arbitrum', 'polygon', 'avalanche', 'sui']
const commonQuoteSymbols = new Set([
  'AVAX', 'BNB', 'BTC', 'DAI', 'ETH', 'MATIC', 'POL', 'SOL', 'SUI', 'USDC', 'USDT',
  'WAVAX', 'WBTC', 'WBNB', 'WETH', 'WMATIC', 'WSOL', 'WSUI',
])

let cachedCoins = null
let cachedAt = 0
let pendingUpdate = null
let cachedNewPairs = null
let cachedNewPairsAt = 0
let cachedNewPairWarnings = []
let pendingNewPairsUpdate = null
let cachedDexProfileCandidates = null
let cachedDexProfileCandidatesAt = 0
let pendingDexProfileCandidates = null
let geckoDiscoveryRateLimitedUntil = 0
const geckoHistoryRateLimits = new Map()
const chartDataCache = new Map()
const chartHistoryFetchStates = new Map()
const promotedMarketSnapshotCache = new Map()
const pendingPromotedMarketSnapshots = new Map()
const detailSecurityCache = new Map()
const pendingDetailSecurity = new Map()
const riskReviewCache = new Map()
const pendingRiskReviews = new Map()

function numberOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function isValidSuiTokenAddress(address) {
  return /^0x[0-9a-f]{1,64}::[a-z_][a-z0-9_]*::[a-z_][a-z0-9_]*$/i.test(address)
}

function normalizeTokenAddress(chainId, address) {
  const value = String(address || '').trim()
  return chainId === 'solana' || chainId === 'sui' ? value : value.toLowerCase()
}

function fallbackTokenImage(address, symbol) {
  let hash = 0
  for (const character of address) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  const hue = hash % 360
  const mark = String(symbol || '?').replace(/[&<>"']/g, '').slice(0, 2) || '?'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="hsl(${hue},62%,42%)"/><stop offset="1" stop-color="hsl(${(hue + 58) % 360},66%,22%)"/></linearGradient></defs><circle cx="32" cy="32" r="31" fill="url(#g)"/><circle cx="32" cy="32" r="25" fill="none" stroke="white" stroke-opacity=".22" stroke-width="2"/><text x="32" y="38" fill="white" font-family="Arial,sans-serif" font-size="20" font-weight="700" text-anchor="middle">${mark}</text></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

function momentumScore(liquidity, volume, change, buys, sells) {
  if (liquidity === null || volume === null || change === null) return null
  const boundedChange = Math.max(0, Math.min(300, change || 0))
  const trades = (buys || 0) + (sells || 0)
  return boundedChange * 0.6
    + Math.log10(volume + 1) * 8
    + Math.log10(liquidity + 1) * 5
    + Math.log10(trades + 1) * 7
}

function qualityScore(liquidity, volume, change, buys, sells, ageHours) {
  const missing = []
  if (liquidity === null) missing.push('liquidity')
  if (volume === null) missing.push('24h volume')
  if (change === null) missing.push('24h movement')
  if (buys === null || sells === null) missing.push('buy/sell activity')
  if (ageHours === null) missing.push('pool age')
  if (missing.length) {
    return {
      score: null,
      reasons: [`Insufficient data: ${missing.join(', ')} is unavailable.`],
    }
  }

  const safeLiquidity = Math.max(0, liquidity || 0)
  const safeVolume = Math.max(0, volume || 0)
  const safeBuys = Math.max(0, buys || 0)
  const safeSells = Math.max(0, sells || 0)
  const trades = safeBuys + safeSells
  const buyRatio = trades ? safeBuys / trades : 0
  const participation = Math.min(1, trades / 500)
  const liquidityQuality = Math.min(1, Math.log10(safeLiquidity + 1) / 5.5)
  const volumeQuality = Math.min(1, Math.log10(safeVolume + 1) / 5)
  const positiveMove = Math.max(0, Math.min(100, change || 0))
  const ageQuality = ageHours >= 1 && ageHours <= 72 ? 1 : Math.max(0.35, 1 - Math.max(0, ageHours - 72) / 720)
  const balancedActivity = trades ? 1 - Math.min(0.45, Math.abs(0.5 - buyRatio)) : 0

  const score = Math.round(((liquidityQuality * 28
    + volumeQuality * 22
    + participation * 18
    + balancedActivity * 12
    + Math.min(positiveMove, 40) / 40 * 10
    + ageQuality * 5) / 95 * 100) * 10) / 10
  return {
    score,
    reasons: [
      `Liquidity depth contributes ${Math.round(liquidityQuality * 28)} of 28 points.`,
      `24h volume contributes ${Math.round(volumeQuality * 22)} of 22 points.`,
      `Observed ${trades} buys and sells; activity contributes ${Math.round(participation * 18)} of 18 points.`,
      `Buy/sell balance contributes ${Math.round(balancedActivity * 12)} of 12 points.`,
      `24h movement contributes ${Math.round(Math.min(positiveMove, 40) / 40 * 10)} of 10 points.`,
      `Pool age contributes ${Math.round(ageQuality * 5)} of 5 points.`,
      'Holder distribution is not included in this market-feed score.',
    ],
  }
}

export function shouldRetainMemecoin(coin) {
  const minimumRemovalMarketCapUsd = 20_000
  const lowQualityMarketCapFloorUsd = 50_000
  const minimumQualityScore = 50
  const marketCapUsd = Number(coin?.marketCapUsd)
  const qualityScore = Number(coin?.qualityScore)
  const riskLevel = String(coin?.risk?.level || '').toLowerCase()
  const flaggedCount = Number(coin?.risk?.flaggedCount)

  if (riskLevel === 'danger' || riskLevel === 'critical') return false
  if (Number.isFinite(flaggedCount) && flaggedCount > 0) return false
  if (Number.isFinite(marketCapUsd) && marketCapUsd > 0 && marketCapUsd < minimumRemovalMarketCapUsd) return false
  if (Number.isFinite(qualityScore)
    && qualityScore < minimumQualityScore
    && Number.isFinite(marketCapUsd)
    && marketCapUsd > 0
    && marketCapUsd < lowQualityMarketCapFloorUsd) return false
  return true
}

function growthLabel(change, buys, sells, ageHours, change5m, change1h, change6h) {
  if ((change5m !== null && change5m >= 2)
    || (change1h !== null && change1h >= 5)
    || (change6h !== null && change6h >= 10)
    || (change !== null && change >= 20)) return 'FAST GROWER'
  if ((buys || 0) + (sells || 0) >= 150) return 'HIGH ACTIVITY'
  if (ageHours !== null && ageHours <= 24) return 'JUST LAUNCHED'
  return 'FRESH PAIR'
}

function candidateFromPair(profile, pair, includeAllPairs = false, includeOlderPairs = false) {
  const address = String(profile.tokenAddress || '')
  const normalizedAddress = normalizeTokenAddress(pair.chainId, address)
  const token = [pair.baseToken, pair.quoteToken].find((item) =>
    normalizeTokenAddress(pair.chainId, item?.address) === normalizedAddress)
  if (!token) return null

  const createdAt = numberOrNull(pair.pairCreatedAt)
  const liquidity = numberOrNull(pair.liquidity?.usd)
  const volume = numberOrNull(pair.volume?.h24)
  const change = numberOrNull(pair.priceChange?.h24)
  const buys = numberOrNull(pair.txns?.h24?.buys)
  const sells = numberOrNull(pair.txns?.h24?.sells)
  const liquidityFloor = pair.chainId === 'solana' ? minimumSolanaLiquidityUsd : minimumLiquidityUsd
  const volumeFloor = pair.chainId === 'solana' ? minimumSolanaVolume24hUsd : minimumVolume24hUsd
  if (createdAt === null && !includeOlderPairs) return null

  const createdAtMs = createdAt === null ? null : createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
  const ageMs = createdAtMs === null ? null : Date.now() - createdAtMs
  if (!includeOlderPairs && (ageMs === null || ageMs < 0 || ageMs > newPoolMaxAgeMs)) return null
  if (!includeAllPairs) {
    const invalidSolanaPair = liquidity === null
      || liquidity < liquidityFloor
      || (volume !== null && volume < volumeFloor)
      || (change !== null && change <= dumpThreshold24h)
    const invalidOtherChainPair = liquidity === null || volume === null || change === null
      || change <= dumpThreshold24h || liquidity < liquidityFloor || volume < volumeFloor
    if (pair.chainId === 'solana' ? invalidSolanaPair : invalidOtherChainPair) return null
  }

  const ageHours = ageMs === null || ageMs < 0 ? null : ageMs / 3_600_000
  const score = momentumScore(liquidity, volume, change, buys, sells)
  const quality = qualityScore(liquidity, volume, change, buys, sells, ageMs / 3_600_000)
  const qualityValue = quality.score
  const change5m = numberOrNull(pair.priceChange?.m5)
  const change1h = numberOrNull(pair.priceChange?.h1)
  const change6h = numberOrNull(pair.priceChange?.h6)
  return {
    address,
    chainId: pair.chainId,
    chain: chainNames[pair.chainId] || pair.chainId,
    name: token.name || profile.name || 'Unknown token',
    symbol: String(token.symbol || profile.symbol || '—').toUpperCase(),
    image: pair.info?.imageUrl || profile.icon || fallbackTokenImage(address, token.symbol || profile.symbol),
    pairUrl: pair.url || profile.url || '',
    dex: pair.dexId || 'DEX',
    ageHours,
    pairCreatedAt: createdAtMs,
    holderCount: null,
    priceUsd: numberOrNull(pair.priceUsd),
    marketCapUsd: numberOrNull(pair.marketCap),
    change5m,
    change1h,
    change6h,
    change24h: change,
    liquidityUsd: liquidity,
    volume24h: volume,
    buys24h: buys,
    sells24h: sells,
    momentumScore: score === null ? null : Math.round(score * 10) / 10,
    qualityScore: qualityValue,
    qualityTier: qualityValue === null ? 'INSUFFICIENT' : qualityValue >= 70 ? 'STRONG' : qualityValue >= 55 ? 'WATCH' : 'EARLY',
    qualityReasons: quality.reasons,
    momentumLabel: growthLabel(change, buys, sells, ageHours, change5m, change1h, change6h),
    promoted: Boolean(profile.promoted),
    boostAmount: numberOrNull(profile.totalAmount ?? profile.amount) || 0,
    marketStatus: liquidity === null || volume === null
      ? 'UNAVAILABLE'
      : liquidity < minimumLiquidityUsd
        ? 'THIN LIQUIDITY'
        : change !== null && change <= dumpThreshold24h ? 'BEARISH' : 'LIVE',
    _pair: pair,
  }
}

function summarizeRisk(report) {
  const { flaggedCount, cautionCount, unknownCount } = report.summary
  const completedChecks = report.checks.filter((check) => check.status !== 'unknown').length
  const criticalCheck = report.checks.find((check) => check.id === 'honeypot' && check.status === 'danger')
  const criticalFinding = Boolean(criticalCheck)
  const level = criticalFinding ? 'critical' : flaggedCount ? 'danger' : cautionCount ? 'caution' : unknownCount ? 'limited' : 'clear'
  const labels = report.checks
    .filter((check) => check.status === 'danger' || check.status === 'caution')
    .slice(0, 2)
    .map((check) => check.label)

  return {
    level,
    label: level === 'critical' ? 'CRITICAL' : level === 'danger' ? 'HIGH RISK' : level === 'caution' ? 'CAUTION' : level === 'limited' ? completedChecks ? 'PARTIAL REVIEW' : 'INSUFFICIENT DATA' : 'LOW REPORTED RISK',
    flaggedCount,
    cautionCount,
    unknownCount,
    reasons: level === 'clear'
      ? ['No warnings were reported by checks that ran; this does not guarantee safety.']
      : criticalCheck
        ? [`${criticalCheck.label}: ${criticalCheck.detail}`, ...labels.filter((label) => label !== criticalCheck.label).slice(0, 1)]
        : labels,
  }
}

function summarizeMarketRisk(candidate) {
  const reasons = []
  let level = 'limited'
  const liquidity = candidate.liquidityUsd
  const change = candidate.change24h
  const trades = (candidate.buys24h || 0) + (candidate.sells24h || 0)

  if (liquidity === null) {
    reasons.push('Pool liquidity is unavailable.')
  } else if (liquidity < 2_000) {
    level = 'danger'
    reasons.push('Reported pool liquidity is below $2,000.')
  } else if (liquidity < 10_000) {
    level = 'caution'
    reasons.push('Reported pool liquidity is below $10,000.')
  }
  if (change !== null && Math.abs(change) >= 100) {
    if (level !== 'danger') level = 'caution'
    reasons.push('The reported 24-hour price move is at least 100%.')
  }
  if ((candidate.buys24h || 0) > 0 && candidate.sells24h === 0) {
    if (level !== 'danger') level = 'caution'
    reasons.push('Buys were reported without observed sells in the 24-hour window.')
  }
  if (candidate.ageHours !== null && candidate.ageHours < 24) {
    if (level !== 'danger') level = 'caution'
    reasons.push('The pool is less than 24 hours old.')
  }
  if (trades === 0) reasons.push('No 24-hour trades were reported.')
  reasons.push('Contract checks have not completed; use REVIEW for a full scan.')

  return {
    level,
    label: level === 'danger' ? 'MARKET RISK' : level === 'caution' ? 'MARKET CAUTION' : 'MARKET ONLY',
    flaggedCount: level === 'danger' ? 1 : 0,
    cautionCount: level === 'caution' ? 1 : 0,
    unknownCount: 1,
    reasons,
  }
}

async function reviewCandidate(candidate) {
  const key = `${candidate.chainId}:${normalizeTokenAddress(candidate.chainId, candidate.address)}`
  const cached = riskReviewCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    return { ...candidate, risk: cached.risk, holderCount: cached.holderCount }
  }

  let pending = pendingRiskReviews.get(key)
  if (!pending) {
    pending = scanContract(candidate.address, { marketPairs: [candidate._pair] })
      .then((report) => {
        const holderCount = numberOrNull(report.security?.holderCount)
        return {
          risk: summarizeRisk(report),
          holderCount: holderCount !== null && Number.isInteger(holderCount) && holderCount >= 0
            ? holderCount
            : null,
        }
      })
      .catch(() => ({
        risk: {
          level: 'limited',
          label: 'REVIEW UNAVAILABLE',
          flaggedCount: 0,
          cautionCount: 0,
          unknownCount: 1,
          reasons: ['Contract risk providers did not return a usable review; available market indicators are shown.'],
        },
        holderCount: null,
      }))
    pendingRiskReviews.set(key, pending)
  }

  try {
    const review = await pending
    if (!riskReviewCache.has(key) && riskReviewCache.size >= maxRiskReviewCacheEntries) {
      const oldestKey = riskReviewCache.keys().next().value
      if (oldestKey) riskReviewCache.delete(oldestKey)
    }
    riskReviewCache.set(key, {
      ...review,
      expiresAt: Date.now() + (review.risk.label === 'REVIEW UNAVAILABLE' ? 60_000 : riskReviewCacheTtlMs),
    })
    return { ...candidate, ...review }
  } finally {
    if (pendingRiskReviews.get(key) === pending) pendingRiskReviews.delete(key)
  }
}

async function fetchJson(url) {
  const isGeckoTerminal = url.startsWith('https://api.geckoterminal.com/')
  const isGeckoHistoryRequest = isGeckoTerminal
    && (url.includes('/ohlcv/') || (url.includes('/tokens/') && url.includes('/pools')))
  const historyRateLimitKey = isGeckoHistoryRequest ? new URL(url).pathname : null
  const rateLimitedUntil = historyRateLimitKey
    ? geckoHistoryRateLimits.get(historyRateLimitKey) || 0
    : geckoDiscoveryRateLimitedUntil
  if (isGeckoTerminal && rateLimitedUntil > Date.now()) {
    const error = new Error(`GeckoTerminal ${isGeckoHistoryRequest ? 'chart history' : 'discovery'} requests are paused after a rate limit.`)
    error.status = 429
    throw error
  }
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    const error = new Error(`Market provider returned ${response.status}.`)
    error.status = response.status
    if (isGeckoTerminal && response.status === 429) {
      const retryAfterSeconds = Number(response.headers.get('retry-after'))
      const retryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : geckoNewPoolFailureCacheTtlMs
      if (isGeckoHistoryRequest) {
        const key = historyRateLimitKey
        if (key && !geckoHistoryRateLimits.has(key) && geckoHistoryRateLimits.size >= 500) {
          const oldestKey = geckoHistoryRateLimits.keys().next().value
          if (oldestKey) geckoHistoryRateLimits.delete(oldestKey)
        }
        if (key) geckoHistoryRateLimits.set(key, Date.now() + retryAfterMs)
      } else {
        geckoDiscoveryRateLimitedUntil = Math.max(geckoDiscoveryRateLimitedUntil, Date.now() + retryAfterMs)
      }
    }
    throw error
  }
  return response.json()
}

async function fetchGeckoPoolPage(network, page) {
  const key = `${network}:${page}`
  const cached = geckoPoolPageCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.data
  const pending = geckoPoolPagePending.get(key)
  if (pending) return pending

  const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/new_pools?page=${page}&include=base_token,quote_token`
  const request = fetchJson(url).then((data) => {
    if (!geckoPoolPageCache.has(key) && geckoPoolPageCache.size >= 250) {
      const oldestKey = geckoPoolPageCache.keys().next().value
      if (oldestKey) geckoPoolPageCache.delete(oldestKey)
    }
    geckoPoolPageCache.set(key, { data, expiresAt: Date.now() + geckoPoolPageCacheTtlMs })
    return data
  }).finally(() => {
    if (geckoPoolPagePending.get(key) === request) geckoPoolPagePending.delete(key)
  })
  geckoPoolPagePending.set(key, request)
  return request
}

async function fetchGeckoTokenPools(chainId, tokenAddress) {
  const network = geckoTerminalNetworks[chainId]
  if (!network) return []
  const key = `${network}:${tokenAddress}`
  const cached = geckoTokenPoolCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.pools
  const pending = geckoTokenPoolPending.get(key)
  if (pending) return pending

  const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(tokenAddress)}/pools?page=1`
  const request = fetchJson(url).then((result) => {
    const pools = (Array.isArray(result.data) ? result.data : [])
      .map((pool) => {
        const baseTokenId = String(pool.relationships?.base_token?.data?.id || '')
        const quoteTokenId = String(pool.relationships?.quote_token?.data?.id || '')
        const tokenId = `${network}_${tokenAddress}`.toLowerCase()
        const tokenSide = baseTokenId.toLowerCase() === tokenId
          ? 'base'
          : quoteTokenId.toLowerCase() === tokenId ? 'quote' : null
        const pairAddress = String(pool.attributes?.address || '')
        if (!pairAddress || !tokenSide) return null
        const createdAt = Date.parse(pool.attributes?.pool_created_at || '')
        return {
          chainId,
          pairAddress,
          pairCreatedAt: Number.isFinite(createdAt) ? createdAt : null,
          _chartTokenSide: tokenSide,
        }
      })
      .filter(Boolean)
      .slice(0, 3)
    if (geckoTokenPoolCache.size >= 300) {
      const oldestKey = geckoTokenPoolCache.keys().next().value
      if (oldestKey) geckoTokenPoolCache.delete(oldestKey)
    }
    geckoTokenPoolCache.set(key, { pools, expiresAt: Date.now() + geckoDiscoveryCacheTtlMs })
    return pools
  }).finally(() => {
    if (geckoTokenPoolPending.get(key) === request) geckoTokenPoolPending.delete(key)
  })
  geckoTokenPoolPending.set(key, request)
  return request
}

async function fetchGeckoDiscoveryProfiles(chainId) {
  const network = geckoTerminalNetworks[chainId]
  if (!network) return []
  const cached = geckoDiscoveryCache.get(chainId)
  if (cached && cached.expiresAt > Date.now()) return cached.profiles
  const pending = geckoDiscoveryPending.get(chainId)
  if (pending) return pending

  const request = (async () => {
    let profiles = []
    try {
      const discovered = new Map()
      const pageCount = geckoDiscoveryPageCounts[chainId] || 1
      for (let page = 1; page <= pageCount; page += 1) {
        try {
          const result = await fetchGeckoPoolPage(network, page)
          const tokens = new Map((Array.isArray(result.included) ? result.included : [])
            .filter((item) => item?.type === 'token' && item.id && item.attributes)
            .map((item) => [item.id, item.attributes]))
          for (const pool of Array.isArray(result.data) ? result.data : []) {
            const relationships = pool.relationships || {}
            for (const side of ['base_token', 'quote_token']) {
              const tokenId = relationships[side]?.data?.id
              const token = tokens.get(tokenId)
              const address = String(token?.address || '')
              const symbol = String(token?.symbol || '').trim().toUpperCase()
              if (!address || commonQuoteSymbols.has(symbol)) continue
              discovered.set(normalizeTokenAddress(chainId, address), {
                chainId,
                tokenAddress: address,
                name: token.name || 'Unknown token',
                symbol: token.symbol || '—',
                icon: token.image_url || '',
                promoted: false,
              })
            }
          }
        } catch {
          if (page === 1) throw new Error(`GeckoTerminal discovery unavailable for ${chainId}.`)
        }
      }
      profiles = [...discovered.values()]
    } catch {
      profiles = []
    }
    geckoDiscoveryCache.set(chainId, {
      profiles,
      expiresAt: Date.now() + (profiles.length ? geckoDiscoveryCacheTtlMs : 60_000),
    })
    return profiles
  })()
  geckoDiscoveryPending.set(chainId, request)
  try {
    return await request
  } finally {
    geckoDiscoveryPending.delete(chainId)
  }
}

async function getGeckoDiscoveryProfiles() {
  const profiles = []
  for (let offset = 0; offset < geckoDiscoveryChains.length; offset += 2) {
    const batch = geckoDiscoveryChains.slice(offset, offset + 2)
    const results = await Promise.allSettled(batch.map((chainId) => fetchGeckoDiscoveryProfiles(chainId)))
    for (const result of results) {
      if (result.status === 'fulfilled') profiles.push(...result.value)
    }
  }
  return profiles
}

async function fetchGeckoNewPoolCandidates(chainId) {
  const cached = geckoNewPoolCache.get(chainId)
  if (cached && cached.expiresAt > Date.now()) return cached
  const pending = geckoNewPoolPending.get(chainId)
  if (pending) return pending

  const network = geckoTerminalNetworks[chainId]
  if (!network) return { candidates: [], warnings: [] }
  if (geckoDiscoveryRateLimitedUntil > Date.now()) {
    const value = {
      candidates: [],
      warnings: ['GeckoTerminal is temporarily rate-limited.'],
      available: false,
    }
    geckoNewPoolCache.set(chainId, {
      ...value,
      expiresAt: geckoDiscoveryRateLimitedUntil,
    })
    return value
  }
  const request = (async () => {
    const pageCount = geckoNewPoolPageCounts[chainId] || 1
    const successfulPages = []
    const warnings = []
    for (let page = 1; page <= pageCount; page += 1) {
      try {
        successfulPages.push({ page, data: await fetchGeckoPoolPage(network, page) })
      } catch (error) {
        warnings.push(`Latest-pool page ${page} is unavailable for ${chainNames[chainId]}: ${error.message}`)
        if (error.status === 429) break
      }
    }
    const tokens = new Map()
    for (const page of successfulPages) {
      for (const item of Array.isArray(page.data.included) ? page.data.included : []) {
        if (item?.type === 'token' && item.id && item.attributes) tokens.set(item.id, item.attributes)
      }
    }
    const candidatesByToken = new Map()

    for (const page of successfulPages) {
      for (const pool of Array.isArray(page.data.data) ? page.data.data : []) {
        const attributes = pool?.attributes || {}
        const relationships = pool?.relationships || {}
        const base = tokens.get(relationships.base_token?.data?.id)
        const quote = tokens.get(relationships.quote_token?.data?.id)
        if (!base || !quote) continue

        const baseIsQuote = commonQuoteSymbols.has(String(base.symbol || '').trim().toUpperCase())
        const quoteIsQuote = commonQuoteSymbols.has(String(quote.symbol || '').trim().toUpperCase())
        if (baseIsQuote && quoteIsQuote) continue
        const isBaseToken = !baseIsQuote
        const selectedToken = isBaseToken ? base : quote
        const address = String(selectedToken.address || '').trim()
        const pairCreatedAt = Date.parse(attributes.pool_created_at || '')
        if (!address || !Number.isFinite(pairCreatedAt)) continue

        const priceChanges = attributes.price_change_percentage || {}
        const transactions = attributes.transactions?.h24 || {}
        const invertChange = (value) => {
          const change = numberOrNull(value)
          if (change === null || change <= -100) return null
          return isBaseToken ? change : ((1 / (1 + change / 100)) - 1) * 100
        }
        const poolAddress = String(attributes.address || '')
        const dexId = String(relationships.dex?.data?.id || '').split('_').pop()
        const pair = {
          chainId,
          pairCreatedAt,
          baseToken: base,
          quoteToken: quote,
          url: poolAddress ? `https://www.geckoterminal.com/${network}/pools/${encodeURIComponent(poolAddress)}` : '',
          dexId: dexId || 'GeckoTerminal',
          priceUsd: numberOrNull(isBaseToken ? attributes.base_token_price_usd : attributes.quote_token_price_usd),
          marketCap: isBaseToken ? numberOrNull(attributes.market_cap_usd) : null,
          liquidity: { usd: numberOrNull(attributes.reserve_in_usd) },
          volume: { h24: numberOrNull(attributes.volume_usd?.h24) },
          priceChange: {
            m5: invertChange(priceChanges.m5),
            h1: invertChange(priceChanges.h1),
            h6: invertChange(priceChanges.h6),
            h24: invertChange(priceChanges.h24),
          },
          txns: { h24: { buys: numberOrNull(transactions.buys), sells: numberOrNull(transactions.sells) } },
          info: { imageUrl: selectedToken.image_url || '' },
        }
        const profile = {
          chainId,
          tokenAddress: address,
          name: selectedToken.name || 'Unknown token',
          symbol: selectedToken.symbol || '—',
          icon: selectedToken.image_url || '',
          promoted: false,
        }
        const candidate = candidateFromPair(profile, pair, true)
        if (!candidate) continue
        const key = `${chainId}:${normalizeTokenAddress(chainId, address)}`
        const existing = candidatesByToken.get(key)
        if (!existing || candidate.pairCreatedAt > existing.pairCreatedAt) candidatesByToken.set(key, candidate)
      }
    }

    const candidates = [...candidatesByToken.values()].sort((left, right) => right.pairCreatedAt - left.pairCreatedAt)
    const value = { candidates, warnings, available: successfulPages.length > 0 }
    const cacheTtlMs = geckoDiscoveryRateLimitedUntil > Date.now()
      ? Math.max(geckoNewPoolCacheTtlMs, geckoDiscoveryRateLimitedUntil - Date.now())
      : value.available ? geckoNewPoolCacheTtlMs : geckoNewPoolFailureCacheTtlMs
    geckoNewPoolCache.set(chainId, { ...value, expiresAt: Date.now() + cacheTtlMs })
    return value
  })()
  geckoNewPoolPending.set(chainId, request)
  try {
    return await request
  } finally {
    geckoNewPoolPending.delete(chainId)
  }
}

async function fetchDexLatestProfileCandidates() {
  if (cachedDexProfileCandidates && Date.now() - cachedDexProfileCandidatesAt < cacheTtlMs) {
    return cachedDexProfileCandidates
  }
  if (pendingDexProfileCandidates) return pendingDexProfileCandidates

  const request = (async () => {
    const feeds = [
      { url: profilesUrl, promoted: false },
      { url: 'https://api.dexscreener.com/token-profiles/recent-updates/v1', promoted: false },
      { url: 'https://api.dexscreener.com/token-boosts/latest/v1', promoted: true },
      { url: 'https://api.dexscreener.com/token-boosts/top/v1', promoted: true },
    ]
    const profileResults = await Promise.allSettled(feeds.map((feed) => fetchJson(feed.url)))
    if (profileResults.every((result) => result.status === 'rejected')) {
      throw new Error('DexScreener token discovery is unavailable.')
    }

    const profilesByChain = new Map()
    const warnings = []
    profileResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        warnings.push('A DexScreener latest-profile source is temporarily unavailable.')
        return
      }
      if (!Array.isArray(result.value)) return
      for (const profile of result.value) {
        const chainId = String(profile.chainId || '').toLowerCase()
        const tokenAddress = String(profile.tokenAddress || '').trim()
        if (!['solana', 'bsc', 'ethereum', 'base', 'robinhood'].includes(chainId) || !tokenAddress) continue
        if (!profilesByChain.has(chainId)) profilesByChain.set(chainId, new Map())
        const key = normalizeTokenAddress(chainId, tokenAddress)
        const existing = profilesByChain.get(chainId).get(key)
        profilesByChain.get(chainId).set(key, {
          ...(existing || {}),
          ...profile,
          chainId,
          tokenAddress,
          name: profile.name || existing?.name || 'Unknown token',
          symbol: profile.symbol || existing?.symbol || '—',
          icon: profile.icon || existing?.icon || '',
          promoted: Boolean(existing?.promoted || feeds[index].promoted),
          totalAmount: Math.max(Number(existing?.totalAmount) || 0, Number(profile.totalAmount) || 0),
        })
      }
    })

    const pairJobs = []
    for (const [chainId, uniqueProfiles] of profilesByChain) {
      const profileLimit = chainId === 'solana' ? 200 : chainId === 'bsc' ? 120 : 60
      const profiles = [...uniqueProfiles.values()].slice(0, profileLimit)
      for (let offset = 0; offset < profiles.length; offset += 30) {
        const chunk = profiles.slice(offset, offset + 30)
        const addresses = chunk.map((profile) => encodeURIComponent(profile.tokenAddress)).join(',')
        pairJobs.push(fetchJson(`${pairsUrl}${encodeURIComponent(chainId)}/${addresses}`)
          .then((pairs) => ({ chainId, profiles: chunk, pairs })))
      }
    }

    const pairResults = await Promise.allSettled(pairJobs)
    const candidatesByToken = new Map()
    for (const result of pairResults) {
      if (result.status === 'rejected') {
        warnings.push('DexScreener pair lookup is temporarily unavailable for a latest Solana, BNB, Ethereum, Base, or Robinhood profile.')
        continue
      }
      const pairs = Array.isArray(result.value.pairs) ? result.value.pairs : []
      for (const profile of result.value.profiles) {
        const chainId = result.value.chainId
        const key = `${chainId}:${normalizeTokenAddress(chainId, profile.tokenAddress)}`
        for (const pair of pairs) {
          if (String(pair.chainId || '').toLowerCase() !== chainId) continue
          const candidate = candidateFromPair(profile, pair, true)
          const existing = candidatesByToken.get(key)
          if (candidate && (!existing || candidate.pairCreatedAt > existing.pairCreatedAt)) {
            candidatesByToken.set(key, candidate)
          }
        }
      }
    }

    return {
      available: true,
      candidates: [...candidatesByToken.values()],
      warnings: [...new Set(warnings)],
    }
  })()
  pendingDexProfileCandidates = request
  try {
    const result = await request
    cachedDexProfileCandidates = result
    cachedDexProfileCandidatesAt = Date.now()
    return result
  } finally {
    pendingDexProfileCandidates = null
  }
}

function interleaveCandidatesByChain(candidates) {
  const groups = new Map()
  for (const candidate of candidates) {
    if (!groups.has(candidate.chainId)) groups.set(candidate.chainId, [])
    groups.get(candidate.chainId).push(candidate)
  }
  const queues = [...groups.values()]
  for (const queue of queues) {
    queue.sort((left, right) => Number(right.promoted) - Number(left.promoted) || right.momentumScore - left.momentumScore)
  }

  const ordered = []
  while (queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      const candidate = queue.shift()
      if (candidate) ordered.push(candidate)
    }
  }
  return ordered
}

async function reviewCandidates(candidates, limit, includeAllPairs) {
  const orderedCandidates = includeAllPairs
    ? [...candidates].sort((left, right) => right.pairCreatedAt - left.pairCreatedAt)
    : candidates
  const reviewed = []
  const scanLimit = Math.min(orderedCandidates.length, includeAllPairs ? maxNewPairRiskScans : maxTrendingRiskScans)
  const scanBatchSize = 8
  for (let offset = 0; offset < scanLimit && reviewed.length < limit; offset += scanBatchSize) {
    const batch = orderedCandidates.slice(offset, Math.min(offset + scanBatchSize, scanLimit))
    const results = await Promise.all(batch.map(async (candidate) => {
      if (candidate.chainId === 'sui') {
        return {
          ...candidate,
          risk: { level: 'limited', label: 'INSUFFICIENT DATA', flaggedCount: 0, cautionCount: 0, unknownCount: 1, reasons: ['Sui market activity is screened, but contract risk checks are not available.'] },
        }
      }
      return reviewCandidate(candidate)
    }))
    reviewed.push(...(includeAllPairs
      ? results
      : results.filter((candidate) => candidate.risk.level !== 'danger' && candidate.risk.level !== 'critical')))
  }

  if (scanLimit < orderedCandidates.length) {
    reviewed.push(...orderedCandidates.slice(scanLimit).map((candidate) => ({
      ...candidate,
      risk: summarizeMarketRisk(candidate),
    })))
  }

  return reviewed
    .sort((left, right) => {
      if (includeAllPairs) return right.pairCreatedAt - left.pairCreatedAt
      const riskPenalty = { clear: 4, caution: -4, limited: -8, danger: -20, critical: -30 }
      const leftScore = (left.qualityScore ?? -1) + riskPenalty[left.risk.level]
      const rightScore = (right.qualityScore ?? -1) + riskPenalty[right.risk.level]
      return rightScore - leftScore || (right.momentumScore ?? -1) - (left.momentumScore ?? -1)
    })
    .slice(0, limit)
    .map(({ _pair, ...coin }, index) => {
      const riskAdjustment = { clear: 4, caution: -4, limited: -8, danger: -20, critical: -30 }[coin.risk.level] || 0
      const score = coin.qualityScore === null
        ? null
        : Math.max(0, Math.min(100, Math.round((coin.qualityScore + riskAdjustment) * 10) / 10))
      return {
        ...coin,
        qualityScore: score,
        qualityTier: score === null ? 'INSUFFICIENT' : score >= 70 ? 'STRONG' : score >= 55 ? 'WATCH' : 'EARLY',
        qualityReasons: coin.qualityScore === null
          ? coin.qualityReasons
          : [...coin.qualityReasons, coin.risk.level === 'clear'
            ? 'Automated checks found no reported warnings; this is not a safety guarantee.'
            : `Automated review status: ${coin.risk.label}.`],
        rank: index + 1,
      }
    })
}

async function updateTrendingCoins(limit) {
  const feeds = [
    { url: profilesUrl, promoted: false },
    { url: 'https://api.dexscreener.com/token-profiles/recent-updates/v1', promoted: false },
    { url: 'https://api.dexscreener.com/token-boosts/latest/v1', promoted: true },
    { url: 'https://api.dexscreener.com/token-boosts/top/v1', promoted: true },
  ]
  const profileResponses = await Promise.allSettled(feeds.map((feed) => fetchJson(feed.url)))
  const uniqueProfiles = new Map()
  profileResponses.forEach((result, index) => {
    if (result.status !== 'fulfilled' || !Array.isArray(result.value)) return
    for (const profile of result.value) {
      const chainId = String(profile.chainId || '').toLowerCase()
      const tokenAddress = String(profile.tokenAddress || '').trim()
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(chainId) || chainId === 'optimism' || !tokenAddress) continue
      const key = `${chainId}:${normalizeTokenAddress(chainId, tokenAddress)}`
      const existing = uniqueProfiles.get(key)
      uniqueProfiles.set(key, {
        ...(existing || {}),
        ...profile,
        chainId,
        tokenAddress,
        name: profile.name || existing?.name,
        symbol: profile.symbol || existing?.symbol,
        icon: profile.icon || existing?.icon || '',
        promoted: Boolean(existing?.promoted || feeds[index].promoted),
        totalAmount: Math.max(Number(existing?.totalAmount) || 0, Number(profile.totalAmount) || 0),
      })
    }
  })
  for (const profile of await getGeckoDiscoveryProfiles()) {
    const key = `${profile.chainId}:${normalizeTokenAddress(profile.chainId, profile.tokenAddress)}`
    const existing = uniqueProfiles.get(key)
    uniqueProfiles.set(key, {
      ...(existing || {}),
      ...profile,
      name: profile.name || existing?.name,
      symbol: profile.symbol || existing?.symbol,
      icon: profile.icon || existing?.icon || '',
      promoted: Boolean(existing?.promoted),
      totalAmount: Number(existing?.totalAmount) || 0,
    })
  }
  const profiles = [...uniqueProfiles.values()]
  if (profiles.length === 0) throw new Error('Token discovery providers are unavailable.')

  const groups = new Map()
  for (const profile of profiles) {
    const chainId = profile.chainId
    const address = profile.tokenAddress
    if (!groups.has(chainId)) groups.set(chainId, [])
    groups.get(chainId).push(profile)
  }

  const pairJobs = []
  for (const [chainId, chainProfiles] of groups) {
    for (let offset = 0; offset < chainProfiles.length; offset += 30) {
      const chunk = chainProfiles.slice(offset, offset + 30)
      pairJobs.push((async () => {
        const addresses = chunk.map((profile) => encodeURIComponent(profile.tokenAddress)).join(',')
        try {
          const result = await fetchJson(`${pairsUrl}${encodeURIComponent(chainId)}/${addresses}`)
          return { chainId, profiles: chunk, pairs: Array.isArray(result) ? result : [] }
        } catch {
          return { chainId, profiles: chunk, pairs: [] }
        }
      })())
    }
  }

  const pairResults = await Promise.all(pairJobs)
  const candidatesByToken = new Map()
  for (const { chainId, profiles: chainProfiles, pairs } of pairResults) {
    for (const profile of chainProfiles) {
      const profileAddress = normalizeTokenAddress(chainId, profile.tokenAddress)
      const tokenPairs = pairs.filter((pair) => pair.chainId === chainId
        && [pair.baseToken?.address, pair.quoteToken?.address].some((address) => normalizeTokenAddress(chainId, address) === profileAddress))
      tokenPairs.sort((left, right) => (numberOrNull(right.liquidity?.usd) || 0) - (numberOrNull(left.liquidity?.usd) || 0))
      const candidate = tokenPairs.map((pair) => candidateFromPair(profile, pair)).find(Boolean)
      if (!candidate) continue
      const key = `${chainId}:${profileAddress}`
      const existing = candidatesByToken.get(key)
      if (!existing || (candidate.momentumScore ?? -1) > (existing.momentumScore ?? -1)) candidatesByToken.set(key, candidate)
    }
  }

  const candidates = [...candidatesByToken.values()]
    .filter(shouldRetainMemecoin)
    .sort((left, right) =>
      (right.qualityScore ?? -1) - (left.qualityScore ?? -1)
      || (right.momentumScore ?? -1) - (left.momentumScore ?? -1))
  const coins = await reviewCandidates(candidates, limit, false)
  cachedCoins = coins
  cachedAt = Date.now()
  return coins
}

async function updateNewPairs(limit) {
  const geckoResults = (async () => {
    const results = []
    for (let offset = 0; offset < geckoDiscoveryChains.length; offset += 2) {
      const batch = geckoDiscoveryChains.slice(offset, offset + 2)
      results.push(...await Promise.allSettled(batch.map((chainId) => fetchGeckoNewPoolCandidates(chainId))))
    }
    return results
  })()
  const [results, dexResult] = await Promise.all([
    geckoResults,
    fetchDexLatestProfileCandidates().catch(() => ({
      available: false,
      candidates: [],
      warnings: ['DexScreener latest-profile discovery for Solana, BNB, and Robinhood is temporarily unavailable.'],
    })),
  ])
  const successfulResults = results.filter((result) => result.status === 'fulfilled' && result.value.available)
  if (successfulResults.length === 0 && !dexResult.available) {
    throw new Error('Latest-pool discovery is unavailable from all supported networks.')
  }

  const providerWarnings = [
    ...results
      .map((result, index) => result.status === 'rejected'
        ? `Latest-pool data is unavailable for ${chainNames[geckoDiscoveryChains[index]]}: ${result.reason instanceof Error ? result.reason.message : 'provider error'}`
        : result.value.available ? null : `Latest-pool data is unavailable for ${chainNames[geckoDiscoveryChains[index]]}: ${result.value.warnings.join(' ')}`)
      .filter(Boolean),
    ...successfulResults.flatMap((result) => result.value.warnings),
    ...dexResult.warnings,
  ]
  const geckoRateLimited = providerWarnings.some((warning) => /geckoterminal.*rate.limit|returned 429/i.test(warning))
  const geckoUnavailable = providerWarnings.some((warning) => /latest-pool/i.test(warning))
  const dexUnavailable = providerWarnings.some((warning) => /dexscreener/i.test(warning))
  cachedNewPairWarnings = [
    geckoRateLimited
      ? 'GeckoTerminal is rate-limiting requests. Available pairs remain visible; discovery will retry automatically after cooldown.'
      : geckoUnavailable
        ? 'Some GeckoTerminal feeds could not refresh. Available provider data remains visible; discovery will retry automatically.'
        : null,
    dexUnavailable
      ? 'Some DexScreener discovery sources are unavailable; available GeckoTerminal pairs remain visible.'
      : null,
  ].filter(Boolean)

  const candidatesByToken = new Map()
  for (const result of successfulResults) {
    for (const candidate of result.value.candidates) {
      const key = `${candidate.chainId}:${normalizeTokenAddress(candidate.chainId, candidate.address)}`
      const existing = candidatesByToken.get(key)
      if (!existing || candidate.pairCreatedAt > existing.pairCreatedAt) candidatesByToken.set(key, candidate)
    }
  }
  for (const candidate of dexResult.candidates) {
    const key = `${candidate.chainId}:${normalizeTokenAddress(candidate.chainId, candidate.address)}`
    const existing = candidatesByToken.get(key)
    if (!existing || candidate.pairCreatedAt > existing.pairCreatedAt) candidatesByToken.set(key, candidate)
  }
  const reviewedCoins = await reviewCandidates([...candidatesByToken.values()], maxNewPairCoins, true)
  const qualityQualifiedCoins = reviewedCoins.filter(shouldRetainMemecoin)
  const groupedCoins = new Map()
  for (const coin of qualityQualifiedCoins) {
    if (!groupedCoins.has(coin.chainId)) groupedCoins.set(coin.chainId, [])
    groupedCoins.get(coin.chainId).push(coin)
  }
  for (const coinsForChain of groupedCoins.values()) {
    coinsForChain.sort((left, right) => right.pairCreatedAt - left.pairCreatedAt)
  }
  const coins = []
  for (const [chainId, target] of Object.entries(newPairChainTargets)) {
    const chainCoins = groupedCoins.get(chainId) || []
    coins.push(...chainCoins.splice(0, target))
    groupedCoins.delete(chainId)
  }
  const remainingCoins = [...groupedCoins.values()].flat()
    .sort((left, right) => right.pairCreatedAt - left.pairCreatedAt)
  coins.push(...remainingCoins.slice(0, Math.max(0, maxNewPairCoins - coins.length)))
  cachedNewPairs = providerWarnings.length && cachedNewPairs
    ? mergePartialPairFeed(coins, cachedNewPairs, Date.now(), newPoolMaxAgeMs, maxNewPairCoins)
    : coins
  cachedNewPairsAt = Date.now()
  return cachedNewPairs.slice(0, Math.min(Math.max(Number(limit) || maxNewPairCoins, 1), maxNewPairCoins))
}

export async function getPromotedMarketSnapshot(address) {
  const tokenAddress = normalizeTokenAddress('solana', address)
  const key = `solana:${tokenAddress}`
  const cached = promotedMarketSnapshotCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.snapshot

  let pending = pendingPromotedMarketSnapshots.get(key)
  if (!pending) {
    pending = (async () => {
      const response = await fetchJson(`${pairsUrl}solana/${encodeURIComponent(tokenAddress)}`)
      const pairs = Array.isArray(response) ? response : []
      const matchingPairs = pairs.filter((pair) => String(pair.chainId || '').toLowerCase() === 'solana'
        && [pair.baseToken?.address, pair.quoteToken?.address]
          .some((candidate) => normalizeTokenAddress('solana', candidate) === tokenAddress))
      const profile = { tokenAddress, promoted: false }
      const candidates = matchingPairs
        .map((pair) => candidateFromPair(profile, pair, true, true))
        .filter(Boolean)
        .sort((left, right) => (right.liquidityUsd ?? -1) - (left.liquidityUsd ?? -1))
      const candidate = candidates[0]
      if (!candidate) return null

      const risk = summarizeMarketRisk(candidate)
      const riskAdjustment = { clear: 4, caution: -4, limited: -8, danger: -20, critical: -30 }[risk.level] || 0
      const score = candidate.qualityScore === null
        ? null
        : Math.max(0, Math.min(100, Math.round((candidate.qualityScore + riskAdjustment) * 10) / 10))
      const { _pair, ...snapshot } = candidate
      return {
        ...snapshot,
        qualityScore: score,
        qualityTier: score === null ? 'INSUFFICIENT' : score >= 70 ? 'STRONG' : score >= 55 ? 'WATCH' : 'EARLY',
        qualityReasons: score === null
          ? candidate.qualityReasons
          : [...candidate.qualityReasons, `Automated review status: ${risk.label}.`],
        risk,
      }
    })()
    pendingPromotedMarketSnapshots.set(key, pending)
  }

  try {
    const snapshot = await pending
    if (!promotedMarketSnapshotCache.has(key) && promotedMarketSnapshotCache.size >= 500) {
      const oldestKey = promotedMarketSnapshotCache.keys().next().value
      if (oldestKey) promotedMarketSnapshotCache.delete(oldestKey)
    }
    promotedMarketSnapshotCache.set(key, {
      snapshot,
      expiresAt: Date.now() + promotedMarketSnapshotCacheTtlMs,
    })
    return snapshot
  } finally {
    if (pendingPromotedMarketSnapshots.get(key) === pending) pendingPromotedMarketSnapshots.delete(key)
  }
}

export async function refreshTrackedMemecoins(input) {
  if (!Array.isArray(input)) return []
  const requested = [...new Map(input.slice(0, 50)
    .filter((item) => item && /^[a-z0-9][a-z0-9-]{0,39}$/.test(String(item.chainId || '').toLowerCase())
      && typeof item.address === 'string'
      && (String(item.chainId).toLowerCase() === 'sui' ? isValidSuiTokenAddress(item.address) : item.address.length > 0 && item.address.length <= 64))
    .map((item) => {
      const chainId = String(item.chainId).toLowerCase()
      const address = item.address.trim()
      return [`${chainId}:${normalizeTokenAddress(chainId, address)}`, { chainId, address }]
    })).values()]
  if (requested.length === 0) return []

  const groups = new Map()
  for (const token of requested) {
    if (!groups.has(token.chainId)) groups.set(token.chainId, [])
    groups.get(token.chainId).push(token)
  }

  const pairJobs = []
  for (const [chainId, tokens] of groups) {
    for (let offset = 0; offset < tokens.length; offset += 30) {
      const chunk = tokens.slice(offset, offset + 30)
      pairJobs.push((async () => {
        const addresses = chunk.map((token) => encodeURIComponent(token.address)).join(',')
        try {
          const response = await fetchJson(`${pairsUrl}${encodeURIComponent(chainId)}/${addresses}`)
          return { chainId, tokens: chunk, pairs: Array.isArray(response) ? response : [] }
        } catch {
          return { chainId, tokens: chunk, pairs: [] }
        }
      })())
    }
  }

  const pairResults = await Promise.all(pairJobs)
  const marketByAddress = new Map()
  for (const { chainId, tokens, pairs } of pairResults) {
    for (const token of tokens) {
      const tokenAddress = normalizeTokenAddress(chainId, token.address)
      const matches = pairs.filter((pair) => pair.chainId === chainId
        && [pair.baseToken?.address, pair.quoteToken?.address].some((address) => normalizeTokenAddress(chainId, address) === tokenAddress))
      matches.sort((left, right) => (numberOrNull(right.liquidity?.usd) || 0) - (numberOrNull(left.liquidity?.usd) || 0))
      const pair = matches[0]
      if (!pair) continue

      const change24h = numberOrNull(pair.priceChange?.h24)
      const liquidityUsd = numberOrNull(pair.liquidity?.usd)
      const volume24h = numberOrNull(pair.volume?.h24)
      const buys24h = numberOrNull(pair.txns?.h24?.buys) || 0
      const sells24h = numberOrNull(pair.txns?.h24?.sells) || 0
      marketByAddress.set(`${chainId}:${tokenAddress}`, {
        priceUsd: numberOrNull(pair.priceUsd),
        change24h,
        liquidityUsd,
        volume24h,
        buys24h,
        sells24h,
        pairUrl: pair.url || '',
        dex: pair.dexId || 'DEX',
        marketStatus: change24h !== null && change24h <= dumpThreshold24h ? 'BEARISH' : liquidityUsd !== null && liquidityUsd < minimumLiquidityUsd ? 'THIN LIQUIDITY' : 'LIVE',
        marketUpdatedAt: new Date().toISOString(),
      })
    }
  }

  return requested.map((token) => ({
    chainId: token.chainId,
    address: token.address,
    ...(marketByAddress.get(`${token.chainId}:${normalizeTokenAddress(token.chainId, token.address)}`) || { marketStatus: 'UNAVAILABLE' }),
  }))
}

function startOfUtcWeek(timestamp) {
  const date = new Date(timestamp)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.getTime()
}

const maxChartCandlePriceRangeRatio = 1_000
const maxRecentCandleToSpotRatio = 1_000

function isUsableOhlcPoint(point, livePrice = null, intervalMs = 0) {
  const prices = [point.open, point.high, point.low, point.close, point.priceUsd]
  if (!Number.isFinite(point.timestamp) || point.timestamp <= 0) return false
  if (prices.some((price) => !Number.isFinite(price) || price <= 0)) return false
  if (!Number.isFinite(point.volumeUsd) || point.volumeUsd < 0) return false
  if (point.high < Math.max(point.open, point.close) || point.low > Math.min(point.open, point.close)) return false
  const rangeRatio = point.high / point.low
  if (!Number.isFinite(rangeRatio) || rangeRatio > maxChartCandlePriceRangeRatio) return false
  if (!Number.isFinite(livePrice) || livePrice <= 0 || intervalMs <= 0) return true
  const isRecent = point.timestamp + intervalMs >= Date.now() - intervalMs * 3
  return !isRecent || (point.high <= livePrice * maxRecentCandleToSpotRatio
    && point.low >= livePrice / maxRecentCandleToSpotRatio)
}

function aggregateCandles(points, intervalSeconds, calendarMonth = false, calendarWeek = false) {
  const candles = new Map()
  for (const point of points) {
    const date = new Date(point.timestamp)
    const bucket = calendarMonth
      ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
      : calendarWeek
        ? startOfUtcWeek(point.timestamp)
        : Math.floor(point.timestamp / (intervalSeconds * 1000)) * intervalSeconds * 1000
    const candle = candles.get(bucket)
    if (candle) {
      candle.high = Math.max(candle.high, point.high)
      candle.low = Math.min(candle.low, point.low)
      candle.close = point.close
      candle.priceUsd = point.close
      candle.volumeUsd += point.volumeUsd
    } else {
      candles.set(bucket, { ...point, timestamp: bucket })
    }
  }
  return [...candles.values()].sort((left, right) => left.timestamp - right.timestamp)
}

function mergeTrackedChartPoints(providerPoints, trackedPoints) {
  const pointsByTimestamp = new Map(providerPoints.map((point) => [point.timestamp, point]))
  for (const point of trackedPoints) {
    const existing = pointsByTimestamp.get(point.timestamp)
    if (!existing) {
      pointsByTimestamp.set(point.timestamp, point)
      continue
    }
    pointsByTimestamp.set(point.timestamp, {
      ...existing,
      high: Math.max(existing.high, point.high),
      low: Math.min(existing.low, point.low),
      close: point.close,
      priceUsd: point.close,
      marketCapUsd: point.marketCapUsd ?? existing.marketCapUsd,
    })
  }
  return [...pointsByTimestamp.values()].sort((left, right) => left.timestamp - right.timestamp)
}

const chartIntervals = {
  '5s': { timeframe: null, baseSeconds: 5, intervalSeconds: 5, baseLimit: 60, displayLimit: 60 },
  '15s': { timeframe: null, baseSeconds: 15, intervalSeconds: 15, baseLimit: 60, displayLimit: 60 },
  '30s': { timeframe: null, baseSeconds: 30, intervalSeconds: 30, baseLimit: 60, displayLimit: 60 },
  '1m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 60, baseLimit: 1000, displayLimit: 10000 },
  '5m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 300, baseLimit: 1000, displayLimit: 5000 },
  '15m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 900, baseLimit: 1000, displayLimit: 5000 },
  '30m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 1800, baseLimit: 1000, displayLimit: 5000 },
  '1h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 3600, baseLimit: 1000, displayLimit: 5000 },
  '2h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 7200, baseLimit: 1000, displayLimit: 5000 },
  '3h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 10800, baseLimit: 1000, displayLimit: 5000 },
  '5h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 18000, baseLimit: 1000, displayLimit: 5000 },
  '8h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 28800, baseLimit: 1000, displayLimit: 5000 },
  '1d': { timeframe: 'day', baseSeconds: 86400, intervalSeconds: 86400, baseLimit: 1000, displayLimit: 5000 },
  '1w': { timeframe: 'day', baseSeconds: 86400, intervalSeconds: 604800, baseLimit: 1000, displayLimit: 5000, calendarWeek: true },
  '1mo': { timeframe: 'day', baseSeconds: 86400, intervalSeconds: 2592000, baseLimit: 1000, displayLimit: 5000, calendarMonth: true },
}

async function fetchHistoricalOhlcv(chartUrl, chartConfig, pairCreatedAt, state) {
  const createdAt = numberOrNull(pairCreatedAt)
  const createdAtMs = createdAt === null ? null : createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
  const pageDurationMs = chartConfig.baseSeconds * chartConfig.baseLimit * 1000
  const requiredPages = createdAtMs === null
    ? 1
    : Math.ceil(Math.max(0, Date.now() - createdAtMs) / pageDurationMs)
  const maxOutputPages = Math.ceil(
    (chartConfig.displayLimit * chartConfig.intervalSeconds) / (chartConfig.baseSeconds * chartConfig.baseLimit),
  )
  const pageLimit = Math.min(maxHistoricalChartPages, maxOutputPages, Math.max(1, requiredPages))
  let fetchedPages = 0
  while (!state.complete && state.pagesFetched < pageLimit && fetchedPages < chartHistoryPagesPerRefresh) {
    const pageUrl = new URL(chartUrl)
    if (state.beforeTimestamp !== null) pageUrl.searchParams.set('before_timestamp', String(state.beforeTimestamp))
    let response
    try {
      response = await fetchJson(pageUrl.toString())
    } catch (error) {
      if (state.rowsByTimestamp.size === 0) throw error
      state.partial = true
      break
    }
    const rows = response.data?.attributes?.ohlcv_list
    if (!Array.isArray(rows) || rows.length === 0) {
      state.complete = true
      break
    }

    let oldestTimestamp = Number.POSITIVE_INFINITY
    for (const row of rows) {
      const timestamp = Array.isArray(row) ? Number(row[0]) : Number.NaN
      if (!Number.isFinite(timestamp) || timestamp <= 0) continue
      oldestTimestamp = Math.min(oldestTimestamp, timestamp)
      if (!state.rowsByTimestamp.has(timestamp)) state.rowsByTimestamp.set(timestamp, row)
    }
    state.pagesFetched += 1
    fetchedPages += 1

    const reachedLaunch = createdAtMs !== null && oldestTimestamp * 1000 <= createdAtMs
    if (rows.length < chartConfig.baseLimit || reachedLaunch || !Number.isFinite(oldestTimestamp)) {
      state.complete = true
      if (createdAtMs !== null && Number.isFinite(oldestTimestamp) && oldestTimestamp * 1000 > createdAtMs) {
        state.partial = true
      }
      if (reachedLaunch) state.partial = false
      break
    }

    const nextBeforeTimestamp = Math.floor(oldestTimestamp) - 1
    if (state.beforeTimestamp !== null && nextBeforeTimestamp >= state.beforeTimestamp) {
      state.complete = true
      break
    }
    state.beforeTimestamp = nextBeforeTimestamp
  }
  if (createdAtMs !== null && state.rowsByTimestamp.size > 0 && !state.complete) {
    let earliestTimestamp = Number.POSITIVE_INFINITY
    for (const timestamp of state.rowsByTimestamp.keys()) earliestTimestamp = Math.min(earliestTimestamp, timestamp)
    if (earliestTimestamp * 1000 > createdAtMs) state.partial = true
  }
  if (state.pagesFetched >= pageLimit && requiredPages > state.pagesFetched) state.partial = true
  if (state.pagesFetched >= pageLimit) state.complete = true

  return {
    data: { attributes: { ohlcv_list: [...state.rowsByTimestamp.values()] } },
    partial: state.partial,
  }
}

function getDetailSecurityScan(chainId, address, pair) {
  const key = `${chainId}:${normalizeTokenAddress(chainId, address)}`
  const cached = detailSecurityCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.report)

  let pending = pendingDetailSecurity.get(key)
  if (!pending) {
    pending = scanContract(address, { marketPairs: [pair] }).then((report) => {
      if (!detailSecurityCache.has(key) && detailSecurityCache.size >= maxDetailSecurityCacheEntries) {
        const oldestKey = detailSecurityCache.keys().next().value
        if (oldestKey) detailSecurityCache.delete(oldestKey)
      }
      detailSecurityCache.set(key, { report, expiresAt: Date.now() + detailSecurityCacheTtlMs })
      return report
    }).finally(() => {
      if (pendingDetailSecurity.get(key) === pending) pendingDetailSecurity.delete(key)
    })
    pendingDetailSecurity.set(key, pending)
  }
  return pending
}

export async function getTrendingMemecoinDetails(
  chainId,
  address,
  interval = '1h',
  { includeSecurity = true, recordQuote = true } = {},
) {
  const pairs = await fetchJson(`${pairsUrl}${encodeURIComponent(chainId)}/${encodeURIComponent(address)}`)
  const tokenAddress = normalizeTokenAddress(chainId, address)
  const matchingPairs = (Array.isArray(pairs) ? pairs : []).filter((pair) => pair.chainId === chainId
    && [pair.baseToken?.address, pair.quoteToken?.address].some((candidate) => normalizeTokenAddress(chainId, candidate) === tokenAddress))
  matchingPairs.sort((left, right) => (numberOrNull(right.liquidity?.usd) || 0) - (numberOrNull(left.liquidity?.usd) || 0))
  const pair = matchingPairs[0]
  if (!pair) return null
  const scanPromise = !includeSecurity || chainId === 'sui'
    ? Promise.resolve(null)
    : getDetailSecurityScan(chainId, address, pair)
  let serverTrackingConfigured = false
  let serverTrackingUnavailable = false
  if (recordQuote) {
    try {
      const tracking = await recordViewedMarketQuote(
        chainId,
        tokenAddress,
        numberOrNull(pair.priceUsd),
        numberOrNull(pair.marketCap),
      )
      serverTrackingConfigured = tracking.configured
    } catch (error) {
      serverTrackingUnavailable = true
      console.warn(`Could not save server chart history for ${chainId}:${tokenAddress}: ${error.message}`)
    }
  }

  let chartPoints = []
  let filteredChartPointCount = 0
  const chartConfig = chartIntervals[interval] || chartIntervals['1h']
  const chartPairs = matchingPairs.filter((candidate) =>
    geckoTerminalNetworks[candidate.chainId] && candidate.pairAddress).slice(0, 3)
  let chartHistoryStatus = !chartConfig.timeframe
    ? 'live-only'
    : chartPairs.length ? 'loading' : 'unsupported'
  let historyPool = pair
  let baseChartPoints = []
  if (chartConfig.timeframe) {
    const fetchFromChartPools = async (candidates) => {
      for (const candidate of candidates) {
        const network = geckoTerminalNetworks[candidate.chainId]
        const poolAddress = String(candidate.pairAddress)
        const tokenSide = candidate._chartTokenSide
          || (normalizeTokenAddress(chainId, candidate.baseToken?.address) === tokenAddress ? 'base' : 'quote')
        const chartUrl = new URL(`https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/pools/${encodeURIComponent(poolAddress)}/ohlcv/${chartConfig.timeframe}`)
        chartUrl.searchParams.set('aggregate', '1')
        chartUrl.searchParams.set('limit', String(chartConfig.baseLimit))
        chartUrl.searchParams.set('currency', 'usd')
        chartUrl.searchParams.set('token', tokenSide)
        const cacheKey = `${candidate.chainId}:${poolAddress}:${tokenSide}:${chartConfig.timeframe}`
        baseChartPoints = chartPointsCache.get(cacheKey) || []
        try {
          let cached = chartDataCache.get(cacheKey)
          if (!cached || cached.expiresAt <= Date.now()) {
            let fetchState = chartHistoryFetchStates.get(cacheKey)
            if (!fetchState) {
              if (chartHistoryFetchStates.size >= maxChartPointCacheEntries) {
                const oldestKey = chartHistoryFetchStates.keys().next().value
                if (oldestKey) chartHistoryFetchStates.delete(oldestKey)
              }
              fetchState = {
                rowsByTimestamp: new Map(),
                beforeTimestamp: null,
                pagesFetched: 0,
                complete: false,
                partial: false,
              }
              chartHistoryFetchStates.set(cacheKey, fetchState)
            }
            const promise = fetchHistoricalOhlcv(chartUrl, chartConfig, candidate.pairCreatedAt, fetchState)
            cached = { expiresAt: Date.now() + chartCacheTtlMs, promise }
            chartDataCache.set(cacheKey, cached)
          }
          const chart = await cached.promise
          const rows = chart.data?.attributes?.ohlcv_list
          const rawPointCount = Array.isArray(rows) ? rows.length : 0
          const parsedPoints = Array.isArray(rows)
            ? rows.filter((row) => Array.isArray(row) && row.length >= 5
              && row.slice(0, 5).every((value) => Number.isFinite(Number(value)))
              && Number(row[0]) > 0
              && row.slice(1, 5).every((value) => Number(value) > 0))
              .map((row) => ({
                timestamp: Number(row[0]) * 1000,
                open: Number(row[1]),
                high: Number(row[2]),
                low: Number(row[3]),
                close: Number(row[4]),
                priceUsd: Number(row[4]),
                volumeUsd: numberOrNull(row[5]) || 0,
              }))
              .sort((left, right) => left.timestamp - right.timestamp)
            : []
          const fetchedPoints = parsedPoints.filter(isUsableOhlcPoint)
          filteredChartPointCount += rawPointCount - fetchedPoints.length
          if (fetchedPoints.length > 0) {
            chartHistoryStatus = chart.partial ? 'partial' : 'available'
            historyPool = candidate
            baseChartPoints = fetchedPoints
            if (!chartPointsCache.has(cacheKey) && chartPointsCache.size >= maxChartPointCacheEntries) {
              const oldestKey = chartPointsCache.keys().next().value
              if (oldestKey) chartPointsCache.delete(oldestKey)
            }
            chartPointsCache.set(cacheKey, fetchedPoints)
          } else {
            chartHistoryStatus = baseChartPoints.length ? 'stale' : 'no-data'
          }
        } catch (error) {
          console.warn(`GeckoTerminal chart history failed for ${chainId}:${poolAddress}: ${error.message}`)
          baseChartPoints = chartPointsCache.get(cacheKey) || []
          chartHistoryStatus = baseChartPoints.length
            ? 'stale'
            : error?.status === 429 ? 'rate-limited' : 'provider-unavailable'
        }
        chartPoints = baseChartPoints.filter(isUsableOhlcPoint)
        if (chartPoints.length) historyPool = candidate
        if (chartPoints.length || chartHistoryStatus === 'rate-limited') return
      }
    }

    await fetchFromChartPools(chartPairs)
    if (!chartPoints.length && chartHistoryStatus !== 'rate-limited') {
      try {
        const discoveredPools = await fetchGeckoTokenPools(chainId, tokenAddress)
        const knownPoolAddresses = new Set(chartPairs.map((candidate) => String(candidate.pairAddress).toLowerCase()))
        const fallbackPools = discoveredPools.filter((candidate) =>
          !knownPoolAddresses.has(candidate.pairAddress.toLowerCase()))
        if (fallbackPools.length) {
          await fetchFromChartPools(fallbackPools)
        } else if (!chartPairs.length) {
          chartHistoryStatus = 'no-data'
        }
      } catch (error) {
        console.warn(`GeckoTerminal pool lookup failed for ${chainId}:${tokenAddress}: ${error.message}`)
        chartHistoryStatus = error?.status === 429 ? 'rate-limited' : 'provider-unavailable'
      }
    }

    filteredChartPointCount += baseChartPoints.length - chartPoints.length
    if (chartConfig.intervalSeconds !== chartConfig.baseSeconds || chartConfig.calendarMonth || chartConfig.calendarWeek) {
      chartPoints = aggregateCandles(chartPoints, chartConfig.intervalSeconds, chartConfig.calendarMonth, chartConfig.calendarWeek)
    }
    const livePrice = numberOrNull(pair.priceUsd)
    const createdAt = numberOrNull(historyPool.pairCreatedAt)
    const createdAtMs = createdAt === null ? null : createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
    const beforeSpotFilterCount = chartPoints.length
    chartPoints = chartPoints.filter((point) =>
      isUsableOhlcPoint(point, livePrice, chartConfig.intervalSeconds * 1000)
      && (createdAtMs === null || point.timestamp >= createdAtMs))
    filteredChartPointCount += beforeSpotFilterCount - chartPoints.length
    chartPoints = chartPoints.slice(-chartConfig.displayLimit)
  }

  let serverHistoryPoints = []
  if (chartConfig.timeframe) {
    try {
      const history = await getServerTrackedMarketHistory(chainId, tokenAddress, interval)
      serverTrackingConfigured = history.configured
      serverHistoryPoints = history.points
    } catch (error) {
      serverTrackingUnavailable = true
      console.warn(`Could not read server chart history for ${chainId}:${tokenAddress}: ${error.message}`)
    }

    const hasProviderHistory = chartPoints.length > 0
    const createdAt = numberOrNull(pair.pairCreatedAt)
    const createdAtMs = createdAt === null ? null : createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
    serverHistoryPoints = createdAtMs === null
      ? serverHistoryPoints
      : serverHistoryPoints.filter((point) => point.timestamp >= createdAtMs)
    chartPoints = mergeTrackedChartPoints(chartPoints, serverHistoryPoints)
    const livePrice = numberOrNull(pair.priceUsd)
    const beforeSpotFilterCount = chartPoints.length
    chartPoints = chartPoints.filter((point) =>
      isUsableOhlcPoint(point, livePrice, chartConfig.intervalSeconds * 1000))
    filteredChartPointCount += beforeSpotFilterCount - chartPoints.length
    chartPoints = chartPoints.slice(-chartConfig.displayLimit)

    if (!hasProviderHistory && serverHistoryPoints.length > 0) {
      chartHistoryStatus = 'tracked'
    } else if (!hasProviderHistory && (serverTrackingUnavailable || !serverTrackingConfigured)) {
      chartHistoryStatus = 'tracking-unavailable'
    } else if (!hasProviderHistory && serverTrackingConfigured
      && ['loading', 'unsupported', 'no-data'].includes(chartHistoryStatus)) {
      chartHistoryStatus = 'tracking-pending'
    }
  }
  const historySource = chartPoints.length === 0
    ? null
    : serverHistoryPoints.length > 0
      ? chartHistoryStatus === 'tracked' ? 'server-tracking' : 'gecko-terminal+server-tracking'
      : 'gecko-terminal'

  const token = [pair.baseToken, pair.quoteToken].find((item) =>
    normalizeTokenAddress(chainId, item?.address) === tokenAddress)
  const createdAt = numberOrNull(pair.pairCreatedAt)
  const scan = await scanPromise
  const holderCount = scan?.security.holderCount ?? null
  const holderCountSource = holderCount === null ? null : scan?.security.source ?? null
  const listings = matchingPairs.slice(0, 8).map((listingPair) => {
    const listingCreatedAt = numberOrNull(listingPair.pairCreatedAt)
    return {
      dex: listingPair.dexId || 'DEX',
      pairAddress: String(listingPair.pairAddress || ''),
      pairUrl: listingPair.url || '',
      liquidityUsd: numberOrNull(listingPair.liquidity?.usd),
      pairCreatedAt: listingCreatedAt === null ? null : listingCreatedAt < 1_000_000_000_000 ? listingCreatedAt * 1000 : listingCreatedAt,
    }
  })
  return {
    token: { name: token?.name || 'Unknown token', symbol: token?.symbol || '—' },
    market: {
      priceUsd: numberOrNull(pair.priceUsd),
      marketCapUsd: numberOrNull(pair.marketCap),
      fdvUsd: numberOrNull(pair.fdv),
      liquidityUsd: numberOrNull(pair.liquidity?.usd),
      volume24hUsd: numberOrNull(pair.volume?.h24),
      change24h: numberOrNull(pair.priceChange?.h24),
      buys24h: numberOrNull(pair.txns?.h24?.buys),
      sells24h: numberOrNull(pair.txns?.h24?.sells),
      pairCreatedAt: createdAt === null ? null : createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt,
      dex: pair.dexId || 'DEX',
      pairUrl: pair.url || '',
      holderCount,
      holderCountSource,
    },
    holderDistribution: {
      source: scan?.security.available ? scan.security.source : null,
      developerAddress: scan?.security.creatorAddress ?? null,
      developerPercent: scan?.security.developerPercent ?? null,
      holders: scan?.security.holders ?? [],
    },
    listings,
    chart: {
      interval,
      points: chartPoints,
      filteredPointCount: filteredChartPointCount,
      historyStartAt: chartPoints[0]?.timestamp ?? null,
      historyStatus: chartHistoryStatus,
      historySource,
    },
  }
}

async function getTrendingFeed(limit, includeAllPairs) {
  const maximum = includeAllPairs ? maxNewPairCoins : maxTrendingCoins
  const safeLimit = Math.min(Math.max(Number(limit) || maximum, 1), maximum)
  const cached = includeAllPairs ? cachedNewPairs : cachedCoins
  const updatedAt = includeAllPairs ? cachedNewPairsAt : cachedAt
  const pending = includeAllPairs ? pendingNewPairsUpdate : pendingUpdate
  const feedCacheTtlMs = includeAllPairs ? pairRefreshTtlMs : cacheTtlMs
  if (cached && Date.now() - updatedAt < feedCacheTtlMs) {
    return {
      coins: cached.slice(0, safeLimit),
      updatedAt: new Date(updatedAt).toISOString(),
      stale: false,
      warnings: includeAllPairs ? cachedNewPairWarnings : [],
    }
  }
  if (pending) {
    try {
      const coins = await pending
      const cacheTime = includeAllPairs ? cachedNewPairsAt : cachedAt
      return {
        coins: coins.slice(0, safeLimit),
        updatedAt: new Date(cacheTime).toISOString(),
        stale: false,
        warnings: includeAllPairs ? cachedNewPairWarnings : [],
      }
    } catch (error) {
      const fallbackCoins = includeAllPairs ? cachedNewPairs : cachedCoins
      const fallbackTime = includeAllPairs ? cachedNewPairsAt : cachedAt
      if (fallbackCoins && Date.now() - fallbackTime < staleCacheTtlMs) {
        return {
          coins: fallbackCoins.slice(0, safeLimit),
          updatedAt: new Date(fallbackTime).toISOString(),
          stale: true,
          warnings: includeAllPairs ? cachedNewPairWarnings : [],
        }
      }
      throw error
    }
  }

  const update = includeAllPairs ? updateNewPairs(maxNewPairCoins) : updateTrendingCoins(maxTrendingCoins)
  if (includeAllPairs) pendingNewPairsUpdate = update
  else pendingUpdate = update
  try {
    const coins = await update
    const cacheTime = includeAllPairs ? cachedNewPairsAt : cachedAt
    return {
      coins: coins.slice(0, safeLimit),
      updatedAt: new Date(cacheTime).toISOString(),
      stale: false,
      warnings: includeAllPairs ? cachedNewPairWarnings : [],
    }
  } catch (error) {
    const fallbackCoins = includeAllPairs ? cachedNewPairs : cachedCoins
    const fallbackTime = includeAllPairs ? cachedNewPairsAt : cachedAt
    if (fallbackCoins && Date.now() - fallbackTime < staleCacheTtlMs) {
      return {
        coins: fallbackCoins.slice(0, safeLimit),
        updatedAt: new Date(fallbackTime).toISOString(),
        stale: true,
        warnings: includeAllPairs ? cachedNewPairWarnings : [],
      }
    }
    throw error
  } finally {
    if (includeAllPairs) pendingNewPairsUpdate = null
    else pendingUpdate = null
  }
}

export async function getTrendingMemecoins(limit = maxTrendingCoins) {
  return getTrendingFeed(limit, false)
}

export async function getNewPairs(limit = maxNewPairCoins) {
  return getTrendingFeed(limit, true)
}