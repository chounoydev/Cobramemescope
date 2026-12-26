export type Coin = {
  id: string
  name: string
  symbol: string
  image: string
  price: number
  change24h: number
  marketCap: number
  volume: number
  rank: number
  fullyDilutedValuation?: number
  circulatingSupply?: number
  totalSupply?: number
  high24h?: number
  low24h?: number
}

export type CoinMarketDetails = {
  coin: Coin
  points: { timestamp: number; priceUsd: number }[]
}

export type TrendingMemecoin = {
  rank: number
  address: string
  chainId: string
  chain: string
  name: string
  symbol: string
  image: string
  pairUrl: string
  dex: string
  ageHours: number | null
  pairCreatedAt?: number | null
  holderCount?: number | null
  priceUsd: number | null
  marketCapUsd?: number | null
  change5m?: number | null
  change1h?: number | null
  change6h?: number | null
  change24h: number | null
  liquidityUsd: number | null
  volume24h: number | null
  buys24h: number | null
  sells24h: number | null
  momentumScore: number | null
  qualityScore?: number | null
  qualityReasons?: string[]
  qualityTier?: 'STRONG' | 'WATCH' | 'EARLY' | 'INSUFFICIENT' | 'COMMUNITY'
  momentumLabel: string
  promoted: boolean
  promotedVerified?: boolean
  boostAmount: number
  marketStatus?: 'LIVE' | 'BEARISH' | 'THIN LIQUIDITY' | 'UNAVAILABLE' | 'STALE' | 'TRACKING'
  communityTracked?: boolean
  marketUpdatedAt?: string
  watchStartedAt?: string
  watchStartPriceUsd?: number | null
  lastObservedPriceUsd?: number | null
  lastPriceAlertPriceUsd?: number | null
  lastPriceAlertPercent?: number
  lastPriceAlertAt?: string
  lastLiquidityAlertUsd?: number | null
  lastLiquidityAlertAt?: string
  risk: {
    level: 'critical' | 'danger' | 'caution' | 'limited' | 'clear'
    label: string
    flaggedCount: number
    cautionCount: number
    unknownCount: number
    reasons: string[]
  }
}

export type TrendingMemecoinDetails = {
  token: { name: string; symbol: string }
  market: {
    priceUsd: number | null
    marketCapUsd: number | null
    fdvUsd: number | null
    liquidityUsd: number | null
    volume24hUsd: number | null
    change24h: number | null
    buys24h: number | null
    sells24h: number | null
    pairCreatedAt: number | null
    dex: string
    pairUrl: string
    holderCount: number | null
    holderCountSource: string | null
  }
  holderDistribution: {
    source: string | null
    developerAddress: string | null
    developerPercent: number | null
    holders: {
      address: string
      percent: number | null
      insider: boolean
      tag: string | null
      developer?: boolean
    }[]
  }
  listings: {
    dex: string
    pairAddress: string
    pairUrl: string
    liquidityUsd: number | null
    pairCreatedAt: number | null
  }[]
  chart: {
    interval: string
    points: {
      timestamp: number
      open: number
      high: number
      low: number
      close: number
      priceUsd: number
      volumeUsd: number
      marketCapUsd?: number | null
    }[]
    filteredPointCount?: number
    historyStartAt?: number | null
    historyStatus?: 'live-only' | 'unsupported' | 'loading' | 'available' | 'partial' | 'stale' | 'no-data' | 'rate-limited' | 'provider-unavailable' | 'tracked' | 'tracking-pending' | 'tracking-unavailable'
    historySource?: 'server-tracking' | 'gecko-terminal' | 'gecko-terminal+server-tracking' | null
  }
}

export type MarketChartInterval = '5s' | '15s' | '30s' | '1m' | '5m' | '15m' | '30m' | '1h' | '2h' | '3h' | '5h' | '8h' | '1d' | '1w' | '1mo'

export type TrackedMarketUpdate = {
  chainId: string
  address: string
  priceUsd?: number | null
  change24h?: number | null
  liquidityUsd?: number | null
  volume24h?: number | null
  buys24h?: number
  sells24h?: number
  pairUrl?: string
  dex?: string
  marketStatus: 'LIVE' | 'BEARISH' | 'THIN LIQUIDITY' | 'UNAVAILABLE'
  marketUpdatedAt?: string
}

export type DonorDashboard = {
  ownerAddress: string
  windowDays: number
  scannedTransactions: number
  decodedTransfers: number
  activeDonors: number
  totalSol: number
  topDonors: { rank: number; address: string; totalSol: number; transferCount: number; lastSeen: string }[]
  recentTransfers: { signature: string; donor: string; sol: number; timestamp: string }[]
  loginStats: {
    today: number
    thisYear: number
    allTime: number
    activeUsers24h: number
    emailUsers24h: number
    walletUsers24h: number
    walletConnectionsToday: number
    contractScansToday: number
    tokensTrackedToday: number
  } | null
  analyticsError?: string | null
  rpcError?: string | null
  updatedAt: string
}

export type WalletTokenHolding = {
  chainId: string
  chain: string
  address: string
  name: string
  symbol: string
  image: string
  amount: number
  priceUsd: number
  valueUsd: number
  change24h: number | null
  pairUrl: string
}

export type HolderRewardsConfig = {
  enabled: boolean
  chainId: string
  tokenAddress: string
  fundingWalletAddress: string
  minimumTokens: number
  maximumTokens: number | null
  weeklyCreatorRewardsUsd: number
}

export type HolderRewardEstimate = {
  holderSharePercent: number
  estimatedRewardUsd: number
  estimatedRewardTokens: number | null
  estimatedRewardTokenAmount: string
  baseEstimatedRewardTokens: number
  bonusPercent: number
  bonusRewardTokens: number
  bonusMultiplier: number
  weeklyRewardsPoolTokens: number
  weeklyHolderAllocationTokens: number
  weeklyRewardsPoolUsd: number
  weeklyHolderAllocationUsd: number
  eligibleHolderCount: number
  bonusEligibleHolderCount: number
  totalEligibleBalance: string
  totalWeightedEligibleBalance: string
  snapshotHolderBalance: string
  tokenDecimals: number
  marketCapUsd: number | null
  baselineMarketCapUsd: number | null
  marketCapChangePercent: number | null
  tokenPriceUsd: number | null
  snapshotUpdatedAt: string
}

export type HolderRewardClaim = {
  id: string
  walletAddress: string
  chainId: string
  periodStart: string
  tokenAddress: string
  fundingWalletAddress: string
  tokenBalance: string
  weeklyCreatorRewardsUsd: number
  estimatedRewardUsd: number
  estimatedRewardTokens: string
  holderSharePercent: number
  status: 'pending' | 'processing' | 'successful' | 'rejected'
  transactionSignature: string | null
  verifiedAt: string | null
  createdAt: string
  updatedAt: string
}

export type HolderEligibilityResult = Omit<HolderRewardsConfig, 'enabled' | 'fundingWalletAddress'> & {
  walletAddress: string
  amount: string
  holderRewardsPercent: number
  eligible: boolean
  estimate: HolderRewardEstimate | null
  estimateError: string | null
  checkedAt: string
}

export type PublicHolderRewardsConfig = HolderRewardsConfig & {
  configured: boolean
  holderRewardsPercent: number
  referenceMarketCapUsd: number
  baseWeeklyHolderRewardsUsd: number
  weeklyHolderRewardsUsd: number | null
  weeklyHolderRewardsTokens: number | null
  weeklyRewardsPoolTokens: number | null
  weeklyRewardsPoolUsd: number | null
  weeklyHolderAllocationTokens: number | null
  weeklyHolderAllocationUsd: number | null
  remainingRewardsPoolTokens: number | null
  actualFundedRewardsTokens: number | null
  claimableRewardsTokens: number | null
  marketCapUsd: number | null
  baselineMarketCapUsd: number | null
  marketCapChangePercent: number | null
  marketCapMultiplier: number | null
  marketCapUpdatedAt: string | null
  marketCapTrackingError: string | null
  fundingTrackingError: string | null
}

export type LandingEvent = {
  id: string
  badge: string
  title: string
  description: string
  eventDate: string
  cta: string
  linkUrl: string
  imageUrl: string
  displayOrder: number
}

export type LandingPartnership = {
  id: string
  name: string
  logoUrl: string
  displayOrder: number
  active: boolean
}

export type StaffWallet = {
  walletAddress: string
  createdAt: string
}

export type AdminUser = {
  identityKey: string
  email: string | null
  username: string | null
  authType: 'email' | 'wallet'
  createdAt: string
  bannedAt: string | null
  banReason: string | null
  invitedCount: number
}

export type AdminPointAward = {
  id: string
  identityKey: string
  username: string
  points: number
  note: string
  adminIdentityKey: string
  createdAt: string
}

export type CobraGameId = 'wheel' | 'dice' | 'slots' | 'scratch' | 'cards'
export type CobraGameOutcome = 'loss' | 'normal' | 'mini_jackpot' | 'jackpot'
export type CobraGameSuppressedReason = 'daily_winner_cap' | 'daily_payout_cap' | 'point_pool' | null

export type CobraGameConfig = {
  id: CobraGameId
  name: string
  active: boolean
  minBet: number
  maxBet: number
  normalChance: number
  normalMultiplier: number
  miniJackpotChance: number
  miniJackpotMultiplier: number
  jackpotChance: number
  jackpotMultiplier: number
  dailyWinnerCap: number
  dailyPayoutCap: number
  todayWinners: number
  todayPaid: number
}

export type CobraGamePlay = {
  id: string
  gameId: CobraGameId
  wager: number
  outcome: CobraGameOutcome
  payout: number
  suppressedReason: CobraGameSuppressedReason
  createdAt: string
}

export type AdminChatMessage = {
  id: string
  senderIdentityKey?: string
  senderWalletAddress: string
  senderName: string
  senderUsername?: string | null
  senderAvatarSeed?: number
  senderHasAvatar?: boolean
  senderAvatarVersion?: string | null
  message: string
  attachmentName: string | null
  attachmentContentType: string | null
  createdAt: string
  editedAt?: string | null
  deletedAt?: string | null
  senderRole?: 'admin' | 'member'
}

