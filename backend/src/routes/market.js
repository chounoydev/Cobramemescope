import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { getMarket, getMarketCoinDetails } from '../services/marketData.js'
import { getNewPairs, getPromotedMarketSnapshot, getTrendingMemecoinDetails, getTrendingMemecoins, refreshTrackedMemecoins } from '../services/trendingMemecoins.js'
import { getActivePromotions } from '../services/promotions.js'
import { listCommunityTrackedTokens } from '../services/adminChat.js'

const router = Router()
const trendingLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false })
const detailsLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false })
const coinDetailsLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false })
const watchlistMarketLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false })

function parseLimit(value, defaultValue, maximum) {
  if (value === undefined) return defaultValue
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null
  return Math.min(parsed, maximum)
}

function marketCoinKey(coin) {
  const chainId = String(coin?.chainId || '').trim().toLowerCase()
  const rawAddress = String(coin?.address || '').trim()
  const address = chainId === 'solana' || chainId === 'sui' ? rawAddress : rawAddress.toLowerCase()
  return chainId && address ? `${chainId}:${address}` : ''
}

async function getFeedPromotions(warnings) {
  if (!process.env.DATABASE_URL) return []
  try {
    return await getActivePromotions()
  } catch (error) {
    console.warn('Market feed could not load paid promotion metadata:', error.message)
    warnings.push(`Paid promotion metadata is temporarily unavailable: ${error.message}`)
    return []
  }
}

function meetsSolanaQualityRule(coin) {
  if (coin?.risk?.level === 'danger' || coin?.risk?.level === 'critical') return false
  if (typeof coin?.marketCapUsd === 'number' && coin.marketCapUsd > 0 && coin.marketCapUsd < 20_000) return false
  if (typeof coin?.qualityScore === 'number'
    && coin.qualityScore < 50
    && typeof coin?.marketCapUsd === 'number'
    && coin.marketCapUsd > 0
    && coin.marketCapUsd < 50_000) return false
  return true
}

function mapPromotedToken(token, rank, existingCoin) {
  return {
    ...existingCoin,
    rank,
    address: token.address,
    chainId: 'solana',
    chain: 'Solana',
    name: token.name || existingCoin?.name || 'Unknown token',
    symbol: token.symbol || existingCoin?.symbol || '—',
    image: token.image || existingCoin?.image || '',
    pairUrl: existingCoin?.pairUrl || '',
    dex: existingCoin?.dex || 'Cobra Promotion',
    ageHours: existingCoin?.ageHours ?? null,
    pairCreatedAt: existingCoin?.pairCreatedAt ?? null,
    priceUsd: existingCoin?.priceUsd ?? null,
    marketCapUsd: existingCoin?.marketCapUsd ?? null,
    change5m: existingCoin?.change5m ?? null,
    change1h: existingCoin?.change1h ?? null,
    change6h: existingCoin?.change6h ?? null,
    change24h: existingCoin?.change24h ?? null,
    liquidityUsd: existingCoin?.liquidityUsd ?? null,
    volume24h: existingCoin?.volume24h ?? null,
    buys24h: existingCoin?.buys24h ?? null,
    sells24h: existingCoin?.sells24h ?? null,
    momentumScore: existingCoin?.momentumScore ?? null,
    qualityScore: existingCoin?.qualityScore ?? null,
    qualityTier: existingCoin?.qualityTier || 'INSUFFICIENT',
    qualityReasons: existingCoin?.qualityReasons || ['Market-feed data is unavailable for this promoted listing.'],
    momentumLabel: 'PROMOTED LISTING',
    promoted: true,
    promotedVerified: true,
    boostAmount: Math.max(existingCoin?.boostAmount || 0, 0.5),
    marketStatus: existingCoin?.marketStatus || 'UNAVAILABLE',
    risk: existingCoin?.risk || { level: 'limited', label: 'INSUFFICIENT DATA', flaggedCount: 0, cautionCount: 0, unknownCount: 1, reasons: ['Promotion does not replace an on-chain security review.'] },
  }
}

