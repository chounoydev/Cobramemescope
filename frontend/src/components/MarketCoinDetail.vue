<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ColorType, createChart, CrosshairMode, LineStyle, PriceScaleMode, type AutoscaleInfo, type IChartApi, type IPriceLine, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts'
import TokenLogo from './TokenLogo.vue'
import MarketTradePanel from './MarketTradePanel.vue'
import type { MarketChartInterval, TrendingMemecoin, TrendingMemecoinDetails } from '../lib/api'
import { fetchTrendingMemecoinDetails } from '../lib/api'
import { currencyOptions, currencyRates, formatCurrency, selectedCurrency } from '../lib/currency'

const props = defineProps<{ coin: TrendingMemecoin | null }>()
const emit = defineEmits<{
  close: []
  scan: [address: string]
}>()

type ChartPoint = TrendingMemecoinDetails['chart']['points'][number]
type LiveChartHistory = Record<MarketChartInterval, ChartPoint[]>
type ChartRange = '1h' | '1d' | '1w' | '1m' | '3m' | '6m' | '1y' | 'launch' | 'all'
type ChartDrawingTool = 'cursor' | 'crosshair' | 'trendline' | 'horizontal'
type ChartAnchor = { timestamp: number; priceUsd: number }
type ChartDrawing = { id: number; type: 'horizontal'; priceUsd: number }
  | { id: number; type: 'trendline'; start: ChartAnchor; end: ChartAnchor }
type ChartPointerPosition = ChartAnchor
const maxCandlePriceRangeRatio = 1_000
const maxRecentCandleToSpotRatio = 1_000

