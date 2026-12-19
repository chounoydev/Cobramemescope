function pairKey(pair) {
  const chainId = String(pair?.chainId || '').trim().toLowerCase()
  const address = String(pair?.address || '').trim()
  if (!chainId || !address) return ''
  return `${chainId}:${chainId === 'solana' || chainId === 'sui' ? address : address.toLowerCase()}`
}

export function mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, limit) {
  const seen = new Set()
  const fresh = []
  for (const pair of Array.isArray(freshPairs) ? freshPairs : []) {
    const key = pairKey(pair)
    if (!key || seen.has(key)) continue
    seen.add(key)
    fresh.push(pair)
  }
  const retained = []

  for (const pair of Array.isArray(cachedPairs) ? cachedPairs : []) {
    const key = pairKey(pair)
    if (!key || seen.has(key)) continue
    const pairCreatedAt = Number(pair?.pairCreatedAt)
    const ageMs = now - pairCreatedAt
    if (!Number.isFinite(now) || !Number.isFinite(pairCreatedAt) || !Number.isFinite(maxAgeMs) || ageMs < 0 || ageMs > maxAgeMs) continue

    seen.add(key)
    retained.push({
      ...pair,
      ageHours: ageMs / 3_600_000,
      marketStatus: 'STALE',
      momentumLabel: 'STALE · LAST KNOWN',
    })
  }

  const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? limit : 0
  return [...fresh, ...retained]
    .slice(0, safeLimit)
    .map((pair, index) => ({ ...pair, rank: index + 1 }))
}
