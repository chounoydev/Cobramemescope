function pairKey(pair) {
  const chainId = String(pair?.chainId || '').trim().toLowerCase()
  const address = String(pair?.address || '').trim()
  if (!chainId || !address) return ''
  return `${chainId}:${chainId === 'solana' || chainId === 'sui' ? address : address.toLowerCase()}`
}

export function mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, limit) {
  const seen = new Set(freshPairs.map(pairKey).filter(Boolean))
  const retained = []

  for (const pair of cachedPairs) {
    const key = pairKey(pair)
    const pairCreatedAt = Number(pair.pairCreatedAt)
    const ageMs = now - pairCreatedAt
    if (!key || seen.has(key) || !Number.isFinite(pairCreatedAt) || ageMs < 0 || ageMs > maxAgeMs) continue

    seen.add(key)
    retained.push({
      ...pair,
      ageHours: ageMs / 3_600_000,
      marketStatus: 'STALE',
      momentumLabel: 'STALE · LAST KNOWN',
    })
  }

  return [...freshPairs, ...retained]
    .slice(0, limit)
    .map((pair, index) => ({ ...pair, rank: index + 1 }))
}