export async function fetchCommunityChatMessages(): Promise<AdminChatMessage[]> {
  const response = await fetch(`${apiBaseUrl}/api/community/chat/messages`, { cache: 'no-store' })
  const payload = await readApiResponse<{ messages?: AdminChatMessage[]; error?: string }>(response, 'Could not load the community chat.')
  if (!response.ok || !Array.isArray(payload.messages)) throw new Error(payload.error || 'Could not load the community chat.')
  return payload.messages
}

export async function sendCommunityChatMessage(token: string, message: string): Promise<AdminChatMessage> {
  const response = await fetch(`${apiBaseUrl}/api/community/chat/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  const payload = await readApiResponse<{ message?: AdminChatMessage; error?: string }>(response, 'Could not send your message.')
  if (!response.ok || !payload.message?.id) throw new Error(payload.error || 'Could not send your message.')
  return payload.message
}

export async function uploadCommunityChatImage(token: string, file: File, message: string): Promise<AdminChatMessage> {
  const url = new URL(`${apiBaseUrl}/api/community/chat/attachments`, window.location.origin)
  if (message) url.searchParams.set('message', message)
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  })
  const payload = await readApiResponse<{ message?: AdminChatMessage; error?: string }>(response, 'Could not upload the image.')
  if (!response.ok || !payload.message?.id) throw new Error(payload.error || 'Could not upload the image.')
  return payload.message
}

export function communityChatAttachmentUrl(messageId: string): string {
  return `${apiBaseUrl}/api/community/chat/messages/${encodeURIComponent(messageId)}/attachment`
}

export async function editCommunityChatMessage(token: string, messageId: string, message: string): Promise<AdminChatMessage> {
  const response = await fetch(`${apiBaseUrl}/api/community/chat/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  const payload = await readApiResponse<{ message?: AdminChatMessage; error?: string }>(response, 'Could not edit your message.')
  if (!response.ok || !payload.message) throw new Error(payload.error || 'Could not edit your message.')
  return payload.message
}

export async function deleteCommunityChatMessage(token: string, messageId: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/community/chat/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + token },
  })
  if (!response.ok) {
    const payload = await readApiResponse<{ error?: string }>(response, 'Could not delete your message.')
    throw new Error(payload.error || 'Could not delete your message.')
  }
}

export type AdminInviteLeader = Pick<AdminUser, 'identityKey' | 'email' | 'username' | 'authType' | 'createdAt' | 'invitedCount'>

export type CobraTask = {
  id: string
  title: string
  description: string
  points: number
  active?: boolean
  completed?: boolean
  taskType?: 'general' | 'social'
  platform?: string
  actionUrl?: string
  verification?: 'automatic' | 'manual'
  proofLabel?: string
  submissionStatus?: 'pending' | 'approved' | 'rejected'
  submissionReviewNote?: string
  createdAt?: string
}

export type DailyLoginReward = {
  totalPoints: number
  streak: number
  longestStreak: number
  claimedToday: boolean
  nextPoints: number
  awarded?: number
  alreadyClaimed?: boolean
}

export type RewardsLeaderboardEntry = {
  rank: number
  username: string
  avatarSeed: number
  hasAvatar: boolean
  avatarVersion: string | null
  points: number
  invitedCount: number
}

export type RewardsLeaderboardSort = 'points' | 'invites'

export type RewardsLeaderboardPage = {
  leaders: RewardsLeaderboardEntry[]
  total: number
  totalPointsHeld: number
  limit: number
  offset: number
}

export type PromotionCurrency = 'SOL' | 'USDT' | 'USDC'

export type PromotionOptions = {
  receiver: string
  baseDays: number
  basePriceUsd: number
  periodDays: number
  maxDays: number
  currency: PromotionCurrency
  currencies: PromotionCurrency[]
  solPriceUsd: number
}

export type TokenPromotionOrder = {
  id: string | number
  days: number
  currency: PromotionCurrency
  priceAmount: number
  priceUsd: number
  solPriceUsd: number
}

export type AdminPaidPromotion = {
  id: string
  name: string
  symbol: string
  address: string
  image: string
  website: string
  social: string
  description: string
  days: number
  currency: PromotionCurrency
  price_amount: number
  payment_signature: string
  created_at: string
}

export async function fetchPromotionOptions(): Promise<PromotionOptions> {
  const response = await fetch(`${apiBaseUrl}/api/promotions/options`, { cache: 'no-store' })
  const payload = await readApiResponse<PromotionOptions & { error?: string }>(response, 'Could not load promotion pricing.')
  if (!response.ok) throw new Error(payload.error || 'Could not load promotion pricing.')
  return payload
}

export async function createTokenPromotion(token: string, promotion: {
  name: string
  symbol: string
  mintAddress: string
  imageUrl?: string
  websiteUrl?: string
  socialUrl?: string
  description: string
  days: number
  currency: PromotionCurrency
}): Promise<TokenPromotionOrder> {
  const response = await fetch(`${apiBaseUrl}/api/promotions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(promotion),
  })
  const payload = await readApiResponse<{ promotion?: TokenPromotionOrder; error?: string }>(response, 'Could not create this promotion.')
  if (!response.ok || !payload.promotion) throw new Error(payload.error || 'Could not create this promotion.')
  return payload.promotion
}

export async function uploadTokenPromotionImage(token: string, file: File): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/api/promotions/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: file,
  })
  const payload = await readApiResponse<{ url?: string; error?: string }>(response, 'Could not upload the token photo.')
  if (!response.ok || !payload.url) throw new Error(payload.error || 'Could not upload the token photo.')
  return payload.url.startsWith('http') ? payload.url : `${apiBaseUrl}${payload.url}`
}

export async function verifyTokenPromotionPayment(token: string, promotionId: string | number, signature: string): Promise<{ status: 'paid' | 'listed'; pendingApproval: boolean }> {
  const response = await fetch(`${apiBaseUrl}/api/promotions/${encodeURIComponent(promotionId)}/verify-payment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ signature }),
  })
  const payload = await readApiResponse<{ status?: 'paid' | 'listed'; pendingApproval?: boolean; error?: string }>(response, 'Could not verify this payment.')
  if (!response.ok) throw new Error(payload.error || 'Could not verify this payment.')
  if (payload.status !== 'paid' && payload.status !== 'listed') throw new Error('The promotion review status was not returned.')
  return { status: payload.status, pendingApproval: payload.pendingApproval === true }
}
export type SeasonalTheme = 'none' | 'christmas' | 'halloween' | 'new-year'
const seasonalThemeValues = new Set<string>(['none', 'christmas', 'halloween', 'new-year'])

function isSeasonalTheme(value: unknown): value is SeasonalTheme {
  return typeof value === 'string' && seasonalThemeValues.has(value)
}

export type ScanCheck = {
  id: string
  label: string
  status: 'danger' | 'caution' | 'clear' | 'unknown'
  value?: string
  detail: string
  source: string
}

export type ContractScan = {
  address: string
  chain: string
  token: { name: string; symbol: string; imageUrl?: string }
  market: {
    chainId?: string | null
    dex: string
    url: string
    priceUsd: number | null
    liquidityUsd: number | null
    fdv: number | null
    volume24h: number | null
    buys24h: number | null
    sells24h: number | null
    pairCreatedAt: number | null
  } | null
  security: {
    source: string
    available: boolean
    score: number | null
    holders: { address: string; percent: number | null; insider: boolean; tag: string }[]
  }
  checks: ScanCheck[]
  summary: { level: 'critical' | 'danger' | 'caution' | 'limited' | 'clear'; flaggedCount: number; cautionCount: number; unknownCount: number }
  sources: { market: string; security: string }
  checkedAt: string
}

const configuredApiBaseUrl = import.meta.env.VITE_API_URL?.trim() || ''
const apiBaseUrl = import.meta.env.DEV ? '' : configuredApiBaseUrl

export function publicProfileAvatarUrl(usernameValue: string, version?: string | null) {
  const username = encodeURIComponent(usernameValue)
  const cacheVersion = version ? `?v=${encodeURIComponent(version)}` : ''
  return `${apiBaseUrl}/api/auth/public-profiles/${username}/avatar${cacheVersion}`
}

