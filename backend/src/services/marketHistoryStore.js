import { isDatabaseConfigured, pool, query } from '../db.js'

const retentionDays = 30
const historyCacheTtlMs = 60_000
const maxHistoryCacheEntries = 200
const historyCache = new Map()
const pendingHistoryReads = new Map()
const lastRecordedSnapshotBuckets = new Map()
const pendingSnapshotWrites = new Map()
const maxSnapshotWriteEntries = 1_000

const intervalSeconds = {
  '5s': 5,
  '15s': 15,
  '30s': 30,
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '3h': 10800,
  '5h': 18000,
  '8h': 28800,
  '1d': 86400,
}

function candleBucket(timestamp, interval) {
  const date = new Date(timestamp)
  if (interval === '1w') {
    const daysSinceMonday = (date.getUTCDay() + 6) % 7
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - daysSinceMonday)
  }
  if (interval === '1mo') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
  const duration = intervalSeconds[interval]
  return duration ? Math.floor(timestamp / (duration * 1000)) * duration * 1000 : null
}

export function buildMarketHistoryCandles(samples, interval) {
  if (!Array.isArray(samples) || candleBucket(Date.now(), interval) === null) return []
  const candles = new Map()
  for (const sample of samples) {
    const timestamp = Number(sample.timestamp)
    const price = Number(sample.priceUsd)
    if (!Number.isFinite(timestamp) || timestamp <= 0 || !Number.isFinite(price) || price <= 0) continue
    const bucket = candleBucket(timestamp, interval)
    if (bucket === null) continue
    const marketCap = Number(sample.marketCapUsd)
    const validMarketCap = Number.isFinite(marketCap) && marketCap > 0 ? marketCap : null
    const candle = candles.get(bucket)
    if (candle) {
      candle.high = Math.max(candle.high, price)
      candle.low = Math.min(candle.low, price)
      candle.close = price
      candle.priceUsd = price
      if (validMarketCap !== null) candle.marketCapUsd = validMarketCap
      continue
    }
    candles.set(bucket, {
      timestamp: bucket,
      open: price,
      high: price,
      low: price,
      close: price,
      priceUsd: price,
      volumeUsd: 0,
      marketCapUsd: validMarketCap,
    })
  }
  return [...candles.values()].sort((left, right) => left.timestamp - right.timestamp)
}

export function selectMarketHistorySamples(samples, existingKeys, maxTokens = 400) {
  const trackedKeys = new Set(existingKeys)
  const admitted = []
  const seenCandidates = new Set()
  let remainingCapacity = Math.max(0, maxTokens - trackedKeys.size)
  for (const sample of samples) {
    const key = `${sample.chainId}:${sample.address}`
    if (seenCandidates.has(key)) continue
    seenCandidates.add(key)
    if (trackedKeys.has(key)) {
      admitted.push(sample)
    } else if (remainingCapacity > 0) {
      trackedKeys.add(key)
      admitted.push(sample)
      remainingCapacity -= 1
    }
  }
  return { admitted, trackedKeys }
}

