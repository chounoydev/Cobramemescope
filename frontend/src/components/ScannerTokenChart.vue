<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ColorType, createChart, CrosshairMode, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { fetchTrendingMemecoinDetails, type MarketChartInterval, type TrendingMemecoinDetails } from '../lib/api'

const props = defineProps<{
  chainId: string
  address: string
  livePrice: number | null
}>()

type ChartPoint = TrendingMemecoinDetails['chart']['points'][number]

const intervals: { value: MarketChartInterval; label: string }[] = [
  { value: '5m', label: '5M' },
  { value: '15m', label: '15M' },
  { value: '1h', label: '1H' },
  { value: '3h', label: '3H' },
  { value: '1d', label: '1D' },
]
const selectedInterval = ref<MarketChartInterval>('15m')
const chartContainer = ref<HTMLDivElement | null>(null)
const loading = ref(false)
const error = ref('')
const points = ref<ChartPoint[]>([])
let chart: IChartApi | null = null
let candleSeries: ISeriesApi<'Candlestick'> | null = null
let refreshTimer: number | null = null

const usablePoints = computed(() => {
  const normalized = points.value
    .filter((point) =>
      Number.isFinite(point.timestamp)
      && [point.open, point.high, point.low, point.close, point.priceUsd].every((value) => Number.isFinite(value) && value > 0))
    .sort((left, right) => left.timestamp - right.timestamp)
    .filter((point, index, all) => index === 0 || point.timestamp !== all[index - 1]?.timestamp)

  if (normalized.length === 0 && props.livePrice !== null && Number.isFinite(props.livePrice) && props.livePrice > 0) {
    const timestamp = Date.now()
    return [{
      timestamp,
      open: props.livePrice,
      high: props.livePrice,
      low: props.livePrice,
      close: props.livePrice,
      priceUsd: props.livePrice,
      volumeUsd: 0,
    }]
  }
  return normalized
})

function formatPrice(value: number) {
  if (value >= 1) return `$${value.toFixed(value >= 100 ? 2 : 4)}`
  if (value >= 0.0001) return `$${value.toFixed(6)}`
  return `$${value.toExponential(4)}`
}

function destroyChart() {
  chart?.remove()
  chart = null
  candleSeries = null
}

function renderChart() {
  if (!chartContainer.value) return
  destroyChart()
  if (usablePoints.value.length === 0) return

  chart = createChart(chartContainer.value, {
    autoSize: true,
    height: 300,
    layout: {
      background: { type: ColorType.Solid, color: '#071a20' },
      textColor: '#a8bdc2',
      fontFamily: "'DM Mono', monospace",
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: '#18343c' },
      horzLines: { color: '#18343c' },
    },
    rightPriceScale: {
      borderColor: '#24505b',
      scaleMargins: { top: 0.08, bottom: 0.08 },
    },
    timeScale: {
      borderColor: '#24505b',
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 3,
      barSpacing: 8,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: '#77919a', style: LineStyle.Dashed, labelBackgroundColor: '#24505b' },
      horzLine: { color: '#77919a', style: LineStyle.Dashed, labelBackgroundColor: '#24505b' },
    },
    localization: { priceFormatter: formatPrice },
  })
  candleSeries = chart.addCandlestickSeries({
    upColor: '#55d6a7',
    downColor: '#ff7777',
    borderUpColor: '#55d6a7',
    borderDownColor: '#ff7777',
    wickUpColor: '#55d6a7',
    wickDownColor: '#ff7777',
    priceFormat: { type: 'custom', formatter: formatPrice, minMove: 0.000000000001 },
  })
  candleSeries.setData(usablePoints.value.map((point) => ({
    time: Math.floor(point.timestamp / 1000) as UTCTimestamp,
    open: point.open,
    high: point.high,
    low: point.low,
    close: point.close,
  })))
  chart.timeScale().fitContent()
}

async function loadChart() {
  loading.value = true
  error.value = ''
  try {
    const details = await fetchTrendingMemecoinDetails(props.chainId, props.address, selectedInterval.value)
    points.value = details.chart.points
  } catch (loadError) {
    points.value = []
    if (props.livePrice === null || !Number.isFinite(props.livePrice) || props.livePrice <= 0) {
      error.value = loadError instanceof Error ? loadError.message : 'The market chart is temporarily unavailable.'
    }
  } finally {
    loading.value = false
  }
}

watch(usablePoints, renderChart)
watch(selectedInterval, () => void loadChart())
watch(() => [props.chainId, props.address], () => void loadChart())

onMounted(() => {
  void loadChart()
  refreshTimer = window.setInterval(() => void loadChart(), 60_000)
})

onUnmounted(() => {
  if (refreshTimer !== null) window.clearInterval(refreshTimer)
  destroyChart()
})
</script>

<template>
  <section class="scanner-chart" aria-labelledby="scanner-chart-title">
    <div class="scanner-chart-head">
      <div>
        <span>LIVE MARKET</span>
        <h3 id="scanner-chart-title">Token chart</h3>
      </div>
      <strong v-if="livePrice !== null">{{ formatPrice(livePrice) }}</strong>
    </div>
    <div class="scanner-chart-controls" aria-label="Chart interval">
      <button
        v-for="interval in intervals"
        :key="interval.value"
        type="button"
        :class="{ active: selectedInterval === interval.value }"
        @click="selectedInterval = interval.value"
      >{{ interval.label }}</button>
    </div>
    <div v-if="loading && usablePoints.length === 0" class="scanner-chart-state">Loading market chart...</div>
    <div v-else-if="error" class="scanner-chart-state scanner-chart-error">{{ error }}</div>
    <div v-else-if="usablePoints.length === 0" class="scanner-chart-state">No chart history is available for this token yet.</div>
    <div v-show="usablePoints.length > 0" ref="chartContainer" class="scanner-chart-canvas" />
  </section>
</template>

<style scoped>
.scanner-chart { border-bottom: 1px solid #1c3b44; background: #091d23; }
.scanner-chart-head { display: flex; min-height: 68px; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 20px; border-bottom: 1px solid #1c3b44; }
.scanner-chart-head span { color: #92a8ad; font-family: 'DM Mono', monospace; font-size: 8px; letter-spacing: .7px; }
.scanner-chart-head h3 { margin-top: 4px; color: #f0f8fa; font-family: Manrope, sans-serif; font-size: 13px; }
.scanner-chart-head strong { color: #55d6a7; font-family: 'DM Mono', monospace; font-size: 12px; }
.scanner-chart-controls { display: flex; gap: 5px; padding: 10px 20px 0; }
.scanner-chart-controls button { min-width: 42px; min-height: 30px; border: 1px solid #294851; border-radius: 4px; background: #0b2026; color: #aebdc1; font-family: 'DM Mono', monospace; font-size: 8px; cursor: pointer; }
.scanner-chart-controls button.active { border-color: #55d6a7; background: #17372f; color: #73e0b8; }
.scanner-chart-canvas { width: 100%; height: 300px; margin-top: 8px; }
.scanner-chart-state { display: grid; min-height: 300px; place-items: center; padding: 20px; color: #b1c5ca; text-align: center; font-size: 10px; }
.scanner-chart-error { color: #ff9e9e; }
@media (max-width: 760px) {
  .scanner-chart-head { padding: 12px; }
  .scanner-chart-controls { overflow-x: auto; padding: 9px 12px 0; }
  .scanner-chart-canvas { height: 260px; }
  .scanner-chart-state { min-height: 260px; }
}
</style>
