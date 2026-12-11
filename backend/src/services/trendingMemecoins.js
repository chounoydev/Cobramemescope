import { scanContract } from './contractScanner.js'

const profilesUrl = 'https://api.dexscreener.com/token-profiles/latest/v1'
const pairsUrl = 'https://api.dexscreener.com/tokens/v1/'
const chainNames = {
  solana: 'Solana',
  ethereum: 'Ethereum',
  base: 'Base',
  bsc: 'BNB Chain',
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
  cronos: 'cronos',
  linea: 'linea',
  mantle: 'mantle',
  zksync: 'zksync',
  celo: 'celo',
  gnosis: 'xdai',
  moonbeam: 'moonbeam',
  sonic: 'sonic',
}
const maxTrendingCoins = 100
const maxNewPairCoins = 200
const maxNewPairRiskScans = 24
const newPoolMaxAgeMs = 30 * 24 * 60 * 60 * 1000
const geckoDiscoveryPageCounts = { solana: 5, bsc: 2 }
const geckoNewPoolPageCounts = { solana: 2, bsc: 1 }
const minimumLiquidityUsd = 5_000
const minimumVolume24hUsd = 1_000
const minimumSolanaLiquidityUsd = 500
const minimumSolanaVolume24hUsd = 25
const dumpThreshold24h = -20
const cacheTtlMs = 30_000
const staleCacheTtlMs = 10 * 60_000
const geckoDiscoveryCacheTtlMs = 5 * 60_000
const geckoNewPoolCacheTtlMs = 60_000
const geckoNewPoolFailureCacheTtlMs = 120_000
const chartCacheTtlMs = 20_000
const chartPointsCache = new Map()
const geckoDiscoveryCache = new Map()
const geckoDiscoveryPending = new Map()
const geckoNewPoolCache = new Map()
const geckoNewPoolPending = new Map()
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
let geckoRateLimitedUntil = 0
const chartDataCache = new Map()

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

function growthLabel(change, buys, sells, ageHours) {
  if (change !== null && change >= 20) return 'FAST GROWER'
  if ((buys || 0) + (sells || 0) >= 150) return 'HIGH ACTIVITY'
  if (ageHours <= 24) return 'JUST LAUNCHED'
  return 'FRESH PAIR'
}

function candidateFromPair(profile, pair, includeAllPairs = false) {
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
  if (createdAt === null) return null

  const createdAtMs = createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
  const ageMs = Date.now() - createdAtMs
  if (ageMs < 0 || ageMs > newPoolMaxAgeMs) return null
  if (!includeAllPairs) {
    const invalidSolanaPair = liquidity === null
      || liquidity < liquidityFloor
      || (volume !== null && volume < volumeFloor)
      || (change !== null && change <= dumpThreshold24h)
    const invalidOtherChainPair = liquidity === null || volume === null || change === null
      || change <= dumpThreshold24h || liquidity < liquidityFloor || volume < volumeFloor
    if (pair.chainId === 'solana' ? invalidSolanaPair : invalidOtherChainPair) return null
  }

  const ageHours = ageMs / 3_600_000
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
    momentumLabel: growthLabel(change, buys, sells, ageHours),
    promoted: Boolean(profile.promoted),
    boostAmount: numberOrNull(profile.totalAmount ?? profile.amount) || 0,
    marketStatus: liquidity !== null && liquidity < minimumLiquidityUsd
      ? 'THIN LIQUIDITY'
      : change !== null && change <= dumpThreshold24h ? 'BEARISH' : 'LIVE',
    _pair: pair,
  }
}