export async function saveMarketHistorySamples(samples, sampledAt, priorityKeys = []) {
  if (!isDatabaseConfigured()) throw new Error('DATABASE_URL is not configured for market history tracking.')
  const candidates = Array.isArray(samples) ? samples.slice(0, 400) : []
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [1297103945, 5])
    await client.query(
      `DELETE FROM market_history_tracked_tokens
       WHERE last_seen_at < $1::TIMESTAMPTZ - ($2::INTEGER * INTERVAL '1 day')`,
      [sampledAt, retentionDays],
    )
    const trackedResult = await client.query(
      `SELECT chain_id, token_address
       FROM market_history_tracked_tokens
       ORDER BY last_seen_at ASC, chain_id, token_address`,
    )
    const trackedTokens = new Set(trackedResult.rows.map((row) => `${row.chain_id}:${row.token_address}`))
    for (const sample of candidates) {
      const key = `${sample.chainId}:${sample.address}`
      if (!priorityKeys.includes(key) || trackedTokens.has(key) || trackedTokens.size < 400) continue
      const victim = trackedResult.rows.find((row) =>
        !priorityKeys.includes(`${row.chain_id}:${row.token_address}`))
      if (!victim) continue
      await client.query(
        'DELETE FROM market_history_tracked_tokens WHERE chain_id = $1 AND token_address = $2',
        [victim.chain_id, victim.token_address],
      )
      trackedTokens.delete(`${victim.chain_id}:${victim.token_address}`)
    }
    const { admitted, trackedKeys } = selectMarketHistorySamples(candidates, trackedTokens)

    if (admitted.length > 0) {
      await client.query(
        `INSERT INTO market_history_tracked_tokens (
           chain_id, token_address, tracked_at, last_seen_at
         )
         SELECT chain_id, token_address, $1::TIMESTAMPTZ, $1::TIMESTAMPTZ
         FROM unnest($2::TEXT[], $3::TEXT[]) AS tokens(chain_id, token_address)
         ON CONFLICT (chain_id, token_address)
         DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
        [sampledAt, admitted.map((sample) => sample.chainId), admitted.map((sample) => sample.address)],
      )
    }
    const savedResult = admitted.length > 0
      ? await client.query(
        `INSERT INTO market_price_snapshots (
           chain_id, token_address, sampled_at, price_usd, market_cap_usd
         )
         SELECT chain_id, token_address, $1::TIMESTAMPTZ, price_usd, market_cap_usd
         FROM unnest($2::TEXT[], $3::TEXT[], $4::NUMERIC[], $5::NUMERIC[])
           AS samples(chain_id, token_address, price_usd, market_cap_usd)
         ON CONFLICT (chain_id, token_address, sampled_at)
         DO UPDATE SET
           price_usd = EXCLUDED.price_usd,
           market_cap_usd = EXCLUDED.market_cap_usd`,
        [
          sampledAt,
          admitted.map((sample) => sample.chainId),
          admitted.map((sample) => sample.address),
          admitted.map((sample) => sample.priceUsd),
          admitted.map((sample) => sample.marketCapUsd),
        ],
      )
      : { rowCount: 0 }
    await client.query('COMMIT')
    return { trackedTokens: trackedKeys.size, savedSnapshots: savedResult.rowCount }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Market history transaction rollback failed:', rollbackError.message)
    }
    throw error
  } finally {
    client.release()
  }
}

export async function recordViewedMarketQuote(chainId, address, priceUsd, marketCapUsd, timestamp = Date.now()) {
  if (!isDatabaseConfigured()) return { configured: false, recorded: false }
  const normalizedChainId = String(chainId || '').trim().toLowerCase()
  const normalizedAddress = String(address || '').trim()
  const normalizedPrice = Number(priceUsd)
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(normalizedChainId)
    || !normalizedAddress || normalizedAddress.length > 128
    || !Number.isFinite(normalizedPrice) || normalizedPrice <= 0
    || !Number.isFinite(timestamp) || timestamp <= 0) {
    return { configured: true, recorded: false }
  }
  const tokenAddress = normalizedChainId === 'solana' || normalizedChainId === 'sui'
    ? normalizedAddress
    : normalizedAddress.toLowerCase()
  const sampledAt = new Date(Math.floor(timestamp / 300_000) * 300_000)
  const tokenKey = `${normalizedChainId}:${tokenAddress}`
  const bucketKey = `${tokenKey}:${sampledAt.getTime()}`
  if (lastRecordedSnapshotBuckets.has(tokenKey)
    && lastRecordedSnapshotBuckets.get(tokenKey) === sampledAt.getTime()) {
    return { configured: true, recorded: false }
  }
  const pendingWrite = pendingSnapshotWrites.get(bucketKey)
  if (pendingWrite) return pendingWrite

  const numericMarketCap = Number(marketCapUsd)
  const sample = {
    chainId: normalizedChainId,
    address: tokenAddress,
    priceUsd: normalizedPrice,
    marketCapUsd: Number.isFinite(numericMarketCap) && numericMarketCap > 0 ? numericMarketCap : null,
  }
  const request = (async () => {
    await saveMarketHistorySamples([sample], sampledAt, [tokenKey])
    if (lastRecordedSnapshotBuckets.size >= maxSnapshotWriteEntries) {
      const oldestKey = lastRecordedSnapshotBuckets.keys().next().value
      if (oldestKey) lastRecordedSnapshotBuckets.delete(oldestKey)
    }
    lastRecordedSnapshotBuckets.set(tokenKey, sampledAt.getTime())
    for (const key of historyCache.keys()) {
      if (key.startsWith(`${tokenKey}:`)) historyCache.delete(key)
    }
    return { configured: true, recorded: true }
  })()
  pendingSnapshotWrites.set(bucketKey, request)
  try {
    return await request
  } finally {
    pendingSnapshotWrites.delete(bucketKey)
  }
}

export async function pruneExpiredMarketHistory() {
  if (!isDatabaseConfigured()) throw new Error('DATABASE_URL is not configured for market history retention.')
  const result = await query(
    `DELETE FROM market_price_snapshots
     WHERE sampled_at < NOW() - ($1::INTEGER * INTERVAL '1 day')`,
    [retentionDays],
  )
  return result.rowCount
}

export async function getServerTrackedMarketHistory(chainId, address, interval) {
  if (!isDatabaseConfigured()) return { configured: false, points: [] }
  if (candleBucket(Date.now(), interval) === null) return { configured: true, points: [] }
  const key = `${chainId}:${address}:${interval}`
  const cached = historyCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return { configured: true, points: cached.points }
  const pending = pendingHistoryReads.get(key)
  if (pending) return { configured: true, points: await pending }

  const request = (async () => {
    const result = await query(
      `SELECT sampled_at, price_usd, market_cap_usd
       FROM market_price_snapshots
       WHERE chain_id = $1
         AND token_address = $2
         AND sampled_at >= NOW() - ($3::INTEGER * INTERVAL '1 day')
       ORDER BY sampled_at ASC`,
      [chainId, address, retentionDays],
    )
    const points = buildMarketHistoryCandles(result.rows.map((row) => ({
      timestamp: new Date(row.sampled_at).getTime(),
      priceUsd: Number(row.price_usd),
      marketCapUsd: row.market_cap_usd === null ? null : Number(row.market_cap_usd),
    })), interval)
    if (historyCache.size >= maxHistoryCacheEntries) {
      const oldestKey = historyCache.keys().next().value
      if (oldestKey) historyCache.delete(oldestKey)
    }
    historyCache.set(key, { expiresAt: Date.now() + historyCacheTtlMs, points })
    return points
  })()
  pendingHistoryReads.set(key, request)
  try {
    return { configured: true, points: await request }
  } finally {
    pendingHistoryReads.delete(key)
  }
}