function isUsableChartPoint(point: ChartPoint, interval: MarketChartInterval, livePrice: number | null) {
  const prices = [point.open, point.high, point.low, point.close, point.priceUsd]
  if (!Number.isFinite(point.timestamp) || point.timestamp <= 0
    || prices.some((price) => !Number.isFinite(price) || price <= 0)) return false
  if (!Number.isFinite(point.volumeUsd) || point.volumeUsd < 0) return false
  if (point.high < Math.max(point.open, point.close) || point.low > Math.min(point.open, point.close)) return false
  const rangeRatio = point.high / point.low
  if (!Number.isFinite(rangeRatio) || rangeRatio > maxCandlePriceRangeRatio) return false
  if (!livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return true
  const intervalMs = chartIntervalSeconds[interval] * 1000
  const isRecent = point.timestamp + intervalMs >= Date.now() - intervalMs * 3
  return !isRecent || (point.high <= livePrice * maxRecentCandleToSpotRatio
    && point.low >= livePrice / maxRecentCandleToSpotRatio)
}

function chartTokenKey(coin: TrendingMemecoin | null) {
  if (!coin) return null
  const address = coin.chainId === 'solana' ? coin.address : coin.address.toLowerCase()
  return `${coin.chainId}:${address}`
}

const details = ref<TrendingMemecoinDetails | null>(null)
const loading = ref(false)
const error = ref('')
const priceUpdateError = ref('')
const lastPriceUpdateAt = ref<number | null>(null)
const pricePulse = ref('')
const copied = ref(false)
const chartIntervalGroups: { label: string; intervals: { value: MarketChartInterval; label: string }[] }[] = [
  { label: 'SEC', intervals: [{ value: '5s', label: '5S' }, { value: '15s', label: '15S' }, { value: '30s', label: '30S' }] },
  { label: 'MIN', intervals: [{ value: '1m', label: '1M' }, { value: '5m', label: '5M' }, { value: '15m', label: '15M' }, { value: '30m', label: '30M' }] },
  { label: 'HOUR', intervals: [{ value: '1h', label: '1H' }, { value: '2h', label: '2H' }, { value: '3h', label: '3H' }, { value: '5h', label: '5H' }, { value: '8h', label: '8H' }] },
  { label: 'DAY', intervals: [{ value: '1d', label: '1D' }] },
  { label: 'WEEK', intervals: [{ value: '1w', label: '1W' }] },
  { label: 'MONTH', intervals: [{ value: '1mo', label: '1MO' }] },
]
const chartIntervals = chartIntervalGroups.flatMap(({ intervals }) => intervals)
const chartRanges: { value: ChartRange; label: string }[] = [
  { value: '1h', label: '1H' },
  { value: '1d', label: '1D' },
  { value: '1w', label: '1W' },
  { value: '1m', label: '1M' },
  { value: '3m', label: '3M' },
  { value: '6m', label: '6M' },
  { value: '1y', label: '1Y' },
  { value: 'launch', label: 'LAUNCH' },
  { value: 'all', label: 'ALL' },
]
const chartRangeSeconds: Record<Exclude<ChartRange, 'all' | 'launch'>, number> = {
  '1h': 3_600,
  '1d': 86_400,
  '1w': 604_800,
  '1m': 2_592_000,
  '3m': 7_776_000,
  '6m': 15_552_000,
  '1y': 31_536_000,
}
const chartIntervalStorageKey = 'memescope-market-chart-interval-v1'
const liveChartHistoryStoragePrefix = 'memescope-market-live-chart-v1:'
const liveChartHistoryIndexKey = 'memescope-market-live-chart-index-v1'
const maxTrackedLiveChartTokens = 20
const liveChartPointLimits: Record<MarketChartInterval, number> = {
  '5s': 60,
  '15s': 60,
  '30s': 60,
  '1m': 60,
  '5m': 60,
  '15m': 96,
  '30m': 48,
  '1h': 192,
  '2h': 96,
  '3h': 64,
  '5h': 39,
  '8h': 24,
  '1d': 370,
  '1w': 52,
  '1mo': 12,
}

function emptyLiveChartHistory(): LiveChartHistory {
  return {
    '5s': [], '15s': [], '30s': [],
    '1m': [], '5m': [], '15m': [], '30m': [],
    '1h': [], '2h': [], '3h': [], '5h': [], '8h': [],
    '1d': [], '1w': [], '1mo': [],
  }
}

function readSavedChartInterval(): MarketChartInterval {
  try {
    const savedInterval = localStorage.getItem(chartIntervalStorageKey)
    return chartIntervals.find(({ value }) => value === savedInterval)?.value || '1m'
  } catch (storageError) {
    console.warn('Could not read the saved market chart interval:', storageError)
    return '1m'
  }
}

type IndicatorValue = { index: number; value: number }
type IndicatorCoordinate = { x: number; y: number }

function calculateSimpleMovingAverage(points: ChartPoint[], period: number): IndicatorValue[] {
  if (points.length < period) return []
  const values: IndicatorValue[] = []
  let sum = 0
  for (let index = 0; index < points.length; index += 1) {
    sum += points[index]!.close
    if (index >= period) sum -= points[index - period]!.close
    if (index >= period - 1) values.push({ index, value: sum / period })
  }
  return values
}

function calculateExponentialMovingAverage(points: ChartPoint[], period: number): IndicatorValue[] {
  if (points.length < period) return []
  const values: IndicatorValue[] = []
  const multiplier = 2 / (period + 1)
  let average = points.slice(0, period).reduce((sum, point) => sum + point.close, 0) / period
  for (let index = period - 1; index < points.length; index += 1) {
    if (index > period - 1) average = (points[index]!.close - average) * multiplier + average
    values.push({ index, value: average })
  }
  return values
}

function calculateRelativeStrengthIndex(points: ChartPoint[], period = 14): IndicatorValue[] {
  if (points.length <= period) return []
  let averageGain = 0
  let averageLoss = 0
  for (let index = 1; index <= period; index += 1) {
    const change = points[index]!.close - points[index - 1]!.close
    averageGain += Math.max(change, 0) / period
    averageLoss += Math.max(-change, 0) / period
  }

  const rsiValue = () => averageGain === 0 && averageLoss === 0
    ? 50
    : averageLoss === 0
      ? 100
      : 100 - 100 / (1 + averageGain / averageLoss)
  const values: IndicatorValue[] = [{ index: period, value: rsiValue() }]
  for (let index = period + 1; index < points.length; index += 1) {
    const change = points[index]!.close - points[index - 1]!.close
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period
    values.push({ index, value: rsiValue() })
  }
  return values
}

const selectedInterval = ref<MarketChartInterval>(readSavedChartInterval())
const chartRefreshKey = ref(0)
const liveChartHistory = ref<LiveChartHistory>(emptyLiveChartHistory())
const chartStyle = ref<'candles' | 'line'>('candles')
const selectedChartRange = ref<ChartRange>('all')
const chartMetric = ref<'price' | 'marketCap'>('price')
const chartScaleMode = ref<'linear' | 'log'>('log')
const chartPanelRef = ref<HTMLElement | null>(null)
const chartContainerRef = ref<HTMLDivElement | null>(null)
const isChartFullscreen = ref(false)
const chartToolError = ref('')
const chartDrawingTool = ref<ChartDrawingTool>('cursor')
const chartDrawings = ref<ChartDrawing[]>([])
const chartUndoStack = ref<ChartDrawing[][]>([])
const chartRedoStack = ref<ChartDrawing[][]>([])
const pendingTrendlineStart = ref<ChartAnchor | null>(null)
const showSma20 = ref(true)
const showEma50 = ref(false)
const showRsi14 = ref(false)
const cachedHolderCount = ref<number | null>(null)
const cachedHolderCountSource = ref<string | null>(null)
const selectedHolderAddress = ref<string | null>(null)
const holderMapOpen = ref(false)
let holderCountCacheKey: string | null = null
let activeRequest: AbortController | null = null
let pricePulseTimer: number | undefined
let activeTokenKey: string | null = null
let nextChartDrawingId = 0
let chartApi: IChartApi | null = null
let candleChartSeries: ISeriesApi<'Candlestick'> | null = null
let lineChartSeries: ISeriesApi<'Line'> | null = null
let volumeChartSeries: ISeriesApi<'Histogram'> | null = null
let chartDrawingLineSeries = new Map<number, ISeriesApi<'Line'>>()
let chartDrawingPriceLines = new Map<number, { series: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>; line: IPriceLine }>()
let smaChartSeries: ISeriesApi<'Line'> | null = null
let emaChartSeries: ISeriesApi<'Line'> | null = null
let lastChartViewKey: string | null = null

const chartIntervalSeconds: Record<MarketChartInterval, number> = {
  '5s': 5,
  '15s': 15,
  '30s': 30,
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '3h': 10800,
  '5h': 18000,
  '8h': 28800,
  '1d': 86400,
  '1w': 604800,
  '1mo': 2_592_000,
}

watch(selectedInterval, (interval) => {
  try {
    localStorage.setItem(chartIntervalStorageKey, interval)
  } catch (storageError) {
    console.warn('Could not save the market chart interval:', storageError)
  }
})

function addLivePriceSample(
  price: number | null | undefined,
  marketCapUsd: number | null | undefined = null,
  timestamp = Date.now(),
) {
  if (price === null || price === undefined || !Number.isFinite(price) || price <= 0 || !activeTokenKey) return
  const validMarketCap = marketCapUsd !== null && marketCapUsd !== undefined
    && Number.isFinite(marketCapUsd) && marketCapUsd > 0
    ? marketCapUsd
    : null
  for (const { value: interval } of chartIntervals) {
    const bucket = intervalBucket(timestamp, interval)
    const points = liveChartHistory.value[interval]
    const latest = points.at(-1)
    if (latest?.timestamp === bucket) {
      latest.high = Math.max(latest.high, price)
      latest.low = Math.min(latest.low, price)
      latest.close = price
      latest.priceUsd = price
      if (validMarketCap !== null) latest.marketCapUsd = validMarketCap
    } else {
      points.push({
        timestamp: bucket,
        open: price,
        high: price,
        low: price,
        close: price,
        priceUsd: price,
        volumeUsd: 0,
        marketCapUsd: validMarketCap,
      })
      if (points.length > liveChartPointLimits[interval]) points.shift()
    }
  }
  saveLiveChartHistory(activeTokenKey)
}

function intervalBucket(timestamp: number, interval: MarketChartInterval) {
  if (interval === '1mo') {
    const date = new Date(timestamp)
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
  }
  if (interval === '1w') {
    const date = new Date(timestamp)
    date.setUTCHours(0, 0, 0, 0)
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
    return date.getTime()
  }
  const bucketMs = chartIntervalSeconds[interval] * 1000
  return Math.floor(timestamp / bucketMs) * bucketMs
}

function liveChartHistoryStorageKey(tokenKey: string) {
  return `${liveChartHistoryStoragePrefix}${encodeURIComponent(tokenKey)}`
}

function isChartPoint(value: unknown): value is ChartPoint {
  if (typeof value !== 'object' || value === null) return false
  const point = value as Partial<ChartPoint>
  return [point.timestamp, point.open, point.high, point.low, point.close, point.priceUsd, point.volumeUsd]
    .every((field) => typeof field === 'number' && Number.isFinite(field))
    && point.timestamp! > 0
    && point.open! > 0
    && point.high! > 0
    && point.low! > 0
    && point.close! > 0
    && point.priceUsd! > 0
    && point.volumeUsd! >= 0
    && (point.marketCapUsd === undefined || point.marketCapUsd === null
      || (Number.isFinite(point.marketCapUsd) && point.marketCapUsd > 0))
}

function readLiveChartHistory(tokenKey: string): LiveChartHistory {
  try {
    const savedHistory = localStorage.getItem(liveChartHistoryStorageKey(tokenKey))
    if (!savedHistory) return emptyLiveChartHistory()
    const parsed: unknown = JSON.parse(savedHistory)
    if (typeof parsed !== 'object' || parsed === null) {
      console.warn('Saved market chart history was invalid and has been ignored.')
      return emptyLiveChartHistory()
    }
    const storedHistory = parsed as Partial<Record<MarketChartInterval, unknown>>
    const history = emptyLiveChartHistory()
    for (const { value: interval } of chartIntervals) {
      const points = storedHistory[interval]
      if (Array.isArray(points)) {
        history[interval] = points.filter(isChartPoint).slice(-liveChartPointLimits[interval])
      }
    }
    return history
  } catch (storageError) {
    console.warn('Could not read saved market chart history:', storageError)
    return emptyLiveChartHistory()
  }
}

function registerLiveChartToken(tokenKey: string) {
  try {
    const storageKey = liveChartHistoryStorageKey(tokenKey)
    const savedIndex = localStorage.getItem(liveChartHistoryIndexKey)
    let trackedKeys: string[] = []
    if (savedIndex) {
      const parsed: unknown = JSON.parse(savedIndex)
      if (Array.isArray(parsed)) trackedKeys = parsed.filter((key): key is string => typeof key === 'string')
      else console.warn('Saved market chart index was invalid and has been ignored.')
    }
    trackedKeys = [...trackedKeys.filter((key) => key !== storageKey), storageKey]
    while (trackedKeys.length > maxTrackedLiveChartTokens) {
      const oldestKey = trackedKeys.shift()
      if (oldestKey) localStorage.removeItem(oldestKey)
    }
    localStorage.setItem(liveChartHistoryIndexKey, JSON.stringify(trackedKeys))
  } catch (storageError) {
    console.warn('Could not update the saved market chart index:', storageError)
  }
}

function saveLiveChartHistory(tokenKey: string) {
  try {
    localStorage.setItem(liveChartHistoryStorageKey(tokenKey), JSON.stringify(liveChartHistory.value))
  } catch (storageError) {
    console.warn('Could not save market chart history:', storageError)
  }
}

function mergeLiveSamples(historical: ChartPoint[], observed: ChartPoint[]) {
  const candles = new Map(historical.map((point) => [point.timestamp, { ...point }]))
  for (const sample of observed) {
    const candle = candles.get(sample.timestamp)
    if (candle) {
      candle.high = Math.max(candle.high, sample.high)
      candle.low = Math.min(candle.low, sample.low)
      candle.close = sample.close
      candle.priceUsd = sample.close
      if (sample.marketCapUsd !== undefined && sample.marketCapUsd !== null) {
        candle.marketCapUsd = sample.marketCapUsd
      }
    } else {
      candles.set(sample.timestamp, sample)
    }
  }
  return [...candles.values()].sort((left, right) => left.timestamp - right.timestamp)
}

watch(() => [chartTokenKey(props.coin), selectedInterval.value, chartRefreshKey.value] as const, async ([key, interval], previous, onCleanup) => {
  activeRequest?.abort()
  const isNewToken = key !== activeTokenKey
  const isNewInterval = interval !== previous?.[1]
  if (isNewToken) {
    activeTokenKey = key
    liveChartHistory.value = key ? readLiveChartHistory(key) : emptyLiveChartHistory()
    chartDrawings.value = []
    chartUndoStack.value = []
    chartRedoStack.value = []
    chartDrawingTool.value = 'cursor'
    pendingTrendlineStart.value = null
    chartMetric.value = 'price'
    selectedChartRange.value = 'launch'
    if (key) registerLiveChartToken(key)
    lastPriceUpdateAt.value = null
    addLivePriceSample(props.coin?.priceUsd, props.coin?.marketCapUsd)
  }
  if (key !== holderCountCacheKey) {
    holderCountCacheKey = key
    cachedHolderCount.value = null
    cachedHolderCountSource.value = null
  }
  if (isNewToken) details.value = null
  else if (isNewInterval && details.value) {
    details.value = { ...details.value, chart: { interval, points: [] } }
  }
  error.value = ''
  priceUpdateError.value = ''
  if (isNewToken) {
    pricePulse.value = ''
    copied.value = false
    holderMapOpen.value = false
    selectedHolderAddress.value = null
  }
  if (!key || !props.coin) {
    loading.value = false
    return
  }

  const controller = new AbortController()
  activeRequest = controller
  let refreshTimer: number | undefined
  let refreshInFlight = false
  let visibilityChangeHandler: (() => void) | undefined
  onCleanup(() => {
    controller.abort()
    if (refreshTimer !== undefined) window.clearInterval(refreshTimer)
    if (visibilityChangeHandler) document.removeEventListener('visibilitychange', visibilityChangeHandler)
  })

  const refreshDetails = async (initial: boolean) => {
    if (refreshInFlight || controller.signal.aborted || !props.coin) return
    if (document.hidden) return
    refreshInFlight = true
    if (initial && (isNewToken || isNewInterval)) loading.value = true
    try {
      const latest = await fetchTrendingMemecoinDetails(props.coin.chainId, props.coin.address, interval, controller.signal)
      if (controller.signal.aborted) return
      const previousPrice = details.value?.market.priceUsd
      const latestPrice = latest.market.priceUsd
      const currentChart = details.value?.chart
      const shouldKeepProviderHistory = currentChart?.interval === interval
        && currentChart.historySource?.includes('gecko-terminal')
        && !latest.chart.historySource?.includes('gecko-terminal')
      const latestDetails = shouldKeepProviderHistory
        ? { ...latest, chart: currentChart }
        : latest
      details.value = latestDetails
      error.value = ''
      addLivePriceSample(latest.market.priceUsd, latest.market.marketCapUsd)
      lastPriceUpdateAt.value = Date.now()
      priceUpdateError.value = ''
      if (latest.market.holderCount !== null) {
        cachedHolderCount.value = latest.market.holderCount
        cachedHolderCountSource.value = latest.market.holderCountSource
      }
      if (!initial && previousPrice !== null && previousPrice !== undefined && latestPrice !== null
        && latestPrice !== previousPrice) {
        pricePulse.value = latestPrice > previousPrice ? 'price-up' : 'price-down'
        if (pricePulseTimer !== undefined) window.clearTimeout(pricePulseTimer)
        pricePulseTimer = window.setTimeout(() => { pricePulse.value = '' }, 1200)
      }
    } catch (requestError) {
      if (!controller.signal.aborted) {
        const message = requestError instanceof Error ? requestError.message : 'Live price update failed.'
        const hasLiveFallback = props.coin?.priceUsd !== null
          && props.coin?.priceUsd !== undefined
          && Number.isFinite(props.coin.priceUsd)
          && props.coin.priceUsd > 0
        if (hasLiveFallback) {
          error.value = ''
          priceUpdateError.value = ''
        } else if (initial) {
          error.value = message
        } else {
          priceUpdateError.value = message
        }
      }
    } finally {
      refreshInFlight = false
      if (initial && (isNewToken || isNewInterval) && !controller.signal.aborted) loading.value = false
    }
  }

  visibilityChangeHandler = () => {
    if (!document.hidden) void refreshDetails(false)
  }
  document.addEventListener('visibilitychange', visibilityChangeHandler)
  loading.value = isNewToken || isNewInterval
  await refreshDetails(true)
  if (!controller.signal.aborted) {
    refreshTimer = window.setInterval(() => { void refreshDetails(false) }, 5_000)
  }
}, { immediate: true })

watch(() => [props.coin?.priceUsd, props.coin?.marketCapUsd] as const, ([price, marketCap]) => {
  addLivePriceSample(price, marketCap)
})

onMounted(() => document.addEventListener('fullscreenchange', onFullscreenChange))

onUnmounted(() => {
  activeRequest?.abort()
  if (pricePulseTimer !== undefined) window.clearTimeout(pricePulseTimer)
  if (activeTokenKey) saveLiveChartHistory(activeTokenKey)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  destroyChart()
})

const historicalPoints = computed(() => details.value?.chart.interval === selectedInterval.value ? details.value.chart.points : [])
const usableHistoricalPoints = computed(() => historicalPoints.value.filter((point) =>
  isUsableChartPoint(point, selectedInterval.value, currentPriceUsd.value)))
const hasHistoricalChart = computed(() => usableHistoricalPoints.value.length > 0)
const hasProviderHistory = computed(() => details.value?.chart.historySource?.includes('gecko-terminal') ?? false)
const observedPoints = computed(() => liveChartHistory.value[selectedInterval.value])
const usableObservedPoints = computed(() => observedPoints.value.filter((point) =>
  isUsableChartPoint(point, selectedInterval.value, currentPriceUsd.value)))
const trackedHistoryStatus = computed(() => {
  const firstPoint = usableObservedPoints.value[0]
  if (!firstPoint) return 'Waiting for the first live quote. Tracked history is saved per token and timeframe.'
  const startedAt = new Date(firstPoint.timestamp).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `LOCAL TRACKING · ${usableObservedPoints.value.length} ${selectedIntervalLabel.value} candles since ${startedAt}.`
})
const chartHistoryStatus = computed(() => {
  if (details.value?.chart.historyStatus === 'tracked' && hasHistoricalChart.value) {
    const firstPoint = usableHistoricalPoints.value[0]?.timestamp ?? null
    const startLabel = firstPoint === null ? 'unknown date' : new Date(firstPoint).toLocaleDateString()
    return `SERVER TRACKING · ${usableHistoricalPoints.value.length} ${selectedIntervalLabel.value} candles from ${startLabel}. Sampled every 5 minutes; earlier prices cannot be backfilled.`
  }
  if (hasHistoricalChart.value) {
    const firstPoint = details.value?.chart.historyStartAt ?? usableHistoricalPoints.value[0]?.timestamp ?? null
    const launchAt = details.value?.market.pairCreatedAt ?? null
    const candleDuration = chartIntervalSeconds[selectedInterval.value] * 1000
    if (launchAt !== null && firstPoint !== null && firstPoint <= launchAt + candleDuration * 2) {
      return `HISTORY SINCE POOL LAUNCH · ${usableHistoricalPoints.value.length} ${selectedIntervalLabel.value} candles.`
    }
    const startLabel = firstPoint === null ? 'unknown date' : new Date(firstPoint).toLocaleDateString()
    const coverageNote = details.value?.chart.historyStatus === 'partial' || details.value?.chart.historyStatus === 'stale'
      ? ' · Older provider history is incomplete.'
      : launchAt === null ? '.' : ' · Older launch history was not returned.'
    return `PROVIDER HISTORY · ${usableHistoricalPoints.value.length} ${selectedIntervalLabel.value} candles from ${startLabel}${coverageNote}`
  }
  const historyStatus = details.value?.chart.historyStatus
  if (historyStatus === 'live-only' || ['5s', '15s', '30s'].includes(selectedInterval.value)) {
    return `${trackedHistoryStatus.value} Provider history starts at 1-minute resolution; select 1M or longer for launch history.`
  }
  if (historyStatus === 'rate-limited') {
    return `${trackedHistoryStatus.value} Provider is rate limited; local tracking continues while the chart retries.`
  }
  if (historyStatus === 'provider-unavailable') {
    return `${trackedHistoryStatus.value} Provider history is temporarily unavailable; local tracking continues while the chart retries.`
  }
  if (historyStatus === 'unsupported') {
    return `${trackedHistoryStatus.value} No OHLC provider is available for this network, so pre-tracking launch history cannot be backfilled.`
  }
  if (historyStatus === 'tracking-pending') {
    return `${trackedHistoryStatus.value} Server collection checks new pairs every 5 minutes and is waiting for the first snapshot.`
  }
  if (historyStatus === 'tracking-unavailable') {
    return `${trackedHistoryStatus.value} Server sync is unavailable; these saved candles remain on this browser. Shared history starts after the database schema and collector are deployed.`
  }
  if (historyStatus === 'no-data') {
    return `${trackedHistoryStatus.value} No provider candles are available for this pool yet.`
  }
  return `${trackedHistoryStatus.value} Waiting for provider history; local tracking continues.`
})
const chartHistorySourceLabel = computed(() => {
  const source = details.value?.chart.historySource
  if (source === 'server-tracking') return 'server 5-minute snapshots'
  if (source === 'gecko-terminal+server-tracking') return 'GeckoTerminal + server snapshots'
  return 'GeckoTerminal'
})
const points = computed(() => hasHistoricalChart.value
  ? mergeLiveSamples(usableHistoricalPoints.value, usableObservedPoints.value)
  : usableObservedPoints.value)
const discardedChartPointCount = computed(() => (details.value?.chart.filteredPointCount ?? 0)
  + historicalPoints.value.length - usableHistoricalPoints.value.length
  + observedPoints.value.length - usableObservedPoints.value.length)
const marketCapUsd = computed(() => details.value?.market.marketCapUsd ?? props.coin?.marketCapUsd ?? null)
const currentPriceUsd = computed(() => details.value?.market.priceUsd ?? props.coin?.priceUsd ?? null)
const marketCapAvailable = computed(() => marketCapUsd.value !== null && marketCapUsd.value > 0
  && currentPriceUsd.value !== null && currentPriceUsd.value > 0)
const chartMetricScale = computed(() => {
  const marketCap = marketCapUsd.value
  const price = currentPriceUsd.value
  return chartMetric.value === 'marketCap' && marketCap !== null && price !== null && price > 0
    ? marketCap / price
    : 1
})
const chartMetricLabel = computed(() => chartMetric.value === 'marketCap' ? 'MARKET CAP' : 'PRICE')
const chartMetricValue = computed(() => chartMetric.value === 'marketCap' && marketCapAvailable.value
  ? marketCapUsd.value
  : currentPriceUsd.value)
const listings = computed(() => details.value?.listings || [])
const selectedIntervalLabel = computed(() => chartIntervals.find((item) => item.value === selectedInterval.value)?.label || selectedInterval.value.toUpperCase())
function refreshChartTracking() {
  addLivePriceSample(currentPriceUsd.value, marketCapUsd.value)
  chartRefreshKey.value += 1
}

const visiblePoints = computed(() => {
  const range = selectedChartRange.value
  const launchAt = details.value?.market.pairCreatedAt ?? props.coin?.pairCreatedAt ?? null
  const cutoff = range === 'all'
    ? null
    : range === 'launch'
      ? launchAt
      : Date.now() - chartRangeSeconds[range]
  const intervalDuration = chartIntervalSeconds[selectedInterval.value] * 1000
  const metricScale = chartMetricScale.value
  return points.value
    .filter((point) => cutoff === null || point.timestamp + intervalDuration >= cutoff)
    .map((point) => {
      const scale = chartMetric.value === 'marketCap'
        && point.marketCapUsd !== undefined && point.marketCapUsd !== null
        && point.close > 0
        ? point.marketCapUsd / point.close
        : metricScale
      return {
        ...point,
        open: point.open * scale,
        high: point.high * scale,
        low: point.low * scale,
        close: point.close * scale,
        priceUsd: point.priceUsd * scale,
      }
    })
})
const latestChartCandle = computed(() => visiblePoints.value.at(-1) ?? null)
const latestChartChange = computed(() => {
  const candles = visiblePoints.value
  const latest = candles.at(-1)
  const previous = candles.at(-2)
  if (latest && previous && previous.close > 0) return ((latest.close - previous.close) / previous.close) * 100
  return change24h.value
})
const latestChartChangeIsPositive = computed(() => (latestChartChange.value ?? 0) >= 0)

function expandSparseAutoscaleRange(original: () => AutoscaleInfo | null) {
  const result = original()
  if (!result || visiblePoints.value.length > 10) return result
  const { minValue, maxValue } = result.priceRange
  const center = (minValue + maxValue) / 2
  const minimumRange = Math.abs(center) * 0.1
  if (!Number.isFinite(minimumRange) || maxValue - minValue >= minimumRange) return result
  return {
    ...result,
    priceRange: {
      minValue: center - minimumRange / 2,
      maxValue: center + minimumRange / 2,
    },
  }
}
function timestampFromChartTime(time: Time): number {
  if (typeof time === 'number') return time * 1000
  if (typeof time === 'string') return new Date(time).getTime()
  return Date.UTC(time.year, time.month - 1, time.day)
}

function chartPointerPosition(event: PointerEvent): ChartPointerPosition | null {
  const container = chartContainerRef.value
  const series = chartStyle.value === 'candles' ? candleChartSeries : lineChartSeries
  if (!container || !chartApi || !series || !visiblePoints.value.length) return null
  const bounds = container.getBoundingClientRect()
  const time = chartApi.timeScale().coordinateToTime(event.clientX - bounds.left)
  const displayPrice = series.coordinateToPrice(event.clientY - bounds.top)
  if (time === null || displayPrice === null) return null
  return {
    timestamp: timestampFromChartTime(time),
    priceUsd: displayPrice / chartMetricScale.value,
  }
}

function cloneChartDrawings(drawings: ChartDrawing[]) {
  return drawings.map((drawing) => drawing.type === 'horizontal'
    ? { ...drawing }
    : { ...drawing, start: { ...drawing.start }, end: { ...drawing.end } })
}

function commitChartDrawings(nextDrawings: ChartDrawing[]) {
  chartUndoStack.value.push(cloneChartDrawings(chartDrawings.value))
  chartRedoStack.value = []
  chartDrawings.value = nextDrawings
}

function selectChartDrawingTool(tool: ChartDrawingTool) {
  chartDrawingTool.value = chartDrawingTool.value === tool && tool !== 'cursor' ? 'cursor' : tool
  pendingTrendlineStart.value = null
  chartApi?.applyOptions({
    crosshair: { mode: chartDrawingTool.value === 'crosshair' ? CrosshairMode.Magnet : CrosshairMode.Normal },
  })
}

function onChartPointerDown(event: PointerEvent) {
  if (chartDrawingTool.value !== 'horizontal' && chartDrawingTool.value !== 'trendline') return
  const position = chartPointerPosition(event)
  if (!position) return
  event.preventDefault()
  event.stopPropagation()
  if (chartDrawingTool.value === 'horizontal') {
    commitChartDrawings([...chartDrawings.value, {
      id: nextChartDrawingId++,
      type: 'horizontal',
      priceUsd: position.priceUsd,
    }])
    return
  }
  if (!pendingTrendlineStart.value) {
    pendingTrendlineStart.value = { timestamp: position.timestamp, priceUsd: position.priceUsd }
    return
  }
  commitChartDrawings([...chartDrawings.value, {
    id: nextChartDrawingId++,
    type: 'trendline',
    start: pendingTrendlineStart.value,
    end: { timestamp: position.timestamp, priceUsd: position.priceUsd },
  }])
  pendingTrendlineStart.value = null
}

function undoChartDrawing() {
  const previous = chartUndoStack.value.pop()
  if (!previous) return
  chartRedoStack.value.push(cloneChartDrawings(chartDrawings.value))
  chartDrawings.value = previous
}

function redoChartDrawing() {
  const next = chartRedoStack.value.pop()
  if (!next) return
  chartUndoStack.value.push(cloneChartDrawings(chartDrawings.value))
  chartDrawings.value = next
}

function clearChartDrawings() {
  if (chartDrawings.value.length) commitChartDrawings([])
  pendingTrendlineStart.value = null
}

function onFullscreenChange() {
  isChartFullscreen.value = document.fullscreenElement === chartPanelRef.value
}

async function toggleChartFullscreen() {
  chartToolError.value = ''
  try {
    if (document.fullscreenElement === chartPanelRef.value) await document.exitFullscreen()
    else if (chartPanelRef.value) await chartPanelRef.value.requestFullscreen()
  } catch (fullscreenError) {
    chartToolError.value = fullscreenError instanceof Error ? fullscreenError.message : 'Fullscreen is unavailable.'
    console.warn('Could not toggle chart fullscreen:', fullscreenError)
  }
}

function selectChartMetric(metric: 'price' | 'marketCap') {
  if (metric === 'marketCap' && !marketCapAvailable.value) return
  chartMetric.value = metric
}

function selectChartScaleMode(mode: 'linear' | 'log') {
  chartScaleMode.value = mode
}

function indicatorX(index: number) {
  const lastIndex = visiblePoints.value.length - 1
  return lastIndex <= 0 ? 594 : 36 + (index / lastIndex) * 594
}

function indicatorLinePath(coordinates: IndicatorCoordinate[]) {
  if (coordinates.length < 2) return ''
  return coordinates.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
}

const sma20Values = computed(() => calculateSimpleMovingAverage(visiblePoints.value, 20))
const ema50Values = computed(() => calculateExponentialMovingAverage(visiblePoints.value, 50))
const rsi14Values = computed(() => calculateRelativeStrengthIndex(visiblePoints.value))
const rsi14Coordinates = computed(() => rsi14Values.value.map(({ index, value }) => ({
  x: indicatorX(index),
  y: 8 + ((100 - value) / 100) * 52,
})))
const rsi14Path = computed(() => indicatorLinePath(rsi14Coordinates.value))
const rsi14Value = computed(() => rsi14Values.value.at(-1)?.value ?? null)
const rsi14State = computed(() => rsi14Value.value === null
  ? 'WAITING FOR 15 POINTS'
  : rsi14Value.value >= 70 ? 'OVERBOUGHT ZONE'
    : rsi14Value.value <= 30 ? 'OVERSOLD ZONE'
      : 'NEUTRAL')

function toChartTime(timestamp: number): UTCTimestamp {
  return Math.floor(timestamp / 1000) as UTCTimestamp
}

function initializeChart(container: HTMLDivElement) {
  destroyChart()
  chartApi = createChart(container, {
    autoSize: true,
    height: 340,
    layout: {
      background: { type: ColorType.Solid, color: '#0d0f12' },
      textColor: '#26a69a',
      fontFamily: "'DM Mono', monospace",
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: '#252a30' },
      horzLines: { color: '#252a30' },
    },
    rightPriceScale: {
      borderColor: '#343a40',
      scaleMargins: { top: 0.1, bottom: 0.22 },
      mode: chartScaleMode.value === 'log' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    },
    timeScale: {
      borderColor: '#343a40',
      timeVisible: true,
      secondsVisible: ['5s', '15s', '30s'].includes(selectedInterval.value),
      rightOffset: 4,
      barSpacing: 8,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: '#68737d', style: LineStyle.Dashed, labelBackgroundColor: '#59666f' },
      horzLine: { color: '#68737d', style: LineStyle.Dashed, labelBackgroundColor: '#59666f' },
    },
    localization: { priceFormatter: formatChartPrice },
    handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  })

  candleChartSeries = chartApi.addCandlestickSeries({
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderUpColor: '#26a69a',
    borderDownColor: '#ef5350',
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
    priceFormat: { type: 'custom', minMove: 0.000000000001, formatter: formatChartPrice },
    autoscaleInfoProvider: expandSparseAutoscaleRange,
  })
  lineChartSeries = chartApi.addLineSeries({
    color: '#26a69a',
    lineWidth: 2,
    crosshairMarkerRadius: 3,
    priceFormat: { type: 'custom', minMove: 0.000000000001, formatter: formatChartPrice },
    autoscaleInfoProvider: expandSparseAutoscaleRange,
    visible: false,
  })
  volumeChartSeries = chartApi.addHistogramSeries({
    priceScaleId: 'volume',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  })
  chartApi.priceScale('volume').applyOptions({
    scaleMargins: { top: 0.8, bottom: 0 },
    visible: false,
  })
  smaChartSeries = chartApi.addLineSeries({
    color: '#f3c64e',
    lineWidth: 2,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: false,
  })
  emaChartSeries = chartApi.addLineSeries({
    color: '#55b8e4',
    lineWidth: 2,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: false,
  })
  lastChartViewKey = null
  updateChartData()
  refreshChartDrawings()
}