function resolveApiResourceUrl(url: string) {
  if (!url || /^(?:https?:)?\/\//i.test(url) || /^(?:data|blob):/i.test(url)) return url
  return new URL(url, `${apiBaseUrl || window.location.origin}/`).toString()
}

export type AssistantMessage = { role: 'user' | 'model'; text: string }

export async function askMemeScopeAssistant(
  message: string,
  history: AssistantMessage[],
  scanContext: string,
  token: string,
): Promise<string> {
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}/api/assistant`, {
      method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history, scanContext }),
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Could not reach the SHIBA RUG CHECKER API. Check that the backend is running and the API URL is correct.')
    }
    throw error
  }
  const payload = await readApiResponse<{ answer?: string; error?: string }>(response, 'The AI guide could not answer right now.')
  if (!response.ok || !payload.answer) throw new Error(payload.error || 'The AI guide could not answer right now.')
  return payload.answer
}

async function readApiResponse<T extends { error?: string }>(response: Response, fallbackError: string): Promise<T> {
  const body = await response.text()
  if (!body) return {} as T
  const contentType = response.headers.get('content-type')?.toLowerCase() || ''
  if (contentType.includes('text/html') || /^\s*</.test(body)) {
    return { error: fallbackError } as T
  }
  try {
    return JSON.parse(body) as T
  } catch {
    return { error: body.trim() || fallbackError } as T
  }
}

export async function fetchTrendingMemecoins(): Promise<{ coins: TrendingMemecoin[]; updatedAt: string; windowDays: number; refreshSeconds: number; excludedChange24h: number; stale: boolean; warnings: string[] }> {
  const response = await fetch(`${apiBaseUrl}/api/market/trending?limit=400`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await readApiResponse<{ coins?: TrendingMemecoin[]; updatedAt?: string; windowDays?: number; refreshSeconds?: number; excludedChange24h?: number; stale?: boolean; warnings?: string[]; error?: string }>(response, 'Could not load new market launches.')
  if (!response.ok || !Array.isArray(payload.coins)) throw new Error(payload.error || 'Could not load new market launches.')
  return {
    coins: payload.coins,
    updatedAt: payload.updatedAt || new Date().toISOString(),
    windowDays: payload.windowDays || 30,
    refreshSeconds: payload.refreshSeconds || 60,
    excludedChange24h: payload.excludedChange24h ?? -20,
    stale: payload.stale === true,
    warnings: Array.isArray(payload.warnings) ? payload.warnings.filter((warning): warning is string => typeof warning === 'string') : [],
  }
}

export async function fetchNewPairs(): Promise<{ coins: TrendingMemecoin[]; updatedAt: string; windowDays: number; refreshSeconds: number; stale: boolean; warnings: string[] }> {
  const response = await fetch(`${apiBaseUrl}/api/market/trending/pairs?limit=400`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await readApiResponse<{ coins?: TrendingMemecoin[]; updatedAt?: string; windowDays?: number; refreshSeconds?: number; stale?: boolean; warnings?: string[]; error?: string }>(response, 'Could not load recently created pairs.')
  if (!response.ok || !Array.isArray(payload.coins)) throw new Error(payload.error || 'Could not load recently created pairs.')
  return {
    coins: payload.coins,
    updatedAt: payload.updatedAt || new Date().toISOString(),
    windowDays: payload.windowDays || 30,
    refreshSeconds: payload.refreshSeconds || 60,
    stale: payload.stale === true,
    warnings: Array.isArray(payload.warnings) ? payload.warnings.filter((warning): warning is string => typeof warning === 'string') : [],
  }
}

export async function fetchTrendingMemecoinDetails(chainId: string, address: string, interval: MarketChartInterval = '1h', signal?: AbortSignal): Promise<TrendingMemecoinDetails> {
  const query = new URLSearchParams({ interval })
  const response = await fetch(`${apiBaseUrl}/api/market/trending/${encodeURIComponent(chainId)}/${encodeURIComponent(address)}?${query}`, { signal })
  const payload = await readApiResponse<TrendingMemecoinDetails & { error?: string }>(response, 'Could not load token market details. The API may be unavailable or timed out.')
  if (!response.ok || !payload.market || !Array.isArray(payload.chart?.points)) throw new Error(payload.error || 'Could not load token market details.')
  return payload
}

export async function fetchTrendingMemecoinSparkline(
  chainId: string,
  address: string,
  signal?: AbortSignal,
): Promise<TrendingMemecoinDetails['chart']['points']> {
  const query = new URLSearchParams({ interval: '1h', chartOnly: 'true' })
  const response = await fetch(`${apiBaseUrl}/api/market/trending/${encodeURIComponent(chainId)}/${encodeURIComponent(address)}?${query}`, { signal })
  const payload = await readApiResponse<{ chart?: TrendingMemecoinDetails['chart']; error?: string }>(
    response,
    'Could not load this token’s 24-hour price trend.',
  )
  if (!response.ok || !Array.isArray(payload.chart?.points)) {
    throw new Error(payload.error || 'Could not load this token’s 24-hour price trend.')
  }
  return payload.chart.points
}

export async function fetchTrackedMarketUpdates(tokens: { chainId: string; address: string }[]): Promise<TrackedMarketUpdate[]> {
  if (tokens.length === 0) return []
  const response = await fetch(`${apiBaseUrl}/api/market/trending/watchlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tokens }),
  })
  const payload = await response.json() as { updates?: TrackedMarketUpdate[]; error?: string }
  if (!response.ok || !Array.isArray(payload.updates)) throw new Error(payload.error || 'Could not refresh saved token markets.')
  return payload.updates
}

export async function fetchDonorDashboard(token: string): Promise<DonorDashboard> {
  const response = await fetch(`${apiBaseUrl}/api/admin/donors`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<DonorDashboard & { error?: string }>(response, 'Could not load the private donor dashboard.')
  if (!response.ok) throw new Error(payload.error || 'Could not load the private donor dashboard.')
  return payload
}

async function adminRequest<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response | undefined
  const method = String(init.method || 'GET').toUpperCase()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await fetch(`${apiBaseUrl}${path}`, {
        ...init,

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      })
      if ([502, 503, 504].includes(response.status) && method === 'GET' && attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)))
        continue
      }
      break
    } catch (error) {
      if (error instanceof TypeError && attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)))
        continue
      }
      if (error instanceof TypeError) throw new Error('Could not reach the SHIBA RUG CHECKER API. Check that the backend is running and the API URL is correct.')
      throw error
    }
  }
  if (!response) throw new Error('The private admin request could not be started.')
  const payload = await readApiResponse<T & { error?: string }>(response, 'The private admin request failed.')
  if (!response.ok) throw new Error(payload.error || 'The private admin request failed.')
  return payload as T
}

export function fetchAdminAccess(token: string): Promise<{ role: 'owner' | 'staff'; walletAddress: string }> {
  return adminRequest(token, '/api/admin/access')
}

export async function fetchAdminPaidPromotions(token: string): Promise<AdminPaidPromotion[]> {
  const payload = await adminRequest<{ promotions?: AdminPaidPromotion[] }>(token, '/api/admin/promotions')
  if (!Array.isArray(payload.promotions)) throw new Error('The paid promotion review queue was not returned.')
  return payload.promotions
}

export async function approveAdminPaidPromotion(token: string, promotionId: string): Promise<void> {
  const payload = await adminRequest<{ promotion?: { id?: string } }>(token, `/api/admin/promotions/${encodeURIComponent(promotionId)}/approve`, {
    method: 'POST',
  })
  if (!payload.promotion?.id) throw new Error('The approved promotion was not returned.')
}

export async function fetchAdminChatMessages(token: string): Promise<AdminChatMessage[]> {
  const payload = await adminRequest<{ messages?: AdminChatMessage[] }>(token, '/api/admin/chat/messages')
  if (!Array.isArray(payload.messages)) throw new Error('The admin chat messages were not returned.')
  return payload.messages
}

export async function clearAdminChatConversation(token: string): Promise<number> {
  const payload = await adminRequest<{ deletedCount?: number }>(token, '/api/admin/chat/messages', { method: 'DELETE' })
  return Number(payload.deletedCount || 0)
}

export async function sendAdminChatMessage(token: string, message: string): Promise<AdminChatMessage> {
  const payload = await adminRequest<{ message?: AdminChatMessage }>(token, '/api/admin/chat/messages', {
    method: 'POST',
    body: JSON.stringify({ message }),
  })
  if (!payload.message?.id) throw new Error('The sent message was not returned.')
  return payload.message
}

export async function uploadAdminChatAttachment(token: string, file: File, contentType: string, message: string): Promise<AdminChatMessage> {
  const url = new URL(`${apiBaseUrl}/api/admin/chat/attachments`, window.location.origin)
  if (message) url.searchParams.set('message', message)
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  })
  const payload = await readApiResponse<{ message?: AdminChatMessage; error?: string }>(response, 'Could not upload this chat attachment.')
  if (!response.ok || !payload.message?.id) throw new Error(payload.error || 'Could not upload this chat attachment.')
  return payload.message
}

export async function fetchAdminChatAttachment(token: string, messageId: string): Promise<Blob> {
  const response = await fetch(`${apiBaseUrl}/api/admin/chat/messages/${encodeURIComponent(messageId)}/attachment`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    const payload = await readApiResponse<{ error?: string }>(response, 'Could not load this chat attachment.')
    throw new Error(payload.error || 'Could not load this chat attachment.')
  }
  return response.blob()
}

export async function fetchLandingEvents(): Promise<LandingEvent[]> {
  const response = await fetch(`${apiBaseUrl}/api/content/events`)
  const payload = await readApiResponse<{ events?: LandingEvent[]; error?: string }>(response, 'Could not load landing events.')
  if (!response.ok || !Array.isArray(payload.events)) throw new Error(payload.error || 'Could not load landing events.')
  return payload.events.map((event) => ({ ...event, imageUrl: resolveApiResourceUrl(event.imageUrl) }))
}

export async function fetchLandingPartnerships(): Promise<LandingPartnership[]> {
  const response = await fetch(`${apiBaseUrl}/api/content/partnerships`, { cache: 'no-store' })
  const payload = await readApiResponse<{ partnerships?: LandingPartnership[]; error?: string }>(
    response,
    'Could not load landing partnerships.',
  )
  if (!response.ok || !Array.isArray(payload.partnerships)) {
    throw new Error(payload.error || 'Could not load landing partnerships.')
  }
  return payload.partnerships.map((partnership) => ({
    ...partnership,
    logoUrl: resolveApiResourceUrl(partnership.logoUrl),
  }))
}

