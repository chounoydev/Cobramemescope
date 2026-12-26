<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import TokenLogo from './TokenLogo.vue'
import { fetchTrendingMemecoinSparkline, type TrendingMemecoin } from '../lib/api'

const props = defineProps<{
  coins: TrendingMemecoin[]
  updatedAt: string
}>()
const emit = defineEmits<{
  close: []
  select: [coin: TrendingMemecoin]
}>()

type SparklinePoint = { timestamp: number; price: number }
type SparklineState = { points: SparklinePoint[]; status: 'loading' | 'ready' | 'empty' | 'error' }
const sparklineStates = ref<Record<string, SparklineState>>({})

function coinKey(coin: TrendingMemecoin) {
  const address = coin.chainId === 'solana' || coin.chainId === 'sui'
    ? coin.address
    : coin.address.toLowerCase()
  return `${coin.chainId}:${address}`
}

watch(
  () => `${props.updatedAt}|${props.coins.map(coinKey).join('|')}`,
  async (_key, _previous, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    sparklineStates.value = Object.fromEntries(
      props.coins.map((coin) => [coinKey(coin), { points: [], status: 'loading' }]),
    )

    let nextIndex = 0
    const loadNext = async () => {
      while (!controller.signal.aborted) {
        const coin = props.coins[nextIndex]
        nextIndex += 1
        if (!coin) return
        const key = coinKey(coin)
        try {
          const history = await fetchTrendingMemecoinSparkline(coin.chainId, coin.address, controller.signal)
          const cutoff = Date.now() - 24 * 60 * 60 * 1000
          const points = history
            .map((point) => ({
              timestamp: point.timestamp < 1_000_000_000_000 ? point.timestamp * 1000 : point.timestamp,
              price: point.close,
            }))
            .filter((point) => Number.isFinite(point.timestamp) && point.timestamp >= cutoff
              && Number.isFinite(point.price) && point.price > 0)
            .sort((left, right) => left.timestamp - right.timestamp)
            .slice(-24)
          const state = points.length > 1
            ? { points, status: 'ready' as const }
            : { points: [], status: 'empty' as const }
          sparklineStates.value = { ...sparklineStates.value, [key]: state }
        } catch {
          if (!controller.signal.aborted) {
            sparklineStates.value = {
              ...sparklineStates.value,
              [key]: { points: [], status: 'error' },
            }
          }
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(3, props.coins.length) }, () => loadNext()))
  },
  { immediate: true },
)

function sparkline(coin: TrendingMemecoin) {
  const state = sparklineStates.value[coinKey(coin)]
  if (!state || state.status !== 'ready') return null
  const prices = state.points.map((point) => point.price)
  const minimum = Math.min(...prices)
  const maximum = Math.max(...prices)
  const spread = maximum - minimum || Math.abs(maximum) * 0.002 || Number.EPSILON
  return prices
    .map((price, index) => `${(index / (prices.length - 1) * 120).toFixed(1)},${(31 - (price - minimum) / spread * 27).toFixed(1)}`)
    .join(' ')
}

function sparklineLabel(coin: TrendingMemecoin) {
  const status = sparklineStates.value[coinKey(coin)]?.status
  if (status === 'loading') return `Loading ${coin.symbol} 24-hour price chart`
  if (status === 'error' || status === 'empty') return `${coin.symbol} 24-hour price history is unavailable`
  if (status !== 'ready') return `${coin.symbol} 24-hour price history is not available`
  return `${coin.symbol} 24-hour price trend from market candles`
}

