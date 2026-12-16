import { getNewPairs } from './trendingMemecoins.js'
import { pruneExpiredMarketHistory, saveMarketHistorySamples } from './marketHistoryStore.js'

const sampleIntervalMs = 5 * 60 * 1000
const maxTrackedTokens = 400

function normalizedTokenKey(chainId, address) {
  const normalizedAddress = chainId === 'solana' || chainId === 'sui' ? address : address.toLowerCase()
  return `${chainId}:${normalizedAddress}`
}

export async function collectMarketHistorySnapshot() {
  const feed = await getNewPairs(maxTrackedTokens)
  if (feed.stale) {
    console.warn('Market history collection skipped because the new-pair feed is stale.')
    return { sampledTokens: 0, savedSnapshots: 0, deletedSnapshots: 0, skipped: 'stale-feed' }
  }
  if (feed.warnings.length > 0) {
    console.warn(`Market history collection received a partial new-pair feed: ${feed.warnings.join(' ')}`)
  }

  const uniqueSamples = new Map()
  for (const coin of feed.coins.slice(0, maxTrackedTokens)) {
    const chainId = String(coin.chainId || '').toLowerCase()
    const address = typeof coin.address === 'string' ? coin.address.trim() : ''
    const priceUsd = Number(coin.priceUsd)
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(chainId)
      || address.length === 0 || address.length > 128
      || !Number.isFinite(priceUsd) || priceUsd <= 0) continue
    const marketCap = Number(coin.marketCapUsd)
    const sample = {
      chainId,
      address: chainId === 'solana' || chainId === 'sui' ? address : address.toLowerCase(),
      priceUsd,
      marketCapUsd: Number.isFinite(marketCap) && marketCap > 0 ? marketCap : null,
    }
    uniqueSamples.set(normalizedTokenKey(chainId, address), sample)
  }

  const sampledAt = new Date(Math.floor(Date.now() / sampleIntervalMs) * sampleIntervalMs)
  const samples = [...uniqueSamples.values()]
  const { trackedTokens, savedSnapshots } = await saveMarketHistorySamples(samples, sampledAt)
  const deletedSnapshots = await pruneExpiredMarketHistory()
  console.info(`Market history snapshot saved ${savedSnapshots} token prices across ${trackedTokens} tracked tokens and pruned ${deletedSnapshots} expired rows.`)
  return { sampledTokens: samples.length, trackedTokens, savedSnapshots, deletedSnapshots, skipped: null }
}
