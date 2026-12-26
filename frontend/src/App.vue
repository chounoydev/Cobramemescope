<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Bell, House, Trophy } from '@lucide/vue'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import AdsBanner from './components/AdsBanner.vue'
import AdminChatDashboard from './components/AdminChatDashboard.vue'
import AdminContentDashboard from './components/AdminContentDashboard.vue'
import AssistantChat from './components/AssistantChat.vue'
import CoinTable from './components/CoinTable.vue'
import CoinMarketDetail from './components/CoinMarketDetail.vue'
import DonateButton from './components/DonateButton.vue'
import MarketCoinDetail from './components/MarketCoinDetail.vue'
import PumpUpGainers from './components/PumpUpGainers.vue'
import OwnerDonorDashboard from './components/OwnerDonorDashboard.vue'
import ScanReport from './components/ScanReport.vue'
import TokenLogo from './components/TokenLogo.vue'
import TaskCenter from './components/TaskCenter.vue'
import HolderRewardsPage from './components/HolderRewardsPage.vue'
import RewardsLeaderboardPage from './components/RewardsLeaderboardPage.vue'
import PromoteToken from './components/PromoteToken.vue'
import TrendingTable from './components/TrendingTable.vue'
import WalletButton from './components/WalletButton.vue'
import { claimAppDownloadReward, fetchAdminAccess, fetchAppDownloadRewardStatus, fetchContractScan, fetchCurrentHolderRewardClaim, fetchDonorDashboard, fetchLandingEvents, fetchLandingPartnerships, fetchMarket, fetchNewPairs, fetchSiteTheme, fetchTrackedMarketUpdates, fetchTrendingMemecoins, recordSiteActivity, sampleCoins, type Coin, type ContractScan, type DonorDashboard, type HolderRewardClaim, type LandingEvent, type LandingPartnership, type SeasonalTheme, type TrendingMemecoin } from './lib/api'
import { formatCurrency } from './lib/currency'

type AppPage = 'landing' | 'scanner' | 'markets' | 'watchlist' | 'tasks' | 'games' | 'leaderboard' | 'promote'
type AdminSection = 'content' | 'donors' | 'chat'
type WalletSession = { address: string; token: string; username?: string; authType?: string } | null
type AndroidAppUpdate = { versionName: string; versionCode: number; downloadUrl: string }
type MarketTimeframe = 'm5' | 'h1' | 'h6' | 'h24'
type TrendingMode = 'all' | 'fast' | 'clear' | 'boosted' | 'new'
type MarketFilterValue = string | number
function isRunningInstalledApp() {
  return Capacitor.isNativePlatform()
    || window.matchMedia('(display-mode: standalone)').matches
    || ('standalone' in navigator && navigator.standalone === true)
}

type MarketFilterValues = {
  minMarketCap: MarketFilterValue
  maxMarketCap: MarketFilterValue
  minLiquidity: MarketFilterValue
  minVolume: MarketFilterValue
  minMove: MarketFilterValue
  maxAgeDays: MarketFilterValue
  minQuality: MarketFilterValue
  risk: string
}
type WatchlistAlertKind = 'price' | 'liquidity' | 'risk'
type MarketViewPreferences = {
  searchQuery: string
  mode: TrendingMode
  chainId: string
  timeframe: MarketTimeframe
  potentialPicksOnly: boolean
  filterDraft: MarketFilterValues
  appliedFilters: MarketFilterValues
}
const marketFilterDefaults: MarketFilterValues = {
  minMarketCap: '',
  maxMarketCap: '',
  minLiquidity: '',
  minVolume: '',
  minMove: '',
  maxAgeDays: '',
  minQuality: '',
  risk: 'all',
}
const marketViewPreferencesStorageKey = 'memescope-market-view-preferences-v1'
const supportedMarketTimeframes: MarketTimeframe[] = ['m5', 'h1', 'h6', 'h24']
const supportedTrendingModes: TrendingMode[] = ['all', 'fast', 'clear', 'boosted', 'new']

function isMarketTimeframe(value: unknown): value is MarketTimeframe {
  return typeof value === 'string' && supportedMarketTimeframes.some((timeframe) => timeframe === value)
}

function isTrendingMode(value: unknown): value is TrendingMode {
  return typeof value === 'string' && supportedTrendingModes.some((mode) => mode === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseMarketFilterValue(value: unknown): MarketFilterValue {
  if (value === '') return ''
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length <= 32 && value.trim() && Number.isFinite(Number(value))) return value
  return ''
}

function parseMarketFilters(value: unknown): MarketFilterValues {
  const filters = isRecord(value) ? value : {}
  const allowedRiskFilters = ['all', 'clear', 'caution', 'danger', 'critical', 'limited']
  return {
    minMarketCap: parseMarketFilterValue(filters.minMarketCap),
    maxMarketCap: parseMarketFilterValue(filters.maxMarketCap),
    minLiquidity: parseMarketFilterValue(filters.minLiquidity),
    minVolume: parseMarketFilterValue(filters.minVolume),
    minMove: parseMarketFilterValue(filters.minMove),
    maxAgeDays: parseMarketFilterValue(filters.maxAgeDays),
    minQuality: parseMarketFilterValue(filters.minQuality),
    risk: typeof filters.risk === 'string' && allowedRiskFilters.includes(filters.risk) ? filters.risk : 'all',
  }
}

function readMarketViewPreferences(): MarketViewPreferences | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(marketViewPreferencesStorageKey) || 'null')
    if (!isRecord(saved)) return null
    return {
      searchQuery: typeof saved.searchQuery === 'string' ? saved.searchQuery.slice(0, 120) : '',
      mode: isTrendingMode(saved.mode) ? saved.mode : 'all',
      chainId: typeof saved.chainId === 'string' && /^(all|[a-z0-9-]{1,40})$/i.test(saved.chainId) ? saved.chainId : 'all',
      timeframe: isMarketTimeframe(saved.timeframe) ? saved.timeframe : 'm5',
      potentialPicksOnly: saved.potentialPicksOnly === true,
      filterDraft: parseMarketFilters(saved.filterDraft),
      appliedFilters: parseMarketFilters(saved.appliedFilters),
    }
  } catch (error) {
    console.warn('Could not read saved market view preferences:', error)
    return null
  }
}

function riskSeverity(level: TrendingMemecoin['risk']['level']): number | null {
  if (level === 'clear') return 0
  if (level === 'caution') return 1
  if (level === 'danger') return 2
  if (level === 'critical') return 3
  return null
}
const appPagePaths: Record<AppPage, string> = {
  landing: '/',
  scanner: '/scanner',
  markets: '/markets',
  watchlist: '/watchlist',
  tasks: '/task',
  games: '/holders-rewards',
  leaderboard: '/leaderboard',
  promote: '/promote',
}
const appPagesByPath: Record<string, AppPage> = {
  '/': 'landing',
  '/scanner': 'scanner',
  '/markets': 'markets',
  '/watchlist': 'watchlist',
  '/task': 'tasks',
  '/tasks': 'tasks',
  '/holders-rewards': 'games',
  '/games': 'games',
  '/leaderboard': 'leaderboard',
  '/promote': 'promote',
}

function normalizePathname(pathname: string) {
  return pathname.replace(/\/+$/, '') || '/'
}

function pageForPath(pathname: string): AppPage {
  return appPagesByPath[normalizePathname(pathname)] || 'landing'
}

type WatchlistPriceAlert = {
  id: string
  key: string
  name: string
  kind: WatchlistAlertKind
  changePercent?: number
  detail?: string
  watchStartedAt: string | null
  createdAt: string
  read: boolean
}
type DonationNotification = {
  id: string
  status: 'submitted' | 'failed'
  chain: string
  symbol: string
  amount: string
  signature?: string
  explorerUrl?: string
  message?: string
  createdAt: string
  read: boolean
}
type HolderRewardNotification = {
  id: string
  status: HolderRewardClaim['status']
  walletAddress: string
  chainId: string
  estimatedRewardTokens: string
  createdAt: string
  updatedAt: string
  read: boolean
}
type FavoritePriceMonitor = {
  watchStartedAt: string
  watchStartPrice: number | null
  lastObservedPrice: number | null
  lastAlertedPrice?: number | null
  lastAlertedAt: string | null
}
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const landingSlides = ref<LandingEvent[]>([
  {
    id: 'default-market-tape',
    badge: 'PRODUCT GUIDE',
    title: 'Explore the Market Tape',
    description: 'Browse new and active pairs, compare market data, and open a token to see more details.',
    eventDate: 'Available now',
    cta: 'Explore markets',
    linkUrl: '',
    imageUrl: '',
    displayOrder: 0,
  },
  {
    id: 'default-token-review',
    badge: 'HOW IT WORKS',
    title: 'Review the information available',
    description: 'Open a token review to see which contract and market checks returned data. Missing information is shown as unavailable.',
    eventDate: 'Research tools',
    cta: 'Analyze a token',
    linkUrl: '',
    imageUrl: '',
    displayOrder: 1,
  },
  {
    id: 'default-watchlist',
    badge: 'TRACKING TOOLS',
    title: 'Keep a personal watchlist',
    description: 'Save pairs you want to revisit and follow their market information from your watchlist.',
    eventDate: 'Your research',
    cta: 'View watchlist',
    linkUrl: '',
    imageUrl: '',
    displayOrder: 2,
  },
])
const landingPartnerships = ref<LandingPartnership[]>([])
const landingPartnershipError = ref('')

const ownerWalletAddress = 'J4SBuzguguPJh6uU6SiVPX4qfsUDoDbRcEPXa6R8Jbob'
const seasonalThemeStorageKey = 'memescope-site-seasonal-theme'

function readCachedSiteTheme(): SeasonalTheme {
  try {
    const cachedTheme = localStorage.getItem(seasonalThemeStorageKey)
    if (cachedTheme === 'none' || cachedTheme === 'christmas' || cachedTheme === 'halloween' || cachedTheme === 'new-year') {
      return cachedTheme
    }
  } catch (error) {
    console.warn('Could not read the cached site appearance:', error)
  }
  return 'new-year'
}

function cacheSiteTheme(theme: SeasonalTheme) {
  try {
    localStorage.setItem(seasonalThemeStorageKey, theme)
  } catch (error) {
    console.warn('Could not cache the site appearance in this browser:', error)
  }
}

const seasonalTheme = ref<SeasonalTheme>(readCachedSiteTheme())
const seasonalParticles = Array.from({ length: 26 }, (_, index) => ({
  id: index,
  left: `${(index * 37 + 11) % 100}%`,
  delay: `${-((index * 13) % 20)}s`,
  duration: `${14 + (index * 7) % 15}s`,
  size: `${10 + (index * 5) % 12}px`,
  opacity: 0.3 + (index % 4) * 0.1,
}))
const newYearFireworks = [
  { id: 0, left: '16%', top: '30%', delay: '0s', duration: '8s' },
  { id: 1, left: '37%', top: '18%', delay: '1.5s', duration: '9s' },
  { id: 2, left: '58%', top: '22%', delay: '3s', duration: '8.5s' },
  { id: 3, left: '80%', top: '28%', delay: '2.2s', duration: '10s' },
  { id: 4, left: '69%', top: '44%', delay: '4.1s', duration: '9.5s' },
]
const smallNewYearFireworks = Array.from({ length: 18 }, (_, index) => ({
  id: index,
  left: `${6 + (index * 16) % 88}%`,
  top: `${12 + (index * 13) % 58}%`,
  delay: `${-((index * 1.3) % 10)}s`,
  duration: `${7 + (index % 5) * 1.3}s`,
}))
const halloweenPumpkins = [
  { id: 0, left: '8%', top: '76%', delay: '-2s', duration: '5.8s' },
  { id: 1, left: '78%', top: '66%', delay: '-4.1s', duration: '6.4s' },
  { id: 2, left: '51%', top: '18%', delay: '-1.3s', duration: '7s' },
]
const halloweenBats = [
  { id: 0, top: '22%', delay: '-3s', duration: '19s' },
  { id: 1, top: '46%', delay: '-12s', duration: '23s' },
  { id: 2, top: '72%', delay: '-7s', duration: '21s' },
]
const halloweenMessageVisible = ref(false)
let halloweenMessageTimer: number | undefined
let siteThemeLoadErrorLogged = false
const trendingFeedCacheStorageKey = 'memescope-trending-feed-cache-v1'
const newPairsFeedCacheStorageKey = 'memescope-new-pairs-feed-cache-v1'
const pumpUpSnapshotStorageKey = 'memescope-pump-up-5h-snapshot-v3'
const pumpUpRefreshIntervalMs = 5 * 60 * 60 * 1000
const trendingFeedCacheMaxAgeMs = 6 * 60 * 60 * 1000
const trendingWatchlistStorageKey = 'memescope-trending-watchlist'
const explicitTrendingWatchlistMigrationKey = 'memescope-explicit-trending-watchlist-v1'
const watchlistAlertsStorageKey = 'memescope-watchlist-alerts'
const donationNotificationsStorageKey = 'memescope-donation-notifications'
const holderRewardNotificationsStorageKey = 'memescope-holder-reward-notifications-v1'
const notificationSoundStorageKey = 'memescope-notification-sound'
const favoritePriceMonitorsStorageKey = 'memescope-favorite-price-monitors'
const marketDataRefreshIntervalMs = 60_000
const watchlistPriceMoveThresholdPercent = 5
const watchlistLiquidityDropThresholdPercent = 10
const watchlistPriceAlertCooldownMs = 15 * 60 * 1000
const watchlistLiquidityAlertCooldownMs = 30 * 60 * 1000

function saveMarketViewPreferences() {
  try {
    localStorage.setItem(marketViewPreferencesStorageKey, JSON.stringify({
      searchQuery: trendingSearchQuery.value,
      mode: trendingMode.value,
      chainId: selectedTrendingChain.value,
      timeframe: selectedMarketTimeframe.value,
      potentialPicksOnly: potentialPicksOnly.value,
      filterDraft: marketFilterDraft.value,
      appliedFilters: appliedMarketFilters.value,
    }))
  } catch (error) {
    console.warn('Could not save market view preferences:', error)
  }
}

function isTrendingMemecoin(value: unknown): value is TrendingMemecoin {
  if (!value || typeof value !== 'object') return false
  const coin = value as Record<string, unknown>
  return typeof coin.address === 'string'
    && typeof coin.chainId === 'string'
    && typeof coin.chain === 'string'
    && typeof coin.name === 'string'
    && typeof coin.symbol === 'string'
    && typeof coin.risk === 'object'
    && coin.risk !== null
}

function normalizeTrackedListing(coin: TrendingMemecoin): TrendingMemecoin {
  const trackedWithoutMarketData = coin.communityTracked === true
    || coin.promotedVerified === true
    || coin.marketStatus === 'TRACKING'
  if (!trackedWithoutMarketData) return coin
  const legacyUnknownRisk = String(coin.risk.level) === 'unknown'
  return {
    ...coin,
    ageHours: null,
    priceUsd: null,
    marketCapUsd: null,
    change5m: null,
    change1h: null,
    change6h: null,
    change24h: null,
    liquidityUsd: null,
    volume24h: null,
    buys24h: null,
    sells24h: null,
    momentumScore: null,
    qualityScore: null,
    qualityTier: 'INSUFFICIENT',
    qualityReasons: ['Market-feed data is unavailable for this tracked listing.'],
    marketStatus: coin.communityTracked ? 'TRACKING' : 'UNAVAILABLE',
    risk: {
      ...coin.risk,
      level: legacyUnknownRisk ? 'limited' : coin.risk.level,
      label: legacyUnknownRisk ? 'INSUFFICIENT DATA' : coin.risk.label,
    },
  }
}

function readCachedTrendingFeed() {
  try {
    const cached = JSON.parse(localStorage.getItem(trendingFeedCacheStorageKey) || 'null') as {
      coins?: unknown
      updatedAt?: unknown
    } | null
    if (!cached || !Array.isArray(cached.coins) || typeof cached.updatedAt !== 'string') return null
    const updatedAt = new Date(cached.updatedAt)
    if (!Number.isFinite(updatedAt.getTime()) || Date.now() - updatedAt.getTime() > trendingFeedCacheMaxAgeMs) return null
    const coins = cached.coins.filter(isTrendingMemecoin).map(normalizeTrackedListing)
    return coins.length ? { coins, updatedAt } : null
  } catch (error) {
    console.warn('Could not read the cached launch feed:', error)
    return null
  }
}

function cacheTrendingFeed(coins: TrendingMemecoin[], updatedAt: string) {
  if (!coins.length) return
  try {
    localStorage.setItem(trendingFeedCacheStorageKey, JSON.stringify({ coins, updatedAt }))
  } catch (error) {
    console.warn('Could not cache the launch feed in this browser:', error)
  }
}

function readCachedNewPairsFeed() {
  try {
    const cached = JSON.parse(localStorage.getItem(newPairsFeedCacheStorageKey) || 'null') as {
      coins?: unknown
      updatedAt?: unknown
    } | null
    if (!cached || !Array.isArray(cached.coins) || typeof cached.updatedAt !== 'string') return null
    const updatedAt = new Date(cached.updatedAt)
    if (!Number.isFinite(updatedAt.getTime()) || Date.now() - updatedAt.getTime() > trendingFeedCacheMaxAgeMs) return null
    const coins = cached.coins.filter(isTrendingMemecoin).map(normalizeTrackedListing)
    return coins.length ? { coins, updatedAt } : null
  } catch (error) {
    console.warn('Could not read the cached new-pair feed:', error)
    return null
  }
}

function cacheNewPairsFeed(coins: TrendingMemecoin[], updatedAt: string) {
  if (!coins.length) return
  try {
    localStorage.setItem(newPairsFeedCacheStorageKey, JSON.stringify({ coins, updatedAt }))
  } catch (error) {
    console.warn('Could not cache the new-pair feed in this browser:', error)
  }
}

type PumpUpSnapshot = {
  updatedAt: string
  coins: TrendingMemecoin[]
  dismissed: boolean
}

function readPumpUpSnapshot(): PumpUpSnapshot | null {
  try {
    const saved = JSON.parse(localStorage.getItem(pumpUpSnapshotStorageKey) || 'null') as {
      updatedAt?: unknown
      coins?: unknown
      dismissed?: unknown
    } | null
    if (!saved || typeof saved.updatedAt !== 'string' || !Array.isArray(saved.coins)) return null
    const updatedAt = new Date(saved.updatedAt)
    if (!Number.isFinite(updatedAt.getTime())) return null
    const coins = findTopPumpCoins(saved.coins.filter(isTrendingMemecoin).map(normalizeTrackedListing))
    return { updatedAt: updatedAt.toISOString(), coins, dismissed: saved.dismissed === true }
  } catch (error) {
    console.warn('Could not read the pump-up snapshot:', error)
    return null
  }
}

function savePumpUpSnapshot(snapshot: PumpUpSnapshot) {
  try {
    localStorage.setItem(pumpUpSnapshotStorageKey, JSON.stringify(snapshot))
  } catch (error) {
    console.warn('Could not save the pump-up snapshot:', error)
  }
}

if (localStorage.getItem(explicitTrendingWatchlistMigrationKey) !== 'done') {
  localStorage.removeItem(trendingWatchlistStorageKey)
  localStorage.setItem(explicitTrendingWatchlistMigrationKey, 'done')
}

document.documentElement.dataset.seasonalTheme = seasonalTheme.value

function applySiteTheme(theme: SeasonalTheme) {
  seasonalTheme.value = theme
  document.documentElement.dataset.seasonalTheme = activeSeasonalTheme.value
  cacheSiteTheme(theme)
}

async function loadSiteTheme() {
  try {
    applySiteTheme(await fetchSiteTheme())
    siteThemeLoadErrorLogged = false
  } catch (error) {
    if (!siteThemeLoadErrorLogged) {
      console.error('Could not load the public seasonal theme:', error)
      siteThemeLoadErrorLogged = true
    }
  }
}

function showHalloweenMessage() {
  halloweenMessageVisible.value = true
  if (halloweenMessageTimer !== undefined) window.clearTimeout(halloweenMessageTimer)
  halloweenMessageTimer = window.setTimeout(() => {
    halloweenMessageVisible.value = false
    halloweenMessageTimer = undefined
  }, 3000)
}

function readTrendingWatchlist(): TrendingMemecoin[] {
  try {
    const saved = JSON.parse(localStorage.getItem(trendingWatchlistStorageKey) || '[]') as TrendingMemecoin[]
    return Array.isArray(saved) ? saved.filter((coin) => coin && coin.address && coin.chainId).map(normalizeTrackedListing) : []
  } catch {
    return []
  }
}

function readWatchlistAlerts(): WatchlistPriceAlert[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(watchlistAlertsStorageKey) || '[]')
    if (!Array.isArray(saved)) return []
    return saved.flatMap((entry): WatchlistPriceAlert[] => {
      if (!isRecord(entry)
        || typeof entry.id !== 'string'
        || typeof entry.key !== 'string'
        || typeof entry.name !== 'string'
        || typeof entry.createdAt !== 'string') return []
      const kind: WatchlistAlertKind = entry.kind === 'liquidity' || entry.kind === 'risk' ? entry.kind : 'price'
      const changePercent = typeof entry.changePercent === 'number' && Number.isFinite(entry.changePercent)
        ? entry.changePercent
        : undefined
      const detail = typeof entry.detail === 'string' ? entry.detail.slice(0, 240) : undefined
      if (kind === 'price' && changePercent === undefined) return []
      if (kind !== 'price' && !detail) return []
      return [{
        id: entry.id,
        key: entry.key,
        name: entry.name,
        kind,
        changePercent,
        detail,
        watchStartedAt: typeof entry.watchStartedAt === 'string' ? entry.watchStartedAt : null,
        createdAt: entry.createdAt,
        read: entry.read === true,
      }]
    })
  } catch {
    return []
  }
}

function readDonationNotifications(): DonationNotification[] {
  try {
    const saved = JSON.parse(localStorage.getItem(donationNotificationsStorageKey) || '[]') as DonationNotification[]
    if (!Array.isArray(saved)) return []
    const normalized: DonationNotification[] = saved.map((notification) => ({ ...notification, status: notification.status || 'submitted' as const }))
    return normalized
      .filter((notification) => notification && notification.chain && notification.symbol && (
        notification.status === 'failed' ? Boolean(notification.message) : Boolean(notification.signature && notification.explorerUrl?.startsWith('https://'))
      ))
  } catch {
    return []
  }
}

function readHolderRewardNotifications(): HolderRewardNotification[] {
  try {
    const saved = JSON.parse(localStorage.getItem(holderRewardNotificationsStorageKey) || '[]') as HolderRewardNotification[]
    const statuses = new Set<HolderRewardClaim['status']>(['pending', 'processing', 'successful', 'rejected'])
    return Array.isArray(saved)
      ? saved.filter((notification) => notification
        && typeof notification.id === 'string'
        && statuses.has(notification.status)
        && typeof notification.walletAddress === 'string'
        && typeof notification.chainId === 'string'
        && typeof notification.estimatedRewardTokens === 'string'
        && typeof notification.createdAt === 'string'
        && typeof notification.updatedAt === 'string'
        && typeof notification.read === 'boolean')
      : []
  } catch {
    return []
  }
}