function summarizeRisk(report) {
  const { flaggedCount, cautionCount, unknownCount } = report.summary
  const criticalCheck = report.checks.find((check) => check.id === 'honeypot' && check.status === 'danger')
  const criticalFinding = Boolean(criticalCheck)
  const level = criticalFinding ? 'critical' : flaggedCount ? 'danger' : cautionCount ? 'caution' : unknownCount ? 'limited' : 'clear'
  const labels = report.checks
    .filter((check) => check.status === 'danger' || check.status === 'caution')
    .slice(0, 2)
    .map((check) => check.label)

  return {
    level,
    label: level === 'critical' ? 'CRITICAL' : level === 'danger' ? 'HIGH RISK' : level === 'caution' ? 'CAUTION' : level === 'limited' ? 'INSUFFICIENT DATA' : 'LOW REPORTED RISK',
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

async function fetchJson(url) {
  const isGeckoTerminal = url.startsWith('https://api.geckoterminal.com/')
  if (isGeckoTerminal && geckoRateLimitedUntil > Date.now()) {
    const error = new Error('GeckoTerminal requests are paused after a rate limit.')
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
      geckoRateLimitedUntil = Math.max(geckoRateLimitedUntil, Date.now() + retryAfterMs)
    }
    throw error
  }
  return response.json()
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
      const pageCount = geckoDiscoveryPageCounts[chainId] || 2
      for (let page = 1; page <= pageCount; page += 1) {
        try {
          const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/new_pools?page=${page}&include=base_token,quote_token`
          const result = await fetchJson(url)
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
  if (geckoRateLimitedUntil > Date.now()) {
    const value = {
      candidates: [],
      warnings: ['GeckoTerminal is temporarily rate-limited.'],
      available: false,
    }
    geckoNewPoolCache.set(chainId, {
      ...value,
      expiresAt: geckoRateLimitedUntil,
    })
    return value
  }
  const request = (async () => {
    const pageCount = geckoNewPoolPageCounts[chainId] || 1
    const successfulPages = []
    const warnings = []
    for (let page = 1; page <= pageCount; page += 1) {
      const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/new_pools?page=${page}&include=base_token,quote_token`
      try {
        successfulPages.push({ page, data: await fetchJson(url) })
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
    const cacheTtlMs = geckoRateLimitedUntil > Date.now()
      ? Math.max(geckoNewPoolCacheTtlMs, geckoRateLimitedUntil - Date.now())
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
        if (!['solana', 'bsc', 'robinhood'].includes(chainId) || !tokenAddress) continue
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
      const profileLimit = chainId === 'solana' ? 100 : 60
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
        warnings.push('DexScreener pair lookup is temporarily unavailable for a latest Solana, BNB, or Robinhood profile.')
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
  const scanLimit = Math.min(orderedCandidates.length, includeAllPairs ? maxNewPairRiskScans : limit * 4)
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
      try {
        const review = await scanContract(candidate.address, { marketPairs: [candidate._pair] })
        return { ...candidate, risk: summarizeRisk(review) }
      } catch {
        return {
          ...candidate,
          risk: { level: 'limited', label: 'INSUFFICIENT DATA', flaggedCount: 0, cautionCount: 0, unknownCount: 1, reasons: ['Contract risk source unavailable for this chain.'] },
        }
      }
    }))
    reviewed.push(...(includeAllPairs
      ? results
      : results.filter((candidate) => candidate.risk.level !== 'danger' && candidate.risk.level !== 'critical')))
  }

  if (includeAllPairs) {
    reviewed.push(...orderedCandidates.slice(scanLimit).map((candidate) => ({
      ...candidate,
      risk: {
        level: 'limited',
        label: 'INSUFFICIENT DATA',
        flaggedCount: 0,
        cautionCount: 0,
        unknownCount: 1,
        reasons: ['Automatic contract review was limited for feed speed. Open REVIEW to run a full scan.'],
      },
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

  const candidates = [...candidatesByToken.values()].sort((left, right) =>
    (right.qualityScore ?? -1) - (left.qualityScore ?? -1) || (right.momentumScore ?? -1) - (left.momentumScore ?? -1))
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
  const coins = await reviewCandidates([...candidatesByToken.values()], limit, true)
  cachedNewPairs = coins
  cachedNewPairsAt = Date.now()
  return coins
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

function aggregateCandles(points, intervalSeconds, calendarMonth = false) {
  const candles = new Map()
  for (const point of points) {
    const date = new Date(point.timestamp)
    const bucket = calendarMonth
      ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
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

const chartIntervals = {
  '1m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 60, baseLimit: 300, displayLimit: 60 },
  '5m': { timeframe: 'minute', baseSeconds: 60, intervalSeconds: 300, baseLimit: 300, displayLimit: 60 },
  '1h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 3600, baseLimit: 192, displayLimit: 192 },
  '2h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 7200, baseLimit: 192, displayLimit: 96 },
  '3h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 10800, baseLimit: 192, displayLimit: 64 },
  '5h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 18000, baseLimit: 192, displayLimit: 39 },
  '8h': { timeframe: 'hour', baseSeconds: 3600, intervalSeconds: 28800, baseLimit: 192, displayLimit: 24 },
  '1d': { timeframe: 'day', baseSeconds: 86400, intervalSeconds: 86400, baseLimit: 370, displayLimit: 370 },
  '1mo': { timeframe: 'day', baseSeconds: 86400, intervalSeconds: 2592000, baseLimit: 370, displayLimit: 12, calendarMonth: true },
}

export async function getTrendingMemecoinDetails(chainId, address, interval = '1h') {
  const pairs = await fetchJson(`${pairsUrl}${encodeURIComponent(chainId)}/${encodeURIComponent(address)}`)
  const tokenAddress = normalizeTokenAddress(chainId, address)
  const matchingPairs = (Array.isArray(pairs) ? pairs : []).filter((pair) => pair.chainId === chainId
    && [pair.baseToken?.address, pair.quoteToken?.address].some((candidate) => normalizeTokenAddress(chainId, candidate) === tokenAddress))
  matchingPairs.sort((left, right) => (numberOrNull(right.liquidity?.usd) || 0) - (numberOrNull(left.liquidity?.usd) || 0))
  const pair = matchingPairs[0]
  if (!pair) return null

  let chartPoints = []
  const network = geckoTerminalNetworks[chainId]
  const poolAddress = String(pair.pairAddress || '')
  const chartConfig = chartIntervals[interval] || chartIntervals['1h']
  if (network && poolAddress) {
    const tokenSide = normalizeTokenAddress(chainId, pair.baseToken?.address) === tokenAddress ? 'base' : 'quote'
    const chartUrl = new URL(`https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/pools/${encodeURIComponent(poolAddress)}/ohlcv/${chartConfig.timeframe}`)
    chartUrl.searchParams.set('aggregate', '1')
    chartUrl.searchParams.set('limit', String(chartConfig.baseLimit))
    chartUrl.searchParams.set('currency', 'usd')
    chartUrl.searchParams.set('token', tokenSide)
    const cacheKey = `${chainId}:${poolAddress}:${tokenSide}:${chartConfig.timeframe}`
    let baseChartPoints = chartPointsCache.get(cacheKey) || []
    try {
      let cached = chartDataCache.get(cacheKey)
      if (!cached || cached.expiresAt <= Date.now()) {
        const promise = fetchJson(chartUrl.toString())
        cached = { expiresAt: Date.now() + chartCacheTtlMs, promise }
        chartDataCache.set(cacheKey, cached)
      }
      let chart
      try {
        chart = await cached.promise
      } catch (error) {
        chartDataCache.delete(cacheKey)
        throw error
      }
      const rows = chart.data?.attributes?.ohlcv_list
      const fetchedPoints = Array.isArray(rows)
        ? rows.filter((row) => Array.isArray(row) && row.length >= 5
          && row.slice(0, 5).every((value) => Number.isFinite(Number(value)))
          && Number(row[4]) > 0)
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
      if (fetchedPoints.length > 0) {
        baseChartPoints = fetchedPoints
        if (!chartPointsCache.has(cacheKey) && chartPointsCache.size >= 250) {
          const oldestKey = chartPointsCache.keys().next().value
          if (oldestKey) chartPointsCache.delete(oldestKey)
        }
        chartPointsCache.set(cacheKey, fetchedPoints)
      }
    } catch {
      baseChartPoints = chartPointsCache.get(cacheKey) || []
    }
    chartPoints = baseChartPoints
    if (chartConfig.intervalSeconds !== chartConfig.baseSeconds || chartConfig.calendarMonth) {
      chartPoints = aggregateCandles(chartPoints, chartConfig.intervalSeconds, chartConfig.calendarMonth)
    }
    chartPoints = chartPoints.slice(-chartConfig.displayLimit)
  }

  const token = [pair.baseToken, pair.quoteToken].find((item) =>
    normalizeTokenAddress(chainId, item?.address) === tokenAddress)
  const createdAt = numberOrNull(pair.pairCreatedAt)
  const scan = chainId === 'sui' ? null : await scanContract(address, { marketPairs: [pair] })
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
    listings,
    chart: { interval, points: chartPoints },
  }
}

async function getTrendingFeed(limit, includeAllPairs) {
  const maximum = includeAllPairs ? maxNewPairCoins : maxTrendingCoins
  const safeLimit = Math.min(Math.max(Number(limit) || maximum, 1), maximum)
  const cached = includeAllPairs ? cachedNewPairs : cachedCoins
  const updatedAt = includeAllPairs ? cachedNewPairsAt : cachedAt
  const pending = includeAllPairs ? pendingNewPairsUpdate : pendingUpdate
  if (cached && Date.now() - updatedAt < cacheTtlMs) {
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