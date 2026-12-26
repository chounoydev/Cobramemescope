<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { TrendingMemecoin, TrendingMemecoinDetails } from '../lib/api'

type Venue = Pick<TrendingMemecoinDetails['listings'][number], 'dex' | 'pairUrl'>
type JupiterInitOptions = {
  displayMode: 'integrated'
  integratedTargetId: string
  formProps: {
    initialInputMint: string
    initialOutputMint: string
    fixedMint: string
  }
  containerStyles: { width: string; height: string; borderRadius: string; overflow: string }
  onSuccess: (result: { txid: string }) => void
  onSwapError: (result: { error?: { message?: string } | string | null }) => void
}
type JupiterPlugin = {
  init: (options: JupiterInitOptions) => void
  close: () => void
}

declare global {
  interface Window {
    Jupiter?: JupiterPlugin
  }
}

const props = defineProps<{
  coin: TrendingMemecoin
  venues: Venue[]
  fallbackPairUrl: string
}>()

const solMint = 'So11111111111111111111111111111111111111112'
const pluginUrl = 'https://plugin.jup.ag/plugin-v1.js'
let nextTargetId = 0
let pluginScriptPromise: Promise<void> | null = null

const targetId = `jupiter-trade-${++nextTargetId}`
const isSolana = computed(() => props.coin.chainId.toLowerCase() === 'solana')
const loading = ref(false)
const error = ref('')
const statusMessage = ref('')
const transactionUrl = ref('')
let requestVersion = 0
let pluginInitialized = false

function trustedHttpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

const externalVenues = computed(() => {
  const listings = props.venues
    .map((venue) => ({ dex: venue.dex, url: trustedHttpsUrl(venue.pairUrl) }))
    .filter((venue) => venue.url)
  if (listings.length) return listings
  const fallback = trustedHttpsUrl(props.fallbackPairUrl)
  return fallback ? [{ dex: 'Reported DEX pool', url: fallback }] : []
})