export async function fetchSiteTheme(): Promise<SeasonalTheme> {
  let lastError: Error | null = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${apiBaseUrl}/api/content/theme`, { cache: 'no-store' })
      const payload = await readApiResponse<{ theme?: SeasonalTheme; error?: string }>(response, 'Could not load the site appearance.')
      if (!response.ok || !isSeasonalTheme(payload.theme)) {
        throw new Error(payload.error || 'The site appearance was not returned.')
      }
      return payload.theme
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Could not load the site appearance.')
      if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)))
    }
  }
  throw lastError || new Error('Could not load the site appearance.')
}

export async function saveAdminSiteTheme(token: string, theme: SeasonalTheme): Promise<SeasonalTheme> {
  const payload = await adminRequest<{ theme?: SeasonalTheme }>(token, '/api/admin/theme', {
    method: 'PUT',
    body: JSON.stringify({ theme }),
  })
  if (!isSeasonalTheme(payload.theme)) {
    throw new Error('The saved site appearance was not returned.')
  }
  return payload.theme
}

export async function fetchAdminHolderRewardsConfig(token: string): Promise<{ config: HolderRewardsConfig; chains: { id: string; name: string }[] }> {
  const payload = await adminRequest<{ config?: HolderRewardsConfig; chains?: { id: string; name: string }[] }>(token, '/api/admin/holder-rewards')
  if (!payload.config || !Array.isArray(payload.chains)) throw new Error('Holder reward settings were not returned.')
  return { config: payload.config, chains: payload.chains }
}

export async function saveAdminHolderRewardsConfig(token: string, config: HolderRewardsConfig): Promise<HolderRewardsConfig> {
  const payload = await adminRequest<{ config?: HolderRewardsConfig }>(token, '/api/admin/holder-rewards', {
    method: 'PUT',
    body: JSON.stringify(config),
  })
  if (!payload.config) throw new Error('The saved holder reward settings were not returned.')
  return payload.config
}

export async function fetchAdminHolderRewardClaims(token: string): Promise<HolderRewardClaim[]> {
  const payload = await adminRequest<{ claims?: HolderRewardClaim[] }>(token, '/api/admin/holder-rewards/claims')
  if (!Array.isArray(payload.claims)) throw new Error('The holder claim queue was not returned.')
  return payload.claims
}

export async function updateAdminHolderRewardClaim(
  token: string,
  claimId: string,
  status: 'processing' | 'successful' | 'rejected',
  transactionSignature = '',
): Promise<HolderRewardClaim> {
  const payload = await adminRequest<{ claim?: HolderRewardClaim }>(token, `/api/admin/holder-rewards/claims/${encodeURIComponent(claimId)}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status, transactionSignature }),
  })
  if (!payload.claim) throw new Error('The updated holder claim was not returned.')
  return payload.claim
}

export async function fetchAdminEvents(token: string): Promise<LandingEvent[]> {
  const payload = await adminRequest<{ events?: LandingEvent[] }>(token, '/api/admin/events')
  if (!Array.isArray(payload.events)) throw new Error('The event list was not returned.')
  return payload.events.map((event) => ({ ...event, imageUrl: resolveApiResourceUrl(event.imageUrl) }))
}

export async function fetchAdminPartnerships(token: string): Promise<LandingPartnership[]> {
  const payload = await adminRequest<{ partnerships?: LandingPartnership[] }>(token, '/api/admin/partnerships')
  if (!Array.isArray(payload.partnerships)) throw new Error('The partnership list was not returned.')
  return payload.partnerships.map((partnership) => ({
    ...partnership,
    logoUrl: resolveApiResourceUrl(partnership.logoUrl),
  }))
}

export async function saveAdminPartnership(
  token: string,
  partnership: Omit<LandingPartnership, 'id'>,
  id: string | null,
): Promise<LandingPartnership> {
  const saved = await adminRequest<LandingPartnership>(
    token,
    id ? `/api/admin/partnerships/${encodeURIComponent(id)}` : '/api/admin/partnerships',
    {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(partnership),
    },
  )
  return { ...saved, logoUrl: resolveApiResourceUrl(saved.logoUrl) }
}

export async function deleteAdminPartnership(token: string, id: string): Promise<void> {
  await adminRequest<null>(token, `/api/admin/partnerships/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function saveAdminEvent(token: string, event: Omit<LandingEvent, 'id' | 'displayOrder'>, id: string | null): Promise<LandingEvent> {
  return adminRequest(token, id ? `/api/admin/events/${encodeURIComponent(id)}` : '/api/admin/events', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(event),
  })
}

export async function uploadAdminContentImage(token: string, file: File): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/api/admin/event-images`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type,
    },
    body: file,
  })
  const payload = await readApiResponse<{ id?: string; error?: string }>(response, 'Could not upload the image.')
  if (!response.ok || !payload.id || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(payload.id)) {
    throw new Error(payload.error || 'The uploaded image was not returned.')
  }
  return `${apiBaseUrl}/api/content/event-images/${payload.id}`
}

export async function deleteLandingEvent(token: string, id: string): Promise<void> {
  await adminRequest<null>(token, `/api/admin/events/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchAdminStaff(token: string): Promise<StaffWallet[]> {
  const payload = await adminRequest<{ staff?: StaffWallet[] }>(token, '/api/admin/staff')
  if (!Array.isArray(payload.staff)) throw new Error('The staff list was not returned.')
  return payload.staff
}

export async function fetchAdminUsers(token: string, search: string, status: 'all' | 'banned', offset: number): Promise<{ users: AdminUser[]; total: number; limit: number; offset: number }> {
  const params = new URLSearchParams({ search, status, limit: '50', offset: String(offset) })
  const payload = await adminRequest<{ users?: AdminUser[]; total?: number; limit?: number; offset?: number }>(token, `/api/admin/users?${params}`)
  if (!Array.isArray(payload.users) || typeof payload.total !== 'number' || typeof payload.limit !== 'number' || typeof payload.offset !== 'number') {
    throw new Error('The user directory was not returned.')
  }
  return { users: payload.users, total: payload.total, limit: payload.limit, offset: payload.offset }
}

export async function fetchAdminInviteLeaderboard(token: string, search: string, offset: number): Promise<{ leaders: AdminInviteLeader[]; total: number; limit: number; offset: number }> {
  const params = new URLSearchParams({ search, limit: '50', offset: String(offset) })
  const payload = await adminRequest<{ leaders?: AdminInviteLeader[]; total?: number; limit?: number; offset?: number }>(token, `/api/admin/invites/leaderboard?${params}`)
  if (!Array.isArray(payload.leaders) || typeof payload.total !== 'number' || typeof payload.limit !== 'number' || typeof payload.offset !== 'number') {
    throw new Error('The invite leaderboard was not returned.')
  }
  return { leaders: payload.leaders, total: payload.total, limit: payload.limit, offset: payload.offset }
}

export async function fetchAdminPointAwards(token: string): Promise<AdminPointAward[]> {
  const payload = await adminRequest<{ awards?: AdminPointAward[] }>(token, '/api/admin/rewards/awards')
  if (!Array.isArray(payload.awards)) throw new Error('The points award history was not returned.')
  return payload.awards
}

export async function fetchAdminGameConfigs(token: string): Promise<CobraGameConfig[]> {
  const payload = await adminRequest<{ games?: CobraGameConfig[] }>(token, '/api/admin/games')
  if (!Array.isArray(payload.games) || !payload.games.every(isCobraGameConfig)) {
    throw new Error('The games configuration was not returned.')
  }
  return payload.games
}

export async function saveAdminGameConfig(token: string, game: CobraGameConfig): Promise<CobraGameConfig> {
  const payload = await adminRequest<{ game?: CobraGameConfig }>(token, `/api/admin/games/${encodeURIComponent(game.id)}`, {
    method: 'PUT',
    body: JSON.stringify(game),
  })
  if (!payload.game || !isCobraGameConfig(payload.game)) throw new Error('The saved game configuration was not returned.')
  return payload.game
}

export async function awardAdminPoints(
  token: string,
  award: { username: string; points: number; note: string; requestId: string },
): Promise<{ award: AdminPointAward; alreadyProcessed: boolean; totalPoints: number; remainingSupply: number }> {
  const payload = await adminRequest<{
    award?: AdminPointAward
    alreadyProcessed?: boolean
    totalPoints?: number
    remainingSupply?: number
  }>(token, '/api/admin/rewards/awards', {
    method: 'POST',
    body: JSON.stringify(award),
  })
  if (
    !payload.award
    || typeof payload.alreadyProcessed !== 'boolean'
    || typeof payload.totalPoints !== 'number'
    || typeof payload.remainingSupply !== 'number'
  ) {
    throw new Error('The points award result was incomplete.')
  }
  return {
    award: payload.award,
    alreadyProcessed: payload.alreadyProcessed,
    totalPoints: payload.totalPoints,
    remainingSupply: payload.remainingSupply,
  }
}

function isCobraGameConfig(value: unknown): value is CobraGameConfig {
  if (!value || typeof value !== 'object') return false
  const game = value as Record<string, unknown>
  return ['wheel', 'dice', 'slots', 'scratch', 'cards'].includes(String(game.id))
    && typeof game.name === 'string'
    && typeof game.active === 'boolean'
    && typeof game.minBet === 'number'
    && typeof game.maxBet === 'number'
    && typeof game.normalChance === 'number'
    && typeof game.normalMultiplier === 'number'
    && game.normalMultiplier >= 1 && game.normalMultiplier <= 2
    && typeof game.miniJackpotChance === 'number'
    && typeof game.miniJackpotMultiplier === 'number'
    && game.miniJackpotMultiplier >= 1 && game.miniJackpotMultiplier <= 3
    && typeof game.jackpotChance === 'number'
    && typeof game.jackpotMultiplier === 'number'
    && game.jackpotMultiplier >= 1 && game.jackpotMultiplier <= 5
    && typeof game.dailyWinnerCap === 'number'
    && typeof game.dailyPayoutCap === 'number'
    && typeof game.todayWinners === 'number'
    && typeof game.todayPaid === 'number'
}

function isCobraGamePlay(value: unknown): value is CobraGamePlay {
  if (!value || typeof value !== 'object') return false
  const play = value as Record<string, unknown>
  return typeof play.id === 'string'
    && ['wheel', 'dice', 'slots', 'scratch', 'cards'].includes(String(play.gameId))
    && typeof play.wager === 'number'
    && ['loss', 'normal', 'mini_jackpot', 'jackpot'].includes(String(play.outcome))
    && typeof play.payout === 'number'
    && (play.suppressedReason === null
      || ['daily_winner_cap', 'daily_payout_cap', 'point_pool'].includes(String(play.suppressedReason)))
    && typeof play.createdAt === 'string'
}

export async function fetchCobraGames(token: string): Promise<{ games: CobraGameConfig[]; totalPoints: number; poolRemaining: number }> {
  const response = await fetch(`${apiBaseUrl}/api/games`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<{
    games?: CobraGameConfig[]
    totalPoints?: number
    poolRemaining?: number
    error?: string
  }>(response, 'Could not load the games.')
  if (
    !response.ok
    || !Array.isArray(payload.games)
    || !payload.games.every(isCobraGameConfig)
    || typeof payload.totalPoints !== 'number'
    || typeof payload.poolRemaining !== 'number'
  ) {
    throw new Error(payload.error || 'Could not load the games.')
  }
  return { games: payload.games, totalPoints: payload.totalPoints, poolRemaining: payload.poolRemaining }
}

export async function playCobraGame(
  token: string,
  gameId: CobraGameId,
  wager: number,
  requestId: string,
): Promise<{ play: CobraGamePlay; totalPoints: number; poolRemaining: number; game: CobraGameConfig | null }> {
  const response = await fetch(`${apiBaseUrl}/api/games/${gameId}/play`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ wager, requestId }),
  })
  const payload = await readApiResponse<{
    play?: CobraGamePlay
    totalPoints?: number
    poolRemaining?: number
    game?: CobraGameConfig | null
    error?: string
  }>(response, 'Could not play this game.')
  if (
    !response.ok
    || !payload.play
    || !isCobraGamePlay(payload.play)
    || typeof payload.totalPoints !== 'number'
    || typeof payload.poolRemaining !== 'number'
    || (payload.game !== null && (!payload.game || !isCobraGameConfig(payload.game)))
  ) {
    throw new Error(payload.error || 'Could not play this game.')
  }
  return {
    play: payload.play,
    totalPoints: payload.totalPoints,
    poolRemaining: payload.poolRemaining,
    game: payload.game ?? null,
  }
}

export function banAdminUser(token: string, identityKey: string, reason: string): Promise<Pick<AdminUser, 'identityKey' | 'bannedAt' | 'banReason'>> {
  return adminRequest(token, `/api/admin/users/${encodeURIComponent(identityKey)}/ban`, {
    method: 'PUT',
    body: JSON.stringify({ reason }),
  })
}

export async function unbanAdminUser(token: string, identityKey: string): Promise<void> {
  await adminRequest<null>(token, `/api/admin/users/${encodeURIComponent(identityKey)}/ban`, { method: 'DELETE' })
}

export function addStaffWallet(token: string, walletAddress: string): Promise<StaffWallet> {
  return adminRequest(token, '/api/admin/staff', { method: 'POST', body: JSON.stringify({ walletAddress }) })
}

export async function deleteStaffWallet(token: string, walletAddress: string): Promise<void> {
  await adminRequest<null>(token, `/api/admin/staff/${encodeURIComponent(walletAddress)}`, { method: 'DELETE' })
}

export async function fetchContractScan(address: string): Promise<ContractScan> {
  const response = await fetch(`${apiBaseUrl}/api/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  })
  const payload = await response.json() as ContractScan & { error?: string }
  if (!response.ok) throw new Error(payload.error || 'Could not scan this contract.')
  return payload
}

