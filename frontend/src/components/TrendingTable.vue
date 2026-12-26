<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import TokenLogo from './TokenLogo.vue'
import type { TrendingMemecoin } from '../lib/api'
import { formatCurrency } from '../lib/currency'

type MarketTimeframe = 'm5' | 'h1' | 'h6' | 'h24'
type SortKey = 'rank' | 'quality' | 'marketCap' | 'age' | 'change' | 'liquidity' | 'volume' | 'holders'

const props = withDefaults(defineProps<{
  coins: TrendingMemecoin[]
  timeframe?: MarketTimeframe
  showSecondsAge?: boolean
  watchlistKeys?: string[]
  liquidityChanges?: Record<string, { amount: number; percent: number } | null>
  pumpUpKeys?: string[]
}>(), { timeframe: 'h24', showSecondsAge: false })

const emit = defineEmits<{
  scan: [address: string]
  watchlistToggle: [coin: TrendingMemecoin]
  select: [coin: TrendingMemecoin]
}>()

const copiedAddress = ref('')
const copyMessage = ref('')
const sortKey = ref<SortKey>('rank')
const sortDescending = ref(true)
const page = ref(1)
const pageSize = 25
const ageNow = ref(Date.now())
let ageClock: number | null = null

function startAgeClock() {
  if (ageClock !== null) return
  ageClock = window.setInterval(() => { ageNow.value = Date.now() }, 1000)
}

function stopAgeClock() {
  if (ageClock === null) return
  window.clearInterval(ageClock)
  ageClock = null
}

onMounted(() => {
  if (props.showSecondsAge) startAgeClock()
})
onUnmounted(stopAgeClock)
watch(() => props.showSecondsAge, (enabled) => {
  if (enabled) startAgeClock()
  else stopAgeClock()
})

function coinKey(coin: TrendingMemecoin) {
  return `${coin.chainId}:${coin.address}`
}

function liquidityChange(coin: TrendingMemecoin) {
  return props.liquidityChanges?.[coinKey(coin)] ?? null
}

function liquidityTrackingLabel(coin: TrendingMemecoin) {
  return props.liquidityChanges && Object.hasOwn(props.liquidityChanges, coinKey(coin))
    ? 'Baseline captured; change appears after the next feed refresh'
    : 'No recent liquidity snapshot'
}

function chainThemeClass(chainId: string, chainName: string) {
  const aliases: Record<string, string> = {
    'binance-smart-chain': 'bsc',
    'bnb-chain': 'bsc',
    'avax': 'avalanche',
  }
  const supportedChains = new Set([
    'solana', 'ethereum', 'base', 'bsc', 'polygon', 'arbitrum', 'avalanche',
    'optimism', 'sui', 'ton', 'tron', 'aptos', 'linea', 'sonic', 'blast',
    'mantle', 'celo', 'fantom', 'robinhood',
  ])
  const chain = chainId.toLowerCase()
  const normalized = aliases[chain] || (supportedChains.has(chain) ? chain : chainName.toLowerCase())
  return `chain-${supportedChains.has(normalized) ? normalized : 'default'}`
}

async function copyAddress(address: string) {
  copyMessage.value = ''
  try {
    await navigator.clipboard.writeText(address)
    copiedAddress.value = address
    copyMessage.value = 'Contract address copied.'
    window.setTimeout(() => {
      if (copiedAddress.value === address) copiedAddress.value = ''
      if (copyMessage.value === 'Contract address copied.') copyMessage.value = ''
    }, 1500)
  } catch {
    copiedAddress.value = ''
    copyMessage.value = 'Clipboard access failed. Check browser permissions and try again.'
  }
}

function formatUsd(value: number | null) {
  return value === null ? '—' : formatCurrency(value, true)
}

