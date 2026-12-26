import assert from 'node:assert/strict'
import test from 'node:test'
import { scanContract } from '../src/services/contractScanner.js'

test('classifies a GoPlus Ethereum honeypot report as critical', async () => {
  const address = '0x1111111111111111111111111111111111111111'
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    assert.equal(new URL(String(input)).pathname, '/api/v1/token_security/1')
    return new Response(JSON.stringify({
      code: '1',
      result: {
        [address]: {
          is_honeypot: '1',
          is_open_source: '1',
          is_mintable: '0',
          is_blacklisted: '0',
          hidden_owner: '0',
          cannot_sell_all: '0',
          owner_change_balance: '0',
          creator_percent: '0',
          buy_tax: '0',
          sell_tax: '0',
        },
      },
    }), { headers: { 'content-type': 'application/json' } })
  }

  try {
    const report = await scanContract(address, {
      marketPairs: [{
        chainId: 'ethereum',
        baseToken: { address, name: 'Test Token', symbol: 'TEST' },
        quoteToken: { address: '0x2222222222222222222222222222222222222222' },
        liquidity: { usd: 25_000 },
        volume: { h24: 10_000 },
        priceChange: { h24: 1 },
        txns: { h24: { buys: 12, sells: 11 } },
      }],
      identityPairs: [],
    })

    assert.equal(report.checks.find((check) => check.id === 'honeypot')?.status, 'danger')
    assert.equal(report.summary.level, 'critical')
  } finally {
    globalThis.fetch = originalFetch
  }
})