function mergePromotedMarketData(existingCoin, snapshot) {
  if (!existingCoin) return snapshot
  const merged = { ...snapshot, ...existingCoin }
  const marketFields = [
    'pairUrl', 'dex', 'ageHours', 'pairCreatedAt', 'priceUsd', 'marketCapUsd',
    'change5m', 'change1h', 'change6h', 'change24h', 'liquidityUsd', 'volume24h',
    'buys24h', 'sells24h', 'momentumScore', 'qualityScore', 'qualityTier',
    'qualityReasons', 'marketStatus', 'risk',
  ]
  for (const field of marketFields) {
    if (existingCoin[field] === null || existingCoin[field] === undefined) {
      merged[field] = snapshot[field] ?? existingCoin[field] ?? null
    }
  }
  if ((existingCoin.qualityScore === null || existingCoin.qualityScore === undefined)
    && snapshot.qualityScore !== null && snapshot.qualityScore !== undefined) {
    merged.qualityTier = snapshot.qualityTier
    merged.qualityReasons = snapshot.qualityReasons
  }
  return merged
}

router.post('/trending/watchlist', watchlistMarketLimiter, async (request, response, next) => {
  const tokens = request.body?.tokens
  if (!Array.isArray(tokens) || tokens.length > 50) {
    return response.status(400).json({ error: 'Provide a watchlist array containing no more than 50 tokens.' })
  }
  if (tokens.some((token) => {
    if (!token
      || typeof token.chainId !== 'string'
      || !/^[a-z0-9][a-z0-9-]{0,39}$/i.test(token.chainId.trim())
      || typeof token.address !== 'string'
      || !token.address.trim()
      || token.address.trim().length > 64) return true
    return token.chainId.trim().toLowerCase() === 'sui'
      && !/^0x[0-9a-f]{1,64}::[a-z_][a-z0-9_]*::[a-z_][a-z0-9_]*$/i.test(token.address.trim())
  })) {
    return response.status(400).json({ error: 'Each watchlist token needs a valid chain ID and token address.' })
  }
  try {
    const updates = await refreshTrackedMemecoins(tokens)
    response.set('Cache-Control', 'no-store')
    response.json({ updates, updatedAt: new Date().toISOString() })
  } catch (error) {
    next(error)
  }
})

router.get('/trending/pairs', trendingLimiter, async (request, response, next) => {
  const limit = parseLimit(request.query.limit, 400, 400)
  if (limit === null) return response.status(400).json({ error: 'Limit must be a whole number from 1 to 400.' })

  try {
    const result = await getNewPairs(limit)
    const promotionWarnings = []
    const promoted = await getFeedPromotions(promotionWarnings)
    const promotedKeys = new Set(promoted.map((token) =>
      marketCoinKey({ chainId: 'solana', address: token.address })))
    const coins = result.coins
      .filter((coin) => !promotedKeys.has(marketCoinKey(coin)))
      .slice(0, limit)
      .map((coin, index) => ({ ...coin, rank: index + 1 }))
    response.set('Cache-Control', 'no-store')
    response.json({
      coins,
      updatedAt: result.updatedAt,
      windowDays: 30,
      refreshSeconds: 60,
      stale: result.stale,
      warnings: [...result.warnings, ...promotionWarnings],
    })
  } catch (error) {
    next(error)
  }
})