export async function requestWalletChallenge(address: string): Promise<{ nonce: string; message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/wallet/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  })
  const payload = await readApiResponse<{ nonce?: string; message?: string; error?: string }>(response, 'Could not start wallet sign-in.')
  if (!response.ok || !payload.nonce || !payload.message) throw new Error(payload.error || 'Could not start wallet sign-in.')
  return { nonce: payload.nonce, message: payload.message }
}

export async function verifyWalletLogin(address: string, nonce: string, signature: number[], inviteCode = ''): Promise<{ token: string; profile: AuthProfile; profileAvailable: boolean }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/wallet/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, nonce, signature, inviteCode }),
  })
  const payload = await readApiResponse<{ token?: string; profile?: AuthProfile; profileAvailable?: boolean; error?: string }>(response, 'Could not verify the wallet signature.')
  if (!response.ok || !payload.token || !payload.profile) throw new Error(payload.error || 'Could not verify the wallet signature.')
  return { token: payload.token, profile: payload.profile, profileAvailable: payload.profileAvailable !== false }
}

export async function requestEvmWalletChallenge(address: string, chainId: number): Promise<{ nonce: string; message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/wallet/evm-challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, chainId }),
  })
  const payload = await readApiResponse<{ nonce?: string; message?: string; error?: string }>(response, 'Could not start EVM wallet sign-in.')
  if (!response.ok || !payload.nonce || !payload.message) throw new Error(payload.error || 'Could not start EVM wallet sign-in.')
  return { nonce: payload.nonce, message: payload.message }
}

export type AuthProfile = {
  username: string | null
  avatarSeed: number
  hasAvatar?: boolean
  avatarVersion?: string | null
  trackedWalletAddress?: string | null
  deletionScheduledAt?: string | null
}

export async function verifyEvmWalletLogin(address: string, nonce: string, signature: string, inviteCode = ''): Promise<{ token: string; profile: AuthProfile; profileAvailable: boolean }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/wallet/evm-verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, nonce, signature, inviteCode }),
  })
  const payload = await readApiResponse<{ token?: string; profile?: AuthProfile; profileAvailable?: boolean; error?: string }>(response, 'Could not verify the EVM wallet signature.')
  if (!response.ok || !payload.token || !payload.profile) throw new Error(payload.error || 'Could not verify the EVM wallet signature.')
  return { token: payload.token, profile: payload.profile, profileAvailable: payload.profileAvailable !== false }
}

async function emailAuth(path: 'login' | 'register', email: string, password: string, username?: string, inviteCode = ''): Promise<{ token: string; email: string; profile: AuthProfile }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, username, inviteCode }),
  })
  const payload = await readApiResponse<{ token?: string; user?: { email?: string }; profile?: AuthProfile; error?: string }>(response, 'Email sign-in failed.')
  if (!response.ok || !payload.token || !payload.user?.email) throw new Error(payload.error || 'Email sign-in failed.')
  const profile = payload.profile || await fetchAuthProfile(payload.token)
  return { token: payload.token, email: payload.user.email, profile }
}

export function loginWithEmail(email: string, password: string) {
  return emailAuth('login', email, password)
}

export function registerWithEmail(email: string, password: string, username: string, inviteCode = '') {
  return emailAuth('register', email, password, username, inviteCode)
}

export async function requestPasswordReset(email: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/auth/password/forgot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  const payload = await readApiResponse<{ error?: string }>(response, 'Could not request a password reset.')
  if (!response.ok) throw new Error(payload.error || 'Could not request a password reset.')
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/auth/password/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password }),
  })
  const payload = await readApiResponse<{ error?: string }>(response, 'Could not reset your password.')
  if (!response.ok) throw new Error(payload.error || 'Could not reset your password.')
}

export async function checkUsernameAvailability(username: string): Promise<boolean> {
  const params = new URLSearchParams({ username })
  const response = await fetch(`${apiBaseUrl}/api/auth/username-availability?${params}`, { cache: 'no-store' })
  const payload = await readApiResponse<{ available?: boolean; error?: string }>(response, 'Could not check username availability.')
  if (!response.ok || typeof payload.available !== 'boolean') {
    throw new Error(payload.error || 'Could not check username availability.')
  }
  return payload.available
}

export async function fetchAuthProfile(token: string): Promise<AuthProfile> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ profile?: AuthProfile; error?: string }>(response, 'Could not load your profile.')
  if (!response.ok || !payload.profile) throw new Error(payload.error || 'Could not load your profile.')
  return payload.profile
}

export async function fetchReferralStats(token: string): Promise<{ inviteCode: string; invitedCount: number; referralPoints: number }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/invites`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<{ inviteCode?: string; invitedCount?: number; referralPoints?: number; error?: string }>(response, 'Could not load your invite link.')
  if (!response.ok || !payload.inviteCode || typeof payload.invitedCount !== 'number') {
    throw new Error(payload.error || 'Could not load your invite link.')
  }
  return {
    inviteCode: payload.inviteCode,
    invitedCount: payload.invitedCount,
    referralPoints: typeof payload.referralPoints === 'number' ? payload.referralPoints : payload.invitedCount * 1000,
  }
}

export async function fetchCobraTasks(token: string): Promise<{ totalPoints: number; tasks: CobraTask[] }> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/tasks`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  const payload = await readApiResponse<{ totalPoints?: number; tasks?: CobraTask[]; error?: string }>(response, 'Could not load SHIBA RUG CHECKER tasks.')
  if (!response.ok) throw new Error(payload.error || 'Could not load SHIBA RUG CHECKER tasks.')
  return { totalPoints: Number(payload.totalPoints || 0), tasks: payload.tasks || [] }
}

export async function completeCobraTask(token: string, taskId: string, proof = ''): Promise<{ totalPoints: number; submitted?: boolean; pending?: boolean }> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/tasks/${encodeURIComponent(taskId)}/complete?proof=${encodeURIComponent(proof)}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
  })
  const payload = await readApiResponse<{ totalPoints?: number; submitted?: boolean; pending?: boolean; error?: string }>(response, 'Could not complete this task.')
  if (!response.ok) throw new Error(payload.error || 'Could not complete this task.')
  return { totalPoints: Number(payload.totalPoints || 0), submitted: payload.submitted, pending: payload.pending }
}

export async function fetchDailyLoginReward(token: string): Promise<DailyLoginReward> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/daily-login`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  const payload = await readApiResponse<DailyLoginReward & { error?: string }>(response, 'Could not load daily login rewards.')
  if (!response.ok) throw new Error(payload.error || 'Could not load daily login rewards.')
  return payload
}

export async function fetchSrcConversion(token: string): Promise<{
  srcBalance: number
  totalPoints: number
  minimumPoints: number
  pointsPerSrc: number
  withdrawalEnabled: boolean
  withdrawalNetwork: string
  withdrawalMessage: string
}> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/src-conversion`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<{
    srcBalance?: number
    totalPoints?: number
    minimumPoints?: number
    pointsPerSrc?: number
    withdrawalEnabled?: boolean
    withdrawalNetwork?: string
    withdrawalMessage?: string
    error?: string
  }>(response, 'Could not load $SRC conversion.')
  if (
    !response.ok
    || typeof payload.srcBalance !== 'number'
    || typeof payload.totalPoints !== 'number'
    || typeof payload.minimumPoints !== 'number'
    || typeof payload.pointsPerSrc !== 'number'
    || typeof payload.withdrawalEnabled !== 'boolean'
    || typeof payload.withdrawalNetwork !== 'string'
    || typeof payload.withdrawalMessage !== 'string'
  ) {
    throw new Error(payload.error || 'Could not load $SRC conversion.')
  }
  return {
    srcBalance: payload.srcBalance,
    totalPoints: payload.totalPoints,
    minimumPoints: payload.minimumPoints,
    pointsPerSrc: payload.pointsPerSrc,
    withdrawalEnabled: payload.withdrawalEnabled,
    withdrawalNetwork: payload.withdrawalNetwork,
    withdrawalMessage: payload.withdrawalMessage,
  }
}

