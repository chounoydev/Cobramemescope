import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateHolderRewardEstimate,
  getCurrentHolderRewardPeriodStart,
  getHolderRewardAllocationEstimate,
  getHolderRewardMarketCapMultiplier,
  getHolderRewardTokenPoolEstimate,
  holderRewardHolderAllocationPercent,
  holderRewardBonusMinimumTokens,
  holderRewardBonusPercent,
  holderRewardReferenceMarketCapUsd,
  holderRewardReferenceTokens,
  isHolderEligible,
  isValidHolderWalletAddress,
  normalizeHolderRewardsConfig,
  verifyHolderRewardTransactionData,
} from '../src/services/holderRewards.js'
import { formatRawTokenAmount, getSolanaEligibleHolderTotals, getWalletTokenAmount } from '../src/services/walletHoldings.js'

test('holder eligibility starts at 3M and has no upper limit', () => {
  assert.equal(isHolderEligible('2999999.999', 3_000_000, null), false)
  assert.equal(isHolderEligible('3000000', 3_000_000, null), true)
  assert.equal(isHolderEligible('9999999.99', 3_000_000, null), true)
  assert.equal(isHolderEligible('10000000', 3_000_000, null), true)
  assert.equal(isHolderEligible('10000000.0001', 3_000_000, null), true)
  assert.equal(isHolderEligible('invalid', 3_000_000, null), false)
})

test('holder claim periods start on Monday in UTC', () => {
  assert.equal(getCurrentHolderRewardPeriodStart(new Date('2025-01-05T23:59:59.000Z')), '2024-12-30')
  assert.equal(getCurrentHolderRewardPeriodStart(new Date('2025-01-06T00:00:00.000Z')), '2025-01-06')
  assert.equal(getCurrentHolderRewardPeriodStart(new Date('2025-01-08T12:00:00.000Z')), '2025-01-06')
})

test('a configured upper limit remains inclusive when explicitly used', () => {
  assert.equal(isHolderEligible('10000000', 3_000_000, 10_000_000), true)
  assert.equal(isHolderEligible('10000000.0001', 3_000_000, 10_000_000), false)
})

test('holder configuration fixes eligibility at 3M with no upper limit', () => {
  assert.deepEqual(normalizeHolderRewardsConfig({
    enabled: false,
    chainId: 'solana',
    tokenAddress: '',
    minimumTokens: 6_000_000_000,
    maximumTokens: 10_000_000,
  }), {
    enabled: false,
    chainId: 'solana',
    tokenAddress: '',
    fundingWalletAddress: '',
    minimumTokens: 3_000_000,
    maximumTokens: null,
    weeklyCreatorRewardsUsd: 100,
  })

  assert.equal(normalizeHolderRewardsConfig({
    enabled: false,
    chainId: 'solana',
    tokenAddress: '',
    minimumTokens: 6_000_000_000,
  }).minimumTokens, 3_000_000)
  assert.throws(() => normalizeHolderRewardsConfig({
    enabled: false,
    chainId: 'solana',
    tokenAddress: '',
    weeklyCreatorRewardsUsd: -1,
  }))

  assert.throws(() => normalizeHolderRewardsConfig({
    enabled: true,
    chainId: 'solana',
    tokenAddress: '',
    minimumTokens: 3_000_000,
    maximumTokens: 10_000_000,
    weeklyCreatorRewardsUsd: 100,
  }))
  assert.throws(() => normalizeHolderRewardsConfig({
    enabled: false,
    chainId: 'unsupported',
    tokenAddress: '',
    minimumTokens: 3_000_000,
    maximumTokens: 10_000_000,
  }))
  assert.throws(() => normalizeHolderRewardsConfig({
    enabled: false,
    chainId: 'ethereum',
    tokenAddress: 'not-a-contract',
    minimumTokens: 3_000_000,
    maximumTokens: 10_000_000,
  }))
})

test('holder wallet address validation follows the configured network', () => {
  assert.equal(isValidHolderWalletAddress('solana', '11111111111111111111111111111111'), true)
  assert.equal(isValidHolderWalletAddress('ethereum', '0x0000000000000000000000000000000000000001'), true)
  assert.equal(isValidHolderWalletAddress('solana', '0x0000000000000000000000000000000000000001'), false)
  assert.equal(isValidHolderWalletAddress('ethereum', 'not-an-address'), false)
})

test('raw token amounts retain exact fractional precision', () => {
  assert.equal(formatRawTokenAmount('1234500000001', 6), '1234500.000001')
  assert.equal(formatRawTokenAmount('1000000', 6), '1')
  assert.equal(formatRawTokenAmount('0', 9), '0')
})

