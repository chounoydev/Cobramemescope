import assert from 'node:assert/strict'
import test from 'node:test'
import { shouldRetainMemecoin } from '../src/services/trendingMemecoins.js'

test('rejects low-market-cap pairs regardless of quality score', () => {
  assert.equal(shouldRetainMemecoin({ marketCapUsd: 19_999, qualityScore: 90 }), false)
})

test('rejects lower-quality pairs below the existing market-cap floor', () => {
  assert.equal(shouldRetainMemecoin({ marketCapUsd: 49_999, qualityScore: 49.9 }), false)
  assert.equal(shouldRetainMemecoin({ marketCapUsd: 50_000, qualityScore: 49.9 }), true)
})

test('rejects dangerous pairs and retains qualified pairs at the cap threshold', () => {
  assert.equal(shouldRetainMemecoin({ marketCapUsd: 20_000, qualityScore: 50, risk: { level: 'clear' } }), true)
  assert.equal(shouldRetainMemecoin({ marketCapUsd: 100_000, qualityScore: 80, risk: { level: 'critical' } }), false)
})

test('rejects any reported red flag while retaining unreviewed launches for transparent discovery', () => {
  assert.equal(shouldRetainMemecoin({
    marketCapUsd: 100_000,
    qualityScore: 90,
    risk: { level: 'caution', flaggedCount: 1 },
  }), false)
  assert.equal(shouldRetainMemecoin({
    marketCapUsd: 100_000,
    qualityScore: 90,
    risk: { level: 'limited', flaggedCount: 0, unknownCount: 1 },
  }), true)
})