export type SrcWithdrawal = {
  status: 'reserved' | 'preparing' | 'submitted' | 'confirmed'
  srcAmount: number
  destination: string
  signature: string | null
  srcBalance: number
  network: string
  message: string
}

function isSrcWithdrawal(value: unknown): value is SrcWithdrawal {
  if (!value || typeof value !== 'object') return false
  const withdrawal = value as Record<string, unknown>
  return ['reserved', 'preparing', 'submitted', 'confirmed'].includes(String(withdrawal.status))
    && typeof withdrawal.srcAmount === 'number'
    && typeof withdrawal.destination === 'string'
    && (withdrawal.signature === null || typeof withdrawal.signature === 'string')
    && typeof withdrawal.srcBalance === 'number'
    && typeof withdrawal.network === 'string'
    && typeof withdrawal.message === 'string'
}

export async function withdrawSrcTokens(token: string, srcAmount: number, destination: string, requestId: string): Promise<SrcWithdrawal> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/src-conversion/withdraw`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ srcAmount, destination, requestId }),
  })
  const payload = await readApiResponse<{ withdrawal?: SrcWithdrawal; error?: string } & Partial<SrcWithdrawal>>(response, 'Could not withdraw $SRC.')
  if (!response.ok && response.status !== 202) throw new Error(payload.error || 'Could not withdraw $SRC.')
  if (!isSrcWithdrawal(payload)) throw new Error(payload.error || 'The withdrawal response was incomplete.')
  return payload
}

export async function fetchSrcWithdrawalStatus(token: string, requestId: string): Promise<SrcWithdrawal> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/src-conversion/withdraw/${encodeURIComponent(requestId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<{ error?: string } & Partial<SrcWithdrawal>>(response, 'Could not check the SRC withdrawal.')
  if (!response.ok || !isSrcWithdrawal(payload)) throw new Error(payload.error || 'Could not check the SRC withdrawal.')
  return payload
}

export async function convertPointsToSrc(token: string, points: number, requestId: string): Promise<{ convertedPoints: number; convertedSrc: number; srcBalance: number; totalPoints: number; message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/src-conversion/convert`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ points, requestId }),
  })
  const payload = await readApiResponse<{
    convertedPoints?: number
    convertedSrc?: number
    srcBalance?: number
    totalPoints?: number
    message?: string
    error?: string
  }>(response, 'Could not convert points.')
  if (
    !response.ok
    || typeof payload.convertedPoints !== 'number'
    || typeof payload.convertedSrc !== 'number'
    || typeof payload.srcBalance !== 'number'
    || typeof payload.totalPoints !== 'number'
  ) {
    throw new Error(payload.error || 'Could not convert points.')
  }
  return {
    convertedPoints: payload.convertedPoints,
    convertedSrc: payload.convertedSrc,
    srcBalance: payload.srcBalance,
    totalPoints: payload.totalPoints,
    message: payload.message || 'Conversion complete.',
  }
}

export async function reverseSrcToPoints(token: string, srcAmount: number, requestId: string): Promise<{ reversedSrc: number; convertedPoints: number; srcBalance: number; totalPoints: number; message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/src-conversion/reverse`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ srcAmount, requestId }),
  })
  const payload = await readApiResponse<{
    reversedSrc?: number
    convertedPoints?: number
    srcBalance?: number
    totalPoints?: number
    message?: string
    error?: string
  }>(response, 'Could not swap $SRC.')
  if (
    !response.ok
    || typeof payload.reversedSrc !== 'number'
    || typeof payload.convertedPoints !== 'number'
    || typeof payload.srcBalance !== 'number'
    || typeof payload.totalPoints !== 'number'
  ) {
    throw new Error(payload.error || 'Could not swap $SRC.')
  }
  return {
    reversedSrc: payload.reversedSrc,
    convertedPoints: payload.convertedPoints,
    srcBalance: payload.srcBalance,
    totalPoints: payload.totalPoints,
    message: payload.message || 'Swap complete.',
  }
}

export type AppDownloadRewardStatus = {
  claimed: boolean
  rewardPoints: number
  claimAmount: number
  previouslyAwarded: number
  totalPoints: number
}

export async function fetchAppDownloadRewardStatus(token: string): Promise<AppDownloadRewardStatus> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/app-download/status`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<Partial<AppDownloadRewardStatus> & { error?: string }>(
    response,
    'Could not load the app download reward status.',
  )
  if (
    !response.ok
    || typeof payload.claimed !== 'boolean'
    || typeof payload.rewardPoints !== 'number' || !Number.isSafeInteger(payload.rewardPoints) || payload.rewardPoints < 0
    || typeof payload.claimAmount !== 'number' || !Number.isSafeInteger(payload.claimAmount) || payload.claimAmount < 0
    || typeof payload.previouslyAwarded !== 'number' || !Number.isSafeInteger(payload.previouslyAwarded) || payload.previouslyAwarded < 0
    || typeof payload.totalPoints !== 'number' || !Number.isSafeInteger(payload.totalPoints) || payload.totalPoints < 0
  ) {
    throw new Error(payload.error || 'Could not load the app download reward status.')
  }
  return {
    claimed: payload.claimed,
    rewardPoints: payload.rewardPoints,
    claimAmount: payload.claimAmount,
    previouslyAwarded: payload.previouslyAwarded,
    totalPoints: payload.totalPoints,
  }
}

export async function claimAppDownloadReward(token: string): Promise<{
  awarded: number
  alreadyClaimed: boolean
  rewardPoints: number
  previouslyAwarded: number
  totalPoints: number
}> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/app-download/claim`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{
    awarded?: number
    alreadyClaimed?: boolean
    rewardPoints?: number
    previouslyAwarded?: number
    totalPoints?: number
    error?: string
  }>(
    response,
    'Could not claim the app download reward.',
  )
  if (
    !response.ok
    || typeof payload.awarded !== 'number' || !Number.isSafeInteger(payload.awarded) || payload.awarded < 0
    || typeof payload.alreadyClaimed !== 'boolean'
    || typeof payload.rewardPoints !== 'number' || !Number.isSafeInteger(payload.rewardPoints) || payload.rewardPoints < 0
    || typeof payload.previouslyAwarded !== 'number' || !Number.isSafeInteger(payload.previouslyAwarded) || payload.previouslyAwarded < 0
    || typeof payload.totalPoints !== 'number' || !Number.isSafeInteger(payload.totalPoints) || payload.totalPoints < 0
  ) {
    throw new Error(payload.error || 'Could not claim the app download reward.')
  }
  return {
    awarded: payload.awarded,
    alreadyClaimed: payload.alreadyClaimed,
    rewardPoints: payload.rewardPoints,
    previouslyAwarded: payload.previouslyAwarded,
    totalPoints: payload.totalPoints,
  }
}

export async function fetchRewardsLeaderboard(token: string, limit = 10, offset = 0, sort: RewardsLeaderboardSort = 'points'): Promise<RewardsLeaderboardPage> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset), sort })
  const response = await fetch(`${apiBaseUrl}/api/rewards/leaderboard?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  const payload = await readApiResponse<{ leaders?: RewardsLeaderboardEntry[]; total?: number; totalPointsHeld?: number; limit?: number; offset?: number; error?: string }>(response, 'Could not load the points leaderboard.')
  if (!response.ok || !Array.isArray(payload.leaders) || !payload.leaders.every((leader) =>
    leader && typeof leader.rank === 'number' && typeof leader.username === 'string'
      && typeof leader.points === 'number' && typeof leader.invitedCount === 'number',
  ) || typeof payload.total !== 'number' || typeof payload.totalPointsHeld !== 'number'
    || typeof payload.limit !== 'number' || typeof payload.offset !== 'number') {
    throw new Error(payload.error || 'Could not load the points leaderboard.')
  }
  return {
    leaders: payload.leaders,
    total: payload.total,
    totalPointsHeld: payload.totalPointsHeld,
    limit: payload.limit,
    offset: payload.offset,
  }
}

export async function claimDailyLoginReward(token: string): Promise<DailyLoginReward> {
  const response = await fetch(`${apiBaseUrl}/api/rewards/daily-login/claim`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<DailyLoginReward & { error?: string }>(response, 'Could not claim todayÃ¢â‚¬â„¢s login reward.')
  if (!response.ok) throw new Error(payload.error || 'Could not claim todayÃ¢â‚¬â„¢s login reward.')
  return payload
}

export async function fetchAdminRewards(token: string): Promise<{ totalSupply: number; remainingSupply: number; tasks: CobraTask[] }> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  const payload = await readApiResponse<{ totalSupply?: number; remainingSupply?: number; tasks?: CobraTask[]; error?: string }>(response, 'Could not load SHIBA RUG CHECKER rewards.')
  if (!response.ok) throw new Error(payload.error || 'Could not load SHIBA RUG CHECKER rewards.')
  return { totalSupply: Number(payload.totalSupply || 17_000_000), remainingSupply: Number(payload.remainingSupply || 17_000_000), tasks: payload.tasks || [] }
}