function formatChange(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`
}

function formatActivity(value: number | null | undefined) {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : String(value)
}

function formatAge(coin: TrendingMemecoin) {
  if (props.showSecondsAge && coin.pairCreatedAt !== null && coin.pairCreatedAt !== undefined) {
    const totalSeconds = Math.max(0, Math.floor((ageNow.value - coin.pairCreatedAt) / 1000))
    if (totalSeconds < 60) return `${totalSeconds}s`
    const totalMinutes = Math.floor(totalSeconds / 60)
    if (totalMinutes < 60) return `${totalMinutes}m ${totalSeconds % 60}s`
    const totalHours = Math.floor(totalMinutes / 60)
    if (totalHours < 24) return `${totalHours}h ${totalMinutes % 60}m`
    return `${Math.floor(totalHours / 24)}d ${totalHours % 24}h`
  }
  const hours = coin.ageHours
  if (hours === null) return '—'
  if (hours < 1) return '<1h'
  if (hours < 48) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

function qualityClass(coin: TrendingMemecoin) {
  return `quality-${(coin.qualityTier || 'INSUFFICIENT').toLowerCase()}`
}

function movement(coin: TrendingMemecoin) {
  const value = props.timeframe === 'm5' ? coin.change5m
    : props.timeframe === 'h1' ? coin.change1h
      : props.timeframe === 'h6' ? coin.change6h
        : coin.change24h
  return value === null || value === undefined || !Number.isFinite(value) ? null : value
}

function sortValue(coin: TrendingMemecoin, key: Exclude<SortKey, 'rank'>) {
  if (key === 'quality') return coin.qualityScore ?? null
  if (key === 'marketCap') return coin.marketCapUsd ?? null
  if (key === 'age') return coin.ageHours
  if (key === 'change') return movement(coin)
  if (key === 'liquidity') return coin.liquidityUsd
  if (key === 'holders') return coin.holderCount ?? null
  return coin.volume24h
}

function toggleSort(key: SortKey) {
  if (sortKey.value === key) sortDescending.value = !sortDescending.value
  else {
    sortKey.value = key
    sortDescending.value = true
  }
  page.value = 1
}

const sortedCoins = computed(() => {
  const promotedCoins = props.coins.filter((coin) => coin.promotedVerified)
  const otherCoins = props.coins.filter((coin) => !coin.promotedVerified)
  if (sortKey.value === 'rank') return [...promotedCoins, ...(sortDescending.value ? otherCoins : [...otherCoins].reverse())]
  const key = sortKey.value
  return [...promotedCoins, ...otherCoins.sort((a, b) => {
    const left = sortValue(a, key)
    const right = sortValue(b, key)
    if (left === null && right !== null) return 1
    if (left !== null && right === null) return -1
    if (left === null || right === null || left === right) return 0
    return (right - left) * (sortDescending.value ? 1 : -1)
  })]
})

const pageCount = computed(() => Math.max(1, Math.ceil(sortedCoins.value.length / pageSize)))
const pageRows = computed(() => sortedCoins.value
  .slice((page.value - 1) * pageSize, page.value * pageSize)
  .map((coin, index) => ({ coin, rank: (page.value - 1) * pageSize + index + 1 })))

watch([() => props.coins, () => props.timeframe], () => {
  page.value = 1
  sortKey.value = 'rank'
})

watch(pageCount, (count) => {
  if (page.value > count) page.value = count
})

function riskIcon(level: TrendingMemecoin['risk']['level']) {
  if (level === 'critical' || level === 'danger') return '×'
  if (level === 'caution') return '△'
  if (level === 'clear') return '✓'
  return '?'
}
</script>

<template>
  <div class="trending-table-wrap" role="region" aria-label="Market listings; swipe horizontally to view all metrics" tabindex="0">
    <div class="table-swipe-hint" aria-hidden="true"><span>←</span> SWIPE FOR HOLDERS, LIQUIDITY, VOLUME &amp; RISK <span>→</span></div>
    <div class="table-tools"><span>{{ sortedCoins.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, sortedCoins.length)} of ${sortedCoins.length}` : '0 results' }}</span></div>
    <table class="trending-table">
      <thead>
        <tr>
          <th><button type="button" @click.stop="toggleSort('rank')">#<span>{{ sortKey === 'rank' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th><th>Token</th><th>Chain</th>
          <th><button type="button" @click.stop="toggleSort('quality')">Quality<span>{{ sortKey === 'quality' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('marketCap')">Market cap<span>{{ sortKey === 'marketCap' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('age')">Pool age<span>{{ sortKey === 'age' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('change')">{{ timeframe === 'm5' ? '5M' : timeframe === 'h1' ? '1H' : timeframe === 'h6' ? '6H' : '24H' }} move<span>{{ sortKey === 'change' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('holders')">Holders<span>{{ sortKey === 'holders' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('liquidity')">Liquidity<span>{{ sortKey === 'liquidity' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th><button type="button" @click.stop="toggleSort('volume')">24h volume<span>{{ sortKey === 'volume' ? (sortDescending ? ' ↓' : ' ↑') : '' }}</span></button></th>
          <th>Buys / sells</th><th>Risk review</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ coin, rank } in pageRows" :key="`${coin.chainId}:${coin.address}`" :class="{ 'boosted-row': coin.promoted }" title="Open market chart and details" @click="emit('select', coin)">
          <td class="rank-cell">{{ String(rank).padStart(2, '0') }}</td>
          <td class="token-cell">
            <TokenLogo :src="coin.image" :symbol="coin.symbol" :address="coin.address" :size="29" />
            <div><div class="token-name-line"><button class="token-detail-trigger" type="button" :aria-label="`View ${coin.name} market details`" @click.stop="emit('select', coin)">{{ coin.name }}</button><span v-if="pumpUpKeys?.includes(coinKey(coin))" class="pump-up-row-badge" title="Top 24-hour memecoin gainer">🔥 PUMP</span><span v-if="coin.promotedVerified" class="promoted-badge" title="Paid promotion approved by an admin. This badge does not certify token safety.">✓ PROMOTED</span><span v-else-if="coin.promoted" class="boost-tag" title="This token appears in DexScreener's boosted listings">BOOSTED</span></div><span>{{ coin.symbol }} · {{ coin.address.slice(0, 5) }}…{{ coin.address.slice(-4) }}</span></div>
          </td>
          <td><span class="chain-tag" :class="chainThemeClass(coin.chainId, coin.chain)">{{ coin.chain }}</span></td>
          <td><div class="quality-score" :class="qualityClass(coin)" :title="coin.qualityReasons?.join(' ') || 'Insufficient data to calculate a quality score.'"><strong>{{ coin.qualityScore == null ? '—' : coin.qualityScore.toFixed(0) }}</strong><small>{{ coin.qualityTier || 'INSUFFICIENT' }}</small></div></td>
          <td class="numeric-cell">{{ coin.marketCapUsd == null ? '—' : formatUsd(coin.marketCapUsd) }}</td>
          <td class="numeric-cell">{{ formatAge(coin) }}</td>
          <td class="move-cell" :class="movement(coin) !== null && movement(coin)! >= 0 ? 'move-up' : movement(coin) !== null ? 'move-down' : ''">{{ formatChange(movement(coin)) }}<small>{{ coin.momentumLabel }}<span v-if="coin.marketStatus && !coin.momentumLabel.includes(coin.marketStatus)"> · {{ coin.marketStatus }}</span></small></td>
          <td class="numeric-cell" :title="coin.holderCount == null ? 'Holder count is not currently available from the risk review provider.' : 'Holder count reported by the risk review provider.'">{{ coin.holderCount == null ? '—' : formatActivity(coin.holderCount) }}</td>
          <td class="liquidity-cell" :class="coin.liquidityUsd !== null && coin.liquidityUsd < 10_000 ? 'low-liquidity' : ''">
            <strong>{{ formatUsd(coin.liquidityUsd) }}</strong>
            <small v-if="liquidityChange(coin)" :class="liquidityChange(coin)!.amount > 0 ? 'liquidity-up' : liquidityChange(coin)!.amount < 0 ? 'liquidity-down' : 'liquidity-flat'" :title="`Liquidity change since the previous feed refresh: ${liquidityChange(coin)!.percent > 0 ? '+' : ''}${liquidityChange(coin)!.percent.toFixed(2)}%`">
              {{ liquidityChange(coin)!.amount > 0 ? '↑' : liquidityChange(coin)!.amount < 0 ? '↓' : '↔' }} {{ formatUsd(Math.abs(liquidityChange(coin)!.amount)) }} · {{ liquidityChange(coin)!.percent > 0 ? '+' : '' }}{{ liquidityChange(coin)!.percent.toFixed(1) }}%
            </small>
            <small v-else class="liquidity-baseline">{{ liquidityTrackingLabel(coin) }}</small>
          </td>
          <td class="numeric-cell">{{ coin.volume24h == null ? '—' : formatUsd(coin.volume24h) }}</td>
          <td class="activity-cell">{{ formatActivity(coin.buys24h) }} / {{ formatActivity(coin.sells24h) }}</td>
          <td><div class="risk-cell" :class="`risk-${coin.risk.level}`"><span>{{ riskIcon(coin.risk.level) }}</span><div><strong>{{ coin.risk.label }}</strong><small>{{ coin.risk.reasons.join(' · ') || `${coin.risk.unknownCount} unknown checks` }}</small></div></div></td>
          <td class="row-actions">
            <button class="watchlist-toggle" type="button" :class="{ saved: watchlistKeys?.includes(coinKey(coin)) }" :aria-label="watchlistKeys?.includes(coinKey(coin)) ? 'Remove from watchlist' : 'Add to watchlist'" :title="watchlistKeys?.includes(coinKey(coin)) ? 'Remove from watchlist' : 'Add to watchlist'" @click.stop="emit('watchlistToggle', coin)">{{ watchlistKeys?.includes(coinKey(coin)) ? '★' : '☆' }}</button>
            <button class="copy-address" type="button" :aria-label="copiedAddress === coin.address ? 'Address copied' : 'Copy token address'" :title="copiedAddress === coin.address ? 'Address copied' : 'Copy token address'" @click.stop="copyAddress(coin.address)">{{ copiedAddress === coin.address ? 'COPIED' : 'COPY' }}</button>
            <button class="review-action" type="button" :disabled="coin.chainId === 'sui'" :title="coin.chainId === 'sui' ? 'Sui contract risk scanning is not available yet.' : 'Open full contract risk scan'" @click.stop="emit('scan', coin.address)">{{ coin.chainId === 'sui' ? 'CHECK N/A' : 'REVIEW ↗' }}</button>
          </td>
        </tr>
        <tr v-if="coins.length === 0"><td colspan="12" class="table-empty">No launches match this view right now.</td></tr>
      </tbody>
    </table>
    <div class="table-pagination"><span>{{ copyMessage }}</span><div><button type="button" :disabled="page <= 1" aria-label="Previous page" @click="page--">‹</button><span>PAGE {{ page }} / {{ pageCount }}</span><button type="button" :disabled="page >= pageCount" aria-label="Next page" @click="page++">›</button></div></div>
  </div>
</template>

<style scoped>
.trending-table-wrap { container-type: inline-size; overflow-x: auto; border: 1px solid #dce0d7; background: #fff; }
.quality-score { display: grid; gap: 1px; }
.quality-score strong { font-family: 'DM Mono', monospace; font-size: 12px; }
.quality-score small { font-family: 'DM Mono', monospace; font-size: 7px; letter-spacing: .4px; }
.quality-strong strong { color: #1f8a4c; }
.quality-watch strong { color: #b87913; }
.quality-early strong { color: #777e74; }
.quality-insufficient strong { color: #8a9286; }
.table-tools,.table-pagination { display: flex; min-height: 36px; align-items: center; justify-content: space-between; gap: 12px; padding: 0 11px; border-bottom: 1px solid #e5e8e1; color: #81897d; font: 8px 'DM Mono', monospace; }
.trending-table th button { display: inline-flex; align-items: center; gap: 3px; padding: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; }
.trending-table th button:hover { color: #526d39; }
.trending-table th button:focus-visible,.table-pagination button:focus-visible { outline: 2px solid #8da64e; outline-offset: 2px; }
.table-pagination { min-height: 40px; border-top: 1px solid #e5e8e1; border-bottom: 0; }
.table-pagination > span { min-height: 1em; color: #8b5a4b; }
.table-pagination > div { display: flex; align-items: center; gap: 9px; }
.table-pagination button { width: 25px; height: 25px; border: 1px solid #dce0d7; background: #fff; color: #4b5844; font-size: 15px; }
.table-pagination button:disabled { cursor: not-allowed; opacity: .4; }
.trending-table { width: 100%; min-width: 1200px; table-layout: fixed; border-collapse: collapse; white-space: nowrap; text-align: left; }
.trending-table th { height: 36px; padding: 0 7px; border-bottom: 1px solid #e5e8e1; background: #f8f9f5; color: #828a7f; font-family: 'DM Mono', monospace; font-size: 7px; font-weight: 500; letter-spacing: .5px; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; }
.trending-table td { height: 61px; padding: 0 7px; border-bottom: 1px solid #eef0eb; color: #626b60; font-size: 9px; overflow: hidden; text-overflow: ellipsis; }.trending-table tbody tr:last-child td { border-bottom: 0; }.trending-table tbody tr { cursor: pointer; }.trending-table tbody tr:hover { background: #fbfcf8; }
.trending-table th:nth-child(1) { width: 36px; }.trending-table th:nth-child(2) { width: 190px; }.trending-table th:nth-child(3) { width: 78px; }.trending-table th:nth-child(4) { width: 74px; }.trending-table th:nth-child(5) { width: 96px; }.trending-table th:nth-child(6) { width: 72px; }.trending-table th:nth-child(7) { width: 92px; }.trending-table th:nth-child(8) { width: 94px; }.trending-table th:nth-child(9) { width: 92px; }.trending-table th:nth-child(10) { width: 92px; }.trending-table th:nth-child(11) { width: 184px; }.trending-table th:nth-child(12) { width: 190px; }
.rank-cell { color: #9ba296 !important; font-family: 'DM Mono', monospace; font-size: 8px !important; }.token-cell { display: flex; min-width: 0; align-items: center; gap: 7px; }.token-cell img,.token-fallback { display: grid; width: 29px; height: 29px; flex: 0 0 auto; place-items: center; border-radius: 50%; background: #e4edbf; color: #536637; object-fit: cover; font-family: Manrope, sans-serif; font-size: 11px; font-weight: 800; }.token-cell > div { min-width: 0; overflow: hidden; }.token-name-line { display: flex; align-items: center; gap: 5px; }.token-cell strong { max-width: 145px; overflow: hidden; color: #30382e; font-size: 9px; text-overflow: ellipsis; }.token-cell div > span:not(.boost-tag) { display: block; max-width: 155px; overflow: hidden; margin-top: 4px; color: #92998f; font-family: 'DM Mono', monospace; font-size: 7px; text-overflow: ellipsis; }.boost-tag { padding: 2px 4px; border: 1px solid #e2c562; background: transparent; color: #a77b08; font-family: 'DM Mono', monospace; font-size: 6px; font-weight: 700; letter-spacing: .3px; }
.token-detail-trigger { max-width: 145px; overflow: hidden; padding: 0; border: 0; background: transparent; color: #30382e; font-size: 9px; font-weight: 700; text-align: left; text-overflow: ellipsis; cursor: pointer; }.token-detail-trigger:hover { color: #617742; text-decoration: underline; }
.token-cell div > span.promoted-badge { display: inline-flex; max-width: none; align-items: center; margin-top: 0; padding: 2px 5px; border: 1px solid #78a8ff; border-radius: 999px; background: #e5efff; color: #145bd7; font-family: 'DM Mono', monospace; font-size: 6px; font-weight: 800; letter-spacing: .2px; }
.chain-tag { padding: 4px 6px; border: 1px solid #e2e6dc; background: #f9faf7; color: #687261; font-size: 8px; }.chain-solana { border-color: #cfc3ed; background: #f1edfa; color: #694ab1; }.chain-ethereum { border-color: #c6cce4; background: #edf0fa; color: #53649b; }.chain-base { border-color: #b9cdf4; background: #edf3ff; color: #315dbe; }.chain-bsc { border-color: #e6d39c; background: #fbf5df; color: #8c6a13; }.chain-polygon { border-color: #ddc4ed; background: #f6effb; color: #8246a8; }.chain-arbitrum { border-color: #b9d5e2; background: #edf6f9; color: #3d7188; }.chain-avalanche { border-color: #efc1bf; background: #fff0ef; color: #b13d3d; }.chain-optimism { border-color: #efc1bf; background: #fff0ef; color: #b13d3d; }.chain-sui { border-color: #b8d9ed; background: #edf7fc; color: #30769a; }.chain-ton { border-color: #b8d9ed; background: #edf7fc; color: #30769a; }.chain-tron { border-color: #efc1bf; background: #fff0ef; color: #b13d3d; }.chain-aptos { border-color: #d6d9d4; background: #f2f3f1; color: #515a53; }.chain-linea { border-color: #d6d9d4; background: #f2f3f1; color: #515a53; }.chain-sonic { border-color: #bce3da; background: #eef9f5; color: #267d67; }.chain-blast { border-color: #e5d3ad; background: #fbf6e9; color: #886323; }.chain-mantle { border-color: #d8d0c5; background: #f6f2ec; color: #76634b; }.chain-celo { border-color: #c7ddaa; background: #f2f8e9; color: #5c7b36; }.chain-fantom { border-color: #b9d5e2; background: #edf6f9; color: #3d7188; }.chain-robinhood { border-color: #c7ddaa; background: #f2f8e9; color: #547d2c; }.numeric-cell,.activity-cell { color: #555f52 !important; font-family: 'DM Mono', monospace; font-size: 8px !important; }.move-cell { font-family: 'DM Mono', monospace; font-size: 9px !important; }.move-cell small { display: block; margin-top: 4px; color: #92998e; font-family: 'DM Sans', sans-serif; font-size: 7px; }.move-up { color: #577b38 !important; }.move-down { color: #ac5549 !important; }.low-liquidity { color: #a56c16 !important; }
.risk-cell { display: flex; min-width: 0; align-items: center; gap: 7px; }.risk-cell > span { display: grid; width: 19px; height: 19px; flex: 0 0 auto; place-items: center; border: 1px solid currentColor; border-radius: 50%; font-size: 11px; font-weight: 800; }.risk-cell > div { min-width: 0; overflow: hidden; }.risk-cell strong,.risk-cell small { display: block; overflow: hidden; text-overflow: ellipsis; }.risk-cell strong { font-family: 'DM Mono', monospace; font-size: 7px; font-weight: 600; }.risk-cell small { max-width: 160px; margin-top: 3px; color: #8b9288; font-size: 7px; }.risk-danger { color: #ac3930; }.risk-caution { color: #96701e; }.risk-limited { color: #767e72; }.risk-clear { color: #577542; }
.risk-critical { color: #842d38; }
.row-actions { background: transparent; text-align: center; }.trending-table tbody tr:hover .row-actions { background: transparent; }.row-actions button { min-height: 29px; margin-right: 3px; padding: 6px 7px; border: 1px solid rgba(176, 194, 151, .28); background: transparent; color: #dce5d2; font-family: 'DM Mono', monospace; font-size: 7px; font-weight: 700; }.row-actions button:hover { border-color: rgba(176, 194, 151, .55); background: transparent; }.row-actions button:disabled { cursor: not-allowed; opacity: .55; }.row-actions .watchlist-toggle { width: 29px; padding: 0; color: #aeb8a3; font-size: 15px; }.row-actions .watchlist-toggle.saved { color: #e3bd57; }.row-actions .copy-address { background: transparent; color: #dce3d4; }.table-empty { height: 86px !important; text-align: center; color: #828a7e !important; font-size: 10px !important; }
@media (max-width: 1120px) {
  .trending-table { min-width: 1120px; }
  .trending-table-wrap .table-swipe-hint { display: flex; }
}
@media (max-width: 700px) {
  .trending-table { width: 1658px; min-width: 1658px; table-layout: fixed; }
  .trending-table th:nth-child(1) { width: 44px; }
  .trending-table th:nth-child(2) { width: 190px; }
  .trending-table th:nth-child(3) { width: 100px; }
  .trending-table th:nth-child(4) { width: 130px; }
  .trending-table th:nth-child(5) { width: 84px; }
  .trending-table th:nth-child(6) { width: 140px; }
  .trending-table th:nth-child(7) { width: 155px; }
  .trending-table th:nth-child(8) { width: 130px; }
  .trending-table th:nth-child(9) { width: 105px; }
  .trending-table th:nth-child(10) { width: 200px; }
  .trending-table th:nth-child(11) { width: 190px; }
  .trending-table th:nth-child(12) { width: 190px; }
  .trending-table th { height: 42px; padding: 0 10px; font-size: 8px; }
  .trending-table td { height: 72px; padding: 0 10px; font-size: 11px; }
  .token-cell { gap: 8px; }
  .token-cell img,.token-fallback { width: 30px; height: 30px; }
  .token-cell strong,.token-detail-trigger { max-width: 130px; font-size: 11px; }
  .token-cell div > span:not(.boost-tag) { max-width: 140px; font-size: 8px; }
  .chain-tag { font-size: 10px; }
  .numeric-cell,.activity-cell,.move-cell { font-size: 10px !important; }
  .move-cell small,.liquidity-cell small,.risk-cell small { display: block; font-size: 8px; }
  .risk-cell { gap: 8px; }
  .risk-cell > span { width: 22px; height: 22px; }
  .risk-cell strong { font-size: 8px; }
  .risk-cell small { max-width: 175px; line-height: 1.4; }
  .row-actions { gap: 6px; }
  .row-actions button { flex: 0 0 auto; }
  .row-actions button { min-height: 36px; padding: 7px 9px; font-size: 8px; }
  .row-actions .watchlist-toggle { width: 36px; }
  .trending-table-wrap { touch-action: pan-x pan-y; }
}
.table-swipe-hint { display: none; min-height: 34px; align-items: center; justify-content: center; gap: 9px; border-bottom: 1px solid #e5e8e1; background: #f8f9f5; color: #65744c; font: 800 8px 'DM Mono', monospace; letter-spacing: .06em; }
.trending-table-wrap:focus-visible { outline: 2px solid #8da64e; outline-offset: 2px; }
.trending-table-wrap { -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; scrollbar-color: #9eac86 #eff1eb; scrollbar-width: thin; }
.trending-table-wrap::-webkit-scrollbar { height: 7px; }
.trending-table-wrap::-webkit-scrollbar-thumb { border-radius: 999px; background: #9eac86; }
.trending-table-wrap::-webkit-scrollbar-track { background: #eff1eb; }
.table-empty { text-align: center; }
</style>