function readFavoritePriceMonitors(): Record<string, FavoritePriceMonitor> {
  try {
    const saved = JSON.parse(localStorage.getItem(favoritePriceMonitorsStorageKey) || '{}') as Record<string, FavoritePriceMonitor>
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch {
    return {}
  }
}

const coins = ref<Coin[]>(sampleCoins)
const loading = ref(true)
const liveData = ref(false)
const query = ref('')
const initialPath = normalizePathname(window.location.pathname)
const isAdminPortal = ref(initialPath === '/admin')
const activePage = ref<AppPage>(isAdminPortal.value ? 'landing' : pageForPath(initialPath))
const canonicalInitialPath = isAdminPortal.value ? '/admin' : appPagePaths[activePage.value]
if (window.location.pathname !== canonicalInitialPath) {
  window.history.replaceState(window.history.state, '', `${canonicalInitialPath}${window.location.search}${window.location.hash}`)
}
watch(activePage, (page) => {
  if (isAdminPortal.value) return
  const path = appPagePaths[page]
  if (window.location.pathname !== path) window.history.pushState({}, '', path)
})
const isNativeApp = Capacitor.isNativePlatform()
const isAndroidNativeApp = isNativeApp && Capacitor.getPlatform() === 'android'
const adminSection = ref<AdminSection>('content')
const currentSlide = ref(0)
const announcementTouchStartX = ref<number | null>(null)
const installPrompt = ref<InstallPromptEvent | null>(null)
const installMessage = ref('')
const appRewardPoints = ref(50_000)
const appRewardClaimAmount = ref(50_000)
const appRewardClaimed = ref(false)
const appRewardStatusLoading = ref(false)
const appRewardClaiming = ref(false)
const appRewardReadyToClaim = ref(false)
const appRewardDialogOpen = ref(false)
const appRewardAddedPoints = ref(0)
const appRewardCurrentBalance = ref<number | null>(null)
const appRewardDialogError = ref('')
const androidAppUpdate = ref<AndroidAppUpdate | null>(null)
const androidAppUpdateError = ref('')
const checkingAndroidUpdate = ref(false)
const openingAndroidUpdate = ref(false)
const isAndroidDevice = /android/i.test(navigator.userAgent)
const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isPwaInstalled = ref(isRunningInstalledApp())
const currentAnnouncement = computed(() => landingSlides.value.length
  ? landingSlides.value[currentSlide.value % landingSlides.value.length]
  : null)
const sortKey = ref<'rank' | 'price' | 'change24h' | 'marketCap' | 'volume'>('rank')
const favorites = ref<string[]>(JSON.parse(localStorage.getItem('meme-watchlist') || '[]'))
const updatedAt = ref(new Date())
const scanAddress = ref('')
const scanResult = ref<ContractScan | null>(null)
const assistantScanContext = computed(() => {
  if (!scanResult.value) return ''
  const report = scanResult.value
  return JSON.stringify({
    token: report.token,
    address: report.address,
    chain: report.chain,
    summary: report.summary,
    checkedAt: report.checkedAt,
    market: report.market,
    sources: report.sources,
    checks: report.checks.slice(0, 12).map(({ label, status, value, detail, source }) => ({ label, status, value, detail, source })),
  })
})
const scanLoading = ref(false)
const scanError = ref('')
const cachedTrendingFeed = readCachedTrendingFeed()
const cachedNewPairsFeed = readCachedNewPairsFeed()
const initialPumpUpSnapshot = readPumpUpSnapshot()
const pumpUpSnapshot = ref<PumpUpSnapshot | null>(initialPumpUpSnapshot)
const trendingCoins = ref<TrendingMemecoin[]>(cachedTrendingFeed?.coins ?? [])
const newPairCoins = ref<TrendingMemecoin[]>(cachedNewPairsFeed?.coins ?? [])
const liquidityChanges = ref<Record<string, { amount: number; percent: number } | null>>({})
const newPairLiquidityChanges = ref<Record<string, { amount: number; percent: number } | null>>({})
const selectedMarketCoin = ref<TrendingMemecoin | null>(null)
const selectedListedCoin = ref<Coin | null>(null)
const trendingLoading = ref(false)
const trendingError = ref('')
const trendingLoaded = ref(cachedTrendingFeed !== null)
const trendingUpdatedAt = ref(cachedTrendingFeed?.updatedAt ?? new Date())
const newPairsLoading = ref(false)
const newPairsError = ref('')
const savedMarketViewPreferences = readMarketViewPreferences()
const potentialPicksOnly = ref(savedMarketViewPreferences?.potentialPicksOnly ?? false)
const newPairsLoaded = ref(cachedNewPairsFeed !== null)
const newPairsUpdatedAt = ref<Date | null>(cachedNewPairsFeed?.updatedAt ?? null)
const trendingSearchQuery = ref(savedMarketViewPreferences?.searchQuery ?? '')
const trendingMode = ref<TrendingMode>(savedMarketViewPreferences?.mode ?? 'all')
const selectedTrendingChain = ref(savedMarketViewPreferences?.chainId ?? 'all')
const selectedMarketTimeframe = ref<MarketTimeframe>(savedMarketViewPreferences?.timeframe ?? 'm5')
const advancedFiltersOpen = ref(false)
const marketFilterDraft = ref<MarketFilterValues>(savedMarketViewPreferences?.filterDraft ?? { ...marketFilterDefaults })
const appliedMarketFilters = ref<MarketFilterValues>(savedMarketViewPreferences?.appliedFilters ?? { ...marketFilterDraft.value })
const notificationsOpen = ref(false)
const watchlistAlerts = ref<WatchlistPriceAlert[]>(readWatchlistAlerts())
const donationNotifications = ref<DonationNotification[]>(readDonationNotifications())
const holderRewardNotifications = ref<HolderRewardNotification[]>(readHolderRewardNotifications())
const notificationSoundEnabled = ref(localStorage.getItem(notificationSoundStorageKey) !== 'false')
const favoritePriceMonitors = ref<Record<string, FavoritePriceMonitor>>(readFavoritePriceMonitors())
const notificationNow = ref(Date.now())
const pumpUpPanelDismissed = computed(() => pumpUpSnapshot.value?.dismissed ?? false)
const pumpUpPanelVisible = computed(() => pumpUpSnapshot.value !== null && !pumpUpPanelDismissed.value)
watch([
  trendingSearchQuery,
  trendingMode,
  selectedTrendingChain,
  selectedMarketTimeframe,
  potentialPicksOnly,
  marketFilterDraft,
  appliedMarketFilters,
], saveMarketViewPreferences, { deep: true })
let savedMarketsRefreshInProgress = false
const savedTrendingCoins = ref<TrendingMemecoin[]>(readTrendingWatchlist())
const walletSession = ref<WalletSession>(null)
const bannedUser = ref<{ reason: string } | null>(null)
const activeSeasonalTheme = computed<SeasonalTheme>(() => seasonalTheme.value)
const adminRole = ref<'owner' | 'staff' | null>(null)
const adminAccessError = ref('')
const donorDashboard = ref<DonorDashboard | null>(null)
const donorDashboardLoading = ref(false)
const donorDashboardError = ref('')

const visibleCoins = computed(() => {
  const filtered = coins.value.filter((coin) => {
    const matchesQuery = `${coin.name} ${coin.symbol}`.toLowerCase().includes(query.value.toLowerCase())
    return matchesQuery && (activePage.value !== 'watchlist' || favorites.value.includes(coin.id))
  })
  return [...filtered].sort((a, b) => sortKey.value === 'rank' ? a.rank - b.rank : b[sortKey.value] - a[sortKey.value])
})

const marketCapTotal = computed(() => coins.value.reduce((total, coin) => total + coin.marketCap, 0))
const marketVolumeTotal = computed(() => coins.value.reduce((total, coin) => total + coin.volume, 0))
const pageHeading = computed(() => {
  if (activePage.value === 'landing') return 'Home & announcement'
  if (activePage.value === 'scanner') return 'Analyze token'
  if (activePage.value === 'watchlist') return 'Your watchlist'
  if (activePage.value === 'games') return 'Holders rewards'
  if (activePage.value === 'leaderboard') return 'Community leaderboard'
  return 'New & moving'
})
const isOwnerWallet = computed(() => walletSession.value?.address === ownerWalletAddress)
const savedTrendingKeys = computed(() => savedTrendingCoins.value.map((coin) => `${coin.chainId}:${coin.address}`))
const supportedChainCatalog = [
  { chainId: 'solana', name: 'Solana' },
  { chainId: 'ethereum', name: 'Ethereum' },
  { chainId: 'base', name: 'Base' },
  { chainId: 'bsc', name: 'BNB Chain' },
  { chainId: 'arbitrum', name: 'Arbitrum' },
  { chainId: 'sui', name: 'Sui' },
  { chainId: 'polygon', name: 'Polygon' },
  { chainId: 'avalanche', name: 'Avalanche' },
  { chainId: 'robinhood', name: 'Robinhood' },
] as const

const chainLogoSvgById: Record<string, string> = {
  solana: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="32" height="32" rx="16" fill="#0B0F17"/><path d="M9.5 12.2c.8-.7 2-.7 2.8 0l2.2 2.3c.4.4 1 .4 1.4 0l2-2c.8-.8 2-.8 2.8 0l1 .9c.8.8.8 2.1 0 2.9l-2.1 2.1c-.4.4-.4 1 0 1.4l2.1 2.2c.8.8.8 2.1 0 2.9l-1 .9c-.8.8-2 .8-2.8 0l-2.1-2.1c-.4-.4-1-.4-1.4 0l-2.3 2.3c-.8.8-2 .8-2.8 0l-1-.9c-.8-.8-.8-2.1 0-2.9l2.2-2.2c.4-.4.4-1 0-1.4L7.6 16c-.8-.8-.8-2.1 0-2.9l1-.9Z" fill="url(#solana-a)"/><defs><linearGradient id="solana-a" x1="7" x2="25" y1="8" y2="24"><stop stop-color="#00F5A0"/><stop offset=".52" stop-color="#7C6DFF"/><stop offset="1" stop-color="#4CB8FF"/></linearGradient></defs></svg>`,
  ethereum: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M16 3.5 24.8 16.7 16 20.8 7.2 16.7 16 3.5Zm0 24.5 8.8-5.1-8.8 12.1-8.8-12.1 8.8 5.1Zm-8.8-7.9 8.8 5.1 8.8-5.1-8.8 12.1L7.2 20.1Z" fill="#627EEA"/><path d="M16 11.5v9.7l7.3-4.3-7.3-5.4Zm0 0-7.3 5.4 7.3 4.3V11.5Z" fill="#BDC8FF" fill-opacity=".8"/><path d="M16 11.5 23.4 16.9 16 20.8 8.6 16.9 16 11.5Z" fill="#8FA3FF"/></svg>`,
  base: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M16 3.5c7 0 12.5 5.5 12.5 12.5S23 28.5 16 28.5 3.5 23 3.5 16 9 3.5 16 3.5Z" fill="#1B3D71"/><path d="M8 16.2c0-4.8 3.7-8.7 8.3-8.7 4.1 0 7.3 2.8 8.1 6.5H16.3a1.8 1.8 0 0 0-1.8 1.8v2.2a1.8 1.8 0 0 0 1.8 1.8h7.8c-.9 3.7-4.1 6.5-8.2 6.5-4.7 0-8.5-3.9-8.5-8.7Z" fill="#0052FF"/><path d="M10.4 12.8h9.7c.9 0 1.6.7 1.6 1.6v1.4c0 .9-.7 1.7-1.6 1.7H10.4c-.9 0-1.7-.8-1.7-1.7v-1.4c0-.9.8-1.6 1.7-1.6Z" fill="#fff" opacity=".9"/></svg>`,
  bsc: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="16" cy="16" r="15.5" fill="#F3BA2F"/><path d="M19.5 9.2 16 5.7l-3.5 3.5-2.1-2.1-2.1 2.1 2.1 2.2L8.3 16l2.1 2.1-2.1 2.1 2.1 2.1 2.1-2.1L16 23.7l3.5-3.5 2.1 2.1 2.1-2.1-2.1-2.1 2.1-2.1-2.1-2.1-2.2 2.2L19.5 9.2Zm-3.5 5.6 2.1 2.1-2.1 2.1-2.1-2.1 2.1-2.1Zm-2.1-2.1 2.1-2.1 2.1 2.1-2.1 2.1-2.1-2.1Z" fill="#fff"/><path d="M16 13.8 13.7 16l2.3 2.2 2.3-2.2-2.3-2.2Z" fill="#F3BA2F"/></svg>`,
  arbitrum: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M16 3.5c7.1 0 12.5 5.4 12.5 12.5S23.1 28.5 16 28.5 3.5 23.1 3.5 16 8.9 3.5 16 3.5Z" fill="#0F172A"/><path d="M8.5 22.5V9.5h3.2l5.3 8.1v-8.1h3.2v13H17l-5.3-8.2v8.2H8.5Z" fill="#12A7FF"/><path d="M19.8 9.5h3.2v13h-3.2V9.5Z" fill="#7DD3FC"/></svg>`,
  sui: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="16" cy="16" r="15.5" fill="#6FBCF0"/><path d="M16 5.5c-2.4 3.4-7.2 8.2-7.2 13.1a7.2 7.2 0 0 0 14.4 0c0-4.9-4.8-9.7-7.2-13.1Zm0 18.2a5.1 5.1 0 0 1-5.1-5.1c0-2.6 2.3-5.8 5.1-9.3 2.8 3.5 5.1 6.7 5.1 9.3a5.1 5.1 0 0 1-5.1 5.1Z" fill="#fff"/><path d="M12.1 18.9a3.9 3.9 0 0 0 3.9 3.1" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.5"/></svg>`,
  polygon: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#4A1D9E"/><path d="M16 5.5 23.8 10v12L16 26.5 8.2 22V10L16 5.5Zm0 4.1L10.8 11.7v8.6L16 24.5l5.2-4.2v-8.6L16 9.6Zm-2.7 3.5h5.4l2.7 4.7-2.7 4.7h-5.4l-2.7-4.7 2.7-4.7Z" fill="#fff"/><path d="M16 9.6v12.9" stroke="#7C3AED" stroke-width="1.4"/></svg>`,
  avalanche: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="16" cy="16" r="15.5" fill="#E84142"/><path d="M16 6.4 22.7 22h-4.1l-1.6-3.1h-2l-1.5 3.1H9.3L16 6.4Zm-5.7 12.2h11.4l-5.7-11-5.7 11Z" fill="#fff"/><path d="M12.8 21.1h6.4L16 24.7l-3.2-3.6Z" fill="#F7D7D7"/></svg>`,
  robinhood: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="16" cy="16" r="15.5" fill="#00C805"/><path d="M21.8 7.2c-6-.5-11.1 2.6-11.8 7.3-.3 1.9.4 3.5 1.7 4.5l-3.2 3.2 1.5 1.5 3.2-3.2c1.6.7 3.4.4 4.9-.8 3.9-3 5.1-7.7 3.7-12.5Zm-5 10.9c-.8.6-1.7.8-2.5.5l7-7c.1 2.5-1.1 4.9-4.5 6.5Z" fill="#fff"/></svg>`,
}

const supportedChains = computed(() => {
  const counts = new Map<string, number>()
  for (const coin of marketFeedCoins.value) {
    const chainKey = coin.chainId || coin.chain.toLowerCase().replace(/\s+/g, '-')
    counts.set(chainKey, (counts.get(chainKey) ?? 0) + 1)
  }

  const chains = new Map<string, { chainId: string; name: string }>(
    supportedChainCatalog.map((chain) => [chain.chainId, { chainId: chain.chainId, name: chain.name }]),
  )
  for (const coin of marketFeedCoins.value) {
    if (!chains.has(coin.chainId)) chains.set(coin.chainId, { chainId: coin.chainId, name: coin.chain })
  }

  return [...chains.values()].map((chain) => ({
    ...chain,
    count: counts.get(chain.chainId) ?? 0,
    logoSvg: chainLogoSvgById[chain.chainId] ?? '<span class="chain-dot"></span>',
  }))
})
const chainFilteredTrendingCoins = computed(() => selectedTrendingChain.value === 'all'
  ? marketFeedCoins.value
  : marketFeedCoins.value.filter((coin) => coin.chainId === selectedTrendingChain.value))
const newPairListingCoins = computed(() => newPairCoins.value.filter((coin) => !coin.promotedVerified))
function marketFeedCoinKey(coin: TrendingMemecoin) {
  const chainId = coin.chainId.trim().toLowerCase()
  const address = coin.address.trim()
  return `${chainId}:${chainId === 'solana' || chainId === 'sui' ? address : address.toLowerCase()}`
}
const allLaunchCoins = computed(() => {
  const coinsByKey = new Map(trendingCoins.value.map((coin) => [marketFeedCoinKey(coin), coin]))
  for (const coin of newPairListingCoins.value) {
    const key = marketFeedCoinKey(coin)
    if (!coinsByKey.has(key)) coinsByKey.set(key, coin)
  }
  return [...coinsByKey.values()]
})
const marketFeedCoins = computed(() => trendingMode.value === 'new' ? newPairListingCoins.value : allLaunchCoins.value)
const marketFeedLoading = computed(() => trendingMode.value === 'new' ? newPairsLoading.value : trendingLoading.value)
const marketFeedError = computed(() => trendingMode.value === 'new' ? newPairsError.value : trendingError.value)
const marketFeedUpdatedAt = computed(() => trendingMode.value === 'new' ? newPairsUpdatedAt.value : trendingUpdatedAt.value)
const marketFeedLoaded = computed(() => trendingMode.value === 'new' ? newPairsLoaded.value : trendingLoaded.value)
const activeLiquidityChanges = computed(() => trendingMode.value === 'new' ? newPairLiquidityChanges.value : liquidityChanges.value)
const newPairsTabCount = computed(() => newPairsLoading.value ? '…' : newPairsError.value && !newPairsLoaded.value ? '—' : newPairsLoaded.value ? newPairListingCoins.value.length : '—')
const visibleSavedTrendingCoins = computed(() => savedTrendingCoins.value.filter((coin) => `${coin.name} ${coin.symbol} ${coin.address}`.toLowerCase().includes(query.value.toLowerCase())))
const savedTrendingLiquidity = computed(() => sumAvailableMetric(savedTrendingCoins.value, 'liquidityUsd'))
const savedTrendingVolume = computed(() => sumAvailableMetric(savedTrendingCoins.value, 'volume24h'))

function marketMovement(coin: TrendingMemecoin, timeframe = selectedMarketTimeframe.value): number | null {
  const movement = timeframe === 'm5' ? coin.change5m
    : timeframe === 'h1' ? coin.change1h
      : timeframe === 'h6' ? coin.change6h
        : coin.change24h
  return movement === null || movement === undefined || !Number.isFinite(movement) ? null : movement
}

function fastGrowerThreshold(timeframe = selectedMarketTimeframe.value): number {
  if (timeframe === 'm5') return 2
  if (timeframe === 'h1') return 5
  if (timeframe === 'h6') return 10
  return 20
}

function isFastGrower(coin: TrendingMemecoin, timeframe = selectedMarketTimeframe.value): boolean {
  const movement = marketMovement(coin, timeframe)
  return movement !== null && movement >= fastGrowerThreshold(timeframe)
}

function filterNumber(value: MarketFilterValue): number | null {
  if (typeof value === 'string' && !value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function sumAvailableMetric(coins: TrendingMemecoin[], key: 'liquidityUsd' | 'volume24h'): number | null {
  const values = coins.map((coin) => coin[key]).filter((value): value is number => value !== null && value !== undefined && Number.isFinite(value))
  return values.length ? values.reduce((total, value) => total + value, 0) : null
}

function marketMetricCoverage(coins: TrendingMemecoin[], key: 'liquidityUsd' | 'volume24h'): string {
  if (!coins.length) return 'No pairs'
  const reported = coins.filter((coin) => {
    const value = coin[key]
    return value !== null && value !== undefined && Number.isFinite(value)
  }).length
  return `${reported}/${coins.length} pairs reported`
}

function applyMarketFilters() {
  appliedMarketFilters.value = { ...marketFilterDraft.value }
}

function resetMarketFilters() {
  const emptyFilters: MarketFilterValues = {
    minMarketCap: '',
    maxMarketCap: '',
    minLiquidity: '',
    minVolume: '',
    minMove: '',
    maxAgeDays: '',
    minQuality: '',
    risk: 'all',
  }
  marketFilterDraft.value = { ...emptyFilters }
  appliedMarketFilters.value = { ...emptyFilters }
  potentialPicksOnly.value = false
}

function formatMarketTotal(value: number | null) {
  return value === null ? 'N/A' : formatCurrency(value, true)
}

const marketFeedFreshnessWindowMs = 2 * 60 * 1000
const marketFeedIsFresh = computed(() => marketFeedCoins.value.length > 0
  && !marketFeedError.value
  && marketFeedCoins.value.some((coin) => coin.marketStatus === 'LIVE')
  && marketFeedUpdatedAt.value !== null
  && notificationNow.value - marketFeedUpdatedAt.value.getTime() < marketFeedFreshnessWindowMs)
const marketFeedStatus = computed(() => {
  if (marketFeedError.value && marketFeedCoins.value.length) return 'STALE'
  if (marketFeedIsFresh.value) return 'LIVE'
  return marketFeedCoins.value.length ? 'STALE' : 'FEED'
})
const activeMarketFilterCount = computed(() => Object.entries(appliedMarketFilters.value)
  .filter(([key, value]) => key === 'risk' ? value !== 'all' : value !== '')
  .length + (potentialPicksOnly.value ? 1 : 0))
const activeMarketFilterLabels = computed(() => {
  const filters = appliedMarketFilters.value
  const labels = [
    filters.minMarketCap !== '' && `MCap ≥ ${filters.minMarketCap}`,
    filters.maxMarketCap !== '' && `MCap ≤ ${filters.maxMarketCap}`,
    filters.minLiquidity !== '' && `Liquidity ≥ ${filters.minLiquidity}`,
    filters.minVolume !== '' && `24h volume ≥ ${filters.minVolume}`,
    filters.minMove !== '' && `${selectedMarketTimeframe.value.toUpperCase()} move ≥ ${filters.minMove}%`,
    filters.maxAgeDays !== '' && `Age ≤ ${filters.maxAgeDays}d`,
    filters.minQuality !== '' && `Quality ≥ ${filters.minQuality}`,
    filters.risk !== 'all' && `Risk: ${filters.risk}`,
    potentialPicksOnly.value && 'Potential picks',
  ]
  return labels.filter((label): label is string => Boolean(label))
})
function hasClearRiskReview(coin: TrendingMemecoin) {
 return coin.risk.level === 'clear'
   && coin.risk.flaggedCount === 0
   && coin.risk.cautionCount === 0
   && coin.risk.unknownCount === 0
}
function isMarketQualityPick(coin: TrendingMemecoin) {
  const minimumLiquidity = coin.chainId === 'solana' ? 500 : 5_000
  const minimumVolume = coin.chainId === 'solana' ? 25 : 1_000
  return coin.qualityScore !== null
    && coin.qualityScore !== undefined
    && coin.qualityScore >= 55
    && coin.liquidityUsd !== null
    && coin.liquidityUsd >= minimumLiquidity
    && coin.volume24h !== null
    && coin.volume24h >= minimumVolume
    && hasClearRiskReview(coin)
}
const potentialPickCount = computed(() => chainFilteredTrendingCoins.value.filter(isMarketQualityPick).length)
const discoveryBaseCoins = computed(() => {
  const search = trendingSearchQuery.value.trim().toLowerCase()
  const minMarketCap = filterNumber(appliedMarketFilters.value.minMarketCap)
  const maxMarketCap = filterNumber(appliedMarketFilters.value.maxMarketCap)
  const minLiquidity = filterNumber(appliedMarketFilters.value.minLiquidity)
  const minVolume = filterNumber(appliedMarketFilters.value.minVolume)
  const minMove = filterNumber(appliedMarketFilters.value.minMove)
  const maxAgeDays = filterNumber(appliedMarketFilters.value.maxAgeDays)
  const minQuality = filterNumber(appliedMarketFilters.value.minQuality)
  return chainFilteredTrendingCoins.value.filter((coin) => {
    if (potentialPicksOnly.value && !isMarketQualityPick(coin)) return false
    const matchesSearch = (
    !search || `${coin.name} ${coin.symbol} ${coin.address}`.toLowerCase().includes(search)
    )
    if (!matchesSearch) return false
    if (minMarketCap !== null && (coin.marketCapUsd === null || coin.marketCapUsd === undefined || coin.marketCapUsd < minMarketCap)) return false
    if (maxMarketCap !== null && (coin.marketCapUsd === null || coin.marketCapUsd === undefined || coin.marketCapUsd > maxMarketCap)) return false
    if (minLiquidity !== null && (coin.liquidityUsd === null || coin.liquidityUsd < minLiquidity)) return false
    if (minVolume !== null && (coin.volume24h === null || coin.volume24h < minVolume)) return false
    const movement = marketMovement(coin)
    if (minMove !== null && (movement === null || movement < minMove)) return false
    if (maxAgeDays !== null && (coin.ageHours === null || coin.ageHours / 24 > maxAgeDays)) return false
    if (minQuality !== null && (coin.qualityScore === null || coin.qualityScore === undefined || coin.qualityScore < minQuality)) return false
    const riskFilter = appliedMarketFilters.value.risk
    if (riskFilter !== 'all' && coin.risk.level !== riskFilter) return false
    return true
  })
})
const visibleTrendingCoins = computed(() => {
  if (trendingMode.value === 'fast') return discoveryBaseCoins.value.filter((coin) => isFastGrower(coin))
  if (trendingMode.value === 'clear') return discoveryBaseCoins.value.filter((coin) => coin.risk.level === 'clear')
  if (trendingMode.value === 'boosted') return discoveryBaseCoins.value.filter((coin) => coin.promoted)
  return discoveryBaseCoins.value
})
const sortedTrendingCoins = computed(() => [...visibleTrendingCoins.value].sort((a, b) => {
  const riskPriority = { clear: 0, caution: 1, limited: 2, danger: 3, critical: 4 }
  if (trendingMode.value !== 'new') {
    const riskOrder = riskPriority[a.risk.level] - riskPriority[b.risk.level]
    if (riskOrder) return riskOrder
  }
  const paidPromotionOrder = Number(Boolean(b.promotedVerified)) - Number(Boolean(a.promotedVerified))
  if (paidPromotionOrder) return paidPromotionOrder
  if (trendingMode.value === 'new') return (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)
  const aMovement = marketMovement(a)
  const bMovement = marketMovement(b)
  const movementOrder = aMovement === null
    ? bMovement === null ? 0 : 1
    : bMovement === null ? -1 : bMovement - aMovement
  const qualityOrder = (b.qualityScore ?? -1) - (a.qualityScore ?? -1)
  if (trendingMode.value === 'fast') {
    const solanaPriority = Number(b.chainId === 'solana') - Number(a.chainId === 'solana')
    return solanaPriority || movementOrder || qualityOrder || a.rank - b.rank
  }
  if (trendingMode.value === 'boosted') return b.boostAmount - a.boostAmount || qualityOrder || movementOrder || a.rank - b.rank
  return qualityOrder || movementOrder || a.rank - b.rank
}))
const displayedTrendingCoins = computed(() => sortedTrendingCoins.value.slice(0, 400))
function holderRewardNotificationMatchesWallet(notification: HolderRewardNotification, walletAddress: string) {
  return notification.chainId === 'solana'
    ? notification.walletAddress === walletAddress
    : notification.walletAddress.toLowerCase() === walletAddress.toLowerCase()
}
const visibleHolderRewardNotifications = computed(() => {
  const session = walletSession.value
  if (!session || session.authType !== 'wallet') return []
  return holderRewardNotifications.value.filter((notification) =>
    holderRewardNotificationMatchesWallet(notification, session.address))
})
const unreadNotificationCount = computed(() => watchlistAlerts.value.filter((alert) => !alert.read).length
  + donationNotifications.value.filter((notification) => !notification.read).length
  + visibleHolderRewardNotifications.value.filter((notification) => !notification.read).length)
const tickerTrendingCoins = computed(() => {
  const seen = new Set<string>()
  return discoveryBaseCoins.value
    .filter((coin) => marketMovement(coin) !== null)
    .sort((a, b) => Math.abs(marketMovement(b) ?? 0) - Math.abs(marketMovement(a) ?? 0))
    .filter((coin) => {
      const key = `${coin.chainId}:${coin.address}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 30)
    .map((coin) => ({ coin, movement: marketMovement(coin)! }))
})
const totalTrendingLiquidity = computed(() => sumAvailableMetric(visibleTrendingCoins.value, 'liquidityUsd'))
const totalTrendingVolume = computed(() => sumAvailableMetric(visibleTrendingCoins.value, 'volume24h'))
const freshPairCount = computed(() => !marketFeedCoins.value.length && (marketFeedError.value || marketFeedLoading.value || !marketFeedLoaded.value)
  ? null
  : visibleTrendingCoins.value.filter((coin) => coin.marketStatus === 'LIVE').length)
const fastGrowerCount = computed(() => !marketFeedCoins.value.length && (marketFeedError.value || marketFeedLoading.value || !marketFeedLoaded.value)
  ? null
  : visibleTrendingCoins.value.filter((coin) => isFastGrower(coin)).length)
const fastGrowerTabCount = computed(() => discoveryBaseCoins.value.filter((coin) => isFastGrower(coin)).length)
function poolAgeHours(coin: TrendingMemecoin, now: number) {
  const createdAt = coin.pairCreatedAt
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) {
    const createdAtMs = createdAt < 1_000_000_000_000 ? createdAt * 1000 : createdAt
    const ageHours = (now - createdAtMs) / 3_600_000
    return ageHours >= 0 ? ageHours : null
  }
  return typeof coin.ageHours === 'number' && Number.isFinite(coin.ageHours) && coin.ageHours >= 0
    ? coin.ageHours
    : null
}
function findTopPumpCoins(coins: TrendingMemecoin[]) {
  const now = Date.now()
  return coins
    .filter((coin) => {
      const ageHours = poolAgeHours(coin, now)
      return coin.change24h !== null
      && coin.change24h !== undefined
      && coin.change24h > 0
      && ageHours !== null
      && ageHours >= 24
      && hasClearRiskReview(coin)
      && coin.qualityScore !== null
      && coin.qualityScore !== undefined
      && coin.qualityScore >= 50
      && coin.marketCapUsd !== null
      && coin.marketCapUsd !== undefined
      && coin.marketCapUsd >= 20_000
    })
    .sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))
    .slice(0, 10)
}
const topPumpCoins = computed(() => pumpUpSnapshot.value
  ? pumpUpSnapshot.value.coins
  : trendingLoaded.value || newPairsLoaded.value ? findTopPumpCoins(allLaunchCoins.value) : [])
const isPumpUpSnapshotDue = computed(() => !pumpUpSnapshot.value
  || notificationNow.value - Date.parse(pumpUpSnapshot.value.updatedAt) >= pumpUpRefreshIntervalMs)

function updatePumpUpSnapshot() {
  const snapshot = {
    updatedAt: new Date().toISOString(),
    coins: findTopPumpCoins(allLaunchCoins.value),
    dismissed: false,
  }
  pumpUpSnapshot.value = snapshot
  savePumpUpSnapshot(snapshot)
  return true
}

function dismissPumpUpPanel() {
  if (!pumpUpSnapshot.value) return
  const snapshot = { ...pumpUpSnapshot.value, dismissed: true }
  pumpUpSnapshot.value = snapshot
  savePumpUpSnapshot(snapshot)
}

let pumpUpRefreshInProgress = false
async function refreshPumpGainers() {
  if (pumpUpRefreshInProgress || !isPumpUpSnapshotDue.value) return
  pumpUpRefreshInProgress = true
  try {
    const refreshedFeeds = await Promise.all([loadTrending(), loadNewPairs()])
    if (refreshedFeeds.some(Boolean)) updatePumpUpSnapshot()
  } finally {
    pumpUpRefreshInProgress = false
  }
}
const reviewClearCount = computed(() => discoveryBaseCoins.value.filter((coin) => coin.risk.level === 'clear').length)
const boostedCoinCount = computed(() => discoveryBaseCoins.value.filter((coin) => coin.promoted).length)

function saveFavoritePriceMonitors() {
  localStorage.setItem(favoritePriceMonitorsStorageKey, JSON.stringify(favoritePriceMonitors.value))
}

function addWatchlistSignalAlert(alert: Omit<WatchlistPriceAlert, 'id' | 'createdAt' | 'read'>) {
  watchlistAlerts.value.unshift({
    ...alert,
    id: `${alert.key}:${alert.kind}:${Date.now()}`,
    createdAt: new Date().toISOString(),
    read: false,
  })
  watchlistAlerts.value = watchlistAlerts.value.slice(0, 50)
  saveWatchlistAlerts()
  playWatchlistChime()
}

function addPriceAlert(key: string, name: string, changePercent: number, watchStartedAt: string, detail = 'since added') {
  if (!Number.isFinite(changePercent) || Math.abs(changePercent) < 0.1) return
  addWatchlistSignalAlert({ key, name, kind: 'price', changePercent, detail, watchStartedAt })
}

function watchlistAlertTitle(alert: WatchlistPriceAlert) {
  if (alert.kind !== 'price') return alert.detail || `${alert.name} watchlist update`
  const changePercent = alert.changePercent ?? 0
  return `${alert.name} moved ${changePercent >= 0 ? 'up' : 'down'} ${Math.abs(changePercent).toFixed(1)}% ${alert.detail || 'since added'}`
}

function trackingDuration(startedAt: string) {
  const elapsedMinutes = Math.max(1, Math.floor((notificationNow.value - new Date(startedAt).getTime()) / 60_000))
  if (elapsedMinutes < 60) return `${elapsedMinutes} ${elapsedMinutes === 1 ? 'minute' : 'minutes'}`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) return `${elapsedHours} ${elapsedHours === 1 ? 'hour' : 'hours'}`
  const elapsedDays = Math.floor(elapsedHours / 24)
  if (elapsedDays < 7) return `${elapsedDays} ${elapsedDays === 1 ? 'day' : 'days'}`
  const elapsedWeeks = Math.floor(elapsedDays / 7)
  return `${elapsedWeeks} ${elapsedWeeks === 1 ? 'week' : 'weeks'}`
}

function removeCoinAlerts(key: string) {
  watchlistAlerts.value = watchlistAlerts.value.filter((alert) => alert.key !== key)
  saveWatchlistAlerts()
}

function monitorFavoritePrices() {
  if (!liveData.value) return
  const now = Date.now()
  let monitorsChanged = false
  for (const id of favorites.value) {
    const coin = coins.value.find((item) => item.id === id)
    if (!coin || !Number.isFinite(coin.price) || coin.price <= 0) continue
    const existing = favoritePriceMonitors.value[id]
    if (!existing) {
      favoritePriceMonitors.value[id] = { watchStartedAt: new Date(now).toISOString(), watchStartPrice: coin.price, lastObservedPrice: coin.price, lastAlertedPrice: coin.price, lastAlertedAt: null }
      monitorsChanged = true
      continue
    }
    const startPrice = existing.watchStartPrice ?? coin.price
    const lastAlertedPrice = existing.lastAlertedPrice ?? startPrice
    const lastAlertAtValue = existing.lastAlertedAt ? Date.parse(existing.lastAlertedAt) : 0
    const lastAlertAt = Number.isFinite(lastAlertAtValue) ? lastAlertAtValue : 0
    const moveSinceLastAlert = lastAlertedPrice > 0 ? ((coin.price - lastAlertedPrice) / lastAlertedPrice) * 100 : 0
    if (Math.abs(moveSinceLastAlert) >= watchlistPriceMoveThresholdPercent && now - lastAlertAt >= watchlistPriceAlertCooldownMs) {
      addPriceAlert(`favorite:${id}`, coin.name, moveSinceLastAlert, existing.watchStartedAt || new Date(now).toISOString(), 'since the previous price alert')
      existing.lastAlertedPrice = coin.price
      existing.lastAlertedAt = new Date(now).toISOString()
    }
    existing.watchStartPrice = startPrice
    existing.lastAlertedPrice = existing.lastAlertedPrice ?? lastAlertedPrice
    existing.lastObservedPrice = coin.price
    favoritePriceMonitors.value[id] = existing
    monitorsChanged = true
  }
  if (monitorsChanged) saveFavoritePriceMonitors()
}

function toggleFavorite(id: string) {
  const isSaved = favorites.value.includes(id)
  favorites.value = isSaved ? favorites.value.filter((favorite) => favorite !== id) : [...favorites.value, id]
  if (isSaved) {
    delete favoritePriceMonitors.value[id]
    removeCoinAlerts(`favorite:${id}`)
    saveFavoritePriceMonitors()
  } else {
    primeNotificationAudio()
    const coin = coins.value.find((item) => item.id === id)
    favoritePriceMonitors.value[id] = {
      watchStartedAt: new Date().toISOString(),
      watchStartPrice: liveData.value && coin ? coin.price : null,
      lastObservedPrice: liveData.value && coin ? coin.price : null,
      lastAlertedPrice: liveData.value && coin ? coin.price : null,
      lastAlertedAt: null,
    }
    saveFavoritePriceMonitors()
    void recordSiteActivity('token_track')
  }
  localStorage.setItem('meme-watchlist', JSON.stringify(favorites.value))
}

async function loadMarket() {
  if (marketRefreshInProgress) return
  marketRefreshInProgress = true
  loading.value = true
  try {
    coins.value = await fetchMarket()
    liveData.value = true
    updatedAt.value = new Date()
    monitorFavoritePrices()
  } catch {
    coins.value = sampleCoins
    liveData.value = false
  } finally {
    loading.value = false
    marketRefreshInProgress = false
  }
}

function calculateLiquidityChanges(previousCoins: TrendingMemecoin[], nextCoins: TrendingMemecoin[]) {
  const previousLiquidity = new Map<string, number | null>(previousCoins.map((coin) => [`${coin.chainId}:${coin.address}`, coin.liquidityUsd]))
  return Object.fromEntries(nextCoins.map((coin) => {
    const previous = previousLiquidity.get(`${coin.chainId}:${coin.address}`)
    const amount = previous === undefined || previous === null || coin.liquidityUsd === null
      ? null
      : coin.liquidityUsd - previous
    return [`${coin.chainId}:${coin.address}`, amount === null || previous === undefined || previous === null || previous <= 0
      ? null
      : { amount, percent: amount / previous * 100 }]
  }))
}

async function loadTrending(): Promise<boolean> {
  if (trendingLoading.value) return false
  let refreshed = false
  trendingLoading.value = true
  trendingError.value = ''
  try {
    const result = await fetchTrendingMemecoins()
    liquidityChanges.value = calculateLiquidityChanges(trendingCoins.value, result.coins)
    trendingCoins.value = result.coins
    trendingUpdatedAt.value = new Date(result.updatedAt)
    trendingLoaded.value = true
    cacheTrendingFeed(result.coins, result.updatedAt)
    refreshed = !result.stale
    if (result.stale) {
      trendingError.value = 'The live feed is temporarily unavailable. Showing the last successful market update.'
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load recent launches.'
    trendingError.value = trendingCoins.value.length
      ? 'The live feed is temporarily unavailable. Showing the last successful market update.'
      : message
  } finally {
    trendingLoading.value = false
  }
  void refreshSavedTrendingMarkets()
  return refreshed
}

async function loadNewPairs(): Promise<boolean> {
  if (newPairsLoading.value) return false
  let refreshed = false
  newPairsLoading.value = true
  newPairsError.value = ''
  try {
    const result = await fetchNewPairs()
    newPairLiquidityChanges.value = calculateLiquidityChanges(newPairCoins.value, result.coins)
    newPairCoins.value = result.coins
    newPairsUpdatedAt.value = new Date(result.updatedAt)
    newPairsLoaded.value = true
    cacheNewPairsFeed(result.coins, result.updatedAt)
    refreshed = !result.stale
    if (result.stale) newPairsError.value = 'The live new-pair feed is temporarily unavailable. Showing the last successful update.'
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load recently created pairs.'
    newPairsError.value = newPairCoins.value.length
      ? 'The live new-pair feed is temporarily unavailable. Showing the last successful update.'
      : message
  } finally {
    newPairsLoading.value = false
  }
  return refreshed
}

function selectTrendingMode(mode: 'all' | 'fast' | 'clear' | 'boosted' | 'new') {
  const previousMode = trendingMode.value
  trendingMode.value = mode
  if (mode === 'new') {
    if (!newPairsLoaded.value || newPairsError.value) void loadNewPairs()
  } else if (previousMode === 'new') {
    void loadTrending()
  }
}

function refreshCurrentMarketFeed() {
  if (trendingMode.value === 'new') void loadNewPairs()
  else void loadTrending()
}

function handleMarketVisibilityChange() {
  if (document.visibilityState !== 'visible') return
  if (isPumpUpSnapshotDue.value) {
    void refreshPumpGainers()
    return
  }
  if (trendingMode.value === 'new') {
    void loadNewPairs()
  } else {
    void loadTrending()
    void loadNewPairs()
  }
}

async function loadLandingEvents() {
  try {
    landingSlides.value = await fetchLandingEvents()
    currentSlide.value = 0
  } catch {
    // Keep the built-in event cards available when the database is offline.
  }
}

async function loadLandingPartnerships() {
  try {
    landingPartnerships.value = await fetchLandingPartnerships()
    landingPartnershipError.value = ''
  } catch (error) {
    landingPartnershipError.value = 'Partner logos could not be loaded. Try again shortly.'
    console.error('Could not load homepage partnerships:', error)
  }
}

function showAnnouncement(index: number) {
  if (!landingSlides.value.length) return
  currentSlide.value = (index + landingSlides.value.length) % landingSlides.value.length
}

function nextAnnouncement() {
  showAnnouncement(currentSlide.value + 1)
}

function openAnnouncement() {
  const announcement = currentAnnouncement.value
  if (announcement?.id === 'default-market-tape') {
    activePage.value = 'markets'
  } else if (announcement?.id === 'default-token-review') {
    goToScanner()
  } else if (announcement?.id === 'default-watchlist') {
    activePage.value = 'watchlist'
  } else {
    nextAnnouncement()
  }
}

function previousAnnouncement() {
  showAnnouncement(currentSlide.value - 1)
}

function startAnnouncementSwipe(event: TouchEvent) {
  announcementTouchStartX.value = event.changedTouches[0]?.clientX ?? null
}

function finishAnnouncementSwipe(event: TouchEvent) {
  if (announcementTouchStartX.value === null) return
  const endX = event.changedTouches[0]?.clientX
  if (typeof endX !== 'number') return
  const distance = endX - announcementTouchStartX.value
  announcementTouchStartX.value = null
  if (Math.abs(distance) < 45) return
  distance < 0 ? nextAnnouncement() : previousAnnouncement()
}


function saveTrendingWatchlist() {
  localStorage.setItem(trendingWatchlistStorageKey, JSON.stringify(savedTrendingCoins.value))
}

function saveWatchlistAlerts() {
  localStorage.setItem(watchlistAlertsStorageKey, JSON.stringify(watchlistAlerts.value))
}

function saveDonationNotifications() {
  localStorage.setItem(donationNotificationsStorageKey, JSON.stringify(donationNotifications.value))
}

function saveHolderRewardNotifications() {
  localStorage.setItem(holderRewardNotificationsStorageKey, JSON.stringify(holderRewardNotifications.value))
}

function recordHolderRewardClaim(claim: HolderRewardClaim, created = false) {
  const existing = holderRewardNotifications.value.find((notification) => notification.id === claim.id)
  if (!existing && !created) return
  const notification: HolderRewardNotification = {
    id: claim.id,
    status: claim.status,
    walletAddress: claim.walletAddress,
    chainId: claim.chainId,
    estimatedRewardTokens: claim.estimatedRewardTokens,
    createdAt: claim.createdAt,
    updatedAt: claim.updatedAt,
    read: existing ? existing.read && existing.status === claim.status : false,
  }
  holderRewardNotifications.value = [
    notification,
    ...holderRewardNotifications.value.filter((item) => item.id !== claim.id),
  ].slice(0, 50)
  saveHolderRewardNotifications()
}

let holderRewardNotificationSyncInProgress = false
let holderRewardNotificationSyncErrorLogged = false
async function syncHolderRewardNotificationStatus() {
  const session = walletSession.value
  if (!session || session.authType !== 'wallet' || activePage.value === 'games' || holderRewardNotificationSyncInProgress) return
  const hasPendingClaim = visibleHolderRewardNotifications.value.some((notification) => (
    (notification.status === 'pending' || notification.status === 'processing')
  ))
  if (!hasPendingClaim) return
  holderRewardNotificationSyncInProgress = true
  try {
    const claim = await fetchCurrentHolderRewardClaim(session.token)
    if (walletSession.value?.token === session.token && claim) recordHolderRewardClaim(claim)
    holderRewardNotificationSyncErrorLogged = false
  } catch (error) {
    if (!holderRewardNotificationSyncErrorLogged) {
      console.error('Could not refresh holder reward notification status:', error)
      holderRewardNotificationSyncErrorLogged = true
    }
  } finally {
    holderRewardNotificationSyncInProgress = false
  }
}

function recordDonationNotification(receipt: Omit<DonationNotification, 'id' | 'read' | 'status'>) {
  donationNotifications.value = [
    { ...receipt, id: `${receipt.chain}:${receipt.signature}`, status: 'submitted' as const, read: false },
    ...donationNotifications.value.filter((notification) => notification.chain !== receipt.chain || notification.signature !== receipt.signature),
  ].slice(0, 50)
  saveDonationNotifications()
}

function recordDonationFailure(failure: Omit<DonationNotification, 'id' | 'read' | 'status' | 'signature' | 'explorerUrl'>) {
  const id = `${failure.chain}:failed:${failure.createdAt}`
  donationNotifications.value = [
    { ...failure, id, status: 'failed' as const, read: false },
    ...donationNotifications.value.filter((notification) => notification.id !== id),
  ].slice(0, 50)
  saveDonationNotifications()
}

function markDonationNotificationRead(notification: DonationNotification) {
  notification.read = true
  saveDonationNotifications()
}

function markHolderRewardNotificationRead(notification: HolderRewardNotification) {
  notification.read = true
  saveHolderRewardNotifications()
}

function removeDonationNotification(id: string) {
  donationNotifications.value = donationNotifications.value.filter((notification) => notification.id !== id)
  saveDonationNotifications()
}

function removeHolderRewardNotification(id: string) {
  holderRewardNotifications.value = holderRewardNotifications.value.filter((notification) => notification.id !== id)
  saveHolderRewardNotifications()
}

let notificationAudioContext: AudioContext | null = null

function primeNotificationAudio() {
  if (!notificationSoundEnabled.value || typeof window.AudioContext === 'undefined') return
  notificationAudioContext ||= new window.AudioContext()
  if (notificationAudioContext.state === 'suspended') void notificationAudioContext.resume()
}

function playWatchlistChime() {
  if (!notificationSoundEnabled.value || !notificationAudioContext || notificationAudioContext.state !== 'running') return
  const startAt = notificationAudioContext.currentTime
  for (const [index, frequency] of [740, 988].entries()) {
    const oscillator = notificationAudioContext.createOscillator()
    const gain = notificationAudioContext.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, startAt + index * 0.12)
    gain.gain.exponentialRampToValueAtTime(0.12, startAt + index * 0.12 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + index * 0.12 + 0.18)
    oscillator.connect(gain)
    gain.connect(notificationAudioContext.destination)
    oscillator.start(startAt + index * 0.12)
    oscillator.stop(startAt + index * 0.12 + 0.19)
  }
}

function setNotificationSound(enabled: boolean) {
  notificationSoundEnabled.value = enabled
  localStorage.setItem(notificationSoundStorageKey, String(enabled))
  if (enabled) primeNotificationAudio()
}

function removeWatchlistAlert(id: string) {
  watchlistAlerts.value = watchlistAlerts.value.filter((alert) => alert.id !== id)
  saveWatchlistAlerts()
}

function openHolderRewardNotification(notification: HolderRewardNotification) {
  markHolderRewardNotificationRead(notification)
  notificationsOpen.value = false
  activePage.value = 'games'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function markAllNotificationsRead() {
  watchlistAlerts.value = watchlistAlerts.value.map((alert) => ({ ...alert, read: true }))
  donationNotifications.value = donationNotifications.value.map((notification) => ({ ...notification, read: true }))
  const visibleHolderRewardIds = new Set(visibleHolderRewardNotifications.value.map((notification) => notification.id))
  holderRewardNotifications.value = holderRewardNotifications.value.map((notification) =>
    visibleHolderRewardIds.has(notification.id) ? { ...notification, read: true } : notification)
  saveWatchlistAlerts()
  saveDonationNotifications()
  saveHolderRewardNotifications()
}

function clearNotifications() {
  watchlistAlerts.value = []
  donationNotifications.value = []
  const visibleHolderRewardIds = new Set(visibleHolderRewardNotifications.value.map((notification) => notification.id))
  holderRewardNotifications.value = holderRewardNotifications.value.filter((notification) =>
    !visibleHolderRewardIds.has(notification.id))
  saveWatchlistAlerts()
  saveDonationNotifications()
  saveHolderRewardNotifications()
}

function holderRewardStatusLabel(status: HolderRewardClaim['status']) {
  return status === 'pending'
    ? 'PENDING PROCESSING'
    : status === 'processing'
      ? 'PROCESSING'
      : status === 'successful'
        ? 'REWARD SENT'
        : 'NOT APPROVED'
}

function holderRewardNotificationDescription(status: HolderRewardClaim['status']) {
  if (status === 'pending' || status === 'processing') {
    return 'Manual review and transfer are estimated to take 1–2 hours. Timing may vary.'
  }
  return status === 'successful'
    ? 'The reward transfer has been verified on-chain.'
    : 'This claim was not approved. Review the holder rewards page for details.'
}

function formatHolderRewardAmount(amount: string) {
  const parsed = Number(amount)
  return Number.isFinite(parsed)
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(parsed)
    : amount
}

function openWatchlistAlert(alert: WatchlistPriceAlert) {
  alert.read = true
  saveWatchlistAlerts()
  notificationsOpen.value = false
  query.value = alert.name
  activePage.value = 'watchlist'
}

function toggleTrendingWatchlist(coin: TrendingMemecoin) {
  const key = `${coin.chainId}:${coin.address}`
  const existingIndex = savedTrendingCoins.value.findIndex((savedCoin) => `${savedCoin.chainId}:${savedCoin.address}` === key)
  if (existingIndex >= 0) {
    savedTrendingCoins.value.splice(existingIndex, 1)
    removeCoinAlerts(`trending:${key}`)
    removeCoinAlerts(key)
  }
  else {
    primeNotificationAudio()
    savedTrendingCoins.value.unshift({
      ...coin,
      marketStatus: 'LIVE',
      marketUpdatedAt: new Date().toISOString(),
      watchStartedAt: new Date().toISOString(),
      watchStartPriceUsd: coin.priceUsd,
      lastObservedPriceUsd: coin.priceUsd,
      lastPriceAlertPriceUsd: coin.priceUsd,
      lastPriceAlertPercent: undefined,
      lastPriceAlertAt: undefined,
      lastLiquidityAlertUsd: coin.liquidityUsd,
      lastLiquidityAlertAt: undefined,
    })
    void recordSiteActivity('token_track')
  }
  saveTrendingWatchlist()
  if (existingIndex < 0) void refreshSavedTrendingMarkets()
}

async function refreshSavedTrendingMarkets() {
  if (!savedTrendingCoins.value.length || savedMarketsRefreshInProgress) return
  savedMarketsRefreshInProgress = true
  try {
    const updates = await fetchTrackedMarketUpdates(savedTrendingCoins.value.map(({ chainId, address }) => ({ chainId, address })))
    const updateByKey = new Map(updates.map((update) => [`${update.chainId}:${update.address}`, update]))
    savedTrendingCoins.value = savedTrendingCoins.value.map((coin) => {
      const key = `${coin.chainId}:${coin.address}`
      const update = updateByKey.get(key)
      if (!update) return coin
      if (update.marketStatus === 'UNAVAILABLE') return { ...coin, marketStatus: update.marketStatus, momentumLabel: 'MARKET DATA UNAVAILABLE' }

      const change24h = update.change24h ?? coin.change24h
      const priceUsd = update.priceUsd ?? coin.priceUsd
      const watchStartedAt = coin.watchStartedAt || new Date().toISOString()
      const watchStartPriceUsd = coin.watchStartPriceUsd ?? priceUsd
      let lastObservedPriceUsd = coin.lastObservedPriceUsd ?? watchStartPriceUsd
      let lastPriceAlertPriceUsd = coin.lastPriceAlertPriceUsd ?? watchStartPriceUsd ?? priceUsd
      let lastPriceAlertPercent = coin.lastPriceAlertPercent
      let lastPriceAlertAt = coin.lastPriceAlertAt
      const now = Date.now()
      if (priceUsd !== null && priceUsd > 0 && lastPriceAlertPriceUsd !== null && lastPriceAlertPriceUsd > 0) {
        const moveSinceLastAlert = ((priceUsd - lastPriceAlertPriceUsd) / lastPriceAlertPriceUsd) * 100
        const lastAlertTimeValue = lastPriceAlertAt ? Date.parse(lastPriceAlertAt) : 0
        const lastAlertTime = Number.isFinite(lastAlertTimeValue) ? lastAlertTimeValue : 0
        if (Math.abs(moveSinceLastAlert) >= watchlistPriceMoveThresholdPercent && now - lastAlertTime >= watchlistPriceAlertCooldownMs) {
          addPriceAlert(`trending:${key}`, coin.name, moveSinceLastAlert, watchStartedAt, 'since the previous price alert')
          lastPriceAlertPriceUsd = priceUsd
          lastPriceAlertPercent = moveSinceLastAlert
          lastPriceAlertAt = new Date(now).toISOString()
        }
      }
      lastObservedPriceUsd = priceUsd ?? lastObservedPriceUsd
      const currentLiquidityUsd = update.liquidityUsd ?? coin.liquidityUsd
      let lastLiquidityAlertUsd = coin.lastLiquidityAlertUsd ?? coin.liquidityUsd ?? currentLiquidityUsd
      let lastLiquidityAlertAt = coin.lastLiquidityAlertAt
      if (currentLiquidityUsd !== null && currentLiquidityUsd > 0 && lastLiquidityAlertUsd !== null && lastLiquidityAlertUsd > 0) {
        const liquidityDropPercent = ((lastLiquidityAlertUsd - currentLiquidityUsd) / lastLiquidityAlertUsd) * 100
        const lastLiquidityAlertTimeValue = lastLiquidityAlertAt ? Date.parse(lastLiquidityAlertAt) : 0
        const lastLiquidityAlertTime = Number.isFinite(lastLiquidityAlertTimeValue) ? lastLiquidityAlertTimeValue : 0
        if (liquidityDropPercent >= watchlistLiquidityDropThresholdPercent && now - lastLiquidityAlertTime >= watchlistLiquidityAlertCooldownMs) {
          addWatchlistSignalAlert({
            key: `trending:${key}`,
            name: coin.name,
            kind: 'liquidity',
            changePercent: -liquidityDropPercent,
            detail: `${coin.name} pool liquidity fell ${liquidityDropPercent.toFixed(1)}% since its last liquidity alert`,
            watchStartedAt,
          })
          lastLiquidityAlertUsd = currentLiquidityUsd
          lastLiquidityAlertAt = new Date(now).toISOString()
        }
      } else if (lastLiquidityAlertUsd === null && currentLiquidityUsd !== null && currentLiquidityUsd > 0) {
        lastLiquidityAlertUsd = currentLiquidityUsd
      }
      const riskFeedIsFresh = !trendingError.value
        && now - trendingUpdatedAt.value.getTime() < marketFeedFreshnessWindowMs
      const latestRisk = riskFeedIsFresh
        ? allLaunchCoins.value.find((feedCoin) => marketFeedCoinKey(feedCoin) === marketFeedCoinKey(coin))?.risk
        : undefined
      let risk = coin.risk
      if (latestRisk && latestRisk.level !== 'limited') {
        const previousSeverity = riskSeverity(coin.risk.level)
        const latestSeverity = riskSeverity(latestRisk.level)
        if (previousSeverity !== null && latestSeverity !== null && latestSeverity > previousSeverity) {
          addWatchlistSignalAlert({
            key: `trending:${key}`,
            name: coin.name,
            kind: 'risk',
            changePercent: -1,
            detail: `${coin.name} review worsened: ${coin.risk.label} → ${latestRisk.label}`,
            watchStartedAt,
          })
        }
        risk = latestRisk
      }
      const trades = (update.buys24h ?? coin.buys24h ?? 0) + (update.sells24h ?? coin.sells24h ?? 0)
      const momentumLabel = update.marketStatus === 'BEARISH'
        ? 'BEARISH · DUMPED'
        : change24h !== null && change24h >= 20 ? 'FAST GROWER' : trades >= 150 ? 'HIGH ACTIVITY' : 'TRACKED'
      return {
        ...coin,
        ...update,
        priceUsd,
        change24h,
        liquidityUsd: update.liquidityUsd ?? coin.liquidityUsd,
        volume24h: update.volume24h ?? coin.volume24h,
        buys24h: update.buys24h ?? coin.buys24h,
        sells24h: update.sells24h ?? coin.sells24h,
        pairUrl: update.pairUrl || coin.pairUrl,
        dex: update.dex || coin.dex,
        name: coin.name,
        symbol: coin.symbol,
        image: coin.image,
        risk,
        momentumScore: coin.momentumScore,
        momentumLabel,
        watchStartedAt,
        watchStartPriceUsd,
        lastObservedPriceUsd,
        lastPriceAlertPriceUsd,
        lastPriceAlertPercent,
        lastPriceAlertAt,
        lastLiquidityAlertUsd,
        lastLiquidityAlertAt,
      }
    })
    saveTrendingWatchlist()
  } catch {
    savedTrendingCoins.value = savedTrendingCoins.value.map((coin) => ({ ...coin, marketStatus: 'STALE', momentumLabel: 'STALE · LAST KNOWN' }))
  } finally {
    savedMarketsRefreshInProgress = false
  }
}

async function loadDonorDashboard() {
  const token = walletSession.value?.token
  if (!isOwnerWallet.value || !token) return
  donorDashboardLoading.value = true
  donorDashboardError.value = ''
  try {
    donorDashboard.value = await fetchDonorDashboard(token)
  } catch (error) {
    donorDashboardError.value = error instanceof Error ? error.message : 'Could not load donor activity.'
  } finally {
    donorDashboardLoading.value = false
  }
}

function goToScanner() {
  activePage.value = 'scanner'
  scanAddress.value = ''
  scanResult.value = null
  scanError.value = ''
}

function openTaskCenter() {
  activePage.value = 'tasks'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function openLeaderboard() {
  activePage.value = 'leaderboard'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function openPromotions() {
  activePage.value = 'promote'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function openAccountLogin() {
  window.dispatchEvent(new Event('memescope:open-login'))
}

function openWalletLogin() {
  window.dispatchEvent(new CustomEvent('memescope:open-login', { detail: { wallet: true } }))
}

function navigateToLanding() {
  activePage.value = 'landing'
  notificationsOpen.value = false
  selectedMarketCoin.value = null
  selectedListedCoin.value = null
  document.getElementById('top')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function openDonorDashboard() {
  if (!isOwnerWallet.value) return
  adminSection.value = 'donors'
  void loadDonorDashboard()
}

function navigateToAdminPortal() {
  if (!isAdminPortal.value) window.history.pushState({}, '', '/admin')
  isAdminPortal.value = true
}

function navigateToPublicSite() {
  if (isAdminPortal.value) window.history.pushState({}, '', '/')
  isAdminPortal.value = false
  activePage.value = 'landing'
}

function handleHistoryNavigation() {
  const path = normalizePathname(window.location.pathname)
  isAdminPortal.value = path === '/admin'
  if (isAdminPortal.value) {
    if (adminRole.value) adminSection.value = 'content'
    return
  }
  activePage.value = pageForPath(path)
  const canonicalPath = appPagePaths[activePage.value]
  if (path !== canonicalPath) {
    window.history.replaceState(window.history.state, '', `${canonicalPath}${window.location.search}${window.location.hash}`)
  }
}

async function loadAdminAccess(session: Exclude<WalletSession, null>) {
  adminAccessError.value = ''
  try {
    const access = await fetchAdminAccess(session.token)
    if (walletSession.value?.token !== session.token) return
    adminRole.value = access.role
    if (access.role !== 'owner' && adminSection.value === 'donors') adminSection.value = 'content'
    navigateToAdminPortal()
  } catch (error) {
    if (walletSession.value?.token !== session.token) return
    adminRole.value = null
    const message = error instanceof Error ? error.message : 'The admin access request could not be completed.'
    adminAccessError.value = /invalid|expired/i.test(message)
      ? 'Your admin session has expired. Sign out, then sign in again with the approved wallet.'
      : /not authorized|staff|owner/i.test(message)
        ? message
        : 'Could not complete the admin request. Verify your backend connection and sign in again.'
  }
}

function handleWalletSession(session: WalletSession) {
  walletSession.value = session
  document.documentElement.dataset.seasonalTheme = seasonalTheme.value
  adminRole.value = null
  adminAccessError.value = ''
  if (!session) {
    resetAppDownloadRewardState()
    halloweenMessageVisible.value = false
    donorDashboard.value = null
    return
  }
  resetAppDownloadRewardState()
  if (isPwaInstalled.value) void loadAppDownloadRewardStatus(session.token)
  void loadAdminAccess(session)
}

function handleWalletBanned(reason: string) {
  bannedUser.value = { reason: reason || 'This account is banned.' }
  walletSession.value = null
  resetAppDownloadRewardState()
  adminRole.value = null
  adminAccessError.value = ''
  donorDashboard.value = null
  if (isAdminPortal.value) navigateToPublicSite()
}

function handleWalletSignedOut() {
  resetAppDownloadRewardState()
  bannedUser.value = null
  if (isAdminPortal.value) navigateToPublicSite()
}

function handleBannedSignOut() {
  const sessionKeys = ['memescope-wallet-token', 'memescope-wallet-address', 'memescope-wallet-metadata', 'memescope-pending-invite-code']
  for (const key of sessionKeys) {
    localStorage.removeItem(key)
    sessionStorage.removeItem(key)
  }
  bannedUser.value = null
  walletSession.value = null
  resetAppDownloadRewardState()
  adminRole.value = null
  adminAccessError.value = ''
  donorDashboard.value = null
  if (isAdminPortal.value) navigateToPublicSite()
}

function handleAccountDeleted() {
  favorites.value = []
  resetAppDownloadRewardState()
  savedTrendingCoins.value = []
  watchlistAlerts.value = []
  donationNotifications.value = []
  holderRewardNotifications.value = []
  favoritePriceMonitors.value = {}
  notificationSoundEnabled.value = true
  notificationsOpen.value = false
  for (const key of [
    'meme-watchlist',
    trendingWatchlistStorageKey,
    watchlistAlertsStorageKey,
    donationNotificationsStorageKey,
    holderRewardNotificationsStorageKey,
    favoritePriceMonitorsStorageKey,
    notificationSoundStorageKey,
  ]) {
    localStorage.removeItem(key)
  }
}

function scanTrendingCoin(address: string) {
  activePage.value = 'scanner'
  scanAddress.value = address
  void runScan()
}

function selectMarketCoin(coin: TrendingMemecoin) {
  selectedMarketCoin.value = coin
}

function selectPumpUpCoin(coin: TrendingMemecoin) {
  dismissPumpUpPanel()
  selectMarketCoin(coin)
}

async function runScan() {
  const address = scanAddress.value.trim()
  if (!address) {
    scanError.value = 'Paste a Solana mint or EVM contract address to begin.'
    return
  }

  scanLoading.value = true
  scanError.value = ''
  scanResult.value = null
  try {
    scanResult.value = await fetchContractScan(address)
    void recordSiteActivity('contract_scan')
  } catch (error) {
    scanError.value = error instanceof Error ? error.message : 'The scan could not be completed.'
  } finally {
    scanLoading.value = false
  }
}

let refreshTimer: number | undefined
let newPairsRefreshTimer: number | undefined
let pumpUpRefreshTimer: number | undefined
let siteThemeTimer: number | undefined
let landingSlideTimer: number | undefined
let ownerDashboardTimer: number | undefined
let watchlistPriceTimer: number | undefined
let favoritePriceTimer: number | undefined
let notificationClockTimer: number | undefined
let holderRewardNotificationRefreshTimer: number | undefined
let appUpdateCheckTimer: number | undefined
let appStateListener: PluginListenerHandle | undefined
let marketRefreshInProgress = false

function captureInstallPrompt(event: Event) {
  event.preventDefault()
  installPrompt.value = event as InstallPromptEvent
}

function resetAppDownloadRewardState() {
  appRewardPoints.value = 50_000
  appRewardClaimAmount.value = 50_000
  appRewardClaimed.value = false
  appRewardStatusLoading.value = false
  appRewardClaiming.value = false
  appRewardReadyToClaim.value = false
  appRewardDialogOpen.value = false
  appRewardAddedPoints.value = 0
  appRewardCurrentBalance.value = null
  appRewardDialogError.value = ''
  installMessage.value = ''
}

async function loadAppDownloadRewardStatus(token: string) {
  if (!isPwaInstalled.value) return
  appRewardStatusLoading.value = true
  try {
    const status = await fetchAppDownloadRewardStatus(token)
    if (walletSession.value?.token !== token) return
    appRewardPoints.value = status.rewardPoints
    appRewardClaimAmount.value = status.claimAmount
    appRewardClaimed.value = status.claimed
    appRewardCurrentBalance.value = status.totalPoints
    appRewardReadyToClaim.value = !status.claimed
    if (status.claimed) {
      appRewardDialogOpen.value = false
      installMessage.value = `This account has already claimed its ${status.rewardPoints.toLocaleString()}-point app reward.`
    } else if (status.previouslyAwarded > 0) {
      installMessage.value = `Your earlier ${status.previouslyAwarded.toLocaleString()} app reward points remain in your balance. Claim the new ${status.rewardPoints.toLocaleString()}-point app reward here.`
    }
    if (!status.claimed) {
      appRewardDialogOpen.value = true
    }
  } catch (error) {
    if (walletSession.value?.token !== token) return
    const reason = error instanceof Error ? error.message : 'The reward status could not be loaded.'
    installMessage.value = `Could not check your app reward status: ${reason}`
  } finally {
    if (walletSession.value?.token === token) appRewardStatusLoading.value = false
  }
}

function markPwaInstalled() {
  installPrompt.value = null
  if (!isPwaInstalled.value) {
    installMessage.value = 'Installation is complete. Open SHIBA RUG CHECKER from your home screen and sign in there to claim the app reward.'
    return
  }
  const token = walletSession.value?.token
  if (!token) {
    installMessage.value = 'Sign in inside the installed app to check your app reward.'
    return
  }
  void loadAppDownloadRewardStatus(token)
}

function openAppDownloadRewardClaim() {
  if (!isPwaInstalled.value) {
    installMessage.value = 'Install the app, open it from your home screen, and sign in there to claim the reward.'
    return
  }
  if (!walletSession.value?.token) {
    installMessage.value = 'Sign in inside the installed app to claim the reward.'
    openAccountLogin()
    return
  }
  if (!appRewardReadyToClaim.value || appRewardStatusLoading.value) return
  appRewardDialogError.value = ''
  appRewardDialogOpen.value = true
}

function retryAppDownloadRewardStatus() {
  const token = walletSession.value?.token
  if (isPwaInstalled.value && token) void loadAppDownloadRewardStatus(token)
}

async function claimAppDownloadBonus() {
  if (!isPwaInstalled.value) {
    appRewardDialogOpen.value = false
    installMessage.value = 'Install the app, open it from your home screen, and sign in there to claim the reward.'
    return
  }
  const token = walletSession.value?.token
  if (!token) {
    appRewardDialogOpen.value = false
    installMessage.value = 'Sign in to claim your one-time SHIBA Points app reward.'
    openAccountLogin()
    return
  }
  if (!appRewardReadyToClaim.value || appRewardClaiming.value || appRewardStatusLoading.value) return

  appRewardClaiming.value = true
  try {
    const reward = await claimAppDownloadReward(token)
    if (walletSession.value?.token !== token) return
    appRewardPoints.value = reward.rewardPoints
    appRewardClaimAmount.value = 0
    appRewardClaimed.value = true
    appRewardReadyToClaim.value = false
    appRewardAddedPoints.value = reward.awarded
    appRewardCurrentBalance.value = reward.totalPoints
    appRewardDialogError.value = ''
    appRewardDialogOpen.value = true
    const username = walletSession.value?.username?.trim()
    const greeting = username ? `Congratulations, ${username}!` : 'Congratulations!'
    if (reward.alreadyClaimed) {
      installMessage.value = `This account has already received its full ${reward.rewardPoints.toLocaleString()}-point app reward. Current SHIBA points balance: ${reward.totalPoints.toLocaleString()}.`
    } else {
      installMessage.value = `${greeting} You have received ${reward.awarded.toLocaleString()} SHIBA Points! Current balance: ${reward.totalPoints.toLocaleString()} SHIBA Points.`
    }
    if (reward.awarded > 0) window.dispatchEvent(new Event('cobra:points-updated'))
  } catch (error) {
    if (walletSession.value?.token !== token) return
    const reason = error instanceof Error ? error.message : 'The reward could not be recorded.'
    appRewardDialogError.value = reason
    appRewardDialogOpen.value = true
    installMessage.value = `Your app reward could not be claimed: ${reason}`
  } finally {
    if (walletSession.value?.token === token) appRewardClaiming.value = false
  }
}

async function checkAndroidAppUpdate() {
  if (!isAndroidNativeApp || checkingAndroidUpdate.value) return
  const siteUrl = import.meta.env.VITE_PUBLIC_APP_URL?.trim()
  if (!siteUrl) {
    androidAppUpdateError.value = 'Update checks are not configured. Please contact support.'
    return
  }

  checkingAndroidUpdate.value = true
  androidAppUpdateError.value = ''
  try {
    const siteOrigin = new URL(siteUrl)
    if (siteOrigin.protocol !== 'https:') throw new Error('The public app URL must use HTTPS.')

    const manifestUrl = new URL('/app-update.json', siteOrigin)
    manifestUrl.searchParams.set('t', Date.now().toString())
    const response = await fetch(manifestUrl, { cache: 'no-store' })
    if (!response.ok) throw new Error(`Update manifest request failed (${response.status}).`)

    const payload: unknown = await response.json()
    if (
      typeof payload !== 'object'
      || payload === null
      || !('versionName' in payload)
      || typeof payload.versionName !== 'string'
      || !('versionCode' in payload)
      || typeof payload.versionCode !== 'number'
      || !Number.isSafeInteger(payload.versionCode)
      || !('apkPath' in payload)
      || typeof payload.apkPath !== 'string'
    ) {
      throw new Error('The update manifest is invalid.')
    }

    const apkUrl = new URL(payload.apkPath, siteOrigin)
    if (apkUrl.origin !== siteOrigin.origin || !apkUrl.pathname.startsWith('/downloads/') || !apkUrl.pathname.toLowerCase().endsWith('.apk')) {
      throw new Error('The update APK URL is invalid.')
    }

    const installedApp = await CapacitorApp.getInfo()
    const installedVersionCode = Number(installedApp.build)
    if (!Number.isSafeInteger(installedVersionCode)) throw new Error('The installed app version could not be read.')

    androidAppUpdate.value = payload.versionCode > installedVersionCode
      ? { versionName: payload.versionName, versionCode: payload.versionCode, downloadUrl: apkUrl.toString() }
      : null
  } catch (error) {
    console.error('SHIBA RUG CHECKER app update check failed:', error)
    androidAppUpdateError.value = 'Could not check for app updates. Tap to try again.'
  } finally {
    checkingAndroidUpdate.value = false
  }
}

async function openAndroidAppUpdate() {
  if (!androidAppUpdate.value || openingAndroidUpdate.value) return
  openingAndroidUpdate.value = true
  androidAppUpdateError.value = ''
  try {
    await Browser.open({ url: androidAppUpdate.value.downloadUrl })
  } catch (error) {
    console.error('SHIBA RUG CHECKER app update download could not open:', error)
    androidAppUpdateError.value = 'Could not open the update download. Please try again.'
  } finally {
    openingAndroidUpdate.value = false
  }
}

async function installMemeScopeApp() {
  installMessage.value = ''
  if (isPwaInstalled.value) {
    if (walletSession.value?.token) {
      if (appRewardReadyToClaim.value) openAppDownloadRewardClaim()
      else void loadAppDownloadRewardStatus(walletSession.value.token)
    } else {
      installMessage.value = 'Sign in inside the installed app to check your app reward.'
      openAccountLogin()
    }
    return
  }

  if (isAndroidDevice) {
    downloadAndroidApp()
    return
  }

  if (isIosDevice) {
    installMessage.value = 'In Safari, tap Share, then choose “Add to Home Screen.” Open the installed app to claim your reward.'
    return
  }

  if (installPrompt.value) {
    try {
      const prompt = installPrompt.value
      await prompt.prompt()
      const choice = await prompt.userChoice
      installPrompt.value = null
      installMessage.value = choice.outcome === 'accepted'
        ? 'Installation started. Open SHIBA RUG CHECKER from your home screen and sign in there to claim the reward.'
        : 'Installation was cancelled. You can install later from your browser’s menu.'
    } catch (error) {
      console.error('SHIBA RUG CHECKER install prompt failed:', error)
      installMessage.value = 'The install prompt could not open. Use your browser’s install icon or menu to add SHIBA RUG CHECKER.'
    }
    return
  }

  installMessage.value = 'Use your browser’s install icon or menu to add SHIBA RUG CHECKER, then open the installed app to claim your reward.'
}

function downloadAndroidApp() {
  const link = document.createElement('a')
  link.href = '/downloads/SHIBA-RUG-CHECKER-v1.25.apk'
  link.download = 'SHIBA-RUG-CHECKER-v1.25.apk'
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

onMounted(() => {
  if (isAndroidNativeApp) {
    void checkAndroidAppUpdate()
    appUpdateCheckTimer = window.setInterval(() => { void checkAndroidAppUpdate() }, 10 * 60 * 1000)
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void checkAndroidAppUpdate()
    }).then((listener) => {
      appStateListener = listener
    }).catch((error: unknown) => {
      console.error('SHIBA RUG CHECKER app update resume listener failed:', error)
      androidAppUpdateError.value = 'Automatic update checks are unavailable. Tap to check manually.'
    })
  }
  window.addEventListener('popstate', handleHistoryNavigation)
  document.addEventListener('visibilitychange', handleMarketVisibilityChange)
  window.addEventListener('beforeinstallprompt', captureInstallPrompt)
  window.addEventListener('appinstalled', markPwaInstalled)
  isPwaInstalled.value = isRunningInstalledApp()
  void recordSiteActivity('site_visit')
  void loadSiteTheme()
  void loadMarket()
  if (document.visibilityState === 'visible') {
    void loadLandingEvents()
    void loadLandingPartnerships()
    void Promise.all([loadTrending(), loadNewPairs()]).then((refreshedFeeds) => {
      if (isPumpUpSnapshotDue.value && refreshedFeeds.some(Boolean)) updatePumpUpSnapshot()
    })
  }
  void refreshSavedTrendingMarkets()
  refreshTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return
    void loadLandingEvents()
    if (trendingMode.value === 'new') void loadNewPairs()
    else void loadTrending()
  }, marketDataRefreshIntervalMs)
  newPairsRefreshTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && trendingMode.value !== 'new') void loadNewPairs()
  }, marketDataRefreshIntervalMs)
  pumpUpRefreshTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshPumpGainers()
  }, 60_000)
  siteThemeTimer = window.setInterval(() => { void loadSiteTheme() }, 15_000)

  landingSlideTimer = window.setInterval(() => {
    currentSlide.value = landingSlides.value.length
      ? (currentSlide.value + 1) % landingSlides.value.length
      : 0
  }, 4000)
  ownerDashboardTimer = window.setInterval(() => {
    if (isAdminPortal.value && adminSection.value === 'donors' && isOwnerWallet.value) void loadDonorDashboard()
  }, 30_000)
  watchlistPriceTimer = window.setInterval(() => {
    if (savedTrendingCoins.value.length) void refreshSavedTrendingMarkets()
  }, 30_000)
  favoritePriceTimer = window.setInterval(() => {
    if (favorites.value.length) void loadMarket()
  }, 30_000)
  notificationClockTimer = window.setInterval(() => { notificationNow.value = Date.now() }, 60_000)
  void syncHolderRewardNotificationStatus()
  holderRewardNotificationRefreshTimer = window.setInterval(() => {
    void syncHolderRewardNotificationStatus()
  }, 60_000)
})

onUnmounted(() => {
  if (appStateListener) void appStateListener.remove()
  window.removeEventListener('popstate', handleHistoryNavigation)
  document.removeEventListener('visibilitychange', handleMarketVisibilityChange)
  window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
  window.removeEventListener('appinstalled', markPwaInstalled)
  window.clearInterval(refreshTimer)
  window.clearInterval(newPairsRefreshTimer)
  window.clearInterval(pumpUpRefreshTimer)
  window.clearInterval(siteThemeTimer)
  window.clearInterval(landingSlideTimer)
  window.clearInterval(ownerDashboardTimer)
  window.clearInterval(watchlistPriceTimer)
  window.clearInterval(favoritePriceTimer)
  window.clearInterval(notificationClockTimer)
  window.clearInterval(holderRewardNotificationRefreshTimer)
  window.clearInterval(appUpdateCheckTimer)
  if (halloweenMessageTimer !== undefined) window.clearTimeout(halloweenMessageTimer)
})
</script>

<template>
  <div v-if="isAdminPortal" class="admin-portal-shell">
    <header class="admin-portal-topbar">
      <button type="button" class="admin-portal-brand" @click="navigateToPublicSite"><img class="scanner-brand-mark" src="/shiba-rug-checker-logo.png" alt="" /><span>SHIBA RUG <span>CHECKER</span></span></button>
      <div class="admin-portal-label"><span></span> PRIVATE ADMIN PORTAL <b>/</b> {{ adminRole ? adminRole.toUpperCase() : 'WALLET ACCESS REQUIRED' }}</div>
      <div class="admin-portal-actions">
        <WalletButton @wallet-session="handleWalletSession" @wallet-signed-out="handleWalletSignedOut" @wallet-banned="handleWalletBanned" />
      </div>
    </header>
    <main class="admin-portal-main">
      <section v-if="adminRole && walletSession" class="admin-portal-workspace">
        <nav class="admin-portal-tabs" aria-label="Admin sections">
          <button type="button" :class="{ active: adminSection === 'content' }" @click="adminSection = 'content'">Site content</button>
          <button v-if="adminRole === 'owner'" type="button" :class="{ active: adminSection === 'donors' }" @click="adminSection = 'donors'; void loadDonorDashboard()">Donor activity</button>
          <button type="button" :class="{ active: adminSection === 'chat' }" @click="adminSection = 'chat'">Admin chat</button>
        </nav>
        <AdminContentDashboard v-if="adminSection === 'content'" :token="walletSession.token" :role="adminRole" @theme-updated="applySiteTheme" @partnerships-updated="loadLandingPartnerships" />
        <AdminChatDashboard v-else-if="adminSection === 'chat'" :token="walletSession.token" :wallet-address="walletSession.address" :role="adminRole" />
        <OwnerDonorDashboard v-else-if="adminRole === 'owner'" :dashboard="donorDashboard" :loading="donorDashboardLoading" :error="donorDashboardError" @refresh="loadDonorDashboard" />
      </section>
      <section v-else class="admin-portal-gate">
        <div class="admin-portal-gate-mark">M<span>/</span></div>
        <div class="admin-portal-label"><span></span> SHIBA RUG CHECKER ACCESS CONTROL</div>
        <h1>{{ walletSession ? 'Access not granted' : 'Private workspace' }}<em>.</em></h1>
        <p>{{ walletSession ? adminAccessError || 'This wallet is not on the owner or staff allowlist.' : 'Connect and sign in with an approved Solana wallet to continue to the admin dashboard.' }}</p>
        <button type="button" class="admin-portal-back" @click="navigateToPublicSite">RETURN TO PUBLIC SITE <span>↗</span></button>
      </section>
    </main>
  </div>

  <div v-else class="scanner-shell" :class="{ 'native-app': isNativeApp }" :data-seasonal-theme="activeSeasonalTheme">
    <div v-if="activeSeasonalTheme !== 'none'" class="seasonal-effects">
      <template v-if="activeSeasonalTheme === 'new-year'">
        <span
          v-for="firework in smallNewYearFireworks"
          :key="`small-${firework.id}`"
          class="seasonal-firework seasonal-firework-small"
          aria-hidden="true"
          :style="{ left: firework.left, top: firework.top }"
        ><i v-for="spark in 12" :key="spark" :style="{ '--spark-angle': `${(spark - 1) * 30}deg`, animationDelay: firework.delay, animationDuration: firework.duration }"></i></span>
        <span
          v-for="firework in newYearFireworks"
          :key="firework.id"
          class="seasonal-firework"
          aria-hidden="true"
          :style="{ left: firework.left, top: firework.top }"
        ><i v-for="spark in 24" :key="spark" :style="{ '--spark-angle': `${(spark - 1) * 15}deg`, animationDelay: firework.delay, animationDuration: firework.duration }"></i></span>
      </template>
      <template v-else-if="activeSeasonalTheme === 'halloween'">
        <button
          v-for="pumpkin in halloweenPumpkins"
          :key="`pumpkin-${pumpkin.id}`"
          type="button"
          class="seasonal-pumpkin"
          aria-label="Click pumpkin for a Halloween greeting"
          :style="{ left: pumpkin.left, top: pumpkin.top, animationDelay: pumpkin.delay, animationDuration: pumpkin.duration }"
          @click="showHalloweenMessage"
        >
          <svg class="pumpkin-art" viewBox="0 0 48 48" aria-hidden="true">
            <path d="M21 12c-1-4 1-7 5-9 1 4 0 7-2 9" fill="#668b35" />
            <path d="M23 12c-5-4-10-2-13 1-5-1-8 4-8 12 0 10 6 17 13 17 3 3 9 3 12 0 8 1 14-6 14-17 0-8-4-13-9-12-4-3-7-3-9-1Z" fill="#ff8b3d" stroke="#ffbd69" stroke-width="1.5" />
            <path d="M10 16c-2 7-2 15 1 20m9-23c-2 8-2 16 0 22m9-22c2 8 2 16 0 22m9-19c2 7 1 14-2 19" fill="none" stroke="#d65b2a" stroke-linecap="round" stroke-width="2" opacity=".72" />
            <path d="m12 22 7 2-5 6Zm24 0-7 2 5 6Z" fill="#34243c" />
            <path d="M15 33c5 2 13 2 18 0l-3 5H18Z" fill="#34243c" />
            <path d="m19 34 2 4m4-4v4m4-4-2 4" stroke="#ffcf6b" stroke-linecap="round" stroke-width="1.4" />
          </svg>
        </button>
        <span
          v-for="bat in halloweenBats"
          :key="`bat-${bat.id}`"
          class="seasonal-bat"
          aria-hidden="true"
          :style="{ top: bat.top, animationDelay: bat.delay, animationDuration: bat.duration }"
        >🦇</span>
      </template>
      <span
        v-else
        v-for="particle in seasonalParticles"
        :key="particle.id"
        aria-hidden="true"
        :style="{ left: particle.left, animationDelay: particle.delay, animationDuration: particle.duration, fontSize: particle.size, opacity: particle.opacity }"
      >❄</span>
    </div>
    <div v-if="halloweenMessageVisible" class="halloween-toast" role="status">🎃 Happy Halloween!! 👻</div>
    <aside class="scanner-sidebar">
      <a class="scanner-brand" href="#top" aria-label="SHIBA RUG CHECKER home" @click.prevent="navigateToLanding">
        <img class="scanner-brand-mark" src="/shiba-rug-checker-logo.png" alt="" />
        <span>SHIBA RUG <span>CHECKER</span></span>
      </a>
      <div class="scanner-edition">ON-CHAIN RESEARCH <span>V1.0</span></div>
      <div class="scanner-nav-label">WORKSPACE</div>
      <nav class="scanner-nav" aria-label="Main navigation">
        <button type="button" :class="{ selected: activePage === 'landing' }" :aria-current="activePage === 'landing' ? 'page' : undefined" @click="navigateToLanding">home<i class="nav-home-icon"><House aria-hidden="true" /></i></button>
        <button type="button" :class="{ selected: activePage === 'scanner' }" :aria-current="activePage === 'scanner' ? 'page' : undefined" @click="goToScanner">analyze token<i>⌕</i></button>
        <button type="button" :class="{ selected: activePage === 'markets' }" :aria-current="activePage === 'markets' ? 'page' : undefined" @click="activePage = 'markets'">market tape<i>↗</i></button>
        <button type="button" :class="{ selected: activePage === 'watchlist' }" :aria-current="activePage === 'watchlist' ? 'page' : undefined" @click="activePage = 'watchlist'">watchlist<i class="nav-watchlist-icon"><span aria-hidden="true">☆</span><small>{{ (favorites.length + savedTrendingCoins.length).toString().padStart(2, '0') }}</small></i></button>
        <button type="button" :class="{ selected: activePage === 'tasks' }" :aria-current="activePage === 'tasks' ? 'page' : undefined" @click="openTaskCenter">tasks<i>+</i></button>
        <button type="button" :class="{ selected: activePage === 'games' }" :aria-current="activePage === 'games' ? 'page' : undefined" @click="activePage = 'games'">holders rewards<i>✦</i></button>
        <button type="button" :class="{ selected: activePage === 'leaderboard' }" :aria-current="activePage === 'leaderboard' ? 'page' : undefined" @click="openLeaderboard">leaderboard<i class="nav-leaderboard-icon"><Trophy aria-hidden="true" /></i></button>
        <button type="button" :class="{ selected: activePage === 'promote' }" :aria-current="activePage === 'promote' ? 'page' : undefined" @click="openPromotions">promote<i>↗</i></button>
      </nav>
      <div class="scanner-nav-label chain-label">SUPPORTED CHAINS</div>
      <div class="chain-list">
        <div v-for="chain in supportedChains" :key="chain.chainId" class="chain-row">
          <span class="chain-logo" v-html="chain.logoSvg" aria-hidden="true"></span>
          <span class="chain-name">{{ chain.name }}</span>
          <small>{{ chain.count }}</small>
        </div>
      </div>
      <div class="scanner-sidebar-bottom"><span>HOW IT WORKS</span><p>Market data and available checks come from supported providers. Coverage and update times can vary.</p><small>SHIBA RUG CHECKER <b>·</b> 2026</small></div>
    </aside>

    <main id="top" class="scanner-main home-page">
      <header class="scanner-topbar" :class="{ 'landing-header': activePage === 'landing' }">
        <div class="scanner-breadcrumb">RESEARCH WORKSPACE <span>/</span> <strong>{{ pageHeading.toUpperCase() }}</strong></div>
        <div class="scanner-top-actions">
          <div class="feed-state">
            <span :class="marketFeedStatus === 'LIVE' ? 'feed-live' : 'feed-sample'"></span>
            {{ marketFeedStatus === 'LIVE' ? (trendingMode === 'new' ? 'NEW PAIRS LIVE' : 'FRESH FEED LIVE') : marketFeedLoading ? 'FINDING PAIRS' : marketFeedStatus === 'STALE' ? 'FEED STALE' : 'FRESH FEED OFFLINE' }}
          </div>
          <div class="watchlist-notifications">
            <button
              class="notification-trigger"
              type="button"
              :aria-expanded="notificationsOpen"
              aria-haspopup="dialog"
              aria-controls="app-notification-panel"
              :aria-label="unreadNotificationCount ? `Notifications, ${unreadNotificationCount} unread` : 'Notifications'"
              @keydown.esc.stop.prevent="notificationsOpen = false"
              @click="primeNotificationAudio(); notificationsOpen = !notificationsOpen"
            ><Bell :size="17" :stroke-width="1.8" /><i v-if="unreadNotificationCount">{{ unreadNotificationCount }}</i></button>
            <section
              v-if="notificationsOpen"
              id="app-notification-panel"
              class="notification-popover"
              role="dialog"
              aria-labelledby="app-notification-title"
              @keydown.esc.stop.prevent="notificationsOpen = false"
            >
              <header class="notification-header">
                <div class="notification-heading">
                  <strong id="app-notification-title">Notifications <span>{{ unreadNotificationCount }} unread</span></strong>
                  <small>Claims &amp; donations · price moves ≥5% (15-minute cooldown) · liquidity drops ≥10% (30-minute cooldown)</small>
                </div>
                <div class="notification-tools">
                  <label><input type="checkbox" :checked="notificationSoundEnabled" @change="setNotificationSound(($event.target as HTMLInputElement).checked)" /> SOUND</label>
                  <button type="button" :disabled="unreadNotificationCount === 0" @click="markAllNotificationsRead">MARK READ</button>
                  <button type="button" :disabled="watchlistAlerts.length + donationNotifications.length + visibleHolderRewardNotifications.length === 0" @click="clearNotifications">CLEAR ALL</button>
                  <button type="button" aria-label="Close notifications" @click="notificationsOpen = false">×</button>
                </div>
              </header>
              <article
                v-for="notification in visibleHolderRewardNotifications"
                :key="notification.id"
                class="notification-item"
                :class="{ 'notification-item-unread': !notification.read }"
              >
                <button type="button" class="notification-open" @click="openHolderRewardNotification(notification)">
                  <span
                    class="notification-direction"
                    :class="`reward-${notification.status}`"
                    aria-hidden="true"
                  >{{ notification.status === 'successful' ? '✓' : notification.status === 'rejected' ? '!' : '↻' }}</span>
                  <span>
                    <strong>Holder reward claim · {{ holderRewardStatusLabel(notification.status) }}</strong>
                    <small>≈ {{ formatHolderRewardAmount(notification.estimatedRewardTokens) }} $SRC · {{ new Date(notification.updatedAt).toLocaleString() }}</small>
                    <small class="notification-description">{{ holderRewardNotificationDescription(notification.status) }}</small>
                  </span>
                  <b v-if="!notification.read" aria-label="Unread">•</b>
                </button>
                <button type="button" class="notification-remove" :aria-label="`Remove holder reward notification`" title="Remove notification" @click="removeHolderRewardNotification(notification.id)">×</button>
              </article>
              <article v-for="notification in donationNotifications" :key="notification.id" class="notification-item">
                <a v-if="notification.status === 'submitted'" class="notification-open" :href="notification.explorerUrl" target="_blank" rel="noreferrer" @click="markDonationNotificationRead(notification)">
                  <span class="notification-direction alert-up">✓</span>
                  <span><strong>{{ notification.amount }} {{ notification.symbol }} donation submitted</strong><small>{{ notification.chain }} · {{ new Date(notification.createdAt).toLocaleString() }} · {{ notification.signature?.slice(0, 9) }}…</small></span>
                  <b v-if="!notification.read" aria-label="Unread">•</b>
                </a>
                <button v-else type="button" class="notification-open" @click="markDonationNotificationRead(notification)">
                  <span class="notification-direction alert-down">!</span>
                  <span><strong>{{ notification.chain }} donation failed</strong><small>{{ notification.message }} · {{ new Date(notification.createdAt).toLocaleString() }}</small></span>
                  <b v-if="!notification.read" aria-label="Unread">•</b>
                </button>
                <button class="notification-remove" :aria-label="`Remove ${notification.chain} donation notification`" title="Remove notification" @click="removeDonationNotification(notification.id)">×</button>
              </article>
              <article v-for="alert in watchlistAlerts" :key="alert.id" class="notification-item">
                <button type="button" class="notification-open" @click="openWatchlistAlert(alert)">
                  <span class="notification-direction" :class="alert.kind === 'price' && (alert.changePercent ?? 0) >= 0 ? 'alert-up' : 'alert-down'">{{ alert.kind === 'risk' ? '!' : alert.kind === 'liquidity' || (alert.changePercent ?? 0) < 0 ? '↓' : '↑' }}</span>
                  <span><strong>{{ watchlistAlertTitle(alert) }}</strong><small>Tracked for {{ trackingDuration(alert.watchStartedAt || alert.createdAt) }} · In-app watchlist update</small></span>
                  <b v-if="!alert.read" aria-label="Unread">•</b>
                </button>
                <button type="button" class="notification-remove" :aria-label="`Remove ${alert.name} notification`" title="Remove notification" @click="removeWatchlistAlert(alert.id)">×</button>
              </article>
              <p v-if="watchlistAlerts.length === 0 && donationNotifications.length === 0 && visibleHolderRewardNotifications.length === 0" class="notification-empty">Claim updates, donation receipts and watchlist alerts will appear here.</p>
            </section>
          </div>
          <DonateButton @transaction="recordDonationNotification" @transaction-failed="recordDonationFailure" />
          <WalletButton @wallet-session="handleWalletSession" @wallet-signed-out="handleWalletSignedOut" @wallet-banned="handleWalletBanned" @account-deleted="handleAccountDeleted" />
        </div>
      </header>

      <aside v-if="isAndroidNativeApp && androidAppUpdate" class="native-app-update-banner" role="status">
        <div>
          <span>APP UPDATE AVAILABLE <b>·</b> VERSION {{ androidAppUpdate.versionName }}</span>
          <strong>A newer SHIBA RUG CHECKER app is ready.</strong>
          <p>Download the latest Android app to get the newest improvements.</p>
          <p v-if="androidAppUpdateError" class="native-app-update-action-error" role="alert">{{ androidAppUpdateError }}</p>
        </div>
        <button type="button" :disabled="openingAndroidUpdate" @click="openAndroidAppUpdate">
          {{ openingAndroidUpdate ? 'OPENING…' : 'UPDATE APP' }} <span aria-hidden="true">↓</span>
        </button>
      </aside>
      <div v-else-if="isAndroidNativeApp && androidAppUpdateError" class="native-app-update-error" role="status">
        <span>{{ androidAppUpdateError }}</span>
        <button type="button" @click="checkAndroidAppUpdate">CHECK AGAIN</button>
      </div>

      <section v-if="activePage === 'landing'" class="landing-page home-landing">
        <section class="landing-announcements" aria-labelledby="landing-announcements-title">
          <header class="landing-announcements-header">
            <div>
              <div class="scan-eyebrow"><span></span> SHIBA RUG CHECKER UPDATES</div>
              <h2 id="landing-announcements-title">Announcements<span>.</span></h2>
            </div>
          </header>
          <div
            v-if="currentAnnouncement"
            class="announcement-carousel"
            aria-roledescription="carousel"
            aria-label="SHIBA RUG CHECKER announcements"
            @touchstart.passive="startAnnouncementSwipe"
            @touchend.passive="finishAnnouncementSwipe"
            @touchcancel="announcementTouchStartX = null"
          >
            <article :key="currentAnnouncement.id" class="landing-announcement-slide" aria-live="polite">
              <img v-if="currentAnnouncement.imageUrl" class="announcement-slide-image" :src="currentAnnouncement.imageUrl" :alt="`${currentAnnouncement.title} announcement`" />
              <div v-else class="announcement-slide-art" aria-hidden="true"><span>MS</span><i></i><b></b></div>
              <div class="announcement-slide-content">
                <div class="landing-announcement-meta">
                  <span>{{ currentAnnouncement.badge }}</span>
                  <time>{{ currentAnnouncement.eventDate }}</time>
                </div>
                <h3>{{ currentAnnouncement.title }}</h3>
                <p>{{ currentAnnouncement.description }}</p>
                <div class="announcement-slide-footer">
                  <span>SHIBA RUG CHECKER COMMUNITY UPDATE</span>
                  <a
                    v-if="currentAnnouncement.linkUrl"
                    :href="currentAnnouncement.linkUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="announcement-slide-cta"
                  >
                    {{ currentAnnouncement.cta }} <span aria-hidden="true">↗</span>
                  </a>
                  <button
                    v-else
                    type="button"
                    class="announcement-slide-cta"
                    @click="openAnnouncement"
                  >
                    {{ currentAnnouncement.cta }} <span aria-hidden="true">↗</span>
                  </button>
                </div>
              </div>
              <span class="landing-announcement-number">{{ String((currentSlide % landingSlides.length) + 1).padStart(2, '0') }}</span>
            </article>
            <div v-if="landingSlides.length > 1" class="announcement-pagination" aria-label="Choose announcement">
              <button
                v-for="(_, index) in landingSlides"
                :key="index"
                type="button"
                :class="{ active: index === currentSlide % landingSlides.length }"
                :aria-label="`Show announcement ${index + 1}`"
                :aria-current="index === currentSlide % landingSlides.length ? 'true' : undefined"
                @click="showAnnouncement(index)"
              ></button>
            </div>
          </div>
          <p v-else class="announcement-empty">New announcements will appear here soon.</p>
          <p class="announcement-caption">Events, product news, and community updates from SHIBA RUG CHECKER.</p>
        </section>

        <section class="landing-intro" aria-labelledby="landing-intro-title">
          <div class="scan-eyebrow"><span></span> MEMECOIN RESEARCH & MARKET SIGNALS</div>
          <h1 id="landing-intro-title">Memecoin research,<br /><em>made easier.</em></h1>
          <p>Explore memecoin markets, compare available trading and liquidity data, review token checks, and save pairs to follow. SHIBA RUG CHECKER organizes research information in one place so you can make your own decisions.</p>
          <aside class="landing-use-notice" aria-label="What SHIBA RUG CHECKER does and does not do">
            <strong>A research tool, not an exchange</strong>
            <p>You do not deposit or trade crypto through SHIBA RUG CHECKER. Connecting a wallet lets you view its SOL balance and detected token holdings; your assets stay in your wallet. Any optional transaction must be reviewed and approved by you in your wallet.</p>
          </aside>
          <button type="button" class="landing-intro-action" @click="activePage = 'markets'">EXPLORE LIVE MARKETS <span aria-hidden="true">↗</span></button>
        </section>

        <section class="landing-platform" aria-labelledby="landing-platform-title">
          <div class="landing-section-heading">
            <div>
              <div class="scan-eyebrow"><span></span> THE SHIBA RUG CHECKER PLATFORM</div>
              <h2 id="landing-platform-title">Explore, review, and track in one place.</h2>
            </div>
            <p>Start with a market pair, open its details, and save it if you want to follow it. Data comes from supported providers and may be incomplete or delayed.</p>
          </div>
          <div class="landing-feature-grid">
            <article>
              <span>01</span>
              <strong>Discover market pairs</strong>
              <p>Browse new and active pairs on supported networks. Compare pool age, price movement, liquidity, volume, and trading activity.</p>
              <button type="button" @click="activePage = 'markets'">OPEN MARKET TAPE <b>↗</b></button>
            </article>
            <article>
              <span>02</span>
              <strong>Review token checks</strong>
              <p>Enter a supported token address to see available contract, holder, tax, and liquidity checks, along with any data that could not be retrieved.</p>
              <button type="button" @click="activePage = 'scanner'">ANALYZE A TOKEN <b>↗</b></button>
            </article>
            <article>
              <span>03</span>
              <strong>Keep a watchlist</strong>
              <p>Save pairs you want to revisit and review their available market information from your watchlist.</p>
              <button type="button" @click="activePage = 'watchlist'">VIEW WATCHLIST <b>↗</b></button>
            </article>
            <article>
              <span>04</span>
              <strong>Use supported networks</strong>
              <p>Switch between the networks available in the app. Data coverage and the checks offered can differ by network and token.</p>
              <button type="button" @click="activePage = 'markets'">EXPLORE CHAINS <b>↗</b></button>
            </article>
          </div>
        </section>

        <section class="landing-platform" aria-labelledby="landing-how-title">
          <div class="landing-section-heading">
            <div>
              <div class="scan-eyebrow"><span></span> HOW THE SYSTEM WORKS</div>
              <h2 id="landing-how-title">How to use SHIBA RUG CHECKER.</h2>
            </div>
            <p>Use the app to gather context before making your own decision. Market data and checks are informational; they do not predict prices or guarantee an outcome.</p>
          </div>
          <div class="landing-feature-grid landing-how-grid">
            <article>
              <span>01</span>
              <strong>1. Find a pair</strong>
              <p>Use Market Tape to browse new and active DEX pairs. Filters, including Potential Picks, help narrow the list but are not buy or sell recommendations.</p>
              <button type="button" @click="activePage = 'markets'">EXPLORE MARKET TAPE <b>↗</b></button>
            </article>
            <article>
              <span>02</span>
              <strong>2. Open its details</strong>
              <p>Review the chart and available market information, then use Analyze Token to check supported contract and holder signals for a token address.</p>
              <button type="button" @click="goToScanner">OPEN THE SCANNER <b>↗</b></button>
            </article>
            <article>
              <span>03</span>
              <strong>3. Read the results</strong>
              <p>Each review reflects the checks that returned data at that time. “Review Clear” means no warning was found by the checks that ran; it does not certify a token as safe. Unavailable checks are not the same as passing checks.</p>
              <button type="button" @click="goToScanner">OPEN THE SCANNER <b>↗</b></button>
            </article>
            <article>
              <span>04</span>
              <strong>4. Save and follow</strong>
              <p>Add pairs to your watchlist to revisit them and keep track of changing market information. Provider updates can be delayed or unavailable.</p>
              <button type="button" @click="activePage = 'watchlist'">VIEW WATCHLIST <b>↗</b></button>
            </article>
          </div>
        </section>

        <section class="landing-platform" aria-labelledby="landing-access-title">
          <div class="landing-section-heading">
            <div>
              <div class="scan-eyebrow"><span></span> FOR PEOPLE AND PROJECTS IN THE MARKET</div>
              <h2 id="landing-access-title">More tools when you need them.</h2>
            </div>
            <p>Market research is the core of the app. Accounts, community features, mobile access, and paid listings are optional.</p>
          </div>
          <div class="landing-feature-grid landing-how-grid">
            <article>
              <span>01</span>
              <strong>SHIBA Points and tasks</strong>
              <p>Sign in to see available community tasks and points in your account. Points are in-app units, not cash or SOL; eligibility and current reward terms are shown in the app.</p>
              <button type="button" @click="openTaskCenter">VIEW TASKS &amp; REWARDS <b>↗</b></button>
            </article>
            <article>
              <span>02</span>
              <strong>Connect your wallet</strong>
              <p>Optionally connect a wallet to view its SOL balance and detected token holdings. The app does not custody your assets or trade on your behalf.</p>
              <button type="button" @click="openAccountLogin">CONNECT WALLET <b>↗</b></button>
            </article>
            <article>
              <span>03</span>
              <strong>Paid token listings</strong>
              <p>Project teams can submit a Solana token for a paid Market Tape listing. Choose 21, 42, 63, 84, or 365 days; pricing starts at $10 per 21 days. Listings are reviewed before publication, and the promoted label identifies paid placement.</p>
              <button type="button" @click="activePage = 'promote'">PROMOTE A TOKEN <b>↗</b></button>
            </article>
            <article>
              <span>04</span>
              <strong>Use the Mobile App</strong>
              <p>Open the responsive site or install the Android app to follow markets and your watchlist on mobile. Sign in to check whether the one-time app reward is available for your account.</p>
              <button type="button" @click="installMemeScopeApp">INSTALL OR OPEN APP <b>↗</b></button>
            </article>
          </div>
        </section>

        <section class="landing-roadmap" aria-labelledby="landing-roadmap-title">
          <div class="landing-section-heading roadmap-heading">
            <div>
              <div class="scan-eyebrow"><span></span> SHIBA RUG CHECKER ROADMAP</div>
              <h2 id="landing-roadmap-title">What’s available and what’s next.</h2>
            </div>
            <p>See what is live today and which improvements are planned for clearer alerts, more transparent market data, and community research.</p>
          </div>
          <div class="roadmap-track">
            <article class="roadmap-stage roadmap-complete">
              <span>01 · LIVE NOW</span>
              <strong>Research foundation</strong>
              <p>Cross-chain market discovery, quality filters, token checks, liquidity tracking, and watchlists.</p>
            </article>
            <article class="roadmap-stage roadmap-complete">
              <span>02 · LIVE NOW</span>
              <strong>Mobile-ready desk</strong>
              <p>Responsive market and watchlist views, with installable app access for monitoring on mobile.</p>
            </article>
            <article class="roadmap-stage roadmap-complete">
              <span>03 · LIVE NOW</span>
              <strong>More alerts and market context</strong>
              <p>Watchlist alerts for price moves of at least 5%, liquidity drops of at least 10%, and worsening reviews when fresh data is available. Market filters save on this device; token details include historical charts and grouped review levels.</p>
            </article>
            <article class="roadmap-stage">
              <span>04 · UPCOMING</span>
              <strong>Clearer data freshness</strong>
              <p>Show provider update times, history gaps, and coverage notes so users can better judge when market data may be delayed or incomplete.</p>
            </article>
            <article class="roadmap-stage">
              <span>05 · UPCOMING</span>
              <strong>Custom watchlist controls</strong>
              <p>Let users choose which price, liquidity, and review changes matter to them, with adjustable thresholds and clearer notification controls.</p>
            </article>
            <article class="roadmap-stage">
              <span>06 · UPCOMING</span>
              <strong>Community research tools</strong>
              <p>Explore shared watchlists and research notes with source links and context to help people compare findings.</p>
            </article>
          </div>
          <div class="cobra-token-launch" aria-label="SHIBA RUG CHECKER community token information">
            <div>
              <span>SHIBA RUG CHECKER COMMUNITY TOKEN</span>
              <strong>$SRC</strong>
            </div>
            <p>Launch timing and the official contract address will be shared through verified SHIBA RUG CHECKER channels. Check the official address before interacting with any token claiming to be $SRC.</p>
            <b>OFFICIAL DETAILS TO COME</b>
          </div>
          <div class="cobra-referral-rewards">
            <div>
              <span>COMMUNITY REWARDS</span>
              <strong>Invite friends. Earn SHIBA Points.</strong>
            </div>
            <p>Earn <b>1,000 points for a successful friend invitation</b>. Points are in-app rewards, not cash or SOL. Check Tasks for current eligibility and reward terms; official $SRC details will be announced through verified channels.</p>
          </div>
          <small>Roadmap timing may change based on provider availability, data quality, testing, and product priorities.</small>
        </section>

        <section class="mobile-install-card" aria-labelledby="mobile-install-title">
          <div class="mobile-install-copy">
            <div class="scan-eyebrow"><span></span> SHIBA RUG CHECKER ON MOBILE</div>
            <h2 id="mobile-install-title">Take your research with you.</h2>
            <p>Follow markets and your watchlist from mobile. Sign in inside the app to check and claim the one-time {{ appRewardPoints.toLocaleString() }}-point reward if it is available for your account. Points are in-app rewards, not cash or SOL.</p>
            <button
              v-if="isPwaInstalled && walletSession?.token && appRewardClaimed"
              type="button"
              class="mobile-install-button"
              disabled
              aria-label="App download reward claimed"
            >
              REWARD CLAIMED · {{ appRewardPoints.toLocaleString() }} POINTS
              <span aria-hidden="true">✓</span>
            </button>
            <button
              v-else-if="isPwaInstalled && !walletSession?.token"
              type="button"
              class="mobile-install-button"
              @click="openAccountLogin"
            >
              SIGN IN TO UNLOCK REWARD
              <span aria-hidden="true">→</span>
            </button>
            <button
              v-else-if="isPwaInstalled && appRewardStatusLoading"
              type="button"
              class="mobile-install-button"
              disabled
            >
              CHECKING REWARD…
              <span aria-hidden="true">…</span>
            </button>
            <button
              v-else-if="isPwaInstalled && walletSession?.token && appRewardReadyToClaim"
              type="button"
              class="mobile-install-button"
              :disabled="appRewardClaiming || appRewardStatusLoading"
              @click="openAppDownloadRewardClaim"
            >
              {{ appRewardStatusLoading ? 'CHECKING REWARD…' : `CLAIM ${appRewardClaimAmount.toLocaleString()} POINTS` }}
              <span aria-hidden="true">✓</span>
            </button>
            <button
              v-else-if="isPwaInstalled && walletSession?.token && !appRewardClaimed"
              type="button"
              class="mobile-install-button"
              :disabled="appRewardStatusLoading"
              @click="retryAppDownloadRewardStatus"
            >
              RETRY REWARD CHECK
              <span aria-hidden="true">↻</span>
            </button>
            <a
              v-else-if="!isPwaInstalled && isAndroidDevice"
              class="mobile-install-button"
              href="/downloads/SHIBA-RUG-CHECKER-v1.25.apk"
              download="SHIBA-RUG-CHECKER-v1.25.apk"
              rel="noopener"
              aria-label="Download SHIBA RUG CHECKER APK"
            >
              DOWNLOAD THE APPS
              <span aria-hidden="true">↓</span>
            </a>
            <button
              v-else-if="!isPwaInstalled"
              type="button"
              class="mobile-install-button"
              :disabled="appRewardClaiming"
              @click="installMemeScopeApp"
            >
              DOWNLOAD THE APPS
              <span aria-hidden="true">↓</span>
            </button>
            <p v-if="installMessage" class="mobile-install-message" role="status">{{ installMessage }}</p>
          </div>
          <div class="mobile-install-art">
            <img
              class="mobile-install-phone-animation"
              src="/phone-animation.png"
              alt="SHIBA RUG CHECKER phone preview"
            />
          </div>
        </section>

        <section
          v-if="landingPartnerships.length || landingPartnershipError"
          class="landing-partnerships"
          aria-labelledby="landing-partnerships-title"
        >
          <div class="landing-partnerships-heading">
            <div id="landing-partnerships-title" class="scan-eyebrow"><span></span> PARTNERSHIPS &amp; INVESTORS</div>
          </div>
          <div v-if="landingPartnerships.length" class="partnership-marquee" aria-label="Homepage partner logos">
            <div class="partnership-marquee-track">
              <div
                v-for="group in 4"
                :key="group"
                class="partnership-marquee-group"
                :aria-hidden="group > 1"
                :inert="group > 1"
              >
                <div v-for="partnership in landingPartnerships" :key="`${group}:${partnership.id}`" class="partnership-logo-card">
                  <img :src="partnership.logoUrl" :alt="`${partnership.name} logo`" loading="lazy" decoding="async" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'" />
                </div>
              </div>
            </div>
          </div>
          <div v-else class="landing-partnership-error" role="alert">
            <span>{{ landingPartnershipError }}</span>
            <button type="button" @click="loadLandingPartnerships">RETRY</button>
          </div>
        </section>
      </section>

      <section v-else-if="activePage === 'scanner'" class="scan-page">
        <div class="scan-intro">
          <div><div class="scan-eyebrow"><span></span> TOKEN ANALYSIS <b>/</b> CONTRACT INTELLIGENCE</div><h1>Analyze a token.<br /><em>Know the risks.</em></h1></div>
          <p>Review available contract controls, holder concentration, liquidity, and market activity before making your own decision.</p>
        </div>

        <form class="address-form" @submit.prevent="runScan">
          <label for="contract-address">TOKEN CONTRACT / MINT ADDRESS</label>
          <div class="address-form-row">
            <div class="address-input-wrap"><span class="input-prefix">ADDR</span><input id="contract-address" v-model="scanAddress" type="text" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste a Solana mint or EVM contract address" /></div>
            <button type="submit" :disabled="scanLoading">{{ scanLoading ? 'SCANNING...' : 'ANALYZE ADDRESS' }}<span>{{ scanLoading ? '◌' : '↗' }}</span></button>
          </div>
          <div class="address-form-foot"><span>Solana and supported EVM addresses detected automatically</span><kbd>ENTER ↵</kbd></div>
        </form>

        <AdsBanner />

        <div v-if="scanError" class="scan-error" role="alert"><span>!</span>{{ scanError }}</div>
        <div v-if="scanLoading" class="scan-progress" role="status"><span class="scan-spinner"></span><div><strong>Collecting contract signals</strong><small>Reading provider risk checks and current pool activity</small></div></div>
        <ScanReport v-else-if="scanResult" :report="scanResult" />
        <section v-else class="signal-index" aria-label="Scan coverage">
          <div class="signal-index-heading"><div><span>SCAN COVERAGE</span><h2>Signals over promises.</h2></div><span>01—03</span></div>
          <div class="signal-index-grid">
            <article><span>01</span><div><strong>Owner controls</strong><p>Mint, freeze, honeypot and tax controls where provider data is available.</p></div><b>↗</b></article>
            <article><span>02</span><div><strong>Who holds supply</strong><p>Creator exposure and concentration among the largest reported holders.</p></div><b>↗</b></article>
            <article><span>03</span><div><strong>Can liquidity exit?</strong><p>Pool depth, pool age and observed buy/sell activity from live markets.</p></div><b>↗</b></article>
          </div>
        </section>
        <p class="scan-disclaimer">A scan is a point-in-time indicator, not an audit or a guarantee. Unknown checks are not clean checks.</p>
      </section>

      <section v-else-if="activePage === 'tasks'" class="market-page task-center-market-page">
        <TaskCenter :token="walletSession?.token" @open-login="openAccountLogin" />
      </section>
      <section v-else-if="activePage === 'games'" class="market-page games-market-page">
        <HolderRewardsPage
          :token="walletSession?.token"
          :connected-wallet-address="walletSession?.authType === 'wallet' ? walletSession.address : undefined"
          :username="walletSession?.username"
          @open-wallet-login="openWalletLogin"
          @holder-reward-claim="recordHolderRewardClaim"
        />
      </section>
      <section v-else-if="activePage === 'leaderboard'" class="market-page leaderboard-market-page">
        <RewardsLeaderboardPage :token="walletSession?.token" @open-login="openAccountLogin" />
      </section>
      <section v-else-if="activePage === 'promote'" class="market-page promotion-market-page">
        <PromoteToken :token="walletSession?.token" @open-login="openAccountLogin" />
      </section>
      <section v-else class="market-page">
        <div class="market-page-head">
          <div>
            <div class="scan-eyebrow"><span></span> {{ activePage === 'markets' ? 'CROSS-CHAIN DISCOVERY' : 'SAVED ASSETS' }} <b>/</b> {{ activePage === 'markets' ? 'POOL AGE ≤ 30 DAYS' : 'LOCAL WATCHLIST' }}</div><h1>{{ pageHeading }}<em>.</em></h1><p>{{ activePage === 'watchlist' ? 'Tokens you have starred for another look.' : 'Fresh community launches ranked by movement, activity, and pool depth.' }}</p>
          </div>
          <div class="market-head-actions"><small>{{ activePage === 'markets' ? (marketFeedUpdatedAt ? `UPDATED ${marketFeedUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'AWAITING PAIRS') : (liveData ? 'LIVE MARKET DATA' : 'SAMPLE SNAPSHOT') }}</small><button type="button" :disabled="activePage === 'markets' ? marketFeedLoading : loading" aria-label="Refresh market data" @click="activePage === 'markets' ? refreshCurrentMarketFeed() : loadMarket()">↻</button><button class="go-scan" type="button" @click="activePage = 'scanner'">SCAN CONTRACT <span>↗</span></button></div>
        </div>

        <template v-if="activePage === 'markets'">
          <div class="market-totals"><div><span>FRESH PAIRS</span><strong>{{ freshPairCount === null ? 'N/A' : freshPairCount }}</strong></div><div><span>COMBINED LIQUIDITY</span><strong>{{ formatMarketTotal(totalTrendingLiquidity) }}</strong><small>{{ marketMetricCoverage(visibleTrendingCoins, 'liquidityUsd') }}</small></div><div><span>24H VOLUME</span><strong>{{ formatMarketTotal(totalTrendingVolume) }}</strong><small>{{ marketMetricCoverage(visibleTrendingCoins, 'volume24h') }}</small></div><div><span>FAST GROWERS · {{ selectedMarketTimeframe.toUpperCase() }}</span><strong>{{ fastGrowerCount === null ? 'N/A' : fastGrowerCount }}</strong></div></div>
          <PumpUpGainers
            v-if="pumpUpPanelVisible"
            :coins="topPumpCoins"
            :updated-at="pumpUpSnapshot?.updatedAt ?? ''"
            @close="dismissPumpUpPanel"
            @select="selectPumpUpCoin"
          />
          <div class="market-timeframes" role="group" aria-label="Price movement timeframe">
            <span>PRICE MOVE</span>
            <button v-for="timeframe in (['m5', 'h1', 'h6', 'h24'] as const)" :key="timeframe" type="button" :class="{ active: selectedMarketTimeframe === timeframe }" :aria-pressed="selectedMarketTimeframe === timeframe" @click="selectedMarketTimeframe = timeframe">{{ timeframe === 'm5' ? '5M' : timeframe === 'h1' ? '1H' : timeframe === 'h6' ? '6H' : '24H' }}</button>
            <small>Movement shown only when the provider supplies that interval.</small>
          </div>
          <div class="discovery-controls">
            <div class="discovery-tabs" role="tablist" aria-label="Filter memecoin launches">
              <button type="button" role="tab" :aria-selected="trendingMode === 'all'" :class="{ active: trendingMode === 'all' }" @click="selectTrendingMode('all')">MEMECOINS LAUNCHES <span>{{ discoveryBaseCoins.length }}</span></button>
              <button type="button" role="tab" title="Fast movers use 5m ≥2%, 1h ≥5%, 6h ≥10%, or 24h ≥20%; Solana movers are ranked first." :aria-selected="trendingMode === 'fast'" :class="{ active: trendingMode === 'fast' }" @click="selectTrendingMode('fast')">FAST GROWERS <span>{{ fastGrowerTabCount }}</span></button>
              <button type="button" role="tab" :aria-selected="trendingMode === 'clear'" :class="{ active: trendingMode === 'clear' }" @click="selectTrendingMode('clear')">REVIEW CLEAR <span>{{ reviewClearCount }}</span></button>
              <button type="button" role="tab" :aria-selected="trendingMode === 'boosted'" :class="{ active: trendingMode === 'boosted' }" @click="selectTrendingMode('boosted')">BOOSTED COINS <span>{{ boostedCoinCount }}</span></button>
              <button type="button" role="tab" :aria-selected="trendingMode === 'new'" :class="{ active: trendingMode === 'new' }" @click="selectTrendingMode('new')">NEW PAIRS <span>{{ newPairsTabCount }}</span></button>
            </div>
            <label class="market-search discovery-search">
              <span aria-hidden="true">⌕</span>
              <input v-model="trendingSearchQuery" type="search" placeholder="Search memecoins" aria-label="Search memecoins by name, ticker, or contract address" />
            </label>
            <button class="advanced-filter-toggle" type="button" :aria-expanded="advancedFiltersOpen" @click="advancedFiltersOpen = !advancedFiltersOpen">FILTERS<span>{{ activeMarketFilterCount }}</span></button>
            <button class="advanced-filter-toggle quality-picks-toggle" :class="{ active: potentialPicksOnly }" type="button" :aria-pressed="potentialPicksOnly" title="Potential picks require a score of at least 55, chain-appropriate liquidity and volume, and a clear completed provider review. This is not a safety guarantee." @click="potentialPicksOnly = !potentialPicksOnly">POTENTIAL PICKS<span>{{ potentialPickCount }}</span></button>
          </div>
          <div class="chain-filters" role="group" aria-label="Filter launches by chain">
            <span>CHAIN</span>
            <button type="button" :class="{ active: selectedTrendingChain === 'all' }" :aria-pressed="selectedTrendingChain === 'all'" @click="selectedTrendingChain = 'all'">All chains <small>{{ marketFeedCoins.length }}</small></button>
            <button v-for="chain in supportedChains" :key="chain.chainId" type="button" :class="{ active: selectedTrendingChain === chain.chainId }" :aria-pressed="selectedTrendingChain === chain.chainId" @click="selectedTrendingChain = chain.chainId">
              <span class="filter-chain-logo" v-html="chain.logoSvg" aria-hidden="true"></span>
              <span>{{ chain.name }}</span>
              <small>{{ chain.count }}</small>
            </button>
          </div>
          <section v-if="advancedFiltersOpen" class="advanced-market-filters" aria-label="Advanced market filters">
            <label>MIN MARKET CAP <input v-model="marketFilterDraft.minMarketCap" type="number" min="0" step="any" placeholder="Any" /></label>
            <label>MAX MARKET CAP <input v-model="marketFilterDraft.maxMarketCap" type="number" min="0" step="any" placeholder="Any" /></label>
            <label>MIN LIQUIDITY <input v-model="marketFilterDraft.minLiquidity" type="number" min="0" step="any" placeholder="Any" /></label>
            <label>MIN 24H VOLUME <input v-model="marketFilterDraft.minVolume" type="number" min="0" step="any" placeholder="Any" /></label>
            <label>MIN {{ selectedMarketTimeframe.toUpperCase() }} MOVE (%) <input v-model="marketFilterDraft.minMove" type="number" step="any" placeholder="Any" /></label>
            <label>MAX POOL AGE (DAYS) <input v-model="marketFilterDraft.maxAgeDays" type="number" min="0" step="any" placeholder="Any" /></label>
            <label>MIN QUALITY SCORE <input v-model="marketFilterDraft.minQuality" type="number" min="0" max="100" step="1" placeholder="Any" /></label>
            <label>RISK REVIEW
              <select v-model="marketFilterDraft.risk">
                <option value="all">All review results</option><option value="clear">Review clear</option><option value="caution">Caution</option><option value="danger">High risk</option><option value="critical">Critical</option><option value="limited">Insufficient data</option>
              </select>
            </label>
            <div class="advanced-filter-actions"><button type="button" @click="applyMarketFilters">APPLY FILTERS</button><button type="button" @click="resetMarketFilters">RESET</button><span>{{ activeMarketFilterCount }} active</span></div>
          </section>
          <div class="active-filter-summary" v-if="activeMarketFilterCount || selectedTrendingChain !== 'all'">
            <span>{{ visibleTrendingCoins.length }} matching pairs</span>
            <button v-if="selectedTrendingChain !== 'all'" type="button" @click="selectedTrendingChain = 'all'">CHAIN: {{ supportedChains.find((chain) => chain.chainId === selectedTrendingChain)?.name || selectedTrendingChain }} ×</button>
            <button v-for="filter in activeMarketFilterLabels" :key="filter" type="button" @click="resetMarketFilters">{{ filter }} ×</button>
          </div>
          <div class="market-news-ticker" role="region" :aria-label="`Live ${selectedMarketTimeframe.toUpperCase()} price changes for newly listed cross-chain tokens. Positive percentages are gains; negative percentages are declines.`">
            <span class="market-news-live" :class="{ 'market-news-waiting': marketFeedStatus !== 'LIVE' }"><i></i>{{ marketFeedStatus }}</span>
            <div class="market-news-window" aria-hidden="true">
              <div class="market-news-track">
                <span v-if="tickerTrendingCoins.length" class="market-news-copy">
                  <span v-for="{ coin, movement } in tickerTrendingCoins" :key="`${coin.chainId}:${coin.address}`" class="market-news-mover">
                    <TokenLogo class="market-news-token-icon" :src="coin.image" :symbol="coin.symbol" :address="coin.address" :size="18" />
                    <strong>{{ coin.symbol }}</strong>
                    <span :class="movement > 0 ? 'move-up' : movement < 0 ? 'move-down' : 'move-flat'">{{ movement > 0 ? '+' : '' }}{{ movement.toFixed(1) }}%</span>
                    <small>{{ movement > 0 ? 'UP' : movement < 0 ? 'DOWN' : 'FLAT' }} {{ selectedMarketTimeframe.toUpperCase() }}</small>
                    <b>✳</b>
                  </span>
                </span>
                <span v-else class="market-news-copy">NO {{ selectedMarketTimeframe.toUpperCase() }} MOVEMENT VALUES AVAILABLE FROM THIS PROVIDER</span>
                <span v-if="tickerTrendingCoins.length" class="market-news-copy" aria-hidden="true">
                  <span v-for="{ coin, movement } in tickerTrendingCoins" :key="`${coin.chainId}:${coin.address}:repeat`" class="market-news-mover">
                    <TokenLogo class="market-news-token-icon" :src="coin.image" :symbol="coin.symbol" :address="coin.address" :size="18" />
                    <strong>{{ coin.symbol }}</strong>
                    <span :class="movement > 0 ? 'move-up' : movement < 0 ? 'move-down' : 'move-flat'">{{ movement > 0 ? '+' : '' }}{{ movement.toFixed(1) }}%</span>
                    <small>{{ movement > 0 ? 'UP' : movement < 0 ? 'DOWN' : 'FLAT' }} {{ selectedMarketTimeframe.toUpperCase() }}</small>
                    <b>✳</b>
                  </span>
                </span>
              </div>
            </div>
          </div>
          <div v-if="marketFeedError && marketFeedCoins.length" class="market-error" role="status"><strong>Showing last known pair data</strong><span>{{ marketFeedError }} Market values may be out of date.</span><button type="button" @click="refreshCurrentMarketFeed">RETRY ↻</button></div>
          <div v-if="marketFeedError && !marketFeedCoins.length" class="market-error" role="alert"><strong>{{ trendingMode === 'new' ? 'New-pair feed unavailable' : 'Live launch feed unavailable' }}</strong><span>{{ marketFeedError }}</span><button type="button" @click="refreshCurrentMarketFeed">RETRY ↻</button></div>
          <div v-else-if="marketFeedLoading && !marketFeedCoins.length" class="market-loading market-skeleton" role="status"><span></span><span></span><span></span><span></span><small>{{ trendingMode === 'new' ? 'Discovering recently created pairs…' : 'Loading live market pairs…' }}</small></div>
          <div v-else-if="trendingSearchQuery.trim() && visibleTrendingCoins.length === 0" class="market-empty"><strong>No memecoins match “{{ trendingSearchQuery.trim() }}”.</strong><span>Try another name, ticker, or contract address.</span></div>
          <div v-else-if="potentialPicksOnly && visibleTrendingCoins.length === 0" class="market-empty"><strong>No launches currently meet the potential-pick thresholds.</strong><span>Only completed clear provider reviews qualify. Unknown or flagged risk checks are not treated as safe; turn off POTENTIAL PICKS to inspect all detected pairs and their risk labels.</span></div>
          <div v-else-if="trendingMode === 'new' && visibleTrendingCoins.length === 0" class="market-empty"><strong>No recently created pairs were returned by the supported providers.</strong><span>Try another chain or check back after the next feed refresh. Unavailable market metrics remain marked N/A.</span></div>
          <div v-else-if="trendingMode === 'clear' && visibleTrendingCoins.length === 0" class="market-empty"><strong>No fully clear reviews in the current fresh pool list.</strong><span>That does not make other tokens safe; their review may have warnings or missing data.</span></div>
          <div v-else-if="trendingMode === 'boosted' && visibleTrendingCoins.length === 0" class="market-empty"><strong>No boosted coins found in the current fresh pool list.</strong><span>Boosted listings will appear here when they match the current launch and market data filters.</span></div>
          <div v-else-if="visibleTrendingCoins.length === 0" class="market-empty"><strong>No pairs match the selected filters.</strong><span>Adjust the chain, timeframe, search, or advanced filters.</span></div>
          <TrendingTable v-else :coins="displayedTrendingCoins" :timeframe="selectedMarketTimeframe" :show-seconds-age="trendingMode === 'new'" :watchlist-keys="savedTrendingKeys" :pump-up-keys="topPumpCoins.map((coin) => marketFeedCoinKey(coin))" :liquidity-changes="activeLiquidityChanges" @scan="scanTrendingCoin" @select="selectMarketCoin" @watchlist-toggle="toggleTrendingWatchlist" />
          <div class="market-foot"><span>{{ potentialPicksOnly ? 'Potential picks require score ≥55, clear completed contract checks, and chain-appropriate liquidity and volume ($500 / $25 for Solana; $5K / $1K for other supported chains). Clear reviews are not safety guarantees.' : trendingMode === 'new' ? 'Latest pools from supported providers; up to 200 unique tokens, limited to pools created within the last 30 days. Pool age uses the provider creation timestamp.' : 'Showing up to 100 ranked pools from supported chains, created within the last 30 days.' }}</span><span>Quality tiers combine available liquidity, volume, activity, momentum, and review data; they are not safety guarantees.</span><span>Your chain, filters, timeframe, and search are saved in this browser.</span></div>
        </template>

        <template v-else>
          <div class="market-totals"><div><span>PINNED FRESH TOKENS</span><strong>{{ savedTrendingCoins.length }}</strong></div><div><span>LAST KNOWN LIQUIDITY</span><strong>{{ formatMarketTotal(savedTrendingLiquidity) }}</strong><small>{{ marketMetricCoverage(savedTrendingCoins, 'liquidityUsd') }}</small></div><div><span>LAST KNOWN 24H VOLUME</span><strong>{{ formatMarketTotal(savedTrendingVolume) }}</strong><small>{{ marketMetricCoverage(savedTrendingCoins, 'volume24h') }}</small></div><div><span>OLDER WATCHLIST</span><strong>{{ favorites.length }}</strong></div></div>
          <div class="market-controls"><div class="market-caption">PINNED NEW TOKENS <span>· {{ visibleSavedTrendingCoins.length }} saved</span></div><label class="market-search"><span>⌕</span><input v-model="query" type="search" placeholder="Filter name, ticker, address" aria-label="Filter watchlist tokens" /></label></div>
          <TrendingTable :coins="visibleSavedTrendingCoins" :watchlist-keys="savedTrendingKeys" :liquidity-changes="liquidityChanges" @scan="scanTrendingCoin" @select="selectMarketCoin" @watchlist-toggle="toggleTrendingWatchlist" />
          <section v-if="visibleCoins.length" class="older-watchlist"><div class="market-caption">OLDER MARKET ASSETS <span>· {{ visibleCoins.length }} saved</span></div><div id="coin-table"><CoinTable :coins="visibleCoins" :favorites="favorites" :loading="loading" filter="Watchlist" @select="selectedListedCoin = $event" @toggle-favorite="toggleFavorite" @sort="sortKey = $event" /></div></section>
          <div class="market-foot"><span>Saved fresh tokens stay here even when they leave discovery.</span><span>Market values refresh every minute when data is available.</span><span>In-app alerts: price moves ≥5% with a 15-minute cooldown, liquidity drops ≥10% with a 30-minute cooldown, and worsened review categories when fresh data is available.</span></div>
        </template>
      </section>

      <footer class="scanner-footer"><span>SHIBA RUG CHECKER <b>/</b> MARKET RESEARCH</span><span>Market and token information for your own research.</span></footer>
    </main>
    <MarketCoinDetail :coin="selectedMarketCoin" @close="selectedMarketCoin = null" @scan="scanTrendingCoin" />
    <CoinMarketDetail :coin="selectedListedCoin" @close="selectedListedCoin = null" />
    <AssistantChat :auth-token="walletSession?.token || ''" />
  </div>

  <div
    v-if="appRewardDialogOpen"
    class="app-reward-overlay"
    role="presentation"
    @click.self="appRewardDialogOpen = false"
  >
    <section
      class="app-reward-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-reward-title"
      @keydown.esc.stop.prevent="appRewardDialogOpen = false"
    >
      <button class="app-reward-close" type="button" aria-label="Close reward dialog" @click="appRewardDialogOpen = false">×</button>
      <div class="app-reward-sparkles" aria-hidden="true"><span>✦</span><span>✧</span><span>✦</span><span>✧</span><span>✦</span></div>
      <span class="app-reward-kicker">APP DOWNLOAD REWARD</span>
      <h2 id="app-reward-title" v-if="appRewardClaimed && appRewardAddedPoints > 0">Congratulations, {{ walletSession?.username?.trim() || 'there' }}!</h2>
      <h2 id="app-reward-title" v-else-if="appRewardClaimed">Reward already claimed</h2>
      <h2 id="app-reward-title" v-else>Congratulations, {{ walletSession?.username?.trim() || 'there' }}!</h2>
      <p v-if="appRewardClaimed && appRewardAddedPoints > 0">
        Congratulations! Your {{ appRewardPoints.toLocaleString() }}-point app reward is complete. {{ appRewardAddedPoints.toLocaleString() }} SHIBA Points were added to your existing balance.
      </p>
      <p v-else-if="appRewardClaimed">
        This account has already received its full {{ appRewardPoints.toLocaleString() }}-point app reward.
      </p>
      <p v-else>
        Your {{ appRewardPoints.toLocaleString() }}-point app reward is ready. Claim it to add the points to your current balance.
      </p>
      <div class="app-reward-points">
        <strong>{{ appRewardPoints.toLocaleString() }}</strong>
        <span>{{ appRewardClaimed ? 'APP REWARD AWARDED' : 'SHIBA POINTS REWARD' }}</span>
      </div>
      <p v-if="appRewardCurrentBalance !== null" class="app-reward-balance">
        {{ appRewardClaimed && appRewardAddedPoints > 0 ? 'New' : 'Current' }} points balance:
        <strong>{{ appRewardCurrentBalance.toLocaleString() }}</strong>
      </p>
      <p v-if="appRewardDialogError" class="app-reward-error" role="alert">{{ appRewardDialogError }}</p>
      <button v-if="appRewardClaimed" class="app-reward-claim-button" type="button" disabled>
        REWARD CLAIMED <span aria-hidden="true">✓</span>
      </button>
      <button
        v-else
        class="app-reward-claim-button"
        type="button"
        :disabled="appRewardClaiming || appRewardStatusLoading"
        @click="claimAppDownloadBonus"
      >
        {{ appRewardStatusLoading ? 'CHECKING ACCOUNT…' : appRewardClaiming ? 'ADDING POINTS…' : walletSession?.token ? `CLAIM ${appRewardClaimAmount.toLocaleString()} POINTS` : 'SIGN IN TO CLAIM' }}
      </button>
      <small>In-app SHIBA Points are not cash or on-chain $SRC. This reward is one-time per account.</small>
    </section>
  </div>

  <div v-if="bannedUser" class="banned-access-shell">
    <div class="banned-access-backdrop">
      <div class="banned-access-card" role="alertdialog" aria-modal="true" aria-labelledby="banned-user-title">
        <div class="banned-access-crest" aria-hidden="true">
          <img src="/icons/shiba-rug-checker-192.png" alt="" />
          <span class="banned-access-slash"></span>
          <span class="banned-access-alert">!</span>
        </div>
        <h1 id="banned-user-title">You're <span>Banned</span></h1>
        <p class="banned-access-subline">of <strong>SHIBA RUG CHECKER</strong></p>
        <div class="banned-access-panel">
          <div class="banned-access-panel-header">
            <span class="banned-access-warning" aria-hidden="true">!</span>
            <strong>Violation</strong>
          </div>
          <p>{{ bannedUser.reason || 'You have been banned due to a violation of our community rules and terms of service.' }}</p>
        </div>
        <button type="button" class="banned-signout-button" @click="handleBannedSignOut">
          <span class="banned-signout-icon" aria-hidden="true">↪</span>
          Sign Out
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.landing-page {
  display: grid;
  gap: 28px;
  padding: 26px 0 12px;
}

.home-landing {
  display: grid;
  min-width: 0;
  gap: 22px;
  padding-top: 18px;
}

.home-page {
  background: #021b22;
}

.home-page .scanner-main {
  background: #021b22;
}

.landing-header {
  border-bottom: 1px solid rgba(148, 166, 164, 0.2);
  background: rgba(2, 17, 23, 0.92);
}

.landing-breadcrumb,
.landing-top-actions,
.home-copy,
.home-address-form,
.home-ad-banner,
.home-coverage,
.coverage-grid,
.coverage-card {
  position: relative;
  z-index: 1;
}

.landing-breadcrumb {
  display: inline-flex;
  align-items: center;
  color: rgba(193, 210, 215, 0.7);
  font: 700 0.82rem 'DM Mono', monospace;
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

.landing-breadcrumb span {
  margin: 0 8px;
  opacity: 0.7;
}

.landing-top-actions {
  display: flex;
  align-items: center;
  gap: 14px;
}

.feed-state {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: rgba(195, 211, 219, 0.82);
  font: 700 0.75rem 'DM Mono', monospace;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.feed-state .feed-live {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #76f9a7;
  box-shadow: 0 0 12px rgba(118, 249, 167, 0.8);
}

.theme-toggle,
.donate-mini-button,
.signin-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  border-radius: 8px;
  border: 1px solid rgba(147, 169, 175, 0.22);
  background: rgba(255, 255, 255, 0.02);
  color: #dadfe0;
  font: 700 0.62rem 'DM Mono', monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.theme-toggle {
  gap: 8px;
  padding: 0 10px;
}

.donate-mini-button {
  padding: 0 12px;
  border-color: rgba(113, 179, 139, 0.45);
}

.signin-button {
  padding: 0 18px;
  background: rgba(255, 255, 255, 0.03);
}

.home-hero {
  display: grid;
  gap: 18px;
  padding: 22px 0 0;
}

.hero-heading-row {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(180px, 0.8fr);
  gap: 24px;
  align-items: end;
}

.home-copy {
  display: flex;
  flex-direction: column;
  gap: 18px;
  margin-top: 10px;
}

.home-copy h1 {
  margin: 0;
  color: #edf4f6;
  font-size: clamp(3.1rem, 5vw, 5.8rem);
  line-height: 0.92;
  letter-spacing: -0.07em;
  font-weight: 800;
}

.home-copy h1 em {
  color: #6ef9ae;
  font-style: normal;
  text-decoration: none;
}

.home-copy p {
  max-width: 440px;
  margin: 0;
  color: rgba(193, 210, 215, 0.74);
  font-size: 1.15rem;
  line-height: 1.55;
  text-align: left;
}

.home-address-form {
  margin-top: 8px;
  padding: 0;
  background: transparent;
  border: 1px solid rgba(169, 186, 189, 0.2);
  border-radius: 12px;
  overflow: hidden;
}

.home-address-form label {
  display: block;
  padding: 10px 18px 8px;
  color: #dce9ec;
  font: 700 0.95rem 'DM Sans', sans-serif;
  letter-spacing: 0.01em;
}

.home-landing .home-address-form .address-form-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 290px;
  gap: 0;
}

.home-landing .home-address-form .address-input-wrap {
  display: flex;
  align-items: center;
  min-height: 70px;
  padding: 0 18px;
  box-sizing: border-box;
  border-right: 1px solid rgba(169, 186, 189, 0.2);
  background: rgba(11, 31, 38, 0.68);
}

.home-landing .home-address-form .address-input-wrap:focus-within {
  box-shadow: inset 0 0 0 2px #7af7b3;
}

.home-landing .home-address-form .address-input-wrap .input-prefix {
  color: #a9c0c4;
  font: 700 0.95rem 'DM Mono', monospace;
  letter-spacing: 0.18em;
}

.home-landing .home-address-form .address-input-wrap input {
  width: 100%;
  min-width: 0;
  min-height: 68px;
  padding: 0 0 0 14px;
  border: 0;
  outline: 0;
  background: transparent;
  color: #ffffff;
  font-size: 1.45rem;
}

.home-landing .home-address-form .address-input-wrap input::placeholder {
  color: #b7c9cc;
  font-family: 'DM Sans', sans-serif;
  font-size: 1.15rem;
  opacity: 1;
}

.home-landing .home-address-form .address-form-row > button {
  min-height: 70px;
  padding: 0 22px;
  border: 0;
  border-radius: 0;
  background: #7af7b3;
  color: #031d1b;
  font: 800 1rem 'DM Mono', monospace;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

.home-landing .home-address-form .address-form-row > button:hover:not(:disabled) {
  background: #a0ffcb;
}

.home-landing .home-address-form .address-form-row > button:focus-visible {
  outline: 3px solid #ffffff;
  outline-offset: -5px;
}

.home-address-form button span {
  margin-left: 10px;
  font-size: 1.1rem;
}

.address-form-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 40px;
  padding: 6px 18px;
  border-top: 1px solid rgba(169, 186, 189, 0.2);
  color: rgba(176, 194, 200, 0.7);
  font-size: 0.92rem;
  letter-spacing: 0.02em;
}

.address-form-foot kbd {
  border: 1px solid rgba(169, 186, 189, 0.22);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.02);
  color: #edf4f6;
  font: 700 0.78rem 'DM Mono', monospace;
  letter-spacing: 0.14em;
  padding: 4px 8px;
}

.home-ad-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 18px;
  min-height: 88px;
  padding: 20px 22px;
  border: 1px solid rgba(152, 171, 176, 0.22);
  border-radius: 14px;
  background: linear-gradient(90deg, rgba(18, 35, 38, 0.9), rgba(14, 24, 31, 0.9));
}

.ad-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 112px;
  min-height: 38px;
  border: 1px solid rgba(208, 220, 220, 0.3);
  border-radius: 999px;
  color: rgba(217, 230, 232, 0.82);
  font: 700 0.76rem 'DM Mono', monospace;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

.ad-copy {
  display: grid;
  gap: 6px;
}

.ad-copy h3 {
  margin: 0;
  color: rgba(237, 245, 246, 0.95);
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.03em;
}

.ad-copy p {
  margin: 0;
  color: rgba(185, 203, 208, 0.7);
  font-size: 1.05rem;
  line-height: 1.5;
}

.home-ad-banner button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 42px;
  padding: 0 18px;
  border: 1px solid rgba(123, 245, 179, 0.5);
  border-radius: 10px;
  background: rgba(122, 247, 179, 0.14);
  color: #dfffe9;
  font: 700 0.85rem 'DM Mono', monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.home-ad-banner button span {
  font-size: 1rem;
}

.home-coverage {
  display: grid;
  gap: 16px;
  padding: 6px 0 0;
}

.coverage-header {
  display: grid;
  gap: 14px;
}

.coverage-heading-row {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 18px;
}

.coverage-heading-row h2 {
  margin: 0;
  color: #edf4f6;
  font-size: clamp(2rem, 3vw, 3rem);
  letter-spacing: -0.06em;
}

.coverage-heading-row span {
  color: rgba(185, 203, 208, 0.65);
  font: 700 0.9rem 'DM Mono', monospace;
  letter-spacing: 0.16em;
}

.coverage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  border: 1px solid rgba(160, 177, 181, 0.22);
  border-radius: 0;
  overflow: hidden;
}

.coverage-card {
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  min-height: 180px;
  padding: 22px 20px 18px;
  background: rgba(10, 28, 35, 0.42);
  border-right: 1px solid rgba(160, 177, 181, 0.22);
}

.coverage-card:last-child {
  border-right: 0;
}

.coverage-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border: 1px solid rgba(173, 196, 203, 0.25);
  border-radius: 50%;
  color: rgba(237, 245, 246, 0.9);
  font: 700 0.88rem 'DM Mono', monospace;
}

.coverage-card h3 {
  margin: 14px 0 0;
  color: #edf4f6;
  font-size: 1.4rem;
  letter-spacing: -0.04em;
}

.coverage-card p {
  margin: 12px 0 0;
  color: rgba(180, 199, 203, 0.78);
  font-size: 1.08rem;
  line-height: 1.65;
}

.coverage-card button {
  width: 32px;
  height: 32px;
  margin-top: 18px;
  border: 1px solid rgba(160, 177, 181, 0.22);
  border-radius: 50%;
  background: transparent;
  color: #eaf5f5;
  font-size: 1rem;
}

.coverage-note {
  margin: 0;
  color: rgba(180, 199, 203, 0.72);
  font-size: 0.82rem;
  line-height: 1.6;
}

.landing-announcements,
.mobile-install-card {
  margin-top: 42px;
}

.landing-announcements {
  margin-top: 0;
}

.landing-header {
  justify-content: space-between;
}

.landing-intro {
  display: grid;
  justify-items: start;
  gap: 18px;
  margin-bottom: 46px;
  padding: clamp(26px, 5vw, 64px);
  border: 1px solid rgba(122, 247, 179, 0.2);
  background:
    radial-gradient(ellipse at 88% 4%, rgba(122, 247, 179, 0.12), transparent 36%),
    linear-gradient(125deg, rgba(10, 35, 41, 0.96), rgba(6, 23, 29, 0.95));
}

.landing-intro h1 {
  margin: 0;
  color: #edf4f6;
  font: 800 clamp(2.7rem, 6vw, 5rem) / 0.98 Manrope, sans-serif;
  letter-spacing: -0.07em;
}

.landing-intro h1 em {
  color: #6ef9ae;
  font-style: normal;
}

.landing-intro > p {
  max-width: 820px;
  margin: 0;
  color: rgba(193, 210, 215, 0.86);
  font-size: clamp(1rem, 1.5vw, 1.22rem);
  line-height: 1.7;
}

.landing-use-notice {
  display: grid;
  max-width: 900px;
  gap: 7px;
  padding: 14px 16px;
  border: 1px solid rgba(122, 247, 179, 0.22);
  border-left: 3px solid #7af7b3;
  background: rgba(2, 15, 20, 0.5);
}

.landing-use-notice strong {
  color: #a0ffcb;
  font: 700 0.76rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.landing-use-notice p {
  margin: 0;
  color: rgba(193, 210, 215, 0.82);
  font-size: 0.9rem;
  line-height: 1.65;
}

.landing-intro-action {
  display: inline-flex;
  min-height: 48px;
  align-items: center;
  gap: 18px;
  margin-top: 4px;
  padding: 0 18px;
  border: 1px solid #7af7b3;
  background: #7af7b3;
  color: #031d1b;
  font: 800 0.82rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
}

.landing-intro-action:hover {
  background: #a0ffcb;
}

.landing-intro-action span {
  font-size: 1.1rem;
}

.landing-partnerships {
  position: relative;
  overflow: hidden;
  margin: 42px 0;
  padding: 18px 0 14px;
  border: 1px solid rgba(91, 162, 153, 0.3);
  background: linear-gradient(125deg, #071b1c, #0b2728 58%, #092426);
}

.landing-partnerships-heading {
  display: flex;
  justify-content: center;
  gap: 12px;
  margin: 0 20px 14px;
  text-align: center;
}

.landing-partnerships-heading .scan-eyebrow {
  justify-content: center;
  color: #b4d2d3;
}

.partnership-marquee {
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent);
}

.partnership-marquee-track {
  display: flex;
  width: max-content;
  animation: partnership-marquee-scroll 36s linear infinite;
}

.partnership-marquee-group {
  display: flex;
  flex: 0 0 max-content;
  align-items: center;
  justify-content: flex-start;
  gap: 12px;
  box-sizing: border-box;
  padding: 0 14px;
}

.partnership-logo-card {
  display: grid;
  min-width: 112px;
  min-height: 100px;
  flex: 0 0 clamp(112px, 14vw, 150px);
  align-content: center;
  justify-items: center;
  padding: 8px;
}

.partnership-logo-card img {
  display: block;
  width: 100%;
  max-width: 134px;
  height: 68px;
  object-fit: contain;
  object-position: center;
  mix-blend-mode: screen;
}

.landing-partnership-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 20px;
  color: #85463e;
  font-size: 0.8rem;
}

.landing-partnership-error button {
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid #aeb9a3;
  background: #fff;
  color: #40533b;
  font: 700 0.65rem 'DM Mono', monospace;
}

@keyframes partnership-marquee-scroll {
  to { transform: translateX(-25%); }
}

@media (prefers-reduced-motion: reduce) {
  .partnership-marquee { overflow-x: auto; mask-image: none; }
  .partnership-marquee-track { animation: none; }
  .partnership-marquee-group[aria-hidden='true'] { display: none; }
}

.landing-platform,
.landing-roadmap {
  display: grid;
  gap: 22px;
  margin-bottom: 24px;
}

.landing-section-heading {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(280px, 0.9fr);
  align-items: end;
  gap: 28px;
}

.landing-section-heading h2 {
  max-width: 760px;
  margin: 10px 0 0;
  color: #edf4f6;
  font-size: clamp(2rem, 3vw, 2.8rem);
  letter-spacing: -0.055em;
}

.landing-section-heading > p {
  margin: 0;
  color: rgba(193, 210, 215, 0.78);
  font-size: 1rem;
  line-height: 1.65;
}

.landing-feature-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.landing-how-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.landing-feature-grid article {
  display: flex;
  min-height: 250px;
  flex-direction: column;
  padding: 22px;
  border: 1px solid rgba(160, 177, 181, 0.22);
  background: linear-gradient(145deg, rgba(14, 38, 43, 0.94), rgba(8, 26, 32, 0.94));
}

.landing-feature-grid article > span {
  color: #6ef9ae;
  font: 700 0.72rem 'DM Mono', monospace;
}

.landing-feature-grid article > strong {
  margin-top: 46px;
  color: #edf4f6;
  font-size: 1.15rem;
}

.landing-feature-grid article > p {
  margin: 12px 0 18px;
  color: rgba(193, 210, 215, 0.74);
  font-size: 0.88rem;
  line-height: 1.65;
}

.landing-feature-grid button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding: 12px 0 0;
  border: 0;
  border-top: 1px solid rgba(160, 177, 181, 0.18);
  background: transparent;
  color: #8df9ba;
  font: 700 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.05em;
  cursor: pointer;
}

.landing-feature-grid button b {
  font-size: 1rem;
}

.landing-roadmap {
  padding: clamp(24px, 4vw, 42px);
  border: 1px solid rgba(122, 247, 179, 0.22);
  background: linear-gradient(125deg, rgba(10, 35, 41, 0.96), rgba(5, 23, 29, 0.96));
}

.roadmap-track {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
}

.roadmap-stage {
  position: relative;
  min-height: 180px;
  padding: 28px 22px 22px 0;
  border-top: 1px solid rgba(122, 247, 179, 0.22);
}

.roadmap-stage:not(:nth-child(3n)) {
  margin-right: 18px;
  border-right: 1px solid rgba(160, 177, 181, 0.16);
}

.roadmap-stage:nth-child(-n+3) {
  border-bottom: 1px solid rgba(160, 177, 181, 0.16);
}

.roadmap-stage:nth-child(n+4) {
  padding-top: 34px;
}

.roadmap-stage::before {
  position: absolute;
  top: -6px;
  left: 0;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #596d72;
  content: '';
}

.roadmap-stage.roadmap-complete::before {
  background: #7af7b3;
  box-shadow: 0 0 18px rgba(122, 247, 179, 0.55);
}

.roadmap-stage > span {
  color: #8ea4a8;
  font: 700 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
}

.roadmap-stage.roadmap-complete > span {
  color: #8df9ba;
}

.roadmap-stage strong {
  display: block;
  margin-top: 18px;
  color: #edf4f6;
  font-size: 1rem;
}

.roadmap-stage p {
  margin: 10px 0 0;
  color: rgba(193, 210, 215, 0.72);
  font-size: 0.86rem;
  line-height: 1.6;
}

.landing-roadmap > small {
  color: rgba(193, 210, 215, 0.48);
  font-size: 0.74rem;
  line-height: 1.5;
}

@media (max-width: 900px) {
  .roadmap-track {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .roadmap-stage:not(:nth-child(3n)) {
    margin-right: 0;
    border-right: 0;
  }

  .roadmap-stage:not(:nth-child(2n)) {
    margin-right: 18px;
    border-right: 1px solid rgba(160, 177, 181, 0.16);
  }

  .roadmap-stage:nth-child(-n+3) {
    border-bottom: 0;
  }

  .roadmap-stage:nth-child(-n+2) {
    border-bottom: 1px solid rgba(160, 177, 181, 0.16);
  }

  .roadmap-stage:nth-child(n+3) {
    padding-top: 34px;
  }
}

.cobra-token-launch {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 24px;
  padding: 18px 20px;
  border: 1px solid rgba(122, 247, 179, 0.42);
  background:
    radial-gradient(circle at 10% 50%, rgba(122, 247, 179, 0.14), transparent 22%),
    rgba(5, 23, 29, 0.78);
}

.cobra-token-launch > div {
  display: grid;
  gap: 4px;
}

.cobra-token-launch > div span {
  color: #8ea4a8;
  font: 700 0.62rem 'DM Mono', monospace;
  letter-spacing: 0.08em;
}

.cobra-token-launch > div strong {
  color: #8df9ba;
  font-size: 1.75rem;
  letter-spacing: -0.04em;
}

.cobra-token-launch p {
  margin: 0;
  color: rgba(193, 210, 215, 0.78);
  font-size: 0.86rem;
  line-height: 1.55;
}

.cobra-token-launch > b {
  padding: 8px 10px;
  border: 1px solid rgba(122, 247, 179, 0.38);
  color: #8df9ba;
  font: 800 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
  white-space: nowrap;
}
.cobra-referral-rewards {
  display: grid;
  grid-template-columns: minmax(220px, 0.75fr) minmax(0, 1.25fr);
  align-items: center;
  gap: 24px;
  padding: 18px 20px;
  border: 1px solid rgba(160, 177, 181, 0.18);
  background: rgba(3, 20, 25, 0.68);
}
.cobra-referral-rewards > div { display: grid; gap: 6px; }
.cobra-referral-rewards > div span { color: #8ea4a8; font: 700 0.62rem 'DM Mono', monospace; letter-spacing: 0.08em; }
.cobra-referral-rewards > div strong { color: #edf4f6; font-size: 1.08rem; }
.cobra-referral-rewards p { margin: 0; color: rgba(193, 210, 215, 0.78); font-size: 0.86rem; line-height: 1.55; }
.cobra-referral-rewards p b { color: #8df9ba; }

.landing-announcements {
  display: grid;
  min-width: 0;
  gap: 22px;
}

.landing-announcements-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}

.landing-announcements-header h2,
.mobile-install-copy h2 {
  margin: 10px 0 0;
  color: #edf4f6;
  font-size: clamp(2rem, 3vw, 2.8rem);
  letter-spacing: -0.055em;
}

.landing-announcements-header h2 span {
  color: #6ef9ae;
}

.landing-announcement-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.landing-announcement-card {
  position: relative;
  min-width: 0;
  min-height: 220px;
  padding: 22px;
  overflow: hidden;
  border: 1px solid rgba(160, 177, 181, 0.22);
  background: linear-gradient(145deg, rgba(14, 38, 43, 0.92), rgba(8, 26, 32, 0.92));
}

.landing-announcement-card > img {
  display: block;
  width: calc(100% + 44px);
  max-height: 150px;
  margin: -22px -22px 18px;
  object-fit: cover;
}

.landing-announcement-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: #9fb5b9;
  font: 700 0.72rem 'DM Mono', monospace;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.landing-announcement-meta > span {
  color: #82f7b0;
}

.landing-announcement-card h3 {
  position: relative;
  margin: 18px 0 0;
  color: #edf4f6;
  font-size: 1.35rem;
  letter-spacing: -0.035em;
}

.landing-announcement-card p {
  position: relative;
  margin: 10px 0 0;
  color: rgba(193, 210, 215, 0.78);
  font-size: 1rem;
  line-height: 1.6;
}

.landing-announcement-number {
  position: absolute;
  right: 14px;
  bottom: 8px;
  color: rgba(126, 160, 164, 0.16);
  font: 800 3.5rem Manrope, sans-serif;
}

.announcement-carousel {
  min-width: 0;
  overflow: hidden;
  border: 1px solid rgba(160, 177, 181, 0.25);
  background: #081b21;
  touch-action: pan-y;
}

.announcement-pagination {
  position: relative;
  display: flex;
  justify-content: center;
  gap: 7px;
  padding: 12px;
  background: rgba(4, 14, 18, 0.96);
}

.announcement-pagination button {
  width: 7px;
  height: 7px;
  padding: 0;
  border: 1px solid rgba(172, 215, 193, 0.7);
  border-radius: 999px;
  background: transparent;
  cursor: pointer;
  transition: width 0.2s ease, background-color 0.2s ease;
}

.announcement-pagination button.active {
  width: 24px;
  background: #7df4b3;
}

.landing-announcement-slide {
  position: relative;
  display: grid;
  min-width: 0;
  min-height: 360px;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  overflow: hidden;
  animation: announcement-slide-in 0.45s ease both;
}

.announcement-slide-image,
.announcement-slide-art {
  width: 100%;
  height: 100%;
  min-height: 360px;
  object-fit: cover;
}

.announcement-slide-art {
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
  background:
    radial-gradient(circle at 50% 50%, rgba(110, 249, 174, 0.24), transparent 25%),
    linear-gradient(135deg, #0f3536, #082128 55%, #111d28);
}

.announcement-slide-art::before,
.announcement-slide-art::after {
  position: absolute;
  width: 270px;
  aspect-ratio: 1;
  border: 1px solid rgba(122, 247, 179, 0.27);
  border-radius: 50%;
  content: '';
}

.announcement-slide-art::after {
  width: 200px;
  border-style: dashed;
  opacity: 0.7;
}

.announcement-slide-art > span {
  z-index: 1;
  color: #8df9ba;
  font: 800 clamp(4rem, 8vw, 7rem) Manrope, sans-serif;
  letter-spacing: -0.12em;
  text-shadow: 0 0 45px rgba(110, 249, 174, 0.3);
}

.announcement-slide-art i,
.announcement-slide-art b {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #81f7b5;
  box-shadow: 0 0 16px rgba(129, 247, 181, 0.8);
}

.announcement-slide-art i {
  top: 25%;
  left: 24%;
}

.announcement-slide-art b {
  right: 20%;
  bottom: 25%;
  width: 6px;
  height: 6px;
}

.announcement-slide-content {
  display: flex;
  min-width: 0;
  flex-direction: column;
  justify-content: center;
  padding: clamp(24px, 4vw, 56px);
}

.landing-announcement-slide .landing-announcement-meta {
  justify-content: flex-start;
  gap: 18px;
  font-size: 0.85rem;
}

.landing-announcement-slide .landing-announcement-meta > span {
  padding: 7px 10px;
  border: 1px solid rgba(122, 247, 179, 0.34);
  background: rgba(122, 247, 179, 0.08);
}

.landing-announcement-slide h3 {
  max-width: 680px;
  margin: 24px 0 0;
  color: #edf4f6;
  font-size: clamp(2rem, 4vw, 3.5rem);
  line-height: 1.08;
  letter-spacing: -0.055em;
}

.landing-announcement-slide p {
  max-width: 660px;
  margin: 16px 0 0;
  color: rgba(193, 210, 215, 0.84);
  font-size: clamp(1rem, 1.5vw, 1.2rem);
  line-height: 1.7;
}

.announcement-slide-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 32px;
  padding-top: 18px;
  border-top: 1px solid rgba(160, 177, 181, 0.18);
  color: #89a2a6;
  font: 700 0.7rem 'DM Mono', monospace;
  letter-spacing: 0.1em;
}
.announcement-slide-cta {
  flex: 0 0 auto;
  min-height: 34px;
  padding: 8px 12px;
  border: 1px solid rgba(122, 247, 179, 0.42);
  border-radius: 4px;
  background: transparent;
  color: #8df9ba;
  font: 700 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
  cursor: pointer;
}
.announcement-slide-cta span {
  margin-left: 5px;
}
.announcement-slide-cta:hover {
  border-color: rgba(122, 247, 179, 0.72);
  background: rgba(122, 247, 179, 0.08);
}

.announcement-caption,
.announcement-empty {
  margin: 0;
  color: rgba(193, 210, 215, 0.72);
  font-size: 0.95rem;
  line-height: 1.5;
}

@keyframes announcement-slide-in {
  from { opacity: 0.4; transform: translateX(16px); }
  to { opacity: 1; transform: translateX(0); }
}

.mobile-install-card {
  position: relative;
  display: grid;
  min-height: 290px;
  grid-template-columns: minmax(0, 1fr) 240px;
  align-items: center;
  gap: 28px;
  padding: 32px;
  overflow: hidden;
  border: 1px solid rgba(126, 198, 255, 0.34);
  border-radius: 20px;
  background:
    radial-gradient(circle at 78% 45%, rgba(45, 168, 255, 0.20), transparent 34%),
    radial-gradient(circle at 100% 100%, rgba(124, 247, 177, 0.10), transparent 30%),
    linear-gradient(125deg, #10273c, #12334a 62%, #102d36);
  box-shadow: 0 18px 45px rgba(27, 59, 86, 0.12);
}

.mobile-install-copy {
  position: relative;
  z-index: 1;
}

.mobile-install-copy h2 {
  max-width: 580px;
  font-size: clamp(2rem, 3vw, 2.8rem);
}

.mobile-install-copy > p:not(.mobile-install-message) {
  max-width: 560px;
  margin: 12px 0 0;
  color: rgba(196, 215, 224, 0.82);
  font-size: 1.05rem;
  line-height: 1.65;
}

.mobile-install-button {
  display: inline-flex;
  min-height: 52px;
  align-items: center;
  justify-content: center;
  gap: 16px;
  margin-top: 20px;
  padding: 0 20px;
  border: 1px solid #7af7b3;
  border-radius: 8px;
  background: #7af7b3;
  color: #031d1b;
  font: 800 0.9rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
}

.mobile-install-button:hover:not(:disabled) {
  background: #a0ffcb;
}

.mobile-install-button:disabled {
  cursor: default;
  opacity: 0.82;
}

.mobile-install-button span {
  font-size: 1.2rem;
}

.mobile-install-message {
  max-width: 540px;
  margin: 10px 0 0;
  color: #b7d3c6;
  font-size: 0.95rem;
  line-height: 1.55;
}

.app-reward-overlay {
  position: fixed;
  z-index: 10000;
  display: grid;
  padding: 20px;
  place-items: center;
  background: rgba(1, 10, 14, 0.78);
  backdrop-filter: blur(8px);
  inset: 0;
}

.app-reward-dialog {
  position: relative;
  isolation: isolate;
  width: min(100%, 500px);
  box-sizing: border-box;
  padding: 40px 32px 28px;
  overflow: hidden;
  border: 1px solid rgba(122, 247, 179, 0.42);
  border-radius: 20px;
  background:
    radial-gradient(ellipse at 50% 0, rgba(122, 247, 179, 0.2), transparent 48%),
    linear-gradient(145deg, #102c30, #07191f 72%);
  box-shadow: 0 26px 90px rgba(0, 0, 0, 0.55), 0 0 55px rgba(122, 247, 179, 0.11);
  color: #f2fff7;
  text-align: center;
  animation: app-reward-pop 280ms cubic-bezier(0.2, 0.85, 0.3, 1.15);
}

.app-reward-close {
  position: absolute;
  z-index: 2;
  top: 12px;
  right: 14px;
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid rgba(198, 220, 224, 0.2);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.04);
  color: #c9dadd;
  font-size: 24px;
  cursor: pointer;
}

.app-reward-sparkles span {
  position: absolute;
  z-index: -1;
  color: #9af9bb;
  text-shadow: 0 0 18px rgba(122, 247, 179, 0.9);
  animation: app-reward-twinkle 1.8s ease-in-out infinite alternate;
}

.app-reward-sparkles span:nth-child(1) { top: 70px; left: 12%; font-size: 25px; }
.app-reward-sparkles span:nth-child(2) { top: 135px; right: 9%; font-size: 18px; animation-delay: 400ms; }
.app-reward-sparkles span:nth-child(3) { top: 225px; left: 7%; font-size: 15px; animation-delay: 800ms; }
.app-reward-sparkles span:nth-child(4) { top: 250px; right: 14%; font-size: 26px; animation-delay: 200ms; }
.app-reward-sparkles span:nth-child(5) { top: 40px; right: 24%; font-size: 14px; animation-delay: 600ms; }

.app-reward-kicker {
  color: #8af6b0;
  font: 800 0.7rem 'DM Mono', monospace;
  letter-spacing: 0.16em;
}

.app-reward-dialog h2 {
  margin: 14px 0 8px;
  color: #f5fff8;
  font: 800 clamp(1.7rem, 7vw, 2.45rem) Manrope, sans-serif;
  line-height: 1.12;
}

.app-reward-dialog > p {
  max-width: 390px;
  margin: 10px auto 0;
  color: #bed0d2;
  font-size: 0.95rem;
  line-height: 1.6;
}

.app-reward-points {
  display: grid;
  justify-items: center;
  gap: 5px;
  margin: 22px 0 16px;
  padding: 16px 12px 14px;
  border: 1px solid rgba(122, 247, 179, 0.22);
  border-radius: 14px;
  background: rgba(122, 247, 179, 0.07);
}

.app-reward-points strong {
  color: #8af6b0;
  font: 900 clamp(2.8rem, 14vw, 4.2rem) Manrope, sans-serif;
  letter-spacing: -0.06em;
  line-height: 1;
  text-shadow: 0 0 26px rgba(122, 247, 179, 0.23);
}

.app-reward-points span {
  color: #d3e6dc;
  font: 800 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.15em;
}

.app-reward-dialog > .app-reward-balance {
  padding: 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.045);
  color: #c0d0d2;
  font-size: 0.84rem;
}

.app-reward-balance strong {
  margin-left: 5px;
  color: #f4fff8;
  font-family: 'DM Mono', monospace;
}

.app-reward-dialog > .app-reward-error {
  color: #ff9a9d;
}

.app-reward-claim-button {
  display: flex;
  width: 100%;
  min-height: 54px;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 20px;
  border: 0;
  border-radius: 10px;
  background: linear-gradient(110deg, #7af7b3, #b7ff83);
  color: #052018;
  font: 900 0.9rem 'DM Mono', monospace;
  letter-spacing: 0.08em;
  cursor: pointer;
  box-shadow: 0 8px 26px rgba(122, 247, 179, 0.16);
}

.app-reward-claim-button:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.app-reward-claim-button:disabled {
  cursor: default;
  opacity: 0.75;
}

.app-reward-dialog > small {
  display: block;
  margin: 14px auto 0;
  color: #91a8ac;
  font-size: 0.72rem;
  line-height: 1.5;
}

@keyframes app-reward-pop {
  from { opacity: 0; transform: translateY(14px) scale(0.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes app-reward-twinkle {
  from { opacity: 0.4; transform: scale(0.75) rotate(-12deg); }
  to { opacity: 1; transform: scale(1.15) rotate(12deg); }
}

.mobile-install-art {
  position: relative;
  display: grid;
  min-height: 225px;
  place-items: center;
}

.mobile-install-orbit {
  position: absolute;
  width: 210px;
  aspect-ratio: 1;
  border: 1px solid rgba(122, 247, 179, 0.2);
  border-radius: 50%;
  box-shadow: 0 0 50px rgba(122, 247, 179, 0.08), inset 0 0 40px rgba(122, 247, 179, 0.06);
}

.mobile-install-phone-animation {
  width: 100%;
  max-width: 430px;
  height: auto;
  object-fit: contain;
  object-position: center;
  filter: drop-shadow(0 18px 30px rgba(0, 0, 0, 0.35));
}

.mobile-install-phone-top {
  position: absolute;
  top: 10px;
  z-index: 2;
  width: 42px;
  height: 4px;
  border-radius: 9px;
  background: #3c5554;
}

.mobile-install-phone-mark {
  width: 46px;
  height: 46px;
  border-radius: 8px;
  object-fit: contain;
}

.mobile-install-phone strong {
  color: #ecf6f0;
  font: 800 0.7rem Manrope, sans-serif;
  letter-spacing: 0.05em;
}

.mobile-install-phone small {
  color: #7da09a;
  font: 600 0.48rem 'DM Mono', monospace;
  letter-spacing: 0.07em;
}

.mobile-install-phone-signal {
  width: 46px;
  height: 4px;
  margin-top: 8px;
  border-radius: 4px;
  background: #7af7b3;
  box-shadow: 0 0 12px rgba(122, 247, 179, 0.5);
}

.scan-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: rgba(167, 193, 196, 0.7);
  font: 700 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.scan-eyebrow span {
  width: 15px;
  height: 1px;
  background: rgba(122, 247, 179, 0.9);
}

.scan-eyebrow b {
  color: rgba(145, 163, 167, 0.8);
  font-weight: 400;
}

.android-install-card {
  position: relative;
  display: grid;
  min-height: 300px;
  grid-template-columns: minmax(0, 1.25fr) minmax(220px, 0.75fr);
  align-items: center;
  gap: 32px;
  overflow: hidden;
  padding: 30px 38px;
  border: 1px solid #35443a;
  border-radius: 22px;
  background:
    radial-gradient(ellipse at 88% 50%, rgb(219 244 106 / 12%), transparent 42%),
    linear-gradient(120deg, #17221a, #202e22 72%, #18231b);
  color: #eef3e8;
  box-shadow: 0 18px 45px rgb(34 47 34 / 10%);
}

.android-install-copy {
  position: relative;
  z-index: 1;
  max-width: 590px;
}

.android-install-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #c5d39e;
  font: 700 0.68rem 'DM Mono', monospace;
  letter-spacing: 0.1em;
}

.android-install-kicker > span {
  width: 16px;
  height: 2px;
  background: #dbf46a;
}

.android-install-kicker b {
  color: #778374;
  font-weight: 400;
}

.android-install-copy h2 {
  max-width: 520px;
  margin-top: 17px;
  color: #f4f7ee;
  font: 800 clamp(1.8rem, 3vw, 2.7rem) / 1.08 Manrope, sans-serif;
  letter-spacing: -0.055em;
}

.android-install-copy > p:not(.android-install-help) {
  max-width: 520px;
  margin-top: 13px;
  color: #b4c0b0;
  font-size: 0.95rem;
  line-height: 1.7;
}

.android-install-button {
  display: inline-flex;
  min-height: 46px;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-top: 21px;
  padding: 0 16px;
  border: 1px solid #dbf46a;
  border-radius: 9px;
  background: #dbf46a;
  color: #182018;
  font: 800 0.7rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
  transition: transform 0.18s ease, background 0.18s ease;
}

.android-install-button:hover:not(:disabled) {
  transform: translateY(-2px);
  background: #e7ff83;
}

.android-install-button:disabled {
  cursor: default;
  opacity: 0.8;
}

.android-install-button span {
  font-size: 1.05rem;
}

.android-install-help {
  min-height: 1.5em;
  margin-top: 10px;
  color: #a5b39f;
  font-size: 0.75rem;
  line-height: 1.5;
}

.android-install-art {
  position: relative;
  display: grid;
  min-height: 280px;
  place-items: center;
  isolation: isolate;
}

.android-phone {
  position: relative;
  z-index: 1;
  display: flex;
  width: min(220px, 100%);
  min-height: 258px;
  flex-direction: column;
  gap: 15px;
  padding: 17px 14px 14px;
  transform: rotate(3deg);
  border: 1px solid #5b6a58;
  border-radius: 25px;
  background: linear-gradient(160deg, #111914, #1a271d);
  box-shadow: 0 25px 55px rgb(0 0 0 / 35%), inset 0 0 0 4px #111914;
}

.android-phone-status,
.android-phone-brand,
.android-phone-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font: 600 0.48rem 'DM Mono', monospace;
}

.android-phone-status {
  color: #899787;
}

.android-phone-brand {
  justify-content: flex-start;
  padding-bottom: 11px;
  border-bottom: 1px solid #344334;
  color: #e8efe1;
  font-size: 0.52rem;
  letter-spacing: 0.03em;
}

.android-phone-mark {
  display: grid;
  width: 24px;
  height: 24px;
  place-items: center;
  background: #dbf46a;
  color: #1a2419;
  font: 800 0.78rem Manrope, sans-serif;
}

.android-phone-mark span {
  margin-left: 1px;
  color: #77834a;
  font-size: 0.42rem;
}

.android-phone-brand i {
  margin-left: auto;
  color: #b9d279;
  font: normal 600 0.45rem 'DM Mono', monospace;
}

.android-phone-heading {
  display: grid;
  gap: 6px;
}

.android-phone-heading span,
.android-phone-footer {
  color: #a6b584;
  font: 600 0.46rem 'DM Mono', monospace;
  letter-spacing: 0.06em;
}

.android-phone-heading strong {
  color: #f1f4eb;
  font: 800 1rem / 1.1 Manrope, sans-serif;
  letter-spacing: -0.04em;
}

.android-phone-tile {
  display: grid;
  grid-template-columns: 22px 1fr;
  align-items: center;
  gap: 3px 7px;
  padding: 8px;
  border: 1px solid #344333;
  border-radius: 7px;
  background: rgb(255 255 255 / 2%);
}

.android-phone-tile > span {
  grid-row: span 2;
  color: #dbf46a;
  font: 600 0.5rem 'DM Mono', monospace;
}

.android-phone-tile strong {
  color: #e4ebdc;
  font-size: 0.57rem;
}

.android-phone-tile small {
  color: #8e9a87;
  font-size: 0.48rem;
}

.android-phone-footer {
  margin-top: auto;
  padding-top: 5px;
  font-size: 0.42rem;
}

.android-install-orbit {
  position: absolute;
  z-index: -1;
  width: 260px;
  height: 260px;
  border: 1px solid rgb(219 244 106 / 22%);
  border-radius: 50%;
  box-shadow: 0 0 65px rgb(219 244 106 / 7%), inset 0 0 55px rgb(219 244 106 / 5%);
}

.android-install-orbit-two {
  width: 205px;
  height: 205px;
  border-style: dashed;
  opacity: 0.55;
}

@media (max-width: 1100px) {
  .landing-hero {
    grid-template-columns: 1fr;
  }

  .android-install-card {
    gap: 14px;
    padding: 27px;
  }

  .event-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 760px) {
  .landing-page {
    padding-top: 20px;
  }

  .landing-hero {
    padding: 20px 16px;
  }

  .landing-actions {
    flex-direction: column;
  }

  .landing-actions button,
  .link-button {
    width: 100%;
  }

  .landing-metrics {
    grid-template-columns: 1fr;
  }

  .landing-events-header {
    flex-direction: column;
    align-items: flex-start;
  }

  .android-install-card {
    grid-template-columns: 1fr;
    gap: 8px;
    padding: 25px 20px 18px;
  }

  .android-install-art {
    min-height: 265px;
  }

  .android-install-copy h2 {
    font-size: clamp(1.75rem, 8vw, 2.35rem);
  }

  .landing-hero,
  .android-install-card,
  .landing-events {
    min-width: 0;
  }

  .landing-hero p,
  .android-install-copy p,
  .event-card p {
    overflow-wrap: anywhere;
  }

  .landing-actions button,
  .link-button,
  .android-install-copy button {
    min-height: 44px;
  }

  .event-card {
    min-height: 0;
    padding: 18px;
  }
}

@media (max-width: 430px) {
  .landing-hero {
    padding: 18px 14px;
    border-radius: 14px;
  }

  .landing-hero h1 {
    font-size: clamp(2rem, 10vw, 2.8rem);
    overflow-wrap: anywhere;
  }

  .landing-events-header h2 {
    font-size: 1.5rem;
  }

  .android-install-card {
    padding: 20px 15px 16px;
  }

  .android-install-art {
    min-height: 235px;
  }
}

@media (max-width: 560px) {
  .home-landing .home-address-form .address-form-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .home-landing .home-address-form .address-input-wrap {
    border-right: 0;
  }

  .home-landing .home-address-form .address-form-row > button {
    min-height: 56px;
  }

  .home-landing .home-address-form label {
    padding: 9px 14px 7px;
    font-size: 0.9rem;
  }

  .home-landing .home-address-form .address-input-wrap {
    min-height: 64px;
  }

  .home-landing .home-address-form .address-input-wrap input {
    min-width: 0;
    min-height: 62px;
    font-size: 1.15rem;
  }

  .home-landing .home-address-form .address-input-wrap input::placeholder {
    font-size: 0.95rem;
  }

  .home-landing .home-address-form .address-form-foot {
    min-height: 42px;
    padding: 7px 12px;
    font-size: 0.8rem;
  }
}

@media (max-width: 900px) {
  .landing-announcement-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .landing-announcement-slide {
    grid-template-columns: minmax(200px, 0.7fr) minmax(0, 1.3fr);
  }
}

@media (max-width: 560px) {
  .landing-announcements,
  .mobile-install-card {
    margin-top: 30px;
  }

  .landing-announcements-header {
    align-items: center;
    gap: 12px;
  }

  .landing-announcement-slide {
    grid-template-columns: minmax(0, 1fr);
  }

  .announcement-slide-image,
  .announcement-slide-art {
    aspect-ratio: 16 / 10;
    min-height: 0;
    max-height: none;
  }

  .announcement-slide-art::before {
    width: 190px;
  }

  .announcement-slide-art::after {
    width: 140px;
  }

  .announcement-slide-content {
    padding: 22px 18px 18px;
  }

  .landing-announcement-slide .landing-announcement-meta {
    font-size: 0.72rem;
  }

  .landing-announcement-slide h3 {
    margin-top: 18px;
    font-size: 2rem;
  }

  .landing-announcement-slide p {
    margin-top: 12px;
    font-size: 1rem;
  }

  .announcement-slide-footer {
    margin-top: 22px;
    padding-top: 14px;
    font-size: 0.62rem;
  }

  .announcement-caption {
    font-size: 0.88rem;
  }

  .mobile-install-card {
    min-height: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    padding: 24px 18px 26px;
  }

  .mobile-install-copy h2 {
    max-width: 12ch;
    font-size: clamp(2rem, 10vw, 2.35rem);
    line-height: 1.02;
  }

  .mobile-install-copy > p:not(.mobile-install-message) {
    font-size: 0.96rem;
  }

  .mobile-install-button {
    width: 100%;
    box-sizing: border-box;
    min-height: 54px;
  }

  .app-reward-dialog {
    padding: 38px 21px 24px;
  }

  .mobile-install-art {
    min-height: 220px;
  }

  .mobile-install-phone-animation {
    height: auto;
    max-width: 100%;
  }

  .mobile-install-orbit {
    width: 190px;
  }

  .landing-intro {
    gap: 14px;
    margin-bottom: 32px;
    padding: 24px 18px;
  }

  .landing-intro h1 {
    font-size: clamp(2.45rem, 12vw, 3.5rem);
  }

  .landing-intro > p {
    font-size: 1rem;
  }

  .landing-intro-action {
    width: 100%;
    justify-content: space-between;
  }

  .landing-partnerships {
    margin-bottom: 30px;
    padding: 14px 0 11px;
  }

  .landing-partnerships-heading {
    justify-content: center;
    margin: 0 14px 11px;
  }

  .partnership-marquee-group {
    gap: 10px;
    padding: 0 10px;
  }

  .partnership-logo-card {
    min-width: 104px;
    min-height: 88px;
    flex-basis: clamp(104px, 30vw, 130px);
  }

  .partnership-logo-card img {
    height: 58px;
  }

  .landing-section-heading {
    grid-template-columns: 1fr;
    gap: 14px;
  }

  .landing-feature-grid,
  .roadmap-track {
    grid-template-columns: 1fr;
  }

  .landing-feature-grid article {
    min-height: 0;
  }

  .landing-feature-grid article > strong {
    margin-top: 24px;
  }

  .roadmap-track {
    gap: 0;
  }

  .roadmap-stage {
    min-height: 0;
    padding: 26px 0 18px;
    border-right: 0;
    border-bottom: 1px solid rgba(160, 177, 181, 0.16);
  }

  .roadmap-stage:not(:nth-child(2n)) {
    margin-right: 0;
    border-right: 0;
  }

  .roadmap-stage:nth-child(-n+2) {
    border-bottom: 0;
  }

  .roadmap-stage:nth-child(n+3) {
    padding-top: 26px;
  }

  .cobra-token-launch {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .cobra-token-launch > b {
    justify-self: start;
  }
  .cobra-referral-rewards { grid-template-columns: 1fr; gap: 10px; }
}

@media (min-width: 761px) and (max-width: 900px) {
  .landing-announcement-slide {
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  }

  .announcement-slide-content {
    padding: 24px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .landing-announcement-slide {
    animation: none;
  }
}
.banned-access-shell {
  position: fixed;
  z-index: 10000;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 18px;
  overflow-y: auto;
  background: rgba(3, 5, 11, 0.78);
  backdrop-filter: blur(5px);
  color: #f6f5ef;
}

.banned-access-backdrop {
  width: min(100%, 476px);
  margin: auto;
}

.banned-access-card {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 28px 26px;
  border: 1px solid rgba(255, 86, 28, 0.78);
  border-radius: 18px;
  background:
    radial-gradient(ellipse at 50% 15%, rgba(120, 26, 13, 0.25), transparent 48%),
    linear-gradient(180deg, rgba(15, 11, 15, 0.99), rgba(8, 8, 13, 0.99));
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.72), 0 0 24px rgba(255, 67, 19, 0.15), inset 0 0 0 1px rgba(255, 124, 54, 0.1);
  text-align: center;
}

.banned-access-crest {
  position: relative;
  display: grid;
  place-items: center;
  width: 156px;
  height: 156px;
  margin: -80px 0 8px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 61, 25, 0.25), rgba(14, 8, 12, 0.08) 68%);
  filter: drop-shadow(0 10px 24px rgba(239, 51, 22, 0.28));
}

.banned-access-crest::before {
  position: absolute;
  inset: 8px;
  border: 7px solid #ec321f;
  border-radius: 50%;
  box-shadow: 0 0 0 4px rgba(10, 8, 11, 0.9), inset 0 0 16px rgba(255, 48, 25, 0.18), 0 0 16px rgba(255, 58, 28, 0.38);
  content: '';
}

.banned-access-crest img {
  width: 112px;
  height: 112px;
  border-radius: 50%;
  object-fit: cover;
}

.task-center-market-page {
  display: block;
  max-width: 1180px;
}

.task-center-page {
  display: grid;
  gap: 20px;
  padding-bottom: 64px;
}

.task-center-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.task-center-header h1 {
  margin: 10px 0 8px;
  color: #edf4f4;
  font-size: clamp(2rem, 5vw, 4rem);
  line-height: 0.95;
}

.task-center-header h1 em { color: #89f0b1; font-style: normal; }
.task-center-header p { margin: 0; color: #91a0a4; }
.task-total { min-width: 190px; padding: 18px; border: 1px solid rgba(143, 224, 170, .24); background: rgba(91, 177, 126, .08); border-radius: 12px; }
.task-total span, .task-label { color: #78d99d; font: 700 .68rem 'DM Mono', monospace; letter-spacing: .12em; }
.task-total strong { display: block; margin-top: 6px; color: white; font-size: 1.8rem; }
.task-total small { font-size: .68rem; color: #91a0a4; }

.task-login-panel, .daily-login-card, .task-mission-panel {
  border: 1px solid rgba(174, 195, 199, .14);
  border-radius: 16px;
  background: rgba(7, 18, 19, .92);
  box-shadow: 0 18px 50px rgba(0, 0, 0, .18);
}

.task-login-panel { padding: 38px; text-align: center; }
.task-login-panel span { color: #78d99d; font: 700 .68rem 'DM Mono', monospace; letter-spacing: .12em; }
.task-login-panel h2 { margin: 12px 0 8px; font-size: 2rem; }
.task-login-panel p { color: #91a0a4; }
.task-login-panel button, .daily-login-card button, .task-mission-row button {
  min-height: 42px; border: 0; border-radius: 8px; background: #8ff0b1; color: #092019;
  font: 800 .72rem 'DM Mono', monospace; letter-spacing: .06em; cursor: pointer; transition: transform .18s ease, opacity .18s ease;
}
.task-login-panel button:hover, .daily-login-card button:hover, .task-mission-row button:hover { transform: translateY(-1px); }
button:disabled { opacity: .55; cursor: not-allowed; transform: none !important; }

.daily-login-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(150px, .25fr);
  gap: 24px;
  align-items: center;
  padding: 28px;
}
.daily-login-copy h2, .task-section-head h2 { margin: 7px 0 6px; font-size: 1.35rem; }
.daily-login-copy p { max-width: 620px; margin: 0; color: #91a0a4; line-height: 1.55; }
.streak-score { display: flex; gap: 12px; }
.streak-score span { min-width: 96px; padding: 12px; border-radius: 10px; background: rgba(141, 240, 177, .07); text-align: center; color: #dff9e8; font-size: 1.8rem; font-weight: 800; }
.streak-score small { display: block; color: #819096; font-size: .58rem; }
.daily-login-card button { padding: 0 18px; }
.task-center-error { margin: 0; padding: 12px 14px; border: 1px solid rgba(255, 112, 112, .28); border-radius: 8px; background: rgba(255, 72, 72, .08); color: #ffc3c3; }

.task-mission-panel { overflow: hidden; }
.task-section-head { display: flex; align-items: center; justify-content: space-between; padding: 22px 24px; border-bottom: 1px solid rgba(174, 195, 199, .1); }
.task-section-head span:last-child { color: #819096; font: 700 .65rem 'DM Mono', monospace; letter-spacing: .08em; }
.task-mission-row { display: grid; grid-template-columns: 42px minmax(0, 1fr) 120px 130px; gap: 16px; align-items: center; padding: 18px 24px; border-bottom: 1px solid rgba(174, 195, 199, .08); }
.task-mission-row:last-child { border-bottom: 0; }
.task-status-icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: rgba(143, 240, 177, .1); color: #8ff0b1; font-weight: 800; }
.task-mission-row strong { color: #edf4f4; }
.task-mission-row p { margin: 4px 0 0; color: #819096; font-size: .86rem; }
.task-mission-row > span { color: #8ff0b1; font: 700 .72rem 'DM Mono', monospace; text-align: right; }
.task-mission-row button { padding: 0 12px; }

@media (max-width: 760px) {
  .task-center-header, .daily-login-card { align-items: stretch; flex-direction: column; display: grid; grid-template-columns: 1fr; }
  .daily-login-card { grid-template-columns: 1fr; }
  .task-total { min-width: 0; }
  .streak-score span { flex: 1; }
  .task-mission-row { grid-template-columns: 42px 1fr; }
  .task-mission-row > span { grid-column: 2; text-align: left; }
  .task-mission-row button { grid-column: 2; }
  .task-proof-form { grid-column: 1 / -1; }
}

.banned-access-slash {
  position: absolute;
  top: 50%;
  left: 3px;
  width: 150px;
  height: 9px;
  border: 1px solid #ff6d43;
  border-radius: 9px;
  background: linear-gradient(180deg, #ff4d31, #c9151d);
  box-shadow: 0 0 8px rgba(255, 44, 27, 0.8);
  transform: rotate(-48deg);
}

.banned-access-alert {
  position: absolute;
  right: 17px;
  bottom: 1px;
  display: grid;
  width: 38px;
  height: 34px;
  place-items: center;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  background: #e72c21;
  color: #fff3e8;
  font-size: 18px;
  font-weight: 900;
  padding-top: 9px;
  filter: drop-shadow(0 0 6px rgba(255, 53, 30, 0.7));
}

.banned-access-card h1 {
  margin: 0;
  color: #f6f3f1;
  font-family: Manrope, sans-serif;
  font-size: clamp(2.5rem, 8vw, 3.65rem);
  font-style: italic;
  line-height: 1;
  letter-spacing: -0.07em;
  font-weight: 900;
  text-transform: none;
}

.banned-access-card h1 span {
  color: #f33c25;
}

.banned-access-subline {
  margin: 0;
  color: #f3efeb;
  font-size: 1.24rem;
  font-weight: 600;
  text-transform: none;
}

.banned-access-subline strong {
  color: #ff5b24;
  font-size: 1.3rem;
  font-weight: 800;
}

.banned-access-panel {
  width: 100%;
  display: grid;
  gap: 8px;
  margin-top: 8px;
  padding: 14px 16px;
  border: 1px solid rgba(203, 54, 37, 0.5);
  border-radius: 12px;
  background: rgba(39, 13, 17, 0.48);
  box-shadow: inset 0 0 0 1px rgba(255, 194, 137, 0.04);
  text-align: left;
}

.banned-access-panel-header {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #ff443d;
  font-size: 0.86rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.banned-access-warning {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 2px solid currentColor;
  font-size: 0.9rem;
  font-weight: 900;
}

.banned-access-panel p {
  margin: 0;
  color: #f0e9e7;
  font-size: 0.96rem;
  line-height: 1.5;
}

.banned-signout-button {
  display: flex;
  width: 100%;
  min-height: 54px;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 8px;
  border: none;
  border-radius: 28px;
  background: linear-gradient(180deg, #f13527 0%, #ca241e 100%);
  color: white;
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.18s ease, box-shadow 0.18s ease;
  box-shadow: 0 10px 24px rgba(214, 42, 31, 0.3);
}

.banned-signout-button:hover {
  transform: translateY(-1px);
  box-shadow: 0 16px 32px rgba(214, 61, 31, 0.4);
}

.banned-signout-icon {
  font-size: 1.35rem;
  line-height: 1;
}

@media (max-width: 640px) {
  .banned-access-backdrop {
    width: min(100%, 420px);
  }

  .banned-access-card {
    padding: 24px 18px 20px;
  }

  .banned-access-crest {
    width: 132px;
    height: 132px;
    margin-top: -70px;
  }

  .banned-access-crest img {
    width: 94px;
    height: 94px;
  }
}
</style>
