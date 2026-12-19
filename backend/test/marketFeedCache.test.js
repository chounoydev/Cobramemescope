import assert from 'node:assert/strict'
import test from 'node:test'
import { mergePartialPairFeed } from '../src/services/marketFeedCache.js'

const now = Date.UTC(2026, 11, 16)
const maxAgeMs = 30 * 24 * 60 * 60 * 1000

test('keeps recent cached pairs during partial refreshes and prefers fresh market data', () => {
  const cachedPairs = [
    { chainId: 'solana', address: 'mint-a', pairCreatedAt: now - 60_000, marketStatus: 'LIVE', priceUsd: 1 },
    { chainId: 'base', address: '0xABC', pairCreatedAt: now - 120_000, marketStatus: 'LIVE', priceUsd: 2 },
  ]
  const freshPairs = [
    { chainId: 'solana', address: 'mint-a', pairCreatedAt: now - 30_000, marketStatus: 'LIVE', priceUsd: 3 },
    { chainId: 'ethereum', address: '0xdef', pairCreatedAt: now - 10_000, marketStatus: 'LIVE', priceUsd: 4 },
  ]

  const result = mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, 10)

  assert.equal(result.length, 3)
  assert.equal(result[0].priceUsd, 3)
  assert.equal(result[1].address, '0xdef')
  assert.equal(result[2].address, '0xABC')
  assert.equal(result[2].marketStatus, 'STALE')
  assert.equal(result[2].momentumLabel, 'STALE · LAST KNOWN')
  assert.equal(result[2].rank, 3)
})

test('drops expired and future cached pairs and enforces the feed limit', () => {
  const freshPairs = [{ chainId: 'solana', address: 'fresh', pairCreatedAt: now - 1_000 }]
  const cachedPairs = [
    { chainId: 'solana', address: 'expired', pairCreatedAt: now - maxAgeMs - 1 },
    { chainId: 'solana', address: 'future', pairCreatedAt: now + 1 },
    { chainId: 'solana', address: 'retained', pairCreatedAt: now - 2_000 },
  ]

  const result = mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, 2)

  assert.deepEqual(result.map((pair) => pair.address), ['fresh', 'retained'])
})

test('deduplicates fresh pairs and safely handles malformed cache input', () => {
  const freshPairs = [
    { chainId: 'base', address: '0xABC', pairCreatedAt: now - 1_000 },
    { chainId: 'base', address: '0xabc', pairCreatedAt: now - 500 },
  ]
  const cachedPairs = [
    null,
    { chainId: 'ethereum', address: '', pairCreatedAt: now - 1_000 },
    { chainId: 'base', address: '0xABC', pairCreatedAt: now - 2_000 },
  ]

  assert.deepEqual(mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, 10).map((pair) => pair.address), ['0xABC'])
  assert.deepEqual(mergePartialPairFeed(freshPairs, cachedPairs, now, maxAgeMs, 0), [])
})
