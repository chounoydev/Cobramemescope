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
const newPoolMaxAgeMs = 30 * 24 * 60 * 60 * 1000
const minimumLiquidityUsd = 5_000
const minimumVolume24hUsd = 1_000
const dumpThreshold24h = -20
const cacheTtlMs = 30_000
const staleCacheTtlMs = 10 * 60_000
const geckoDiscoveryCacheTtlMs = 5 * 60_000
const chartCacheTtlMs = 20_000
const chartPointsCache = new Map()
const geckoDiscoveryCache = new Map()
const geckoDiscoveryPending = new Map()
const geckoDiscoveryChains = ['solana', 'ethereum', 'base', 'bsc', 'arbitrum', 'polygon', 'avalanche', 'sui']
const commonQuoteSymbols = new Set([
  'AVAX', 'BNB', 'BTC', 'DAI', 'ETH', 'MATIC', 'POL', 'SOL', 'SUI', 'USDC', 'USDT',
  'WAVAX', 'WBTC', 'WBNB', 'WETH', 'WMATIC', 'WSOL', 'WSUI',
])

let cachedCoins = null
let cachedAt = 0
let pendingUpdate = null
let cachedNewPairs = null
let cachedNewPairsAt = 0
let pendingNewPairsUpdate = null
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
  if (createdAt === null) return null

  const createdAtMs = createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
  const ageMs = Date.now() - createdAtMs
  if (ageMs < 0 || ageMs > newPoolMaxAgeMs) return null
  if (!includeAllPairs && (liquidity === null || volume === null || change === null
    || change <= dumpThreshold24h || liquidity < minimumLiquidityUsd || volume < minimumVolume24hUsd)) return null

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
    ageHours: Math.round(ageHours),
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
    marketStatus: 'LIVE',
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
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Market provider returned ${response.status}.`)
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
      for (const page of [1, 2]) {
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

async function updateTrendingCoins(limit, includeAllPairs = false) {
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
      const candidate = tokenPairs.map((pair) => candidateFromPair(profile, pair, includeAllPairs)).find(Boolean)
      if (!candidate) continue
      const key = `${chainId}:${profileAddress}`
      const existing = candidatesByToken.get(key)
      if (!existing || (candidate.momentumScore ?? -1) > (existing.momentumScore ?? -1)) candidatesByToken.set(key, candidate)
    }
  }

  const candidates = [...candidatesByToken.values()].sort((left, right) =>
    (right.qualityScore ?? -1) - (left.qualityScore ?? -1) || (right.momentumScore ?? -1) - (left.momentumScore ?? -1))
  const reviewed = []
  const scanLimit = Math.min(candidates.length, limit * 4)
  const scanBatchSize = 8
  for (let offset = 0; offset < scanLimit && reviewed.length < limit; offset += scanBatchSize) {
    const batch = candidates.slice(offset, Math.min(offset + scanBatchSize, scanLimit))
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

  const coins = reviewed
    .sort((left, right) => {
      const riskPenalty = { clear: 4, caution: -4, limited: -8, danger: -20, critical: -30 }
      const leftScore = (left.qualityScore ?? -1) + riskPenalty[left.risk.level]
      const rightScore = (right.qualityScore ?? -1) + riskPenalty[right.risk.level]
      return rightScore - leftScore || (right.momentumScore ?? -1) - (left.momentumScore ?? -1)
    })
    .slice(0, limit)
    .map(({ _pair, ...coin }, index) => {
      const riskAdjustment = { clear: 4, caution: -4, limited: -8, danger: -20, critical: -30 }[coin.risk.level] || 0
      const qualityScore = coin.qualityScore === null
        ? null
        : Math.max(0, Math.min(100, Math.round((coin.qualityScore + riskAdjustment) * 10) / 10))
      return {
        ...coin,
        qualityScore,
        qualityTier: qualityScore === null ? 'INSUFFICIENT' : qualityScore >= 70 ? 'STRONG' : qualityScore >= 55 ? 'WATCH' : 'EARLY',
        qualityReasons: coin.qualityScore === null
          ? coin.qualityReasons
          : [...coin.qualityReasons, coin.risk.level === 'clear'
            ? 'Automated checks found no reported warnings; this is not a safety guarantee.'
            : `Automated review status: ${coin.risk.label}.`],
        rank: index + 1,
      }
    })
  if (includeAllPairs) {
    cachedNewPairs = coins
    cachedNewPairsAt = Date.now()
  } else {
    cachedCoins = coins
    cachedAt = Date.now()
  }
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
  const safeLimit = Math.min(Math.max(Number(limit) || maxTrendingCoins, 1), maxTrendingCoins)
  const cached = includeAllPairs ? cachedNewPairs : cachedCoins
  const updatedAt = includeAllPairs ? cachedNewPairsAt : cachedAt
  const pending = includeAllPairs ? pendingNewPairsUpdate : pendingUpdate
  if (cached && Date.now() - updatedAt < cacheTtlMs) {
    return { coins: cached.slice(0, safeLimit), updatedAt: new Date(updatedAt).toISOString(), stale: false }
  }
  if (pending) {
    try {
      const coins = await pending
      const cacheTime = includeAllPairs ? cachedNewPairsAt : cachedAt
      return { coins: coins.slice(0, safeLimit), updatedAt: new Date(cacheTime).toISOString(), stale: false }
    } catch (error) {
      const fallbackCoins = includeAllPairs ? cachedNewPairs : cachedCoins
      const fallbackTime = includeAllPairs ? cachedNewPairsAt : cachedAt
      if (fallbackCoins && Date.now() - fallbackTime < staleCacheTtlMs) {
        return { coins: fallbackCoins.slice(0, safeLimit), updatedAt: new Date(fallbackTime).toISOString(), stale: true }
      }
      throw error
    }
  }

  const update = updateTrendingCoins(maxTrendingCoins, includeAllPairs)
  if (includeAllPairs) pendingNewPairsUpdate = update
  else pendingUpdate = update
  try {
    const coins = await update
    const cacheTime = includeAllPairs ? cachedNewPairsAt : cachedAt
    return { coins: coins.slice(0, safeLimit), updatedAt: new Date(cacheTime).toISOString(), stale: false }
  } catch (error) {
    const fallbackCoins = includeAllPairs ? cachedNewPairs : cachedCoins
    const fallbackTime = includeAllPairs ? cachedNewPairsAt : cachedAt
    if (fallbackCoins && Date.now() - fallbackTime < staleCacheTtlMs) {
      return { coins: fallbackCoins.slice(0, safeLimit), updatedAt: new Date(fallbackTime).toISOString(), stale: true }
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

export async function getNewPairs(limit = maxTrendingCoins) {
  return getTrendingFeed(limit, true)
}