function updateChartData() {
  if (!chartApi || !candleChartSeries || !lineChartSeries || !volumeChartSeries || !smaChartSeries || !emaChartSeries) return
  const candles = visiblePoints.value.map((point) => ({
    time: toChartTime(point.timestamp),
    open: point.open,
    high: point.high,
    low: point.low,
    close: point.close,
  }))
  const line = visiblePoints.value.map((point) => ({
    time: toChartTime(point.timestamp),
    value: point.close,
  }))
  const volume = visiblePoints.value.map((point) => ({
    time: toChartTime(point.timestamp),
    value: point.volumeUsd,
    color: point.close >= point.open ? 'rgba(38, 166, 154, 0.48)' : 'rgba(239, 83, 80, 0.48)',
  }))
  candleChartSeries.setData(candles)
  lineChartSeries.setData(line)
  volumeChartSeries.setData(volume)
  candleChartSeries.applyOptions({ visible: chartStyle.value === 'candles' })
  lineChartSeries.applyOptions({
    visible: chartStyle.value === 'line',
    color: (visiblePoints.value.at(-1)?.close ?? 0) >= (visiblePoints.value[0]?.close ?? 0) ? '#26a69a' : '#ef5350',
  })
  smaChartSeries.setData(showSma20.value
    ? sma20Values.value.map(({ index, value }) => ({ time: toChartTime(visiblePoints.value[index]!.timestamp), value }))
    : [])
  emaChartSeries.setData(showEma50.value
    ? ema50Values.value.map(({ index, value }) => ({ time: toChartTime(visiblePoints.value[index]!.timestamp), value }))
    : [])
  chartApi.applyOptions({
    localization: { priceFormatter: formatChartPrice },
    timeScale: { secondsVisible: ['5s', '15s', '30s'].includes(selectedInterval.value) },
    rightPriceScale: {
      mode: chartScaleMode.value === 'log' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      scaleMargins: candles.length < 20 ? { top: 0.24, bottom: 0.32 } : { top: 0.1, bottom: 0.22 },
    },
  })
  const viewKey = `${activeTokenKey}:${selectedInterval.value}:${selectedChartRange.value}:${chartMetric.value}:${hasProviderHistory.value}`
  if (candles.length === 0) {
    lastChartViewKey = null
  } else if (lastChartViewKey !== viewKey) {
    chartApi.timeScale().fitContent()
    lastChartViewKey = viewKey
  }
}

function refreshChartDrawings() {
  if (!chartApi || !candleChartSeries || !lineChartSeries) return
  for (const { series, line } of chartDrawingPriceLines.values()) series.removePriceLine(line)
  chartDrawingPriceLines.clear()
  for (const series of chartDrawingLineSeries.values()) chartApi.removeSeries(series)
  chartDrawingLineSeries.clear()

  const activeSeries = chartStyle.value === 'candles' ? candleChartSeries : lineChartSeries
  for (const drawing of chartDrawings.value) {
    if (drawing.type === 'horizontal') {
      const line = activeSeries.createPriceLine({
        price: drawing.priceUsd * chartMetricScale.value,
        color: '#f0c64b',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'LEVEL',
      })
      chartDrawingPriceLines.set(drawing.id, { series: activeSeries, line })
      continue
    }

    const trendline = chartApi.addLineSeries({
      color: '#f0c64b',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })
    let startTime = toChartTime(drawing.start.timestamp)
    let endTime = toChartTime(drawing.end.timestamp)
    let startPrice = drawing.start.priceUsd
    let endPrice = drawing.end.priceUsd
    if (startTime > endTime) {
      ;[startTime, endTime] = [endTime, startTime]
      ;[startPrice, endPrice] = [endPrice, startPrice]
    } else if (startTime === endTime) {
      endTime = (endTime + 1) as UTCTimestamp
    }
    trendline.setData([
      { time: startTime, value: startPrice * chartMetricScale.value },
      { time: endTime, value: endPrice * chartMetricScale.value },
    ])
    chartDrawingLineSeries.set(drawing.id, trendline)
  }
}