export async function createAdminRewardTask(token: string, task: { title: string; description: string; points: number; active?: boolean; taskType?: 'general' | 'social'; platform?: string; actionUrl?: string; verification?: 'automatic' | 'manual'; proofLabel?: string }): Promise<CobraTask> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards/tasks`, {
    method: 'POST',

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(task),
  })
  const payload = await readApiResponse<{ task?: CobraTask; error?: string }>(response, 'Could not create this SHIBA RUG CHECKER task.')
  if (!response.ok || !payload.task) throw new Error(payload.error || 'Could not create this SHIBA RUG CHECKER task.')
  return payload.task
}

export async function updateAdminRewardTask(token: string, taskId: string, task: { title: string; description: string; points: number; active?: boolean; taskType?: 'general' | 'social'; platform?: string; actionUrl?: string; verification?: 'automatic' | 'manual'; proofLabel?: string }): Promise<CobraTask> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(task),
  })
  const payload = await readApiResponse<{ task?: CobraTask; error?: string }>(response, 'Could not update this SHIBA RUG CHECKER task.')
  if (!response.ok || !payload.task) throw new Error(payload.error || 'Could not update this SHIBA RUG CHECKER task.')
  return payload.task
}

export async function deleteAdminRewardTask(token: string, taskId: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + token },
  })
  if (!response.ok) {
    const payload = await readApiResponse<{ error?: string }>(response, 'Could not delete this SHIBA RUG CHECKER task.')
    throw new Error(payload.error || 'Could not delete this SHIBA RUG CHECKER task.')
  }
}

export async function fetchAdminRewardSubmissions(token: string): Promise<{ id: string; identityKey: string; taskId: string; taskTitle: string; taskActionUrl: string; platform: string; proof: string; points: number; createdAt: string }[]> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards/submissions`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  const payload = await readApiResponse<{ submissions?: any[]; error?: string }>(response, 'Could not load task submissions.')
  if (!response.ok) throw new Error(payload.error || 'Could not load task submissions.')
  return (payload.submissions || []).map((row) => ({
    id: String(row.id),
    identityKey: String(row.identity_key),
    taskId: String(row.task_id),
    taskTitle: String(row.task_title),
    taskActionUrl: String(row.task_action_url || ''),
    platform: String(row.platform || ''),
    proof: String(row.proof),
    points: Number(row.points),
    createdAt: String(row.created_at),
  }))
}

export async function decideAdminRewardSubmission(token: string, submissionId: string, decision: 'approve' | 'reject', note = ''): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/admin/rewards/submissions/${encodeURIComponent(submissionId)}/${decision}`, {
    method: 'POST',

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  })
  const payload = await readApiResponse<{ error?: string }>(response, 'Could not review this submission.')
  if (!response.ok) throw new Error(payload.error || 'Could not review this submission.')
}

export async function saveAuthProfile(token: string, username: string): Promise<AuthProfile> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile`, {
    method: 'PUT',

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  })
  const payload = await readApiResponse<{ profile?: AuthProfile; error?: string }>(response, 'Could not save your profile.')
  if (!response.ok || !payload.profile) throw new Error(payload.error || 'Could not save your profile.')
  return payload.profile
}

export async function uploadAuthProfileAvatar(token: string, avatarDataUrl: string): Promise<AuthProfile> {
  const image = await (await fetch(avatarDataUrl)).blob()
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/avatar`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
    body: image,
  })
  const payload = await readApiResponse<{ profile?: AuthProfile; error?: string }>(response, 'Could not upload your profile picture.')
  if (!response.ok || !payload.profile) throw new Error(payload.error || 'Could not upload your profile picture.')
  return payload.profile
}

export async function deleteAuthProfileAvatar(token: string): Promise<AuthProfile> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/avatar`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ profile?: AuthProfile; error?: string }>(response, 'Could not remove your profile picture.')
  if (!response.ok || !payload.profile) throw new Error(payload.error || 'Could not remove your profile picture.')
  return payload.profile
}

export async function requestTrackedWalletChallenge(
  token: string,
  walletAddress: string,
  walletType: 'solana' | 'evm',
  chainId?: number,
): Promise<{ nonce: string; message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/tracked-wallet/challenge`, {
    method: 'POST',

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ walletAddress, walletType, chainId }),
  })
  const payload = await readApiResponse<{ nonce?: string; message?: string; error?: string }>(response, 'Could not prepare wallet linking.')
  if (!response.ok || !payload.nonce || !payload.message) throw new Error(payload.error || 'Could not prepare wallet linking.')
  return { nonce: payload.nonce, message: payload.message }
}

export async function verifyTrackedWalletLink(
  token: string,
  walletAddress: string,
  walletType: 'solana' | 'evm',
  nonce: string,
  signature: number[] | string,
): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/tracked-wallet/verify`, {
    method: 'POST',

    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ walletAddress, walletType, nonce, signature }),
  })
  const payload = await readApiResponse<{ trackedWalletAddress?: string; error?: string }>(response, 'Could not link this wallet.')
  if (!response.ok) throw new Error(payload.error || 'Could not save your tracking wallet.')
  if (typeof payload.trackedWalletAddress !== 'string') throw new Error('The linked wallet response was invalid.')
  return payload.trackedWalletAddress
}

export async function removeTrackedWalletLink(token: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/auth/profile/tracked-wallet`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ error?: string }>(response, 'Could not unlink your wallet.')
  if (!response.ok) throw new Error(payload.error || 'Could not unlink your wallet.')
}

export async function deleteAuthAccount(token: string): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/api/auth/account`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ deletionScheduledAt?: string; error?: string }>(response, 'Could not schedule account deletion.')
  if (response.ok && payload.deletionScheduledAt) return payload.deletionScheduledAt
  if (response.ok) throw new Error('The account deletion date was not returned.')
  throw new Error(payload.error || 'Could not schedule account deletion.')
}

export async function cancelAuthAccountDeletion(token: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/auth/account/cancel-deletion`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ error?: string }>(response, 'Could not cancel account deletion.')
  if (!response.ok) throw new Error(payload.error || 'Could not cancel account deletion.')
}

const analyticsVisitorStorageKey = 'memescope-visitor-id'

function getAnalyticsVisitorId() {
  let visitorId = localStorage.getItem(analyticsVisitorStorageKey)
  if (!visitorId) {
    visitorId = crypto.randomUUID()
    localStorage.setItem(analyticsVisitorStorageKey, visitorId)
  }
  return visitorId
}

export async function recordSiteActivity(eventType: 'site_visit' | 'wallet_connect' | 'contract_scan' | 'token_track', walletAddress?: string): Promise<void> {
  try {
    await fetch(`${apiBaseUrl}/api/analytics/activity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: getAnalyticsVisitorId(), eventType, walletAddress }),
    })
  } catch {
    // Analytics is best-effort and must not block app use.
  }
}

export async function recordWalletConnection(address: string): Promise<void> {
  await recordSiteActivity('wallet_connect', address)
}

export async function fetchWalletBalance(token: string): Promise<{ walletAddress: string; sol: number }> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/balance`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await response.json() as { walletAddress?: string; sol?: number; error?: string }
  if (!response.ok || typeof payload.sol !== 'number' || !payload.walletAddress) {
    throw new Error(payload.error || 'Could not load the wallet balance.')
  }
  return { walletAddress: payload.walletAddress, sol: payload.sol }
}

export async function fetchWalletHoldings(token: string): Promise<{ holdings: WalletTokenHolding[]; unavailableChains: string[]; updatedAt: string }> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holdings`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await readApiResponse<{ holdings?: WalletTokenHolding[]; unavailableChains?: string[]; updatedAt?: string; error?: string }>(response, 'Could not load wallet holdings.')
  if (!response.ok) throw new Error(payload.error || 'Could not load wallet holdings.')
  if (!Array.isArray(payload.holdings)) throw new Error('The wallet holdings response was invalid.')
  return {
    holdings: payload.holdings,
    unavailableChains: Array.isArray(payload.unavailableChains) ? payload.unavailableChains : [],
    updatedAt: payload.updatedAt || new Date().toISOString(),
  }
}