router.get('/trending/:chainId/:address', detailsLimiter, async (request, response, next) => {
  const chainId = String(request.params.chainId || '').toLowerCase()
  const address = String(request.params.address || '').trim()
  const interval = String(request.query.interval || '1h')
  const chartOnly = request.query.chartOnly === 'true'
  const allowedIntervals = new Set(['5s', '15s', '30s', '1m', '5m', '15m', '30m', '1h', '2h', '3h', '5h', '8h', '1d', '1w', '1mo'])
  const validSuiAddress = chainId === 'sui' && /^0x[0-9a-f]{1,64}::[a-z_][a-z0-9_]*::[a-z_][a-z0-9_]*$/i.test(address)
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(chainId)
    || (chainId === 'sui' ? !validSuiAddress : !address || address.length > 64)) {
    return response.status(400).json({ error: 'Invalid chain or token address.' })
  }
  if (!allowedIntervals.has(interval)) return response.status(400).json({ error: 'Invalid chart interval.' })

  try {
    const details = await getTrendingMemecoinDetails(chainId, address, interval, {
      includeSecurity: !chartOnly,
      recordQuote: !chartOnly,
    })
    if (!details) {
      if (chartOnly) {
        return response.status(404).json({ error: 'No market pair was found for this token.' })
      }
      const promotion = chainId === 'solana'
        ? (await getActivePromotions()).find((token) => token.address === address)
        : null
      if (!promotion) return response.status(404).json({ error: 'No market pair was found for this token.' })
      response.set('Cache-Control', 'no-store')
      return response.json({
        token: { name: promotion.name, symbol: promotion.symbol },
        market: { priceUsd: null, marketCapUsd: null, fdvUsd: null, liquidityUsd: null, volume24hUsd: null, change24h: null, buys24h: null, sells24h: null, pairCreatedAt: promotion.listed_at ? Date.parse(promotion.listed_at) : null, dex: 'Cobra Promotion', pairUrl: '', holderCount: null, holderCountSource: null },
        holderDistribution: { source: null, developerAddress: null, developerPercent: null, holders: [] },
        listings: [],
        chart: { interval, points: [] },
      })
    }
    response.set('Cache-Control', 'no-store')
    if (chartOnly) return response.json({ chart: details.chart })
    response.json(details)
  } catch (error) {
    next(error)
  }
})