function destroyChart() {
  chartApi?.remove()
  chartApi = null
  candleChartSeries = null
  lineChartSeries = null
  volumeChartSeries = null
  smaChartSeries = null
  emaChartSeries = null
  chartDrawingLineSeries.clear()
  chartDrawingPriceLines.clear()
  lastChartViewKey = null
}

watch(chartContainerRef, (container) => {
  if (container) initializeChart(container)
  else destroyChart()
}, { flush: 'post' })
watch([visiblePoints, chartStyle, showSma20, showEma50, selectedCurrency, chartScaleMode], updateChartData, { flush: 'post' })
watch([chartDrawings, chartMetricScale, chartStyle], refreshChartDrawings, { deep: true, flush: 'post' })

const holderBubbles = computed(() => {
  const distribution = details.value?.holderDistribution
  const holders = distribution?.holders || []
  if (holders.length) {
    const sortedHolders = [...holders].sort((left, right) =>
      (right.percent ?? -1) - (left.percent ?? -1))
    if (distribution?.developerAddress && !sortedHolders.some((holder) => holder.developer)) {
      return [...sortedHolders, {
        address: distribution.developerAddress,
        percent: null,
        insider: false,
        tag: 'Not in reported top holders',
        developer: true,
      }]
    }
    return sortedHolders
  }
  if (distribution?.developerPercent !== null && distribution?.developerPercent !== undefined) {
    return [{
      address: distribution.developerAddress || 'Address not reported',
      percent: distribution.developerPercent,
      insider: false,
      tag: 'Reported creator/owner share',
      developer: true,
    }]
  }
  return []
})
const reportedHolderShare = computed(() => holderBubbles.value
  .filter((holder) => !holder.developer)
  .reduce((total, holder) => total + (holder.percent ?? 0), 0))
const topHolder = computed(() => holderBubbles.value
  .filter((holder) => !holder.developer)
  .reduce<(typeof holderBubbles.value[number]) | null>((largest, holder) =>
    !largest || (holder.percent ?? -1) > (largest.percent ?? -1) ? holder : largest, null))
const developerHolder = computed(() => holderBubbles.value.find((holder) => holder.developer) || null)
const selectedHolder = computed(() => holderBubbles.value.find((holder) =>
  holder.address === selectedHolderAddress.value) || holderBubbles.value[0] || null)
const holderMapAvailable = computed(() => holderBubbles.value.length > 0)

function holderRole(holder: typeof holderBubbles.value[number]) {
  if (holder.developer) return 'Developer / creator'
  if (holder.insider) return 'Reported insider'
  return holder.tag || 'Reported holder'
}
const change24h = computed(() => details.value?.market.change24h ?? props.coin?.change24h ?? null)
const isPositive = computed(() => (change24h.value ?? 0) >= 0)

function formatPrice(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  return formatCurrency(value)
}

function formatChartPrice(value: number) {
  const currency = selectedCurrency.value
  const locale = currencyOptions.find((option) => option.code === currency)?.locale || 'en-US'
  const rate = currencyRates.value[currency]
  const chartWidth = chartContainerRef.value?.clientWidth
  const isCompactChart = window.matchMedia('(max-width: 480px)').matches
    || (chartWidth !== undefined && chartWidth > 0 && chartWidth <= 360)
  const significantDigits = isCompactChart ? 6 : 12
  if (!rate) {
    return `${new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumSignificantDigits: significantDigits,
    }).format(value)} USD`
  }
  const convertedValue = value * rate
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumSignificantDigits: isCompactChart
      ? significantDigits
      : Math.abs(convertedValue) < 0.1 ? 12 : 9,
  }).format(convertedValue)
}

function formatUsd(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  if (value > 0 && value < 0.01) return formatPrice(value)
  return formatCurrency(value, true)
}