const updatedTime = computed(() => {
  const date = new Date(props.updatedAt)
  return Number.isFinite(date.getTime())
    ? date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'Waiting for first update'
})

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="pump-up-overlay" role="presentation" @click.self="emit('close')" @keydown="handleKeydown" tabindex="-1">
      <section class="pump-up-panel" role="dialog" aria-modal="true" aria-labelledby="pump-up-title" aria-label="Top 10 memecoin 24 hour gainers">
        <header class="pump-up-header">
          <div class="pump-up-heading">
            <span class="pump-up-kicker"><i></i> 5-HOUR MARKET PULSE</span>
            <h2 id="pump-up-title">Top 10 Memecoins <em>– 24H Gainers</em></h2>
            <p>24h+ pool history · completed clear review · ranked by 24-hour gain</p>
          </div>
          <div class="pump-up-header-actions">
            <strong class="pump-up-badge">PUMP UP <span aria-hidden="true">🚀</span></strong>
            <button class="pump-up-close" type="button" aria-label="Close 24-hour gainers" title="Close until the next 5-hour update" @click="emit('close')">×</button>
          </div>
        </header>
        <div v-if="coins.length" class="pump-up-grid" aria-label="Top 10 coins ranked by 24-hour gain">
          <button
            v-for="(coin, index) in coins"
            :key="coinKey(coin)"
            class="pump-up-card"
            type="button"
            :aria-label="`Open ${coin.name} (${coin.symbol}) price chart, up ${coin.change24h?.toFixed(2)} percent in 24 hours`"
            @click="emit('select', coin)"
          >
            <span class="pump-up-rank">{{ String(index + 1).padStart(2, '0') }}</span>
            <TokenLogo :src="coin.image" :symbol="coin.symbol" :address="coin.address" :size="34" />
            <span class="pump-up-token">
              <strong>{{ coin.name }}</strong>
              <small>{{ coin.symbol }} · {{ coin.chain }}</small>
            </span>
            <svg
              class="pump-up-sparkline"
              viewBox="0 0 120 36"
              preserveAspectRatio="none"
              role="img"
              :aria-label="sparklineLabel(coin)"
            >
              <polyline
                v-if="sparkline(coin)"
                :points="sparkline(coin)!"
                fill="none"
                :stroke="(coin.change24h ?? 0) >= 0 ? '#77f087' : '#ff8178'"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <text v-else x="60" y="23" fill="#9baea3" font-size="10" text-anchor="middle">{{ sparklineStates[coinKey(coin)]?.status === 'loading' ? 'loading' : 'history unavailable' }}</text>
            </svg>
            <strong class="pump-up-change">▲ {{ coin.change24h?.toFixed(2) }}%</strong>
          </button>
        </div>
        <p v-else class="pump-up-empty">No reviewed gainers currently meet the 24-hour history and clear-review requirements. Rankings refresh every 5 hours.</p>
        <footer class="pump-up-footer">
          <span>Tap a coin to open its chart. Sparklines use real market candles; missing history is shown as unavailable.</span>
          <small>Snapshot updated {{ updatedTime }} · Rankings refresh every 5 hours</small>
          <button class="pump-up-footer-close" type="button" @click="emit('close')">CLOSE <span aria-hidden="true">×</span></button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.pump-up-overlay {
  position: fixed;
  z-index: 9999;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: auto;
  padding: 24px;
  background: rgb(3 8 8 / 84%);
  backdrop-filter: blur(7px);
}