export async function fetchHolderRewardsConfig(): Promise<PublicHolderRewardsConfig> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holder-rewards`, { cache: 'no-store' })
  const payload = await readApiResponse<PublicHolderRewardsConfig & { error?: string }>(response, 'Could not load holder reward settings.')
  if (!response.ok
    || typeof payload.configured !== 'boolean'
    || typeof payload.weeklyCreatorRewardsUsd !== 'number'
    || typeof payload.referenceMarketCapUsd !== 'number'
    || typeof payload.baseWeeklyHolderRewardsUsd !== 'number'
    || (payload.weeklyHolderRewardsUsd !== null && typeof payload.weeklyHolderRewardsUsd !== 'number')
    || (payload.weeklyHolderRewardsTokens !== null && typeof payload.weeklyHolderRewardsTokens !== 'number')
    || (payload.weeklyRewardsPoolTokens !== null && typeof payload.weeklyRewardsPoolTokens !== 'number')
    || (payload.weeklyRewardsPoolUsd !== null && typeof payload.weeklyRewardsPoolUsd !== 'number')
    || (payload.weeklyHolderAllocationTokens !== null && typeof payload.weeklyHolderAllocationTokens !== 'number')
    || (payload.weeklyHolderAllocationUsd !== null && typeof payload.weeklyHolderAllocationUsd !== 'number')
    || (payload.remainingRewardsPoolTokens !== null && typeof payload.remainingRewardsPoolTokens !== 'number')
    || (payload.actualFundedRewardsTokens !== null && typeof payload.actualFundedRewardsTokens !== 'number')
    || (payload.claimableRewardsTokens !== null && typeof payload.claimableRewardsTokens !== 'number')
    || typeof payload.holderRewardsPercent !== 'number'
    || (payload.marketCapUsd !== null && typeof payload.marketCapUsd !== 'number')
    || (payload.baselineMarketCapUsd !== null && typeof payload.baselineMarketCapUsd !== 'number')
    || (payload.marketCapChangePercent !== null && typeof payload.marketCapChangePercent !== 'number')
    || (payload.marketCapMultiplier !== null && typeof payload.marketCapMultiplier !== 'number')
    || (payload.marketCapUpdatedAt !== null && typeof payload.marketCapUpdatedAt !== 'string')
    || (payload.marketCapTrackingError !== null && typeof payload.marketCapTrackingError !== 'string')
    || (payload.fundingTrackingError !== null && typeof payload.fundingTrackingError !== 'string')
    || typeof payload.fundingWalletAddress !== 'string') {
    throw new Error(payload.error || 'Could not load holder reward settings.')
  }
  return payload
}

export async function checkHolderRewardsEligibility(walletAddress: string): Promise<HolderEligibilityResult> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holder-rewards/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ walletAddress }),
  })
  const payload = await readApiResponse<Partial<HolderEligibilityResult> & { error?: string }>(response, 'Could not check this wallet.')
  if (!response.ok
    || typeof payload.amount !== 'string'
    || typeof payload.eligible !== 'boolean'
    || typeof payload.chainId !== 'string'
    || typeof payload.tokenAddress !== 'string'
    || typeof payload.minimumTokens !== 'number'
    || (payload.maximumTokens !== null && typeof payload.maximumTokens !== 'number')
    || typeof payload.weeklyCreatorRewardsUsd !== 'number'
    || typeof payload.holderRewardsPercent !== 'number'
    || typeof payload.walletAddress !== 'string'
    || typeof payload.checkedAt !== 'string'
    || (payload.estimate !== null && (
      typeof payload.estimate !== 'object'
      || typeof payload.estimate.holderSharePercent !== 'number'
      || typeof payload.estimate.estimatedRewardUsd !== 'number'
      || (payload.estimate.estimatedRewardTokens !== null && typeof payload.estimate.estimatedRewardTokens !== 'number')
      || typeof payload.estimate.estimatedRewardTokenAmount !== 'string'
      || typeof payload.estimate.baseEstimatedRewardTokens !== 'number'
      || typeof payload.estimate.bonusPercent !== 'number'
      || typeof payload.estimate.bonusRewardTokens !== 'number'
      || typeof payload.estimate.bonusMultiplier !== 'number'
      || typeof payload.estimate.weeklyRewardsPoolTokens !== 'number'
      || typeof payload.estimate.weeklyHolderAllocationTokens !== 'number'
      || typeof payload.estimate.weeklyRewardsPoolUsd !== 'number'
      || typeof payload.estimate.weeklyHolderAllocationUsd !== 'number'
      || typeof payload.estimate.eligibleHolderCount !== 'number'
      || typeof payload.estimate.bonusEligibleHolderCount !== 'number'
      || typeof payload.estimate.totalEligibleBalance !== 'string'
      || typeof payload.estimate.totalWeightedEligibleBalance !== 'string'
      || typeof payload.estimate.snapshotHolderBalance !== 'string'
      || typeof payload.estimate.tokenDecimals !== 'number'
      || (payload.estimate.marketCapUsd !== null && typeof payload.estimate.marketCapUsd !== 'number')
      || (payload.estimate.baselineMarketCapUsd !== null && typeof payload.estimate.baselineMarketCapUsd !== 'number')
      || (payload.estimate.marketCapChangePercent !== null && typeof payload.estimate.marketCapChangePercent !== 'number')
      || (payload.estimate.tokenPriceUsd !== null && typeof payload.estimate.tokenPriceUsd !== 'number')
      || typeof payload.estimate.snapshotUpdatedAt !== 'string'
    ))
    || (payload.estimateError !== null && typeof payload.estimateError !== 'string')) {
    throw new Error(payload.error || 'The wallet eligibility response was invalid.')
  }
  return {
    walletAddress: payload.walletAddress,
    chainId: payload.chainId,
    tokenAddress: payload.tokenAddress,
    amount: payload.amount,
    minimumTokens: payload.minimumTokens,
    maximumTokens: payload.maximumTokens,
    weeklyCreatorRewardsUsd: payload.weeklyCreatorRewardsUsd,
    holderRewardsPercent: payload.holderRewardsPercent,
    eligible: payload.eligible,
    estimate: payload.estimate,
    estimateError: payload.estimateError,
    checkedAt: payload.checkedAt,
  }
}

export async function fetchCurrentHolderRewardClaim(token: string): Promise<HolderRewardClaim | null> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holder-rewards/claims/current`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const payload = await readApiResponse<{ claim?: HolderRewardClaim | null; error?: string }>(response, 'Could not load this week’s holder claim.')
  if (!response.ok || !('claim' in payload)) throw new Error(payload.error || 'Could not load this week’s holder claim.')
  return payload.claim || null
}

export async function fetchHolderRewardDistributions(): Promise<HolderRewardClaim[]> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holder-rewards/distributions`, { cache: 'no-store' })
  const payload = await readApiResponse<{ distributions?: HolderRewardClaim[]; error?: string }>(
    response,
    'Could not load holder reward distribution history.',
  )
  if (!response.ok || !Array.isArray(payload.distributions)) {
    throw new Error(payload.error || 'Could not load holder reward distribution history.')
  }
  return payload.distributions
}

export async function submitHolderRewardClaim(token: string): Promise<{ claim: HolderRewardClaim; created: boolean }> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/holder-rewards/claims`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const payload = await readApiResponse<{ claim?: HolderRewardClaim; created?: boolean; error?: string }>(response, 'Could not submit the holder reward claim.')
  if (!response.ok || !payload.claim || typeof payload.created !== 'boolean') {
    throw new Error(payload.error || 'Could not submit the holder reward claim.')
  }
  return { claim: payload.claim, created: payload.created }
}

export async function fetchSolanaBlockhash(): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/solana/blockhash`)
  const payload = await response.json() as { blockhash?: string; error?: string }
  if (!response.ok || !payload.blockhash) throw new Error(payload.error || 'Could not prepare a Solana transaction.')
  return payload.blockhash
}

export async function fetchSolanaDonationBalance(address: string): Promise<{ lamports: number; sol: number; feeReserveLamports: number }> {
  const response = await fetch(`${apiBaseUrl}/api/wallet/solana/balance/${encodeURIComponent(address)}`)
  const payload = await response.json() as { lamports?: number; sol?: number; feeReserveLamports?: number; error?: string }
  if (!response.ok || !Number.isSafeInteger(payload.lamports) || typeof payload.sol !== 'number' || !Number.isSafeInteger(payload.feeReserveLamports)) {
    throw new Error(payload.error || 'Could not check the Solana wallet balance.')
  }
  return { lamports: payload.lamports!, sol: payload.sol, feeReserveLamports: payload.feeReserveLamports! }
}

export const sampleCoins: Coin[] = [
  { id: 'dogecoin', name: 'Dogecoin', symbol: 'DOGE', image: 'https://assets.coingecko.com/coins/images/5/large/dogecoin.png', price: 0.1642, change24h: 4.82, marketCap: 23_690_000_000, volume: 1_140_000_000, rank: 1 },
  { id: 'shiba-inu', name: 'Shiba Inu', symbol: 'SHIB', image: 'https://assets.coingecko.com/coins/images/11939/large/shiba.png', price: 0.0000241, change24h: -2.14, marketCap: 14_200_000_000, volume: 263_000_000, rank: 2 },
  { id: 'pepe', name: 'Pepe', symbol: 'PEPE', image: 'https://assets.coingecko.com/coins/images/29850/large/pepe-token.jpeg', price: 0.0000083, change24h: 12.67, marketCap: 3_490_000_000, volume: 984_000_000, rank: 3 },
  { id: 'dogwifcoin', name: 'dogwifhat', symbol: 'WIF', image: 'https://assets.coingecko.com/coins/images/33566/large/dogwifhat.jpg', price: 2.48, change24h: 8.31, marketCap: 2_480_000_000, volume: 428_000_000, rank: 4 },
  { id: 'bonk', name: 'Bonk', symbol: 'BONK', image: 'https://assets.coingecko.com/coins/images/28600/large/bonk.jpg', price: 0.0000317, change24h: -1.36, marketCap: 2_170_000_000, volume: 173_000_000, rank: 5 },
  { id: 'floki', name: 'FLOKI', symbol: 'FLOKI', image: 'https://assets.coingecko.com/coins/images/16746/large/PNG_image.png', price: 0.000212, change24h: 5.04, marketCap: 2_030_000_000, volume: 94_000_000, rank: 6 },
  { id: 'memecoin', name: 'Memecoin', symbol: 'MEME', image: 'https://assets.coingecko.com/coins/images/32528/large/memecoin.jpg', price: 0.0341, change24h: -4.78, marketCap: 327_000_000, volume: 67_000_000, rank: 7 },
  { id: 'popcat', name: 'Popcat', symbol: 'POPCAT', image: 'https://assets.coingecko.com/coins/images/33760/large/image.jpg', price: 0.627, change24h: 18.32, marketCap: 615_000_000, volume: 121_000_000, rank: 8 },
  { id: 'book-of-meme', name: 'BOOK OF MEME', symbol: 'BOME', image: 'https://assets.coingecko.com/coins/images/36071/large/bome.png', price: 0.0108, change24h: 2.05, marketCap: 744_000_000, volume: 81_000_000, rank: 9 },
  { id: 'mog-coin', name: 'Mog Coin', symbol: 'MOG', image: 'https://assets.coingecko.com/coins/images/30955/large/mog.png', price: 0.0000015, change24h: -3.22, marketCap: 577_000_000, volume: 58_000_000, rank: 10 },
]

export async function fetchMarket(): Promise<Coin[]> {
  const response = await fetch(`${apiBaseUrl}/api/market?limit=50`)
  if (!response.ok) throw new Error('Market data request failed')
  const payload = await response.json() as { coins?: Coin[] }
  if (!Array.isArray(payload.coins) || payload.coins.length === 0) throw new Error('No market data available')
  return payload.coins
}

export async function fetchMarketCoinDetails(id: string, days: number, signal?: AbortSignal): Promise<CoinMarketDetails> {
  const response = await fetch(`${apiBaseUrl}/api/market/coin/${encodeURIComponent(id)}?days=${days}`, { signal })
  const payload = await response.json() as CoinMarketDetails & { error?: string }
  if (!response.ok || !payload.coin || !Array.isArray(payload.points)) throw new Error(payload.error || 'Could not load coin market details.')
  return payload
}
