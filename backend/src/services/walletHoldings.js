import bs58 from 'bs58'

const goldRushUrl = 'https://api.covalenthq.com/v1'
const dexScreenerUrl = 'https://api.dexscreener.com/tokens/v1'
const solanaRpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
const balanceCacheTtlMs = 60_000
const eligibleHolderCacheTtlMs = 5 * 60_000
const maximumTokensPerChain = 300
const minimumHolderRewardsTokens = 3_000_000
const bonusHolderRewardsTokens = 5_000_000
const solanaTokenProgramIds = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
]
const goldRushChains = {
  solana: [{ id: 'solana', name: 'solana-mainnet' }],
  evm: [
    { id: 'ethereum', name: 'eth-mainnet' },
    { id: 'base', name: 'base-mainnet' },
    { id: 'bsc', name: 'bsc-mainnet' },
    { id: 'polygon', name: 'polygon-mainnet' },
    { id: 'arbitrum', name: 'arbitrum-mainnet' },
    { id: 'avalanche', name: 'avalanche-mainnet' },
    { id: 'optimism', name: 'optimism-mainnet' },
  ],
}
const goldRushChainById = new Map([
  ...goldRushChains.solana,
  ...goldRushChains.evm,
].map((chain) => [chain.id, chain]))

const balanceCache = new Map()
const pendingRequests = new Map()
const eligibleHolderCache = new Map()
const pendingEligibleHolderRequests = new Map()

function addressKey(chainId, address) {
  return chainId === 'solana' ? address : address.toLowerCase()
}