.pump-up-panel {
  display: flex;
  width: min(100%, 900px);
  max-height: min(90vh, 880px);
  max-height: min(90dvh, 880px);
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #8dca50;
  background: radial-gradient(circle at 92% 18%, rgb(92 255 129 / 13%), transparent 22%), linear-gradient(135deg, #071c20, #10272a 58%, #09170d);
  box-shadow: 0 24px 90px rgb(0 0 0 / 66%), 0 0 40px rgb(53 230 71 / 14%);
  color: #edf7ec;
}

.pump-up-header {
  display: flex;
  min-height: 112px;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 22px;
  border-bottom: 1px solid rgb(156 239 103 / 22%);
}

.pump-up-heading { min-width: 0; }
.pump-up-kicker { display: flex; align-items: center; gap: 7px; color: #83df75; font: 8px 'DM Mono', monospace; letter-spacing: 1.2px; }
.pump-up-kicker i { width: 7px; height: 7px; border-radius: 50%; background: #9bf06d; box-shadow: 0 0 12px #9bf06d; }
.pump-up-header h2 { margin: 7px 0 3px; color: #f4f8f2; font: 800 clamp(20px, 3vw, 34px)/1 Manrope, sans-serif; }
.pump-up-header h2 em { color: #8dff4f; font-style: normal; }
.pump-up-header p { margin: 8px 0 0; color: #9caeac; font-size: 11px; }
.pump-up-header-actions { display: flex; flex: 0 0 auto; align-items: center; gap: 12px; }
.pump-up-badge { padding: 9px 13px; border: 1px solid #8dff62; border-radius: 7px 0; background: rgb(61 145 79 / 12%); box-shadow: inset 0 0 18px rgb(120 255 94 / 8%); color: #a7ff70; font: 12px 'DM Mono', monospace; }
.pump-up-close { display: grid; width: 38px; height: 38px; place-items: center; border: 1px solid rgb(151 196 163 / 50%); border-radius: 50%; background: rgb(8 24 21 / 78%); color: #d3e2d6; font-size: 23px; line-height: 1; cursor: pointer; }
.pump-up-close:hover,.pump-up-close:focus-visible { border-color: #9aff67; color: #9aff67; outline: 2px solid rgb(154 255 103 / 55%); outline-offset: 3px; }

.pump-up-grid { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 10px 18px 0; }
.pump-up-card {
  display: grid;
  width: 100%;
  min-width: 0;
  min-height: 58px;
  grid-template-columns: 34px 38px minmax(0, 1fr) 120px minmax(95px, auto);
  align-items: center;
  gap: 12px;
  padding: 7px 12px;
  border: 0;
  border-bottom: 1px solid rgb(133 205 132 / 20%);
  background: rgb(4 18 20 / 62%);
  color: #edf7ec;
  text-align: left;
  cursor: pointer;
}
.pump-up-card:hover { background: rgb(25 60 43 / 78%); }
.pump-up-card:focus-visible { position: relative; z-index: 1; outline: 2px solid #9aff67; outline-offset: -3px; }
.pump-up-rank { color: #9ab0a0; font: 12px 'DM Mono', monospace; }
.pump-up-token { display: grid; min-width: 0; gap: 3px; }
.pump-up-token strong { overflow: hidden; color: #f0f7ef; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.pump-up-token small { overflow: hidden; color: #9baea3; font-size: 9px; text-overflow: ellipsis; white-space: nowrap; }
.pump-up-sparkline { display: block; width: 100%; height: 34px; overflow: visible; }
.pump-up-change { color: #65ef72; font: 700 13px 'DM Mono', monospace; text-align: right; white-space: nowrap; }

.pump-up-footer { display: flex; min-height: 60px; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 18px; border-top: 1px solid rgb(133 205 132 / 20%); color: #76d65f; font-size: 10px; }
.pump-up-footer small { color: #9aaba3; text-align: center; }
.pump-up-footer-close { display: inline-flex; min-width: 78px; height: 34px; align-items: center; justify-content: center; gap: 8px; padding: 0 11px; border: 1px solid rgb(151 196 163 / 40%); border-radius: 4px; background: rgb(8 24 21 / 78%); color: #d3e2d6; font: 10px 'DM Mono', monospace; cursor: pointer; }
.pump-up-footer-close:hover,.pump-up-footer-close:focus-visible { border-color: #9aff67; color: #9aff67; outline: 2px solid rgb(154 255 103 / 55%); outline-offset: 2px; }
.pump-up-footer-close span { font-size: 17px; }
.pump-up-empty { margin: 16px 18px; color: #c3d2c8; font-size: 12px; }

@media (max-width: 760px) {
  .pump-up-overlay { padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left)); }
  .pump-up-panel { max-height: calc(100vh - 20px); max-height: calc(100dvh - 20px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); }
  .pump-up-header { min-height: 96px; align-items: flex-start; gap: 10px; padding: 14px; }
  .pump-up-header h2 { font-size: clamp(18px, 5vw, 23px); line-height: 1.15; }
  .pump-up-header p { font-size: 10px; }
  .pump-up-header-actions { gap: 7px; }
  .pump-up-badge { padding: 7px 8px; font-size: 9px; white-space: nowrap; }
  .pump-up-close { width: 36px; height: 36px; flex: 0 0 36px; }
  .pump-up-grid { padding: 6px 8px 0; }
  .pump-up-card { min-height: 54px; grid-template-columns: 25px 34px minmax(0, 1fr) 74px minmax(78px, auto); gap: 8px; padding: 6px; }
  .pump-up-token strong { font-size: 11px; }
  .pump-up-token small { font-size: 8px; }
  .pump-up-sparkline { height: 30px; }
  .pump-up-change { font-size: 10px; }
  .pump-up-footer { min-height: 66px; flex-wrap: wrap; justify-content: flex-end; gap: 7px; padding: 9px; }
  .pump-up-footer > span { flex: 1 1 100%; }
  .pump-up-footer > small { margin-right: auto; font-size: 8px; text-align: left; }
  .pump-up-footer-close { min-width: 68px; }
}

@media (max-width: 380px) {
  .pump-up-card { grid-template-columns: 21px 30px minmax(0, 1fr) 58px minmax(70px, auto); gap: 6px; }
  .pump-up-card :deep(.token-logo) { width: 30px !important; height: 30px !important; }
  .pump-up-sparkline { height: 27px; }
  .pump-up-change { font-size: 9px; }
}
</style>
