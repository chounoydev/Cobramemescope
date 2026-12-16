import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMarketHistoryCandles, selectMarketHistorySamples } from '../src/services/marketHistoryStore.js'

test('aggregates five-minute samples into interval OHLC candles', () => {
  const samples = [
    { timestamp: Date.UTC(2026, 2, 16, 10, 0), priceUsd: 2, marketCapUsd: 200 },
    { timestamp: Date.UTC(2026, 2, 16, 10, 5), priceUsd: 3, marketCapUsd: null },
    { timestamp: Date.UTC(2026, 2, 16, 10, 15), priceUsd: 1.5, marketCapUsd: 150 },
  ]

  const candles = buildMarketHistoryCandles(samples, '15m')

  assert.equal(candles.length, 2)
  assert.deepEqual(candles[0], {
    timestamp: Date.UTC(2026, 2, 16, 10, 0),
    open: 2,
    high: 3,
    low: 2,
    close: 3,
    priceUsd: 3,
    volumeUsd: 0,
    marketCapUsd: 200,
  })
  assert.equal(candles[1].open, 1.5)
  assert.equal(candles[1].close, 1.5)
})

test('uses UTC calendar boundaries and ignores invalid snapshots', () => {
  const samples = [
    { timestamp: Date.UTC(2026, 2, 1, 23, 55), priceUsd: 5, marketCapUsd: null },
    { timestamp: Date.UTC(2026, 2, 2, 0, 0), priceUsd: 6, marketCapUsd: null },
    { timestamp: Date.UTC(2026, 2, 2, 0, 5), priceUsd: Number.NaN, marketCapUsd: null },
  ]

  const weeklyCandles = buildMarketHistoryCandles(samples, '1w')
  const monthlyCandles = buildMarketHistoryCandles(samples, '1mo')

  assert.equal(weeklyCandles.length, 2)
  assert.equal(weeklyCandles[0].timestamp, Date.UTC(2026, 1, 23))
  assert.equal(weeklyCandles[1].timestamp, Date.UTC(2026, 2, 2))
  assert.equal(monthlyCandles.length, 1)
  assert.equal(monthlyCandles[0].high, 6)
})

test('keeps the rolling tracked-token cohort within its configured cap', () => {
  const samples = [
    { chainId: 'base', address: '0x1', priceUsd: 1 },
    { chainId: 'base', address: '0x2', priceUsd: 2 },
    { chainId: 'base', address: '0x2', priceUsd: 2.1 },
    { chainId: 'base', address: '0x3', priceUsd: 3 },
  ]

  const { admitted, trackedKeys } = selectMarketHistorySamples(samples, new Set(['base:0x1']), 2)

  assert.deepEqual(admitted.map((sample) => sample.address), ['0x1', '0x2'])
  assert.equal(trackedKeys.size, 2)
})