function parseTokenAmount(balance, decimals) {
  if (typeof balance !== 'string' || !/^\d+$/.test(balance)) return 0
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) return 0
  const amount = Number(balance) / (10 ** decimals)
  return Number.isFinite(amount) ? amount : 0
}

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}.`)
  return response.json()
}

async function fetchBalances(walletAddress, chain) {
  const payload = await fetchBalanceItems(walletAddress, chain, true)
  return payload
    .filter((item) => item && item.type === 'cryptocurrency' && item.is_native_token !== true && item.is_spam !== true)
    .map((item) => ({
      chainId: chain.id,
      address: String(item.contract_address || ''),
      name: String(item.contract_name || item.contract_display_name || item.contract_ticker_symbol || 'Unknown token'),
      symbol: String(item.contract_ticker_symbol || '—').toUpperCase(),
      image: String(item.logo_urls?.token_logo_url || ''),
      amount: parseTokenAmount(String(item.balance || ''), Number(item.contract_decimals)),
    }))
    .filter((item) => item.address && item.amount > 0)
    .slice(0, maximumTokensPerChain)
}

async function fetchBalanceItems(walletAddress, chain, excludeSpam) {
  const url = new URL(`${goldRushUrl}/${chain.name}/address/${encodeURIComponent(walletAddress)}/balances_v2/`)
  url.search = new URLSearchParams({
    'quote-currency': 'USD',
    ...(excludeSpam ? { 'no-spam': 'true' } : {}),
  }).toString()
  const payload = await getJson(url, {
    accept: 'application/json',
    Authorization: `Bearer ${process.env.GOLDRUSH_API_KEY}`,
  })
  if (!Array.isArray(payload?.data?.items)) throw new Error('Wallet balance provider returned an invalid response.')
  return payload.data.items
}

export function formatRawTokenAmount(balance, decimals) {
  if (typeof balance !== 'string' || !/^\d+$/.test(balance)) {
    throw new Error('Wallet balance provider returned an invalid token balance.')
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 37) {
    throw new Error('Wallet balance provider returned invalid token decimals.')
  }
  const raw = BigInt(balance).toString()
  if (decimals === 0) return raw
  const padded = raw.padStart(decimals + 1, '0')
  const whole = padded.slice(0, -decimals)
  const fractional = padded.slice(-decimals).replace(/0+$/, '')
  return fractional ? `${whole}.${fractional}` : whole
}

async function getSolanaTokenAmount(walletAddress, tokenAddress) {
  const response = await fetch(solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getTokenAccountsByOwner',
      params: [walletAddress, { mint: tokenAddress }, { encoding: 'jsonParsed' }],
    }),
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`Solana RPC returned HTTP ${response.status}.`)
  const payload = await response.json()
  if (payload?.error || !Array.isArray(payload?.result?.value)) {
    throw new Error('Solana RPC returned an invalid token balance response.')
  }
  let totalBalance = 0n
  let tokenDecimals = null
  for (const account of payload.result.value) {
    const tokenAmount = account?.account?.data?.parsed?.info?.tokenAmount
    if (!tokenAmount || typeof tokenAmount.amount !== 'string' || !/^\d+$/.test(tokenAmount.amount)) {
      throw new Error('Solana RPC returned an invalid token account balance.')
    }
    if (!Number.isInteger(tokenAmount.decimals) || tokenAmount.decimals < 0 || tokenAmount.decimals > 36) {
      throw new Error('Solana RPC returned invalid token decimals.')
    }
    if (tokenDecimals !== null && tokenDecimals !== tokenAmount.decimals) {
      throw new Error('Solana RPC returned inconsistent token decimals.')
    }
    tokenDecimals = tokenAmount.decimals
    totalBalance += BigInt(tokenAmount.amount)
  }
  return tokenDecimals === null ? '0' : formatRawTokenAmount(totalBalance.toString(), tokenDecimals)
}

export async function getWalletTokenAmount(walletAddress, chainId, tokenAddress) {
  if (chainId === 'solana') return getSolanaTokenAmount(walletAddress, tokenAddress)
  if (!process.env.GOLDRUSH_API_KEY) {
    const error = new Error('Wallet token checks are not configured. Set GOLDRUSH_API_KEY in the backend environment.')
    error.code = 'GOLDRUSH_NOT_CONFIGURED'
    throw error
  }
  const chain = goldRushChainById.get(chainId)
  if (!chain) throw new Error('This token network is not supported for wallet checks.')
  const items = await fetchBalanceItems(walletAddress, chain, false)
  const token = items.find((item) => item
    && item.type === 'cryptocurrency'
    && item.is_native_token !== true
    && (chainId === 'solana'
      ? String(item.contract_address || '') === tokenAddress
      : String(item.contract_address || '').toLowerCase() === tokenAddress.toLowerCase()))
  if (!token) return '0'
  const rawBalance = token.balance === null || token.balance === undefined ? '' : String(token.balance)
  return formatRawTokenAmount(rawBalance, Number(token.contract_decimals))
}

async function getSolanaRpcResult(method, params) {
  const response = await fetch(solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(45_000),
  })
  if (!response.ok) throw new Error(`Solana holder indexer returned HTTP ${response.status}.`)
  const payload = await response.json()
  if (payload?.error || payload?.result === undefined) {
    throw new Error(`Solana holder indexer could not complete ${method}.`)
  }
  return payload.result
}

async function loadSolanaEligibleHolderTotals(tokenAddress) {
  const [supplyResult, ...programResults] = await Promise.all([
    getSolanaRpcResult('getTokenSupply', [tokenAddress]),
    ...solanaTokenProgramIds.map((programId) => getSolanaRpcResult('getProgramAccounts', [
      programId,
      {
        encoding: 'base64',
        filters: [{ memcmp: { offset: 0, bytes: tokenAddress } }],
        dataSlice: { offset: 32, length: 40 },
      },
    ])),
  ])
  const decimals = supplyResult?.value?.decimals
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('Solana holder indexer returned invalid token decimals.')
  }

  const accountBalancesByOwner = new Map()
  for (const programAccounts of programResults) {
    if (!Array.isArray(programAccounts)) throw new Error('Solana holder indexer returned an invalid account list.')
    for (const programAccount of programAccounts) {
      const encodedData = programAccount?.account?.data
      if (!Array.isArray(encodedData) || encodedData[1] !== 'base64') {
        throw new Error('Solana holder indexer returned an invalid token account.')
      }
      const data = Buffer.from(encodedData[0], 'base64')
      if (data.length !== 40) throw new Error('Solana holder indexer returned truncated token account data.')
      const owner = data.subarray(0, 32).toString('hex')
      const rawAmount = data.readBigUInt64LE(32)
      accountBalancesByOwner.set(owner, (accountBalancesByOwner.get(owner) || 0n) + rawAmount)
    }
  }

  const minimumRawBalance = BigInt(minimumHolderRewardsTokens) * (10n ** BigInt(decimals))
  const bonusRawBalance = BigInt(bonusHolderRewardsTokens) * (10n ** BigInt(decimals))
  let totalEligibleRawBalance = 0n
  let totalWeightedEligibleRawBalance = 0n
  let eligibleHolderCount = 0
  let bonusEligibleHolderCount = 0
  const eligibleHolders = []
  for (const [owner, rawBalance] of accountBalancesByOwner) {
    if (rawBalance < minimumRawBalance) continue
    totalEligibleRawBalance += rawBalance
    eligibleHolderCount += 1
    eligibleHolders.push({
      walletAddress: bs58.encode(Buffer.from(owner, 'hex')),
      balance: formatRawTokenAmount(rawBalance.toString(), decimals),
    })
    if (rawBalance >= bonusRawBalance) {
      totalWeightedEligibleRawBalance += rawBalance * 11n
      bonusEligibleHolderCount += 1
    } else {
      totalWeightedEligibleRawBalance += rawBalance * 10n
    }
  }
  return {
    totalEligibleBalance: formatRawTokenAmount(totalEligibleRawBalance.toString(), decimals),
    totalWeightedEligibleBalance: formatRawTokenAmount(totalWeightedEligibleRawBalance.toString(), decimals + 1),
    eligibleHolderCount,
    bonusEligibleHolderCount,
    eligibleHolders,
    decimals,
    updatedAt: new Date().toISOString(),
  }
}

export async function getSolanaEligibleHolderTotals(tokenAddress) {
  const key = `solana:${tokenAddress}`
  const cached = eligibleHolderCache.get(key)
  if (cached && Date.now() - cached.cachedAt < eligibleHolderCacheTtlMs) return cached.data
  if (pendingEligibleHolderRequests.has(key)) return pendingEligibleHolderRequests.get(key)

  const request = loadSolanaEligibleHolderTotals(tokenAddress)
    .then((data) => {
      eligibleHolderCache.set(key, { data, cachedAt: Date.now() })
      return data
    })
    .finally(() => pendingEligibleHolderRequests.delete(key))
  pendingEligibleHolderRequests.set(key, request)
  return request
}

async function fetchDexPairs(chainId, tokens) {
  const chunks = []
  for (let offset = 0; offset < tokens.length; offset += 30) {
    const chunk = tokens.slice(offset, offset + 30)
    const addresses = chunk.map((token) => encodeURIComponent(token.address)).join(',')
    chunks.push(getJson(`${dexScreenerUrl}/${encodeURIComponent(chainId)}/${addresses}`, { accept: 'application/json' }))
  }
  const results = await Promise.allSettled(chunks)
  const pairs = results.flatMap((result) => result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : [])
  if (pairs.length === 0 && results.some((result) => result.status === 'rejected')) {
    throw new Error(`Market lookup failed for ${chainId}.`)
  }
  return pairs
}

export async function getTokenMarketMetrics(chainId, tokenAddress) {
  const pairs = await fetchDexPairs(chainId, [{ address: tokenAddress }])
  const matchingPairs = pairs.filter((pair) => (
    pair.chainId === chainId
    && [pair.baseToken?.address, pair.quoteToken?.address]
      .some((address) => address && addressKey(chainId, address) === addressKey(chainId, tokenAddress))
  ))
  matchingPairs.sort((left, right) => (Number(right.liquidity?.usd) || 0) - (Number(left.liquidity?.usd) || 0))
  const pair = matchingPairs.find((candidate) => {
    const price = Number(candidate.priceUsd)
    return Number.isFinite(price) && price > 0
  })
  if (!pair) return { priceUsd: null, marketCapUsd: null }
  const priceUsd = Number(pair.priceUsd)
  const marketCap = Number(pair.marketCap)
  return {
    priceUsd,
    marketCapUsd: Number.isFinite(marketCap) && marketCap > 0 ? marketCap : null,
  }
}

async function loadWalletHoldings(walletAddress, walletType) {
  const chains = goldRushChains[walletType]
  const balancesByChain = await Promise.allSettled(chains.map(async (chain) => ({
    chain,
    tokens: await fetchBalances(walletAddress, chain),
  })))
  const tokens = []
  const unavailableChains = []

  balancesByChain.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      tokens.push(...result.value.tokens)
    } else {
      unavailableChains.push(chains[index].id)
      console.warn(`Wallet holdings unavailable for ${chains[index].id}:`, result.reason?.message || result.reason)
    }
  })

  if (unavailableChains.length === chains.length) {
    throw new Error('The wallet portfolio provider could not load holdings for the connected wallet.')
  }
  if (tokens.length === 0) return { holdings: [], unavailableChains, updatedAt: new Date().toISOString() }

  const tokensByChain = new Map()
  for (const token of tokens) {
    if (!tokensByChain.has(token.chainId)) tokensByChain.set(token.chainId, [])
    tokensByChain.get(token.chainId).push(token)
  }

  const pairResults = await Promise.allSettled([...tokensByChain.entries()].map(async ([chainId, chainTokens]) => ({
    chainId,
    pairs: await fetchDexPairs(chainId, chainTokens),
  })))
  const pairsByChain = new Map()
  pairResults.forEach((result, index) => {
    if (result.status === 'fulfilled') pairsByChain.set(result.value.chainId, result.value.pairs)
    else {
      const chainId = [...tokensByChain.keys()][index]
      unavailableChains.push(chainId)
      console.warn(`Wallet holding market prices unavailable for ${chainId}:`, result.reason?.message || result.reason)
    }
  })
  if (pairsByChain.size === 0) {
    throw new Error('Wallet token balances loaded, but market prices are temporarily unavailable.')
  }

  const holdings = tokens.flatMap((token) => {
    const pairs = (pairsByChain.get(token.chainId) || []).filter((pair) => (
      pair.chainId === token.chainId
      && [pair.baseToken?.address, pair.quoteToken?.address]
        .some((address) => address && addressKey(token.chainId, address) === addressKey(token.chainId, token.address))
    ))
    pairs.sort((left, right) => (Number(right.liquidity?.usd) || 0) - (Number(left.liquidity?.usd) || 0))
    const pair = pairs.find((candidate) => {
      const price = Number(candidate.priceUsd)
      return candidate.priceUsd !== null
        && candidate.priceUsd !== undefined
        && candidate.priceUsd !== ''
        && Number.isFinite(price)
        && price > 0
    })
    if (!pair) return []
    const pairToken = [pair.baseToken, pair.quoteToken].find((item) => item?.address && addressKey(token.chainId, item.address) === addressKey(token.chainId, token.address))
    const priceUsd = Number(pair.priceUsd)
    const change24h = pair.priceChange?.h24
    return [{
      chainId: token.chainId,
      chain: String(pair.chainId),
      address: token.address,
      name: pairToken?.name || token.name,
      symbol: String(pairToken?.symbol || token.symbol).toUpperCase(),
      image: pair.info?.imageUrl || token.image,
      amount: token.amount,
      priceUsd,
      valueUsd: token.amount * priceUsd,
      change24h: change24h === null || change24h === undefined || change24h === '' || !Number.isFinite(Number(change24h))
        ? null
        : Number(change24h),
      pairUrl: String(pair.url || ''),
    }]
  })
  holdings.sort((left, right) => right.valueUsd - left.valueUsd)

  return { holdings, unavailableChains, updatedAt: new Date().toISOString() }
}

export async function getWalletHoldings(walletAddress, walletType) {
  if (!process.env.GOLDRUSH_API_KEY) {
    const error = new Error('Wallet holdings are not configured. Set GOLDRUSH_API_KEY in the backend environment.')
    error.code = 'GOLDRUSH_NOT_CONFIGURED'
    throw error
  }
  if (!goldRushChains[walletType]) throw new Error('This wallet network is not supported for holdings.')

  const cacheAddress = walletType === 'solana' ? walletAddress : walletAddress.toLowerCase()
  const key = `${walletType}:${cacheAddress}`
  const cached = balanceCache.get(key)
  if (cached && Date.now() - cached.cachedAt < balanceCacheTtlMs) return cached.data
  if (pendingRequests.has(key)) return pendingRequests.get(key)

  const request = loadWalletHoldings(walletAddress, walletType)
    .then((data) => {
      balanceCache.set(key, { data, cachedAt: Date.now() })
      return data
    })
    .finally(() => pendingRequests.delete(key))
  pendingRequests.set(key, request)
  return request
}