function formatDexName(dex: string) {
  const knownNames: Record<string, string> = {
    aerodrome: 'Aerodrome',
    baseswap: 'BaseSwap',
    pancakeswap: 'PancakeSwap',
    'pump.fun': 'Pump.fun',
    pumpfun: 'Pump.fun',
    pumpswap: 'PumpSwap',
    raydium: 'Raydium',
    sushiswap: 'SushiSwap',
    uniswap: 'Uniswap',
  }
  return knownNames[dex.toLowerCase()] || dex.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function venueInitials(dex: string) {
  const words = dex.replace(/[^a-z0-9]+/gi, ' ').trim().split(/\s+/).filter(Boolean)
  return words.length > 1 ? words.slice(0, 2).map((word) => word[0]).join('').toUpperCase() : (words[0] || 'DX').slice(0, 2).toUpperCase()
}

function venueLogoClass(dex: string) {
  const colorIndex = [...dex.toLowerCase()].reduce((total, letter) => total + letter.charCodeAt(0), 0) % 6
  return `venue-logo-theme-${colorIndex}`
}

function formatHolderCount(value: number | null | undefined) {
  if (value === null || value === undefined) return 'Not reported'
  return new Intl.NumberFormat('en-US').format(value)
}

function shortAddress(value: string) {
  return value.length > 14 ? `${value.slice(0, 6)}...${value.slice(-5)}` : value
}

function holderBubbleSize(percent: number | null) {
  const holders = details.value?.holderDistribution.holders || []
  const maximumPercent = Math.max(...holders.map((holder) => holder.percent ?? 0), 0)
  if (percent === null || maximumPercent <= 0) return 52
  return Math.max(48, Math.round(Math.sqrt(percent / maximumPercent) * 112))
}

function formatAge(createdAt: number | null | undefined) {
  if (!createdAt) return 'Not available'
  const hours = Math.max(0, Math.floor((Date.now() - createdAt) / 3_600_000))
  if (hours < 24) return `${Math.max(1, hours)}h`
  const days = Math.floor(hours / 24)
  return `${days}d ${hours % 24}h`
}

async function copyAddress() {
  if (!props.coin) return
  try {
    await navigator.clipboard.writeText(props.coin.address)
    copied.value = true
    window.setTimeout(() => { copied.value = false }, 1400)
  } catch {
    copied.value = false
  }
}

function reviewContract() {
  if (!props.coin) return
  const address = props.coin.address
  emit('close')
  emit('scan', address)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="coin" class="market-detail-overlay" @click.self="emit('close')" @keydown.esc="emit('close')">
      <section class="market-detail-dialog" role="dialog" aria-modal="true" :aria-label="`${coin.name} market details`">
        <header class="detail-header">
          <div class="detail-identity">
            <TokenLogo :src="coin.image" :symbol="coin.symbol" :address="coin.address" :size="44" />
            <div><div class="detail-overline">MARKET TAPE <span>{{ coin.chain }}</span></div><h2>{{ details?.token.name || coin.name }} <small>{{ details?.token.symbol || coin.symbol }}</small></h2><code>{{ coin.address }}</code></div>
          </div>
          <button class="detail-close" type="button" aria-label="Close market details" @click="emit('close')">×</button>
        </header>

        <div class="detail-body">
          <p v-if="error" class="detail-error" role="alert">{{ error }}</p>
          <div class="detail-dashboard">
              <div class="detail-primary">
                <section ref="chartPanelRef" class="price-chart-section" aria-label="Live price chart">
                  <div class="chart-terminal-header">
                    <div class="chart-terminal-title">
                      <span class="chart-live-dot" :class="{ delayed: priceUpdateError || error }"></span>
                      <strong>{{ coin.symbol }} · {{ chartMetricLabel }}</strong>
                      <span>{{ details?.market.dex || coin.dex }} · {{ selectedIntervalLabel }}</span>
                    </div>
                    <small class="chart-terminal-status" :class="{ delayed: priceUpdateError || error }" role="status">
                      {{ priceUpdateError || error ? 'DELAYED' : loading ? 'CONNECTING' : lastPriceUpdateAt ? `LIVE · ${new Date(lastPriceUpdateAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'WAITING' }}
                    </small>
                    <div class="chart-terminal-ohlc" aria-label="Latest chart candle">
                      <span>O <b>{{ latestChartCandle ? formatChartPrice(latestChartCandle.open) : '—' }}</b></span>
                      <span>H <b>{{ latestChartCandle ? formatChartPrice(latestChartCandle.high) : '—' }}</b></span>
                      <span>L <b>{{ latestChartCandle ? formatChartPrice(latestChartCandle.low) : '—' }}</b></span>
                      <span>C <b>{{ latestChartCandle ? formatChartPrice(latestChartCandle.close) : '—' }}</b></span>
                      <span>VOL <b>{{ latestChartCandle?.volumeUsd ? formatUsd(latestChartCandle.volumeUsd) : '—' }}</b></span>
                      <span v-if="latestChartChange !== null" :class="latestChartChangeIsPositive ? 'ohlc-positive' : 'ohlc-negative'">
                        {{ latestChartChangeIsPositive ? '+' : '' }}{{ latestChartChange.toFixed(2) }}%
                      </span>
                    </div>
                  </div>
                  <div class="chart-controls" role="group" aria-label="Chart controls">
                    <span>{{ visiblePoints.length }} {{ hasHistoricalChart ? (visiblePoints.length === 1 ? 'candle' : 'candles') : (visiblePoints.length === 1 ? 'live sample' : 'live samples') }}</span>
                    <div class="chart-metric-toggle" role="group" aria-label="Chart metric">
                      <button type="button" :class="{ active: chartMetric === 'price' }" :aria-pressed="chartMetric === 'price'" @click="selectChartMetric('price')">PRICE</button>
                      <button type="button" :class="{ active: chartMetric === 'marketCap' }" :aria-pressed="chartMetric === 'marketCap'" :disabled="!marketCapAvailable" :title="marketCapAvailable ? 'Show saved market-cap snapshots where available; older chart history is estimated' : 'Market capitalization and price are required'" @click="selectChartMetric('marketCap')">MKT CAP</button>
                    </div>
                    <div class="chart-type-toggle" role="group" aria-label="Chart style">
                      <button type="button" :class="{ active: chartStyle === 'candles' }" :aria-pressed="chartStyle === 'candles'" @click="chartStyle = 'candles'">CANDLES</button>
                      <button type="button" :class="{ active: chartStyle === 'line' }" :aria-pressed="chartStyle === 'line'" @click="chartStyle = 'line'">LINE</button>
                    </div>
                    <div class="chart-scale-toggle" role="group" aria-label="Price scale">
                      <button type="button" :class="{ active: chartScaleMode === 'log' }" :aria-pressed="chartScaleMode === 'log'" title="Logarithmic price scale" @click="selectChartScaleMode('log')">LOG</button>
                      <button type="button" :class="{ active: chartScaleMode === 'linear' }" :aria-pressed="chartScaleMode === 'linear'" title="Linear price scale" @click="selectChartScaleMode('linear')">LIN</button>
                    </div>
                    <button class="chart-fullscreen-button" type="button" aria-label="Refresh chart and resume live tracking without clearing history" title="Refresh chart data and resume live tracking; saved history is preserved" @click="refreshChartTracking">↻ REFRESH</button>
                    <button class="chart-fullscreen-button" type="button" :aria-label="isChartFullscreen ? 'Exit fullscreen chart' : 'Expand chart to fullscreen'" :title="isChartFullscreen ? 'Exit fullscreen' : 'Fullscreen'" @click="toggleChartFullscreen">{{ isChartFullscreen ? 'EXIT FULL' : '⛶ FULL' }}</button>
                  </div>
                  <p v-if="chartToolError" class="chart-tool-error" role="alert">{{ chartToolError }}</p>
                  <p class="chart-history-note chart-history-banner" role="status">{{ chartHistoryStatus }}</p>
                  <div class="chart-workspace">
                    <div class="chart-drawing-toolbar" role="toolbar" aria-label="Chart drawing tools">
                      <button type="button" :class="{ active: chartDrawingTool === 'cursor' }" :aria-pressed="chartDrawingTool === 'cursor'" aria-label="Select chart cursor" title="Cursor" @click="selectChartDrawingTool('cursor')">↖</button>
                      <button type="button" :class="{ active: chartDrawingTool === 'crosshair' }" :aria-pressed="chartDrawingTool === 'crosshair'" aria-label="Crosshair" title="Crosshair" @click="selectChartDrawingTool('crosshair')">⌖</button>
                      <button type="button" :class="{ active: chartDrawingTool === 'trendline' }" :aria-pressed="chartDrawingTool === 'trendline'" aria-label="Draw trendline" title="Trendline · click two points" @click="selectChartDrawingTool('trendline')">╱</button>
                      <button type="button" :class="{ active: chartDrawingTool === 'horizontal' }" :aria-pressed="chartDrawingTool === 'horizontal'" aria-label="Draw horizontal price line" title="Horizontal line" @click="selectChartDrawingTool('horizontal')">―</button>
                      <span class="chart-toolbar-divider"></span>
                      <button type="button" aria-label="Undo chart drawing" title="Undo" :disabled="!chartUndoStack.length" @click="undoChartDrawing">↶</button>
                      <button type="button" aria-label="Redo chart drawing" title="Redo" :disabled="!chartRedoStack.length" @click="redoChartDrawing">↷</button>
                      <button type="button" aria-label="Clear chart drawings" title="Clear drawings" :disabled="!chartDrawings.length" @click="clearChartDrawings">×</button>
                    </div>
                    <div class="chart-canvas-column">
                    <div class="tv-chart-wrap">
                      <div ref="chartContainerRef" class="tv-chart-container" :class="`tv-tool-${chartDrawingTool}`" role="img" :aria-label="`${selectedIntervalLabel} TradingView Lightweight Charts ${chartStyle} chart for ${coin.name}`" @pointerdown.capture="onChartPointerDown"></div>
                      <span class="tv-volume-label">VOLUME</span>
                      <p v-if="!visiblePoints.length" class="tv-chart-empty">Waiting for a valid live price…</p>
                    </div>
                    <p v-if="chartDrawingTool === 'trendline'" class="chart-tool-hint" role="status">{{ pendingTrendlineStart ? 'Click the trendline end point' : 'Click the chart to set the trendline start point' }}</p>
                    </div>
                  </div>
                  <div class="chart-bottom-bar">
                    <div class="chart-range-controls" role="group" aria-label="Visible chart range">
                      <span>RANGE</span>
                      <button v-for="range in chartRanges" :key="range.value" type="button" :class="{ active: selectedChartRange === range.value }" :aria-pressed="selectedChartRange === range.value" @click="selectedChartRange = range.value">{{ range.label }}</button>
                    </div>
                    <div class="chart-intervals" role="group" aria-label="Chart timeframe">
                      <span class="chart-control-label">TIMEFRAME</span>
                      <div v-for="group in chartIntervalGroups" :key="group.label" class="chart-interval-group" role="group" :aria-label="`${group.label} chart timeframes`">
                        <span>{{ group.label }}</span>
                        <button v-for="interval in group.intervals" :key="interval.value" type="button" :class="{ active: selectedInterval === interval.value }" :aria-pressed="selectedInterval === interval.value" @click="selectedInterval = interval.value">{{ interval.label }}</button>
                      </div>
                    </div>
                  </div>
                  <div class="chart-indicator-tools" role="group" aria-label="Technical indicators">
                    <span>INDICATORS</span>
                    <button type="button" :class="{ active: showSma20 }" :aria-pressed="showSma20" title="Toggle 20-period simple moving average" @click="showSma20 = !showSma20"><i class="indicator-key indicator-sma"></i>SMA 20</button>
                    <button type="button" :class="{ active: showEma50 }" :aria-pressed="showEma50" title="Toggle 50-period exponential moving average" @click="showEma50 = !showEma50"><i class="indicator-key indicator-ema"></i>EMA 50</button>
                    <button type="button" :class="{ active: showRsi14 }" :aria-pressed="showRsi14" title="Toggle 14-period relative strength index" @click="showRsi14 = !showRsi14"><i class="indicator-key indicator-rsi"></i>RSI 14</button>
                    <small v-if="showSma20 && !sma20Values.length || showEma50 && !ema50Values.length">More price points needed for selected averages.</small>
                  </div>
                  <p v-if="chartMetric === 'marketCap'" class="chart-history-note" role="status">Market-cap history uses saved quote snapshots where available; older points and provider candles are estimated from the latest cap-to-price ratio.</p>
                  <p v-if="discardedChartPointCount" class="chart-history-note" role="status">Skipped {{ discardedChartPointCount }} invalid or extreme OHLC {{ discardedChartPointCount === 1 ? 'candle' : 'candles' }} to keep the price scale readable.</p>
                  <section v-if="showRsi14" class="rsi-panel" aria-label="Relative strength index indicator">
                    <div class="rsi-panel-heading"><span>RSI (14)</span><strong :class="{ 'rsi-overbought': rsi14Value !== null && rsi14Value >= 70, 'rsi-oversold': rsi14Value !== null && rsi14Value <= 30 }">{{ rsi14Value === null ? '—' : rsi14Value.toFixed(1) }}</strong><small>{{ rsi14State }} · momentum only, not a safety signal</small></div>
                    <svg viewBox="0 0 720 70" role="img" :aria-label="`RSI 14 ${rsi14Value === null ? 'is waiting for enough price points' : `is ${rsi14Value.toFixed(1)} (${rsi14State.toLowerCase()})`}.`" preserveAspectRatio="none">
                      <rect x="0" y="0" width="720" height="70" class="rsi-background" />
                      <line x1="8" y1="23.6" x2="630" y2="23.6" class="rsi-guide" />
                      <line x1="8" y1="44.4" x2="630" y2="44.4" class="rsi-guide" />
                      <text x="640" y="26" class="rsi-axis-label">70</text>
                      <text x="640" y="47" class="rsi-axis-label">30</text>
                      <path v-if="rsi14Path" :d="rsi14Path" class="rsi-line" />
                      <circle v-else-if="rsi14Coordinates.length === 1" :cx="rsi14Coordinates[0]!.x" :cy="rsi14Coordinates[0]!.y" r="3" class="rsi-point" />
                      <text v-else-if="!rsi14Coordinates.length" x="320" y="38" class="rsi-waiting-label">Collecting 15 price points for RSI</text>
                    </svg>
                  </section>
                  <small class="chart-source">{{ hasHistoricalChart ? `TradingView Lightweight Charts · ${chartStyle === 'candles' ? 'OHLC candles' : 'closing price'} + live updates · ${details?.market.dex || coin.dex} pool · ${chartHistorySourceLabel}` : `TradingView Lightweight Charts · live price observations (not historical OHLC) · ${details?.market.dex || coin.dex} pool · DexScreener market feed` }}</small>
                </section>

                <MarketTradePanel
                  :coin="coin"
                  :venues="listings"
                  :fallback-pair-url="details?.market.pairUrl || coin.pairUrl"
                />

                <section v-if="holderMapAvailable" class="holder-map-panel" aria-label="Token holder bubble map">
                  <header class="holder-map-header">
                    <div><span>02 / OWNERSHIP</span><h3>Holder bubble map</h3></div>
                    <div class="holder-map-header-actions">
                      <span class="holder-source">{{ details?.holderDistribution.source || 'Provider data unavailable' }}</span>
                      <button type="button" :aria-expanded="holderMapOpen" aria-controls="holder-map-content" @click="holderMapOpen = !holderMapOpen">
                        {{ holderMapOpen ? 'HIDE MAP' : 'VIEW BUBBLE MAP' }}
                      </button>
                    </div>
                  </header>
                  <div v-if="holderMapOpen" id="holder-map-content" class="holder-map-content">
                    <p v-if="details?.holderDistribution.holders.length" class="holder-map-note">Bubble size reflects reported supply share. Select a bubble to inspect its wallet and role.</p>
                    <p v-else class="holder-map-note">Provider-reported creator/owner share only. Individual holder wallet breakdown was not returned.</p>
                    <div class="holder-map-summary" aria-label="Holder distribution summary">
                    <article><span>TOP HOLDERS</span><strong>{{ details?.holderDistribution.holders.length || 0 }}</strong><small>reported wallets</small></article>
                    <article><span>REPORTED SHARE</span><strong>{{ reportedHolderShare.toFixed(2) }}%</strong><small>of listed top holders</small></article>
                    <article><span>TOP HOLDER</span><strong>{{ topHolder?.percent === null || topHolder?.percent === undefined ? '—' : `${topHolder.percent.toFixed(2)}%` }}</strong><small>{{ topHolder ? shortAddress(topHolder.address) : 'Not reported' }}</small></article>
                    <article><span>DEVELOPER</span><strong>{{ developerHolder ? developerHolder.percent === null ? 'NOT LISTED' : `${developerHolder.percent.toFixed(2)}%` : 'NOT FOUND' }}</strong><small>{{ developerHolder ? holderRole(developerHolder) : 'No matched address' }}</small></article>
                    </div>
                    <div class="holder-map-legend" aria-label="Bubble map legend">
                    <span><i class="legend-holder"></i>Reported holder</span>
                    <span><i class="legend-insider"></i>Insider</span>
                    <span><i class="legend-developer"></i>Developer / creator</span>
                    <small>Top holders only · not a full wallet census</small>
                    </div>
                    <div class="holder-bubbles">
                    <button
                      v-for="(holder, index) in holderBubbles"
                      :key="holder.address || index"
                      type="button"
                      class="holder-bubble"
                      :class="{ 'holder-bubble-developer': holder.developer, 'holder-bubble-insider': holder.insider, 'holder-bubble-selected': selectedHolder?.address === holder.address }"
                      :style="{ width: `${holderBubbleSize(holder.percent)}px`, height: `${holderBubbleSize(holder.percent)}px` }"
                      :aria-pressed="selectedHolder?.address === holder.address"
                      :aria-label="`${holderRole(holder)} ${holder.address}, ${holder.percent === null ? 'share unavailable' : `${holder.percent.toFixed(2)} percent`}`"
                      @click="selectedHolderAddress = holder.address"
                    >
                      <small>#{{ index + 1 }}</small>
                      <strong>{{ holder.percent === null ? '—' : `${holder.percent.toFixed(2)}%` }}</strong>
                      <span>{{ holder.developer ? 'DEVELOPER' : holder.insider ? 'INSIDER' : holder.tag || 'HOLDER' }}</span>
                      <code>{{ shortAddress(holder.address) }}</code>
                    </button>
                    </div>
                    <div v-if="selectedHolder" class="holder-selection" aria-live="polite">
                    <div><span>SELECTED WALLET</span><strong>{{ holderRole(selectedHolder) }}</strong></div>
                    <code>{{ selectedHolder.address }}</code>
                    <b>{{ selectedHolder.percent === null ? 'Share unavailable' : `${selectedHolder.percent.toFixed(2)}% of supply` }}</b>
                    </div>
                  </div>
                </section>

                <div class="metrics-market-layout">
                  <section class="detail-metrics" aria-label="Market metrics">
                    <article><span>HOLDER COUNT</span><strong>{{ formatHolderCount(details?.market.holderCount ?? cachedHolderCount) }}</strong><small>{{ details?.market.holderCountSource || cachedHolderCountSource || 'Not provided by the chain data source' }}</small></article>
                    <article><span>MARKET CAP</span><strong>{{ formatUsd(details?.market.marketCapUsd) }}</strong></article>
                    <article><span>FULLY DILUTED VALUE</span><strong>{{ formatUsd(details?.market.fdvUsd) }}</strong></article>
                    <article><span>POOL LIQUIDITY</span><strong>{{ formatUsd(details?.market.liquidityUsd ?? coin.liquidityUsd) }}</strong></article>
                    <article><span>24H VOLUME</span><strong>{{ formatUsd(details?.market.volume24hUsd ?? coin.volume24h) }}</strong></article>
                    <article><span>BUYS / SELLS</span><strong>{{ details?.market.buys24h ?? coin.buys24h }} / {{ details?.market.sells24h ?? coin.sells24h }}</strong></article>
                    <article><span>POOL AGE</span><strong>{{ formatAge(details?.market.pairCreatedAt) }}</strong></article>
                  </section>

                  <aside class="listing-panel" aria-label="Listing venues and launch pools">
                    <header class="listing-panel-header"><div><span>MARKET VENUES</span><h3>Listed on</h3></div><span class="listing-count">{{ listings.length }} {{ listings.length === 1 ? 'POOL' : 'POOLS' }}</span></header>
                    <div v-if="listings.length" class="venue-list">
                      <article v-for="listing in listings" :key="listing.pairAddress || `${listing.dex}:${listing.pairUrl}`" class="venue-item">
                        <span class="venue-logo" :class="venueLogoClass(listing.dex)" :aria-label="`${formatDexName(listing.dex)} logo`">{{ venueInitials(listing.dex) }}</span>
                        <div class="venue-details"><strong>{{ formatDexName(listing.dex) }}</strong><span>Pool · {{ formatAge(listing.pairCreatedAt) }}</span><a v-if="listing.pairUrl" :href="listing.pairUrl" target="_blank" rel="noreferrer">OPEN MARKET ↗</a></div>
                        <span class="venue-liquidity">{{ formatUsd(listing.liquidityUsd) }}<small>LIQUIDITY</small></span>
                      </article>
                    </div>
                    <p v-else class="listing-empty">No listing pools were reported.</p>
                    <small class="listing-source">Pools discovered from DexScreener · up to 8 venues</small>
                  </aside>
                </div>

                <div class="detail-risk" :class="`risk-${coin.risk.level}`"><span>{{ coin.risk.level === 'critical' || coin.risk.level === 'danger' ? '×' : coin.risk.level === 'caution' ? '△' : coin.risk.level === 'clear' ? '✓' : '?' }}</span><div><strong>{{ coin.risk.label }}</strong><small>{{ coin.risk.reasons.join(' · ') || `${coin.risk.unknownCount} unknown checks` }}</small></div><button type="button" :disabled="coin.chainId === 'sui'" :title="coin.chainId === 'sui' ? 'Sui contract risk scanning is not available yet.' : 'Open full contract risk scan'" @click="reviewContract">{{ coin.chainId === 'sui' ? 'SUI CHECKS UNAVAILABLE' : 'OPEN FULL RISK SCAN ↗' }}</button></div>
              </div>
            </div>
        </div>

        <footer class="detail-footer">
          <span>Market data is a snapshot, not an execution quote.</span>
          <div><button type="button" class="detail-copy" @click="copyAddress">{{ copied ? 'COPIED' : 'COPY ADDRESS' }}</button><a v-if="details?.market.pairUrl || coin.pairUrl" :href="details?.market.pairUrl || coin.pairUrl" target="_blank" rel="noreferrer">OPEN DEX PAIR ↗</a></div>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.market-detail-overlay { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; overflow-y: auto; padding: 24px; background: rgb(18 25 19 / 66%); backdrop-filter: blur(4px); }
.market-detail-dialog { width: min(100%, 1180px); max-height: min(90vh, 920px); overflow-y: auto; border: 1px solid #d7ded0; background: #fff; box-shadow: 0 24px 80px rgb(0 0 0 / 28%); }
.detail-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 20px 23px; border-bottom: 1px solid #e5e9e1; }.detail-identity { display: flex; min-width: 0; align-items: center; gap: 13px; }.detail-identity img,.detail-monogram { display: grid; width: 44px; height: 44px; flex: 0 0 auto; place-items: center; border-radius: 50%; background: #e4edbf; color: #526638; object-fit: cover; font-weight: 800; }.detail-identity > div { min-width: 0; }.detail-overline { color: #858d80; font: 8px 'DM Mono', monospace; letter-spacing: .7px; }.detail-overline span { margin-left: 9px; color: #60764a; }.detail-identity h2 { overflow: hidden; margin-top: 4px; color: #242b22; font: 700 19px Manrope, sans-serif; text-overflow: ellipsis; white-space: nowrap; }.detail-identity h2 small { color: #879080; font: 10px 'DM Mono', monospace; }.detail-identity code { display: block; max-width: min(68vw, 580px); overflow: hidden; margin-top: 5px; color: #8a9186; font: 9px 'DM Mono', monospace; text-overflow: ellipsis; }.detail-close { width: 31px; height: 31px; flex: 0 0 auto; border: 1px solid #e1e6dc; background: #f7f8f4; color: #586252; font-size: 20px; }
.detail-body { padding: 19px 23px 20px; }.detail-dashboard { display: block; }.detail-primary { min-width: 0; }.metrics-market-layout { display: grid; grid-template-columns: minmax(0, 1fr) 275px; align-items: start; gap: 14px; margin-top: 14px; }.detail-loading { display: flex; min-height: 245px; align-items: center; justify-content: center; gap: 10px; color: #747d70; font-size: 12px; }.detail-spinner { width: 17px; height: 17px; border: 2px solid #dce4d3; border-top-color: #71864f; border-radius: 50%; animation: detail-spin .8s linear infinite; }.detail-error { padding: 35px 12px; color: #a64238; font-size: 12px; text-align: center; }
.price-chart-section { padding: 16px 17px 12px; border: 1px solid #e2e7dd; background: #fafbf8; }.chart-heading { display: flex; align-items: flex-end; justify-content: space-between; }.chart-heading > div { display: grid; gap: 6px; }.chart-heading > div > span { color: #869080; font: 8px 'DM Mono', monospace; letter-spacing: .6px; }.chart-heading strong { color: #20271e; font: 700 24px Manrope, sans-serif; }.chart-price.price-up { animation: market-price-up 1.2s ease-in-out; }.chart-price.price-down { animation: market-price-down 1.2s ease-in-out; }.price-live-status { color: #467d49; font: 8px 'DM Mono', monospace; letter-spacing: .3px; }.price-live-status.delayed { color: #a3483f; }.chart-change { padding: 5px 8px; font: 10px 'DM Mono', monospace; }.change-positive { background: #edf4e6; color: #50763b; }.change-negative { background: #faece9; color: #a3483f; }.chart-intervals { display: flex; gap: 4px; overflow-x: auto; margin-top: 13px; padding-bottom: 3px; }.chart-intervals button { min-width: 38px; min-height: 27px; padding: 0 7px; border: 1px solid #e1e6dc; background: #fff; color: #7b8475; font: 8px 'DM Mono', monospace; }.chart-intervals button.active { border-color: #71864f; background: #edf4e6; color: #486a35; }.chart-controls { display: flex; align-items: center; justify-content: flex-end; gap: 5px; margin-top: 8px; color: #858d80; font: 8px 'DM Mono', monospace; }.chart-controls span { margin-right: auto; }.chart-controls button { min-width: 28px; height: 25px; padding: 0 7px; border: 1px solid #e1e6dc; background: #fff; color: #586252; font: 10px 'DM Mono', monospace; }.chart-controls button:last-child { font-size: 8px; }.chart-controls button:disabled { cursor: default; opacity: .45; }
.price-chart { margin-top: 4px; overflow: hidden; border: 1px solid #272b30; background: #0d0f12; }.price-chart svg { display: block; width: 100%; height: 230px; }.chart-background { fill: #0d0f12; }.chart-brand-label { fill: #6f776f; font: 7px 'DM Mono', monospace; letter-spacing: .55px; }.chart-gridline { stroke: #292d33; stroke-width: 1; }.chart-volume-divider { stroke: #30343a; stroke-width: 1; }.chart-price-axis,.chart-volume-label { fill: #969ba3; font: 10px 'DM Mono', monospace; }.chart-price-axis { text-anchor: start; }.chart-volume-label { font-size: 8px; letter-spacing: .5px; }.chart-current-price-line { stroke: #43cf82; stroke-dasharray: 4 4; stroke-width: 1; }.chart-current-price-tag.price-tag-up { fill: #27ae60; }.chart-current-price-tag.price-tag-down { fill: #d95157; }.chart-current-price-text { fill: #fff; font: 9px 'DM Mono', monospace; }.chart-volume-bars { opacity: .62; }.volume-bullish { fill: #23a765; }.volume-bearish { fill: #cf5559; }.candle-wick { stroke-width: 1.2; }.candle-body { stroke-width: .5; }.candle-bullish .candle-wick,.candle-bullish .candle-body { stroke: #218653; }.candle-bullish .candle-body { fill: #35b875; }.candle-bearish .candle-wick,.candle-bearish .candle-body { stroke: #c74343; }.candle-bearish .candle-body { fill: #e35d5d; }.chart-axis { display: flex; justify-content: space-between; gap: 5px; padding: 0 3% 0 5%; color: #92998d; font: 8px 'DM Mono', monospace; }.chart-axis span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.chart-axis span:last-child { text-align: right; }.chart-empty { display: grid; min-height: 145px; place-items: center; color: #8a9186; font-size: 11px; }.chart-source { display: block; margin-top: 10px; color: #92998d; font: 8px 'DM Mono', monospace; }
.chart-axis-single { justify-content: center; padding-inline: 0; }.chart-axis-single span { max-width: 180px; text-align: center; }.chart-history-note { display: flex; align-items: center; min-height: 28px; margin: 9px 0 0; padding: 7px 9px; border-left: 2px solid #aebba1; background: #f1f4ed; }
.holder-map-panel { margin-top: 14px; padding: 14px 16px 16px; border: 1px solid #272b30; background: #0d0f12; }.holder-map-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }.holder-map-header > div > span { color: #8a9382; font: 7px 'DM Mono', monospace; letter-spacing: .7px; }.holder-map-header h3 { margin-top: 4px; color: #e2e6df; font: 700 14px Manrope, sans-serif; }.holder-map-header-actions { display: flex; align-items: center; gap: 8px; }.holder-source { padding: 5px 8px; border: 1px solid #343a32; background: #171a18; color: #9aa79a; font: 7px 'DM Mono', monospace; }.holder-map-header-actions button { min-height: 29px; padding: 0 10px; border: 1px solid #4f7556; background: #17231b; color: #90d39f; font: 8px 'DM Mono', monospace; cursor: pointer; }.holder-map-header-actions button:hover { border-color: #63a870; background: #1c3022; }.holder-map-header-actions button:focus-visible { outline: 2px solid #63a870; outline-offset: 2px; }.holder-map-content { margin-top: 12px; }.holder-map-note { margin: 0 0 10px; color: #9ba39b; font: 9px 'DM Mono', monospace; line-height: 1.6; }.holder-map-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border: 1px solid #30343a; background: #111418; }.holder-map-summary article { display: grid; min-width: 0; gap: 4px; padding: 10px 12px; border-right: 1px solid #30343a; }.holder-map-summary article:last-child { border-right: 0; }.holder-map-summary span { color: #858d87; font: 7px 'DM Mono', monospace; letter-spacing: .5px; }.holder-map-summary strong { overflow: hidden; color: #dce3dc; font: 700 14px Manrope, sans-serif; text-overflow: ellipsis; white-space: nowrap; }.holder-map-summary small { overflow: hidden; color: #7f8982; font: 7px 'DM Mono', monospace; text-overflow: ellipsis; white-space: nowrap; }.holder-map-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 10px; color: #8d978f; font: 7px 'DM Mono', monospace; }.holder-map-legend > span { display: inline-flex; align-items: center; gap: 5px; }.holder-map-legend i { display: block; width: 8px; height: 8px; border: 1px solid #55a96d; border-radius: 50%; background: #1f5032; }.holder-map-legend .legend-insider { border-color: #d0b354; background: #6d5921; }.holder-map-legend .legend-developer { border-color: #d18a49; background: #704620; }.holder-map-legend small { margin-left: auto; color: #7f8982; }.holder-bubbles { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; min-height: 150px; margin-top: 10px; padding: 16px; border: 1px solid #30343a; background: radial-gradient(circle at 50% 45%, #18251d 0, #111719 48%, #0d0f12 78%); }.holder-bubble { display: flex; flex: 0 0 auto; flex-direction: column; align-items: center; justify-content: center; gap: 2px; overflow: hidden; padding: 7px; border: 1px solid #4e8860; border-radius: 50%; background: #173324; color: #9ddcaf; text-align: center; cursor: pointer; transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease; }.holder-bubble:hover { transform: translateY(-2px); border-color: #63b978; box-shadow: 0 8px 18px rgb(0 0 0 / 28%); }.holder-bubble:focus-visible { outline: 2px solid #63b978; outline-offset: 3px; }.holder-bubble small { color: #6f9c7a; font: 6px 'DM Mono', monospace; }.holder-bubble strong { font: 700 12px 'DM Mono', monospace; }.holder-bubble span { max-width: 100%; overflow: hidden; color: #79b98a; font: 6px 'DM Mono', monospace; text-overflow: ellipsis; white-space: nowrap; }.holder-bubble code { max-width: 100%; overflow: hidden; color: #74a181; font: 6px 'DM Mono', monospace; text-overflow: ellipsis; white-space: nowrap; }.holder-bubble-developer { border-color: #c87f3f; background: #4b301c; color: #efba81; box-shadow: 0 0 0 3px rgb(200 127 63 / 12%); }.holder-bubble-developer span { color: #d9a06d; }.holder-bubble-insider { border-color: #b79b3f; background: #493d1d; color: #dbc86d; }.holder-bubble-selected { border-width: 2px; box-shadow: 0 0 0 4px rgb(99 185 120 / 14%), 0 8px 18px rgb(0 0 0 / 30%); }.holder-selection { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 1.4fr) auto; align-items: center; gap: 12px; margin-top: 10px; padding: 10px 12px; border: 1px solid #30343a; background: #111418; }.holder-selection > div { display: grid; gap: 3px; }.holder-selection span { color: #858d87; font: 7px 'DM Mono', monospace; letter-spacing: .5px; }.holder-selection strong { color: #dce3dc; font: 700 10px Manrope, sans-serif; }.holder-selection code { overflow: hidden; color: #9aa49c; font: 8px 'DM Mono', monospace; text-overflow: ellipsis; white-space: nowrap; }.holder-selection b { color: #90d39f; font: 700 9px 'DM Mono', monospace; white-space: nowrap; }
.chart-history-note { margin: 9px 0 0; color: #778273; font: 9px 'DM Mono', monospace; line-height: 1.5; }.chart-waiting-label { fill: #a0a7ad; font: 12px 'DM Mono', monospace; text-anchor: middle; }.chart-source { line-height: 1.5; }
.chart-type-toggle { display: inline-flex; gap: 2px; margin-right: auto; padding: 2px; border: 1px solid #e1e6dc; background: #f1f3ed; }.chart-controls .chart-type-toggle button { min-width: 0; height: 22px; border-color: transparent; background: transparent; color: #77816f; font-size: 7px; }.chart-controls .chart-type-toggle button.active { border-color: #d9e2cf; background: #fff; color: #425735; }.price-line-area { stroke: none; }.price-line-up .price-line-area { fill: rgb(35 154 95 / 14%); }.price-line-down .price-line-area { fill: rgb(199 67 67 / 12%); }.price-line-path { fill: none; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }.price-line-up .price-line-path { stroke: #24985e; }.price-line-down .price-line-path { stroke: #c74343; }
.price-line-point { stroke: #fff; stroke-width: 2; vector-effect: non-scaling-stroke; }.price-line-up .price-line-point { fill: #24985e; }.price-line-down .price-line-point { fill: #c74343; }
.chart-indicator-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px; color: #858d80; font: 8px 'DM Mono', monospace; }.chart-indicator-tools > span { margin-right: 3px; letter-spacing: .5px; }.chart-indicator-tools button { display: inline-flex; min-height: 27px; align-items: center; gap: 5px; padding: 0 8px; border: 1px solid #e1e6dc; background: #fff; color: #697363; font: 8px 'DM Mono', monospace; }.chart-indicator-tools button.active { border-color: #b7c59f; background: #f0f4e9; color: #354a2d; }.chart-indicator-tools button:focus-visible { outline: 2px solid #8da64e; outline-offset: 2px; }.chart-indicator-tools > small { color: #8a9186; font: 7px 'DM Mono', monospace; }.indicator-key { width: 7px; height: 7px; border-radius: 50%; }.indicator-sma { background: #f3c64e; }.indicator-ema { background: #55b8e4; }.indicator-rsi { background: #b38cf0; }.chart-indicator-line { fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; pointer-events: none; }.indicator-sma-line { stroke: #f3c64e; }.indicator-ema-line { stroke: #55b8e4; }
.rsi-panel { margin-top: 8px; overflow: hidden; border: 1px solid #272b30; background: #0d0f12; }.rsi-panel-heading { display: flex; align-items: baseline; gap: 8px; padding: 7px 10px 0; color: #a4a8ae; font: 8px 'DM Mono', monospace; }.rsi-panel-heading strong { color: #c6a5ff; font-size: 10px; }.rsi-panel-heading strong.rsi-overbought { color: #e8877f; }.rsi-panel-heading strong.rsi-oversold { color: #7fd8a4; }.rsi-panel-heading small { margin-left: auto; color: #737a83; font-size: 7px; }.rsi-panel svg { display: block; width: 100%; height: 70px; }.rsi-background { fill: #0d0f12; }.rsi-guide { stroke: #343840; stroke-dasharray: 3 4; stroke-width: 1; }.rsi-axis-label { fill: #7c838c; font: 8px 'DM Mono', monospace; }.rsi-line { fill: none; stroke: #b38cf0; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }.rsi-point { fill: #b38cf0; stroke: #fff; stroke-width: 1; }.rsi-waiting-label { fill: #818892; font: 9px 'DM Mono', monospace; text-anchor: middle; }
.listing-panel { min-width: 0; overflow: hidden; border: 1px solid #e2e7dd; background: #fafbf8; }.listing-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 13px; border-bottom: 1px solid #e2e7dd; }.listing-panel-header > div > span { color: #8a9382; font: 7px 'DM Mono', monospace; letter-spacing: .7px; }.listing-panel-header h3 { margin-top: 4px; color: #283025; font: 700 14px Manrope, sans-serif; }.listing-count { color: #75816e; font: 7px 'DM Mono', monospace; }.venue-list { display: grid; }.venue-item { display: grid; grid-template-columns: 31px minmax(0, 1fr) auto; align-items: center; gap: 9px; min-height: 67px; padding: 9px 11px; border-bottom: 1px solid #e8ebe5; }.venue-item:last-child { border-bottom: 0; }.venue-logo { display: grid; width: 30px; height: 30px; place-items: center; border: 1px solid rgb(0 0 0 / 6%); border-radius: 9px; font: 800 9px Manrope, sans-serif; letter-spacing: -.3px; }.venue-logo-theme-0 { background: #e9e3ff; color: #6847ac; }.venue-logo-theme-1 { background: #dff2ea; color: #287353; }.venue-logo-theme-2 { background: #e3efff; color: #3768ad; }.venue-logo-theme-3 { background: #fff0d8; color: #94671f; }.venue-logo-theme-4 { background: #fde3e1; color: #a6463c; }.venue-logo-theme-5 { background: #e0f3f7; color: #327587; }.venue-details { display: grid; min-width: 0; gap: 3px; }.venue-details strong { overflow: hidden; color: #354030; font: 700 10px Manrope, sans-serif; text-overflow: ellipsis; white-space: nowrap; }.venue-details > span { color: #899283; font: 7px 'DM Mono', monospace; }.venue-details a { width: fit-content; color: #5c7543; font: 7px 'DM Mono', monospace; text-decoration: none; }.venue-details a:hover { text-decoration: underline; }.venue-liquidity { color: #354030; font: 600 9px 'DM Mono', monospace; text-align: right; white-space: nowrap; }.venue-liquidity small { display: block; margin-top: 4px; color: #92998f; font-size: 6px; }.listing-empty { padding: 25px 15px; color: #858d80; font-size: 10px; text-align: center; }.listing-source { display: block; padding: 10px 12px; border-top: 1px solid #e2e7dd; color: #92998d; font: 7px 'DM Mono', monospace; line-height: 1.5; }
.detail-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 0; border-top: 1px solid #e8ebe5; border-left: 1px solid #e8ebe5; }.detail-metrics article { display: grid; min-height: 70px; align-content: center; gap: 7px; padding: 11px 13px; border-right: 1px solid #e8ebe5; border-bottom: 1px solid #e8ebe5; }.detail-metrics article > span { color: #879082; font: 8px 'DM Mono', monospace; }.detail-metrics article > strong { overflow: hidden; color: #293126; font: 600 15px Manrope, sans-serif; text-overflow: ellipsis; white-space: nowrap; }.detail-metrics article > small { color: #879082; font: 7px 'DM Mono', monospace; }
.detail-risk { display: flex; align-items: center; gap: 10px; margin-top: 14px; padding: 11px 12px; border: 1px solid #e4e8df; background: #fafbf8; }.detail-risk > span { display: grid; width: 23px; height: 23px; flex: 0 0 auto; place-items: center; border: 1px solid currentColor; border-radius: 50%; font-size: 13px; }.detail-risk > div { min-width: 0; }.detail-risk strong,.detail-risk small { display: block; }.detail-risk strong { font: 700 9px 'DM Mono', monospace; }.detail-risk small { overflow: hidden; max-width: 420px; margin-top: 4px; color: #7e8778; font-size: 9px; text-overflow: ellipsis; white-space: nowrap; }.detail-risk button { min-height: 30px; margin-left: auto; padding: 0 9px; border: 1px solid #dce2d2; background: #f7f9f1; color: #4e6238; font: 8px 'DM Mono', monospace; }.detail-risk button:disabled { cursor: not-allowed; opacity: .65; }.risk-critical { color: #842d38; }.risk-danger { color: #ac3930; }.risk-caution { color: #96701e; }.risk-limited { color: #767e72; }.risk-clear { color: #577542; }
.detail-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 23px; border-top: 1px solid #e5e9e1; color: #90978d; font-size: 8px; }.detail-footer > div { display: flex; align-items: center; gap: 8px; }.detail-footer a,.detail-copy { min-height: 29px; display: inline-flex; align-items: center; justify-content: center; padding: 0 9px; border: 1px solid #dce2d2; background: #f7f9f1; color: #4e6238; font: 8px 'DM Mono', monospace; text-decoration: none; }.detail-copy { background: #fff; }
.chart-intervals { align-items: stretch; gap: 6px; }
.chart-interval-group { display: inline-flex; flex: 0 0 auto; align-items: center; gap: 2px; padding: 2px 3px; border: 1px solid #e1e6dc; background: #f4f6f0; }
.chart-interval-group > span { padding: 0 3px; color: #899283; font: 6px 'DM Mono', monospace; letter-spacing: .4px; }
.chart-intervals .chart-interval-group button { min-width: 34px; min-height: 24px; padding: 0 5px; border-color: transparent; background: transparent; }
.chart-intervals .chart-interval-group button.active { border-color: #d6e0cb; background: #fff; }
.chart-intervals .chart-interval-group button:focus-visible { outline: 2px solid #8da64e; outline-offset: 1px; }
:global(.dark-mode) .chart-interval-group { border-color: #343a32; background: #171a18; }
:global(.dark-mode) .chart-interval-group > span { color: #8e978a; }
:global(.dark-mode) .chart-intervals .chart-interval-group button.active { border-color: #526647; background: #2c3926; }
.chart-metric-toggle,.chart-scale-toggle { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid #e1e6dc; background: #f1f3ed; }
.chart-controls .chart-metric-toggle button,.chart-controls .chart-scale-toggle button { min-width: 0; height: 22px; border-color: transparent; background: transparent; color: #77816f; font-size: 7px; }
.chart-controls .chart-metric-toggle button.active,.chart-controls .chart-scale-toggle button.active { border-color: #d9e2cf; background: #fff; color: #425735; }
.chart-controls .chart-type-toggle { margin-right: 0; }
.chart-controls .chart-fullscreen-button { min-width: 58px; height: 26px; border-color: #d6dfcb; background: #f4f7ef; color: #4a633a; font-size: 7px; }
.chart-tool-error { margin: 7px 0 0; color: #a3483f; font: 8px 'DM Mono', monospace; }
.chart-workspace { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: stretch; gap: 8px; margin-top: 8px; }
.chart-drawing-toolbar { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 4px 3px; border: 1px solid #dfe5d9; background: #f4f6f1; }
.chart-drawing-toolbar button { display: grid; width: 26px; height: 27px; flex: 0 0 auto; place-items: center; padding: 0; border: 1px solid transparent; background: transparent; color: #687363; font: 15px 'DM Mono', monospace; cursor: pointer; }
.chart-drawing-toolbar button:hover:not(:disabled) { border-color: #d7dfcd; background: #fff; color: #44583a; }
.chart-drawing-toolbar button.active { border-color: #c5d3b6; background: #e8efdf; color: #435b34; }
.chart-drawing-toolbar button:disabled { cursor: default; opacity: .35; }
.chart-drawing-toolbar button:focus-visible,.chart-range-controls button:focus-visible,.chart-controls button:focus-visible { outline: 2px solid #8da64e; outline-offset: 1px; }
.chart-toolbar-divider { width: 19px; height: 1px; margin: 2px 0; background: #dce2d7; }
.chart-canvas-column { min-width: 0; }
.tv-chart-wrap { position: relative; overflow: hidden; border: 1px solid #272b30; background: #0d0f12; }
.tv-chart-container { width: 100%; height: 380px; }
.tv-chart-container.tv-tool-trendline,.tv-chart-container.tv-tool-horizontal { cursor: crosshair; }
.tv-volume-label { position: absolute; bottom: 45px; left: 10px; z-index: 1; color: #78818a; font: 7px 'DM Mono', monospace; letter-spacing: .45px; pointer-events: none; }
.tv-chart-empty { position: absolute; top: 50%; left: 50%; z-index: 1; margin: 0; color: #9299a1; font: 11px 'DM Mono', monospace; text-align: center; transform: translate(-50%, -50%); pointer-events: none; }
.chart-tool-hint { margin: 5px 0 0; color: #8a9186; font: 8px 'DM Mono', monospace; }
.chart-range-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; margin-top: 6px; padding: 4px 5px; border: 1px solid #e1e6dc; background: #f4f6f1; }
.chart-range-controls > span { margin-right: 4px; color: #858d80; font: 7px 'DM Mono', monospace; letter-spacing: .4px; }
.chart-range-controls button { min-width: 31px; min-height: 23px; padding: 0 5px; border: 1px solid transparent; background: transparent; color: #76806f; font: 7px 'DM Mono', monospace; cursor: pointer; }
.chart-range-controls button:hover { border-color: #dfe5d9; background: #fff; }
.chart-range-controls button.active { border-color: #d3ddc8; background: #fff; color: #445a37; }
:global(.dark-mode) .chart-drawing-toolbar,:global(.dark-mode) .chart-range-controls,:global(.dark-mode) .chart-metric-toggle,:global(.dark-mode) .chart-scale-toggle,:global(.dark-mode) .chart-type-toggle { border-color: #343a32; background: #171a18; }
:global(.dark-mode) .chart-drawing-toolbar button,:global(.dark-mode) .chart-range-controls button,:global(.dark-mode) .chart-controls button,:global(.dark-mode) .chart-indicator-tools button { border-color: #343a32; background: #171a18; color: #b4beb1; }
:global(.dark-mode) .chart-drawing-toolbar button.active,:global(.dark-mode) .chart-range-controls button.active,:global(.dark-mode) .chart-controls .chart-type-toggle button.active,:global(.dark-mode) .chart-controls .chart-metric-toggle button.active,:global(.dark-mode) .chart-controls .chart-scale-toggle button.active,:global(.dark-mode) .chart-indicator-tools button.active { border-color: #526647; background: #2c3926; color: #c1d9a8; }
:global(.dark-mode) .chart-controls .chart-fullscreen-button { border-color: #526647; background: #202a1d; color: #c1d9a8; }
:global(.dark-mode) .chart-range-controls > span,:global(.dark-mode) .chart-tool-hint { color: #8e978a; }
.price-chart-section:fullscreen { box-sizing: border-box; width: 100vw; height: 100vh; overflow-y: auto; padding: 22px; border: 0; background: #080b0f; color-scheme: dark; }
.price-chart-section:fullscreen::backdrop { background: #080b0f; }
.price-chart-section:fullscreen .tv-chart-container { height: min(64vh, 680px); }
.price-chart-section:fullscreen .chart-workspace { grid-template-columns: 38px minmax(0, 1fr); }
.price-chart-section:fullscreen .chart-drawing-toolbar button { width: 30px; height: 31px; }
@media (max-width: 620px) {
  .chart-controls { justify-content: flex-start; flex-wrap: wrap; }
  .chart-controls > span { width: 100%; }
  .chart-controls .chart-metric-toggle { margin-left: auto; }
  .chart-workspace { grid-template-columns: 29px minmax(0, 1fr); gap: 5px; }
  .chart-drawing-toolbar { padding-inline: 1px; }
  .chart-drawing-toolbar button { width: 24px; height: 25px; }
  .chart-range-controls { gap: 1px; padding-inline: 3px; }
  .chart-range-controls button { min-width: 27px; padding-inline: 3px; }
  .price-chart-section:fullscreen { padding: 12px; }
  .price-chart-section:fullscreen .tv-chart-container { height: 58vh; }
  .tv-chart-container { height: 320px; }
}
@keyframes detail-spin { to { transform: rotate(360deg); } }
@keyframes market-price-up { 0%,100% { color: inherit; text-shadow: none; } 15%,55%,90% { color: #22a96d; text-shadow: 0 0 12px rgb(34 169 109 / 38%); } 35%,75% { color: inherit; text-shadow: none; } }
@keyframes market-price-down { 0%,100% { color: inherit; text-shadow: none; } 15%,55%,90% { color: #df554f; text-shadow: 0 0 12px rgb(223 85 79 / 38%); } 35%,75% { color: inherit; text-shadow: none; } }
.chart-axis-single { justify-content: flex-end; padding-right: 8%; }.chart-axis-single span { text-align: right; }
@media (prefers-reduced-motion: reduce) { .chart-price.price-up,.chart-price.price-down { animation: none; } }
@media (max-width: 760px) { .metrics-market-layout { grid-template-columns: minmax(0, 1fr); }.venue-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }.venue-item:nth-child(odd) { border-right: 1px solid #e8ebe5; } }
@media (max-width: 620px) { .market-detail-overlay { align-items: end; padding: 0; }.market-detail-dialog { width: 100%; max-height: 94vh; border-right: 0; border-bottom: 0; border-left: 0; }.detail-header { padding: 15px 13px; }.detail-body { padding: 12px; }.detail-identity { gap: 9px; }.detail-identity img,.detail-monogram { width: 37px; height: 37px; }.detail-identity h2 { max-width: 68vw; font-size: 16px; }.detail-identity code { max-width: 68vw; font-size: 8px; }.price-chart-section { padding: 12px 10px; }.chart-heading strong { font-size: 21px; }.price-chart svg { height: 170px; }.chart-controls { flex-wrap: wrap; }.chart-controls > span { width: 100%; }.detail-metrics article { min-height: 62px; padding: 9px; }.detail-metrics article > span { font-size: 7px; }.detail-metrics article > strong { font-size: 12px; }.detail-risk { flex-wrap: wrap; }.detail-risk small { max-width: calc(100vw - 90px); }.detail-risk button { margin-left: 33px; }.detail-footer { align-items: flex-start; flex-direction: column; padding: 11px 12px; }.detail-footer > div { width: 100%; }.detail-footer a,.detail-copy { flex: 1; }.venue-list { grid-template-columns: minmax(0, 1fr); }.venue-item:nth-child(odd) { border-right: 0; }.holder-map-panel { padding: 11px; }.holder-map-header { align-items: flex-start; flex-direction: column; }.holder-map-header-actions { width: 100%; justify-content: space-between; }.holder-map-header-actions button { flex: 1; }.holder-map-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }.holder-map-summary article:nth-child(2) { border-right: 0; }.holder-map-summary article:nth-child(-n+2) { border-bottom: 1px solid #30343a; }.holder-map-legend { gap: 7px 10px; }.holder-map-legend small { width: 100%; margin-left: 0; }.holder-bubbles { gap: 8px; min-height: 110px; padding: 10px; }.holder-selection { grid-template-columns: minmax(0, 1fr) auto; }.holder-selection code { grid-column: 1 / -1; grid-row: 2; }.holder-selection b { grid-column: 2; grid-row: 1; }.holder-source { font-size: 6px; } }

.price-chart-section {
  padding: 8px;
  border-color: #252a30;
  background: #0d0f12;
  color: #d7dce3;
}
.chart-terminal-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 14px;
  min-height: 52px;
  padding: 6px 10px 9px;
  border-bottom: 1px solid #252a30;
}
.chart-terminal-title {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}
.chart-terminal-title strong {
  overflow: hidden;
  color: #d9dfe7;
  font: 600 14px Manrope, sans-serif;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chart-terminal-title > span:last-child {
  overflow: hidden;
  color: #89939d;
  font: 9px 'DM Mono', monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chart-live-dot {
  width: 9px;
  height: 9px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #26a69a;
  box-shadow: 0 0 8px rgb(38 166 154 / 50%);
}
.chart-live-dot.delayed { background: #e35d5d; box-shadow: 0 0 8px rgb(227 93 93 / 35%); }
.chart-terminal-status {
  color: #26a69a;
  font: 8px 'DM Mono', monospace;
  letter-spacing: .3px;
  white-space: nowrap;
}
.chart-terminal-status.delayed { color: #e17a73; }
.chart-terminal-ohlc {
  display: flex;
  grid-column: 1 / -1;
  flex-wrap: wrap;
  gap: 3px 13px;
  color: #87919b;
  font: 9px 'DM Mono', monospace;
}
.chart-terminal-ohlc b { margin-left: 3px; color: #26a69a; font-weight: 500; }
.chart-terminal-ohlc .ohlc-positive { color: #26a69a; }
.chart-terminal-ohlc .ohlc-negative { color: #ef5350; }
.price-chart-section .chart-controls {
  min-height: 36px;
  margin: 4px 0 0;
  padding: 2px 5px;
  border: 1px solid #252a30;
  background: #11151a;
  color: #85909a;
}
.price-chart-section .chart-controls button {
  border-color: #303740;
  background: #15191f;
  color: #adb6c0;
  min-height: 29px;
  font-size: 9px;
}
.price-chart-section .chart-controls button:hover:not(:disabled) {
  border-color: #4a6065;
  color: #d7e1e4;
}
.price-chart-section .chart-controls .chart-metric-toggle,
.price-chart-section .chart-controls .chart-scale-toggle,
.price-chart-section .chart-controls .chart-type-toggle {
  border-color: #303740;
  background: #11151a;
}
.price-chart-section .chart-controls .chart-metric-toggle button.active,
.price-chart-section .chart-controls .chart-scale-toggle button.active,
.price-chart-section .chart-controls .chart-type-toggle button.active {
  border-color: #28675f;
  background: #172a2a;
  color: #63c4b8;
}
.price-chart-section .chart-controls .chart-fullscreen-button {
  min-width: 58px;
  border-color: #34444a;
  background: #151b20;
  color: #aab9bf;
}
.chart-workspace { grid-template-columns: 35px minmax(0, 1fr); gap: 6px; margin-top: 5px; }
.chart-drawing-toolbar {
  gap: 3px;
  padding: 4px 3px;
  border-color: #252a30;
  background: #11151a;
}
.chart-drawing-toolbar button { color: #9da8b2; }
.chart-drawing-toolbar button:hover:not(:disabled),
.chart-drawing-toolbar button.active {
  border-color: #315a5a;
  background: #172a2a;
  color: #68c5b9;
}
.chart-toolbar-divider { background: #303740; }
.tv-chart-wrap { border-color: #252a30; }
.chart-bottom-bar { display: grid; gap: 5px; margin: 6px 0 0 41px; }
.chart-bottom-bar .chart-range-controls {
  min-width: 0;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 5px 7px;
  border: 1px solid #252a30;
  border-radius: 3px;
  background: #11151a;
}
.chart-bottom-bar .chart-range-controls > span,
.chart-bottom-bar .chart-control-label,
.price-chart-section .chart-indicator-tools > span {
  color: #77828c;
  font: 7px 'DM Mono', monospace;
  letter-spacing: .55px;
}
.chart-bottom-bar .chart-range-controls > span,
.chart-bottom-bar .chart-control-label { min-width: 62px; }
.chart-bottom-bar .chart-range-controls button {
  min-width: 32px;
  min-height: 24px;
  color: #a0a9b2;
}
.chart-bottom-bar .chart-range-controls button:hover,
.chart-bottom-bar .chart-range-controls button.active {
  border-color: #315a5a;
  background: #172a2a;
  color: #63c4b8;
}
.chart-bottom-bar .chart-intervals {
  min-width: 0;
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 5px;
  margin: 0;
  padding: 5px 7px;
  border: 1px solid #252a30;
  border-radius: 3px;
  background: #11151a;
  scrollbar-color: #39434c #11151a;
}
.chart-bottom-bar .chart-interval-group {
  flex: 0 0 auto;
  gap: 3px;
  padding: 2px 4px;
  border: 1px solid #303740;
  border-radius: 3px;
  background: #0d0f12;
}
.chart-bottom-bar .chart-interval-group > span {
  color: #77828c;
  font-size: 7px;
}
.chart-bottom-bar .chart-intervals .chart-interval-group button {
  min-width: 30px;
  min-height: 22px;
  padding: 0 5px;
  border-color: #303740;
  background: #15191f;
  color: #a0a9b2;
}
.chart-bottom-bar .chart-intervals .chart-interval-group button:hover,
.chart-bottom-bar .chart-intervals .chart-interval-group button.active {
  border-color: #315a5a;
  background: #172a2a;
  color: #63c4b8;
}
.price-chart-section .chart-indicator-tools {
  min-width: 0;
  margin: 5px 0 0 41px;
  padding: 5px 7px;
  border: 1px solid #252a30;
  border-radius: 3px;
  background: #11151a;
  color: #85909a;
}
.price-chart-section .chart-indicator-tools button {
  min-height: 23px;
  border-color: #303740;
  background: #15191f;
  color: #aab4be;
}
.price-chart-section .chart-indicator-tools button.active {
  border-color: #315a5a;
  background: #172a2a;
  color: #d4e4e0;
}
.price-chart-section .chart-indicator-tools > small { flex: 1 1 100%; }
.price-chart-section .chart-source {
  margin: 7px 0 0 41px;
  padding: 6px 7px 0;
  border-top: 1px solid #252a30;
  color: #89939d;
  font: 7px 'DM Mono', monospace;
  line-height: 1.6;
}
.price-chart-section .chart-history-note {
  min-height: 0;
  margin: 4px 0 0 41px;
  padding: 3px 6px;
  border-left-color: #28675f;
  background: transparent;
  color: #89939d;
  font: 8px 'DM Mono', monospace;
}
.price-chart-section .chart-history-note.chart-history-banner {
  display: flex;
  min-height: 28px;
  margin: 4px 0 0;
  padding: 7px 10px;
  border: 1px solid #28343b;
  border-left: 2px solid #36a99b;
  background: #11171b;
  color: #aebbc2;
  font: 9px 'DM Mono', monospace;
  line-height: 1.6;
}
.price-chart-section .chart-history-note[role="alert"] { color: #e17a73; }
@media (max-width: 760px) {
  .chart-terminal-header { grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; }
  .chart-terminal-ohlc { gap: 3px 8px; }
  .price-chart-section .chart-controls { flex-wrap: wrap; justify-content: flex-start; }
  .chart-bottom-bar { margin-left: 0; }
  .price-chart-section .chart-indicator-tools,
  .price-chart-section .chart-history-note,
  .price-chart-section .chart-source { margin-left: 0; }
  .chart-bottom-bar .chart-intervals { flex-wrap: nowrap; overflow-x: auto; }
}
@media (max-width: 480px) {
  .chart-terminal-header { grid-template-columns: minmax(0, 1fr); }
  .chart-terminal-status { grid-row: 2; }
  .chart-terminal-ohlc { grid-row: 3; }
  .chart-terminal-title > span:last-child { display: none; }
  .chart-workspace { grid-template-columns: 30px minmax(0, 1fr); gap: 4px; }
  .chart-drawing-toolbar button { width: 23px; height: 25px; }
}
.price-chart-section:fullscreen .chart-terminal-header {
  min-height: 58px;
  gap: 7px 16px;
  padding: 8px 10px 10px;
}
.price-chart-section:fullscreen .chart-terminal-title { gap: 10px; }
.price-chart-section:fullscreen .chart-terminal-title strong {
  font-size: clamp(15px, 1.4vw, 20px);
}
.price-chart-section:fullscreen .chart-terminal-title > span:last-child,
.price-chart-section:fullscreen .chart-terminal-status {
  font-size: clamp(10px, 0.9vw, 13px);
}
.price-chart-section:fullscreen .chart-terminal-title > span:last-child { display: inline; }
.price-chart-section:fullscreen .chart-live-dot { width: 11px; height: 11px; }
.price-chart-section:fullscreen .chart-terminal-ohlc {
  gap: 5px 16px;
  font-size: clamp(10px, 0.9vw, 13px);
}
.price-chart-section:fullscreen .chart-controls {
  min-height: 44px;
  flex-wrap: wrap;
  gap: 7px;
  padding: 6px 8px;
  font-size: clamp(10px, 0.85vw, 12px);
}
.price-chart-section:fullscreen .chart-controls button {
  min-width: 42px;
  height: 34px;
  padding-inline: 9px;
  font-size: clamp(10px, 0.8vw, 12px);
}
.price-chart-section:fullscreen .chart-controls .chart-metric-toggle button,
.price-chart-section:fullscreen .chart-controls .chart-scale-toggle button,
.price-chart-section:fullscreen .chart-controls .chart-type-toggle button {
  height: 30px;
  font-size: clamp(9px, 0.75vw, 11px);
}
.price-chart-section:fullscreen .chart-controls .chart-fullscreen-button {
  min-width: 78px;
}
.price-chart-section:fullscreen .chart-drawing-toolbar button {
  width: 36px;
  height: 36px;
  font-size: 15px;
}
.price-chart-section:fullscreen .chart-bottom-bar .chart-range-controls,
.price-chart-section:fullscreen .chart-bottom-bar .chart-intervals,
.price-chart-section:fullscreen .chart-indicator-tools {
  gap: 7px;
  padding: 8px 10px;
}
.price-chart-section:fullscreen .chart-bottom-bar .chart-range-controls > span,
.price-chart-section:fullscreen .chart-bottom-bar .chart-control-label,
.price-chart-section:fullscreen .chart-indicator-tools > span {
  font-size: clamp(9px, 0.75vw, 11px);
}
.price-chart-section:fullscreen .chart-bottom-bar .chart-range-controls button,
.price-chart-section:fullscreen .chart-bottom-bar .chart-intervals button,
.price-chart-section:fullscreen .chart-indicator-tools button {
  min-height: 32px;
  font-size: clamp(9px, 0.75vw, 11px);
}
.price-chart-section:fullscreen .chart-history-note,
.price-chart-section:fullscreen .chart-source {
  font-size: clamp(10px, 0.8vw, 12px);
}
.detail-primary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(290px, 340px);
  align-items: start;
  gap: 14px;
}
.price-chart-section { grid-column: 1; grid-row: 1; }
.detail-primary > :deep(.trade-panel) { grid-column: 2; grid-row: 1; }
.holder-map-panel,
.metrics-market-layout,
.detail-risk { grid-column: 1 / -1; }
.holder-map-panel,
.metrics-market-layout { margin-top: 0; }
@media (max-width: 900px) {
  .detail-primary { grid-template-columns: minmax(0, 1fr); }
  .price-chart-section,
  .detail-primary > :deep(.trade-panel),
  .holder-map-panel,
  .metrics-market-layout,
  .detail-risk { grid-column: 1; grid-row: auto; }
}
</style>