function loadJupiterPlugin() {
  if (window.Jupiter) return Promise.resolve()
  if (pluginScriptPromise) return pluginScriptPromise

  pluginScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = pluginUrl
    script.async = true
    script.onload = () => {
      if (window.Jupiter) {
        resolve()
        return
      }
      script.remove()
      pluginScriptPromise = null
      reject(new Error('Jupiter loaded without exposing its swap plugin.'))
    }
    script.onerror = () => {
      script.remove()
      pluginScriptPromise = null
      reject(new Error('Could not load Jupiter. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })
  return pluginScriptPromise
}

function describeSwapError(value: { message?: string } | string | null | undefined) {
  if (typeof value === 'string') return value
  return value?.message || 'Swap failed. Review the wallet and Jupiter messages before trying again.'
}

async function initializeTradePanel() {
  const version = ++requestVersion
  error.value = ''
  statusMessage.value = ''
  transactionUrl.value = ''

  if (!isSolana.value) {
    if (pluginInitialized) window.Jupiter?.close()
    pluginInitialized = false
    loading.value = false
    return
  }

  loading.value = true
  try {
    await loadJupiterPlugin()
    if (version !== requestVersion) return
    const plugin = window.Jupiter
    if (!plugin) throw new Error('Jupiter swap plugin is not available.')
    if (pluginInitialized) plugin.close()
    plugin.init({
      displayMode: 'integrated',
      integratedTargetId: targetId,
      formProps: {
        initialInputMint: solMint,
        initialOutputMint: props.coin.address,
        fixedMint: props.coin.address,
      },
      containerStyles: {
        width: '100%',
        height: '500px',
        borderRadius: '12px',
        overflow: 'hidden',
      },
      onSuccess: ({ txid }) => {
        statusMessage.value = 'Swap submitted. Check the transaction status before making another swap.'
        transactionUrl.value = typeof txid === 'string' && txid.trim()
          ? `https://solscan.io/tx/${encodeURIComponent(txid)}`
          : ''
      },
      onSwapError: ({ error: swapError }) => {
        error.value = describeSwapError(swapError)
      },
    })
    pluginInitialized = true
  } catch (loadError) {
    if (version === requestVersion) {
      error.value = loadError instanceof Error ? loadError.message : 'Could not load the swap panel.'
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

onMounted(() => { void initializeTradePanel() })
watch(() => `${props.coin.chainId}:${props.coin.address}`, () => { void initializeTradePanel() }, { flush: 'post' })

onBeforeUnmount(() => {
  requestVersion += 1
  if (pluginInitialized) window.Jupiter?.close()
  pluginInitialized = false
})
</script>

<template>
  <aside class="trade-panel" aria-label="Token trading options">
    <header class="trade-panel-header">
      <div>
        <span>TRADE TOKEN</span>
        <h3>{{ coin.symbol }}</h3>
      </div>
      <span class="trade-network">{{ coin.chain }}</span>
    </header>

    <template v-if="isSolana">
      <p class="trade-panel-note">Swap through Jupiter. Connect your wallet in the panel; app sign-in does not authorize or submit transactions.</p>
      <p v-if="loading" class="trade-panel-state" role="status">Loading Jupiter swap panel…</p>
      <p v-if="error" class="trade-panel-error" role="alert">{{ error }}</p>
      <div :id="targetId" class="jupiter-trade-target" aria-label="Jupiter token swap" />
      <p v-if="statusMessage" class="trade-panel-success" role="status">
        {{ statusMessage }}
        <a v-if="transactionUrl" :href="transactionUrl" target="_blank" rel="noopener noreferrer">VIEW ON SOLSCAN ↗</a>
      </p>
      <small class="trade-panel-disclaimer">Review the token mint, quote, slippage, fees, and transaction details in your wallet before approving. Memecoin trading can result in a total loss.</small>
    </template>

    <template v-else>
      <p class="trade-panel-note">This network is not supported by the embedded Solana swap. Open a reported pool to continue on its DEX.</p>
      <div v-if="externalVenues.length" class="trade-venue-list">
        <a v-for="venue in externalVenues" :key="`${venue.dex}:${venue.url}`" :href="venue.url" target="_blank" rel="noopener noreferrer">
          <span>{{ venue.dex }}</span><b>OPEN DEX ↗</b>
        </a>
      </div>
      <p v-else class="trade-panel-state" role="status">No supported DEX link was reported for this token.</p>
      <small class="trade-panel-disclaimer">Check the contract address and transaction details on the DEX before approving any wallet request.</small>
    </template>
  </aside>
</template>

<style scoped>
.trade-panel { min-width: 0; overflow: hidden; border: 1px solid #dfe6dc; border-radius: 12px; background: #f7faf6; }
.trade-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; border-bottom: 1px solid #e3e9e0; background: linear-gradient(110deg, #f1eaff, #e8fff4); }
.trade-panel-header > div > span { color: #777e74; font: 8px 'DM Mono', monospace; letter-spacing: .7px; }
.trade-panel-header h3 { margin-top: 3px; color: #20271e; font: 800 17px Manrope, sans-serif; }
.trade-network { color: #60764a; font: 8px 'DM Mono', monospace; }
.trade-panel-note { margin: 11px 13px; color: #687266; font-size: 10px; line-height: 1.5; }
.jupiter-trade-target { width: 100%; min-height: 420px; }
.trade-panel-state,.trade-panel-error,.trade-panel-success { margin: 10px 13px; color: #657160; font-size: 10px; line-height: 1.5; }
.trade-panel-error { padding: 9px; border-left: 3px solid #bb4b45; background: #fff0ef; color: #9c3934; }
.trade-panel-success { color: #28774c; }
.trade-panel-success a { display: inline-block; margin-left: 6px; color: #28774c; font-weight: 800; }
.trade-panel-disclaimer { display: block; margin: 10px 13px 13px; color: #858d80; font-size: 9px; line-height: 1.5; }
.trade-venue-list { display: grid; gap: 8px; padding: 0 13px; }
.trade-venue-list a { display: flex; min-height: 42px; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid #dce5d8; border-radius: 8px; background: #fff; color: #354332; font-size: 11px; text-decoration: none; }
.trade-venue-list a:hover,.trade-venue-list a:focus-visible { border-color: #84ae79; outline: 2px solid #84ae79; outline-offset: 2px; }
.trade-venue-list a b { color: #527b46; font: 800 8px 'DM Mono', monospace; white-space: nowrap; }
@media (max-width: 760px) {
  .jupiter-trade-target { min-height: 390px; }
}
</style>