test('Solana holder balances sum all matching token accounts', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body)
    assert.equal(request.method, 'getTokenAccountsByOwner')
    assert.deepEqual(request.params, [
      'wallet-address',
      { mint: 'token-mint' },
      { encoding: 'jsonParsed' },
    ])
    return {
      ok: true,
      json: async () => ({
        result: {
          value: [
            { account: { data: { parsed: { info: { tokenAmount: { amount: '3000000', decimals: 6 } } } } } },
            { account: { data: { parsed: { info: { tokenAmount: { amount: '2500000000', decimals: 6 } } } } } },
          ],
        },
      }),
    }
  })

  assert.equal(await getWalletTokenAmount('wallet-address', 'solana', 'token-mint'), '2503')
})

test('Solana holder snapshot combines accounts per wallet before applying the eligibility threshold', async (t) => {
  const mint = `snapshot-test-${Date.now()}`
  const accountData = (ownerByte, amount) => {
    const data = Buffer.alloc(40)
    data.fill(ownerByte, 0, 32)
    data.writeBigUInt64LE(BigInt(amount), 32)
    return [data.toString('base64'), 'base64']
  }
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body)
    if (request.method === 'getTokenSupply') {
      return { ok: true, json: async () => ({ result: { value: { decimals: 2 } } }) }
    }
    if (request.method === 'getProgramAccounts' && request.params[0] === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
      return {
        ok: true,
        json: async () => ({
          result: [
            { account: { data: accountData(1, '300000000') } },
            { account: { data: accountData(1, '100000000') } },
            { account: { data: accountData(2, '299999999') } },
            { account: { data: accountData(3, '500000000') } },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({ result: [] }) }
  })

  const totals = await getSolanaEligibleHolderTotals(mint)
  assert.equal(totals.totalEligibleBalance, '9000000')
  assert.equal(totals.totalWeightedEligibleBalance, '9500000')
  assert.equal(totals.eligibleHolderCount, 2)
  assert.equal(totals.bonusEligibleHolderCount, 1)
  assert.deepEqual(totals.eligibleHolders.map((holder) => holder.balance), ['4000000', '5000000'])
  assert.equal(totals.decimals, 2)
})

test('holder allocation reserves 15% of the proportional total rewards pool', () => {
  const estimate = calculateHolderRewardEstimate('4000000', '10000000', '10600000', 3_000_000, 0.5, 1)
  assert.equal(holderRewardHolderAllocationPercent, 15)
  assert.equal(estimate.weeklyRewardsPoolTokens, 500_000)
  assert.equal(estimate.weeklyHolderAllocationTokens, 75_000)
  assert.equal(estimate.weeklyRewardsPoolUsd, 250_000)
  assert.equal(estimate.weeklyHolderAllocationUsd, 37_500)
  assert.equal(estimate.holderSharePercent, 4_000_000 / 10_600_000 * 100)
  assert.equal(estimate.estimatedRewardTokens, 28_301.886792)
  assert.equal(estimate.estimatedRewardUsd, 14_150.943396)
})

test('eligible balances receive a 1.10x weight bonus from 5M SRC with no upper limit', () => {
  const belowTier = calculateHolderRewardEstimate(
    String(holderRewardBonusMinimumTokens - 0.001),
    '40000000',
    '41100000',
    3_000_000,
    0.00006,
  )
  const atMinimum = calculateHolderRewardEstimate(
    String(holderRewardBonusMinimumTokens),
    '40000000',
    '41100000',
    3_000_000,
    0.00006,
  )
  const above20Million = calculateHolderRewardEstimate(
    '26659826.145542',
    '26659826.145542',
    '29325808.760096',
    3_000_000,
    0.00006,
  )

  assert.equal(holderRewardBonusPercent, 10)
  assert.equal(belowTier.bonusPercent, 0)
  assert.equal(belowTier.bonusRewardTokens, 0)
  assert.equal(atMinimum.bonusMultiplier, 1.1)
  assert.equal(atMinimum.baseEstimatedRewardTokens, 9_124.087591)
  assert.equal(atMinimum.bonusPercent, 10)
  assert.equal(atMinimum.bonusRewardTokens, 912.408759)
  assert.equal(atMinimum.estimatedRewardTokens, 10_036.49635)
  assert.equal(above20Million.bonusPercent, 10)
  assert.equal(above20Million.bonusRewardTokens > 0, true)
})

test('weighted allocation across standard and bonus holders stays within the 75K pool', () => {
  const standard = calculateHolderRewardEstimate('4000000', '28000000', '30400000', 3_000_000, 0.00006, 1)
  const bonusFiveMillion = calculateHolderRewardEstimate('5000000', '28000000', '30400000', 3_000_000, 0.00006, 1)
  const bonusTwentyMillion = calculateHolderRewardEstimate('19000000', '28000000', '30400000', 3_000_000, 0.00006, 1)
  const combinedRewards = standard.estimatedRewardTokens
    + bonusFiveMillion.estimatedRewardTokens
    + bonusTwentyMillion.estimatedRewardTokens

  assert.equal(standard.bonusMultiplier, 1)
  assert.equal(bonusFiveMillion.bonusMultiplier, 1.1)
  assert.ok(combinedRewards <= 75_000)
  assert.ok(combinedRewards > 74_999.99)
})

test('reward amounts round down to the mint precision without floating-point integer limits', () => {
  const estimate = calculateHolderRewardEstimate(
    '3000000',
    '7000000',
    '7000000',
    3_000_000,
    0.00006,
    1,
    9,
  )

  assert.equal(estimate.estimatedRewardTokenAmount, '32142.857142857')
})

test('holder allocation scales with market-cap increases and decreases', () => {
  const baseline = getHolderRewardAllocationEstimate(1)
  const marketCapUpTenPercent = getHolderRewardAllocationEstimate(1.1)
  const marketCapHalved = getHolderRewardAllocationEstimate(0.5)

  assert.equal(baseline, 75_000)
  assert.equal(marketCapUpTenPercent, 82_500)
  assert.equal(marketCapHalved, 37_500)
  assert.throws(() => getHolderRewardAllocationEstimate(-1))
})

test('a 10K market cap reference yields 500K SRC, scaled directly with market cap', () => {
  const multiplier = getHolderRewardMarketCapMultiplier(holderRewardReferenceMarketCapUsd)
  const estimate = calculateHolderRewardEstimate('4000000', '10000000', '10600000', 3_000_000, 0.00006, multiplier)
  const differentLivePrice = calculateHolderRewardEstimate('4000000', '10000000', '10600000', 3_000_000, 0.00003, multiplier)

  assert.equal(holderRewardReferenceMarketCapUsd, 10_000)
  assert.equal(holderRewardReferenceTokens, 500_000)
  assert.equal(multiplier, 1)
  assert.equal(estimate.weeklyRewardsPoolTokens, 500_000)
  assert.equal(estimate.weeklyHolderAllocationTokens, 75_000)
  assert.equal(estimate.weeklyRewardsPoolUsd, 30)
  assert.equal(estimate.weeklyHolderAllocationUsd, 4.5)
  assert.equal(estimate.estimatedRewardTokens, 28_301.886792)
  assert.equal(estimate.estimatedRewardUsd, 1.69811320752)
  assert.equal(differentLivePrice.weeklyRewardsPoolTokens, 500_000)
  assert.equal(differentLivePrice.estimatedRewardTokens, 28_301.886792)
  assert.equal(differentLivePrice.estimatedRewardUsd, 0.84905660376)
  assert.equal(getHolderRewardMarketCapMultiplier(20_000), 2)
  assert.equal(getHolderRewardMarketCapMultiplier(5_000), 0.5)
  assert.equal(getHolderRewardTokenPoolEstimate(2), 1_000_000)
})

test('payout verification requires a finalized exact transfer from the funding wallet', () => {
  const claim = {
    wallet_address: 'holder-wallet',
    funding_wallet_address: 'funding-wallet',
    token_address: 'src-mint',
    estimated_reward_tokens: '0.001',
  }
  const transaction = {
    slot: 123,
    transaction: {
      message: {
        accountKeys: [{ pubkey: 'source-account' }, { pubkey: 'destination-account' }],
        instructions: [{
          program: 'spl-token',
          parsed: {
            type: 'transferChecked',
            info: {
              source: 'source-account',
              destination: 'destination-account',
              mint: 'src-mint',
              tokenAmount: { amount: '1000' },
            },
          },
        }],
      },
    },
    meta: {
      err: null,
      preTokenBalances: [{ accountIndex: 0, mint: 'src-mint', owner: 'funding-wallet' }],
      postTokenBalances: [{ accountIndex: 1, mint: 'src-mint', owner: 'holder-wallet' }],
    },
  }

  assert.equal(verifyHolderRewardTransactionData(transaction, claim, 6), true)
  assert.throws(() => verifyHolderRewardTransactionData({
    ...transaction,
    meta: { ...transaction.meta, err: { InstructionError: [0, 'Custom'] } },
  }, claim, 6), /transaction failed/i)
  assert.throws(() => verifyHolderRewardTransactionData(transaction, {
    ...claim,
    wallet_address: 'different-holder',
  }, 6), /exact estimated SRC amount/i)
  assert.equal(getHolderRewardTokenPoolEstimate(0.5), 250_000)
  assert.equal(getHolderRewardTokenPoolEstimate(null), null)
  assert.equal(getHolderRewardMarketCapMultiplier(null), null)
})
