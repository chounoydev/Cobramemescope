import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { getMarket, getMarketCoinDetails } from '../services/marketData.js'
import { getNewPairs, getTrendingMemecoinDetails, getTrendingMemecoins, refreshTrackedMemecoins } from '../services/trendingMemecoins.js'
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
  const limit = parseLimit(request.query.limit, 200, 200)
  if (limit === null) return response.status(400).json({ error: 'Limit must be a whole number from 1 to 200.' })

  try {
    const result = await getNewPairs(limit)
    response.set('Cache-Control', 'public, max-age=15')
    response.json({
      coins: result.coins,
      updatedAt: result.updatedAt,
      windowDays: 30,
      refreshSeconds: 30,
      stale: result.stale,
      warnings: result.warnings,
    })
  } catch (error) {
    next(error)
  }
})

router.get('/trending/:chainId/:address', detailsLimiter, async (request, response, next) => {
  const chainId = String(request.params.chainId || '').toLowerCase()
  const address = String(request.params.address || '').trim()
  const interval = String(request.query.interval || '1h')
  const allowedIntervals = new Set(['1m', '5m', '1h', '2h', '3h', '5h', '8h', '1d', '1mo'])
  const validSuiAddress = chainId === 'sui' && /^0x[0-9a-f]{1,64}::[a-z_][a-z0-9_]*::[a-z_][a-z0-9_]*$/i.test(address)
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(chainId)
    || (chainId === 'sui' ? !validSuiAddress : !address || address.length > 64)) {
    return response.status(400).json({ error: 'Invalid chain or token address.' })
  }
  if (!allowedIntervals.has(interval)) return response.status(400).json({ error: 'Invalid chart interval.' })

  try {
    const details = await getTrendingMemecoinDetails(chainId, address, interval)
    if (!details) {
      const promotion = chainId === 'solana'
        ? (await getActivePromotions()).find((token) => token.address === address)
        : null
      if (!promotion) return response.status(404).json({ error: 'No market pair was found for this token.' })
      response.set('Cache-Control', 'no-store')
      return response.json({
        token: { name: promotion.name, symbol: promotion.symbol },
        market: { priceUsd: null, marketCapUsd: null, fdvUsd: null, liquidityUsd: null, volume24hUsd: null, change24h: null, buys24h: null, sells24h: null, pairCreatedAt: promotion.listed_at ? Date.parse(promotion.listed_at) : null, dex: 'Cobra Promotion', pairUrl: '', holderCount: null, holderCountSource: null },
        listings: [],
        chart: { interval, points: [] },
      })
    }
    response.set('Cache-Control', 'no-store')
    response.json(details)
  } catch (error) {
    next(error)
  }
})

router.get('/trending', trendingLimiter, async (request, response, next) => {
  const limit = parseLimit(request.query.limit, 40, 100)
  if (limit === null) return response.status(400).json({ error: 'Limit must be a whole number from 1 to 100.' })

  try {
    const result = await getTrendingMemecoins(limit)
    const databaseAvailable = Boolean(process.env.DATABASE_URL)
    const promoted = databaseAvailable ? await getActivePromotions() : []
    const promotedCoins = promoted.map((token, index) => ({
      rank: index + 1,
      address: token.address,
      chainId: 'solana',
      chain: 'Solana',
      name: token.name,
      symbol: token.symbol,
      image: token.image,
      pairUrl: '',
      dex: 'Cobra Promotion',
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
      qualityReasons: ['Market-feed data is unavailable for this promoted listing.'],
      momentumLabel: 'PROMOTED LISTING',
      promoted: true,
      promotedVerified: true,
      boostAmount: 0.5,
      marketStatus: 'UNAVAILABLE',
      risk: { level: 'limited', label: 'INSUFFICIENT DATA', flaggedCount: 0, cautionCount: 0, unknownCount: 1, reasons: ['Promotion does not replace an on-chain security review.'] },
    }))
    const promotedKeys = new Set(promotedCoins.map(marketCoinKey))
    const communityTokens = databaseAvailable
      ? (await listCommunityTrackedTokens())
        .filter((token) => !promotedKeys.has(marketCoinKey({ chainId: 'solana', address: token.address })))
      : []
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
      if (!key || includedKeys.has(key)) return false
      includedKeys.add(key)
      return true
    })
    const organicCoins = result.coins.filter((coin) => {
      const key = marketCoinKey(coin)
      if (!key || includedKeys.has(key)) return false
      includedKeys.add(key)
      return true
    })
    const coins = [...curatedCoins, ...organicCoins]
      .slice(0, limit)
      .map((coin, index) => ({ ...coin, rank: index + 1 }))
    response.set('Cache-Control', 'public, max-age=30')
    response.json({
      coins,
      updatedAt: result.updatedAt,
      windowDays: 30,
      refreshSeconds: 30,
      excludedChange24h: -20,
      stale: result.stale,
      warnings: databaseAvailable
        ? []
        : ['Promoted and community-tracked listings are unavailable while the database is disabled.'],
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