router.get('/trending', trendingLimiter, async (request, response, next) => {
  const limit = parseLimit(request.query.limit, 400, 400)
  if (limit === null) return response.status(400).json({ error: 'Limit must be a whole number from 1 to 400.' })

  try {
    const [result, recentPairsResult] = await Promise.all([
      getTrendingMemecoins(limit),
      getNewPairs(limit).then((value) => ({ value }), (error) => ({ error })),
    ])
    const recentPairs = recentPairsResult.value || {
      coins: [],
      updatedAt: result.updatedAt,
      stale: false,
      warnings: [],
    }
    const recentPairsWarnings = recentPairsResult.error
      ? [`Recent-pair discovery is temporarily unavailable: ${recentPairsResult.error instanceof Error ? recentPairsResult.error.message : 'provider error'}`]
      : []
    const databaseAvailable = Boolean(process.env.DATABASE_URL)
    const feedWarnings = []
    const promoted = await getFeedPromotions(feedWarnings)
    const organicByKey = new Map([...recentPairs.coins, ...result.coins].map((coin) => [marketCoinKey(coin), coin]))
    const promotedMarketWarnings = []
    const promotedCoins = await Promise.all(promoted.map(async (token, index) => {
      let existingCoin = organicByKey.get(marketCoinKey({ chainId: 'solana', address: token.address }))
      const needsMarketSnapshot = !existingCoin || [
        existingCoin.priceUsd,
        existingCoin.marketCapUsd,
        existingCoin.change24h,
        existingCoin.liquidityUsd,
        existingCoin.volume24h,
        existingCoin.buys24h,
        existingCoin.sells24h,
        existingCoin.qualityScore,
      ].some((value) => value === null || value === undefined)
      if (needsMarketSnapshot) {
        try {
          const snapshot = await getPromotedMarketSnapshot(token.address)
          if (snapshot) existingCoin = mergePromotedMarketData(existingCoin, snapshot)
          else promotedMarketWarnings.push(`No live market pair is available for promoted token ${token.symbol || token.address}.`)
        } catch (error) {
          promotedMarketWarnings.push(`Live market data could not be refreshed for promoted token ${token.symbol || token.address}: ${error.message}`)
        }
      }
      return mapPromotedToken(token, index + 1, existingCoin)
    }))
    const promotedKeys = new Set(promotedCoins.map(marketCoinKey))
    let communityTokens = []
    if (databaseAvailable) {
      try {
        communityTokens = (await listCommunityTrackedTokens())
          .filter((token) => !promotedKeys.has(marketCoinKey({ chainId: 'solana', address: token.address })))
      } catch (error) {
        console.warn('Market feed could not load community-tracked tokens:', error.message)
        feedWarnings.push(`Community-tracked listings are temporarily unavailable: ${error.message}`)
      }
    }
    const communityCoins = communityTokens.map((token) => ({
      rank: 0,
      address: token.address,
      chainId: 'solana',
      chain: 'Solana',
      name: 'Community memecoin',
      symbol: 'COMMUNITY',
      image: '',
      pairUrl: '',
      dex: 'Cobra Community',
      ageHours: null,
      priceUsd: null,
      marketCap: null,
      marketCapUsd: null,
      change5m: null,
      change1h: null,
      change6h: null,
      change24h: null,
      liquidityUsd: null,
      volume24h: null,
      buys24h: null,
      sells24h: null,
      momentumScore: null,
      qualityScore: null,
      qualityTier: 'INSUFFICIENT',
      qualityReasons: ['Market-feed data is unavailable for this community-tracked token.'],
      momentumLabel: 'CHAT TRACKED',
      communityTracked: true,
      marketStatus: 'TRACKING',
      risk: { level: 'limited', label: 'INSUFFICIENT DATA', flaggedCount: 0, cautionCount: 0, unknownCount: 1, reasons: ['Contract detected from public community chat. Verify the mint address.'] },
    }))
    const includedKeys = new Set()
    const curatedCoins = [...promotedCoins, ...communityCoins].filter((coin) => {
      const key = marketCoinKey(coin)
      if (!key || includedKeys.has(key) || (!coin.promotedVerified && !meetsSolanaQualityRule(coin))) return false
      includedKeys.add(key)
      return true
    })
    const organicCoins = [...recentPairs.coins, ...result.coins].filter((coin) => {
      const key = marketCoinKey(coin)
      if (!key || includedKeys.has(key) || !meetsSolanaQualityRule(coin)) return false
      includedKeys.add(key)
      return true
    })
    const coins = [...curatedCoins, ...organicCoins]
      .sort((left, right) => {
        const verifiedPromotionPriority = Number(Boolean(right.promotedVerified)) - Number(Boolean(left.promotedVerified))
        if (verifiedPromotionPriority) return verifiedPromotionPriority
        const solanaPriority = Number(right.chainId === 'solana') - Number(left.chainId === 'solana')
        if (solanaPriority) return solanaPriority
        const promotionPriority = Number(Boolean(right.promoted)) - Number(Boolean(left.promoted))
        if (promotionPriority) return promotionPriority
        return (right.qualityScore ?? -1) - (left.qualityScore ?? -1)
          || (right.momentumScore ?? -1) - (left.momentumScore ?? -1)
          || left.rank - right.rank
      })
      .slice(0, limit)
      .map((coin, index) => ({ ...coin, rank: index + 1 }))
    const timestamps = [result.updatedAt, recentPairs.updatedAt]
      .map((value) => Date.parse(value))
      .filter(Number.isFinite)
    const updatedAt = timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : new Date().toISOString()
    response.set('Cache-Control', 'no-store')
    response.json({
      coins,
      updatedAt,
      windowDays: 30,
      refreshSeconds: 60,
      excludedChange24h: -20,
      stale: result.stale || recentPairs.stale,
      warnings: [
        ...result.warnings,
        ...recentPairs.warnings,
        ...recentPairsWarnings,
        ...feedWarnings,
        ...promotedMarketWarnings,
        ...(!databaseAvailable
          ? ['Promoted and community-tracked listings are unavailable while the database is disabled.']
          : []),
      ],
    })
  } catch (error) {
    next(error)
  }
})

router.get('/coin/:id', coinDetailsLimiter, async (request, response, next) => {
  const id = String(request.params.id || '')
  const days = Number(request.query.days || 1)
  if (!/^[a-z0-9-]{1,40}$/.test(id) || ![1, 7, 30, 90].includes(days)) {
    return response.status(400).json({ error: 'Invalid coin or chart range.' })
  }

  try {
    const details = await getMarketCoinDetails(id, days)
    if (!details) return response.status(404).json({ error: 'Market details are not available for this coin.' })
    response.set('Cache-Control', 'public, max-age=30')
    response.json(details)
  } catch (error) {
    next(error)
  }
})

router.get('/', async (request, response, next) => {
  const limit = parseLimit(request.query.limit, 50, 50)
  if (limit === null) return response.status(400).json({ error: 'Limit must be a whole number from 1 to 50.' })

  try {
    const coins = await getMarket(limit)
    response.set('Cache-Control', 'public, max-age=30')
    response.json({ coins, updatedAt: new Date().toISOString() })
  } catch (error) {
    next(error)
  }
})

export default router
