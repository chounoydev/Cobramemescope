<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  checkHolderRewardsEligibility,
  fetchCurrentHolderRewardClaim,
  fetchHolderRewardDistributions,
  fetchHolderRewardsConfig,
  submitHolderRewardClaim,
  type HolderRewardClaim,
  type HolderEligibilityResult,
  type PublicHolderRewardsConfig,
} from '../lib/api'

const props = defineProps<{ token?: string; connectedWalletAddress?: string; username?: string }>()
const emit = defineEmits<{
  'open-wallet-login': []
  'holder-reward-claim': [claim: HolderRewardClaim, shouldCreateNotification: boolean]
}>()
const claimStatusLabels: Record<HolderRewardClaim['status'], string> = {
  pending: 'REQUEST PENDING',
  processing: 'PROCESSING',
  successful: 'REWARD SENT',
  rejected: 'NOT APPROVED',
}
const config = ref<PublicHolderRewardsConfig>({
  enabled: false,
  configured: false,
  chainId: 'solana',
  tokenAddress: '',
  fundingWalletAddress: '',
  minimumTokens: 3_000_000,
  maximumTokens: null,
  weeklyCreatorRewardsUsd: 100,
  holderRewardsPercent: 15,
  referenceMarketCapUsd: 10_000,
  baseWeeklyHolderRewardsUsd: 0,
  weeklyHolderRewardsUsd: null,
  weeklyHolderRewardsTokens: null,
  weeklyRewardsPoolTokens: null,
  weeklyRewardsPoolUsd: null,
  weeklyHolderAllocationTokens: null,
  weeklyHolderAllocationUsd: null,
  remainingRewardsPoolTokens: null,
  actualFundedRewardsTokens: null,
  claimableRewardsTokens: null,
  marketCapUsd: null,
  baselineMarketCapUsd: null,
  marketCapChangePercent: null,
  marketCapMultiplier: null,
  marketCapUpdatedAt: null,
  marketCapTrackingError: null,
  fundingTrackingError: 'Configure a public funding wallet to verify funded and claimable rewards.',
})
const walletAddress = ref('')
const result = ref<HolderEligibilityResult | null>(null)
const resultDialog = ref<HTMLDialogElement | null>(null)
const loadingConfig = ref(true)
const configRefreshError = ref('')
const checking = ref(false)
const error = ref('')
const configError = ref('')
const activeClaim = ref<HolderRewardClaim | null>(null)
const distributions = ref<HolderRewardClaim[]>([])
const distributionError = ref('')
const distributionLoading = ref(false)
const balanceRefreshError = ref('')
const claimLoading = ref(false)
const claiming = ref(false)
const claimError = ref('')
const claimNotice = ref('')
const reopenResultAfterWalletLogin = ref(false)
let configRefreshTimer: ReturnType<typeof setInterval> | null = null
let balanceRefreshTimer: ReturnType<typeof setInterval> | null = null
let configRequestInFlight = false
let balanceRefreshInFlight = false
const hasCurrentRewardEstimate = computed(() => (
  config.value.configured
  && !config.value.marketCapTrackingError
  && config.value.marketCapUsd !== null
  && config.value.marketCapUsd > 0
  && config.value.baselineMarketCapUsd !== null
  && config.value.baselineMarketCapUsd > 0
  && config.value.marketCapUpdatedAt !== null
  && Number.isFinite(Date.parse(config.value.marketCapUpdatedAt))
  && config.value.marketCapChangePercent !== null
  && Number.isFinite(config.value.marketCapChangePercent)
  && config.value.weeklyHolderRewardsTokens !== null
  && Number.isFinite(config.value.weeklyHolderRewardsTokens)
  && config.value.weeklyRewardsPoolTokens !== null
  && Number.isFinite(config.value.weeklyRewardsPoolTokens)
  && config.value.weeklyHolderAllocationTokens !== null
  && Number.isFinite(config.value.weeklyHolderAllocationTokens)
))
const chainName = computed(() => ({
  solana: 'Solana',
  ethereum: 'Ethereum',
  base: 'Base',
  bsc: 'BNB Chain',
  polygon: 'Polygon',
  arbitrum: 'Arbitrum',
  avalanche: 'Avalanche',
  optimism: 'Optimism',
}[config.value.chainId] || config.value.chainId))
const displayUsername = computed(() => props.username?.trim() || '')
const greetingUsername = computed(() => walletMatches.value ? displayUsername.value : '')
const walletMatches = computed(() => {
  if (!props.connectedWalletAddress || !result.value) return false
  return config.value.chainId === 'solana'
    ? props.connectedWalletAddress === result.value.walletAddress
    : props.connectedWalletAddress.toLowerCase() === result.value.walletAddress.toLowerCase()
})
const claimStatusText = computed(() => activeClaim.value
  ? claimStatusLabels[activeClaim.value.status]
  : 'CLAIM WEEKLY REWARD')

async function loadConfig(background = false) {
  if (configRequestInFlight) return
  configRequestInFlight = true
  if (!background) {
    loadingConfig.value = true
    configError.value = ''
  }
  try {
    config.value = await fetchHolderRewardsConfig()
    configError.value = ''
    configRefreshError.value = ''
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Could not load holder reward settings.'
    if (background) configRefreshError.value = message
    else configError.value = message
  } finally {
    configRequestInFlight = false
    if (!background) loadingConfig.value = false
  }
}

async function checkWallet() {
  if (!config.value.configured || checking.value) return
  closeResultDialog()
  checking.value = true
  error.value = ''
  balanceRefreshError.value = ''
  claimError.value = ''
  claimNotice.value = ''
  activeClaim.value = null
  result.value = null
  try {
    result.value = await checkHolderRewardsEligibility(walletAddress.value.trim())
    await openResultDialog()
    if (walletMatches.value && props.token) await refreshClaimStatus()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not verify this wallet’s token balance.'
  } finally {
    checking.value = false
  }
}

async function refreshCheckedWallet() {
  if (!result.value || checking.value || balanceRefreshInFlight || !config.value.configured) return
  const checkedAddress = result.value.walletAddress
  balanceRefreshInFlight = true
  try {
    const updated = await checkHolderRewardsEligibility(checkedAddress)
    if (result.value?.walletAddress === checkedAddress) result.value = updated
    if (walletMatches.value && props.token) await refreshClaimStatus()
    balanceRefreshError.value = ''
  } catch (cause) {
    balanceRefreshError.value = cause instanceof Error ? cause.message : 'Balance refresh failed.'
  } finally {
    balanceRefreshInFlight = false
  }
}

async function loadDistributions() {
  if (distributionLoading.value) return
  distributionLoading.value = true
  distributionError.value = ''
  try {
    distributions.value = await fetchHolderRewardDistributions()
  } catch (cause) {
    distributionError.value = cause instanceof Error ? cause.message : 'Could not load verified distribution history.'
  } finally {
    distributionLoading.value = false
  }
}

async function openResultDialog() {
  reopenResultAfterWalletLogin.value = false
  await nextTick()
  if (resultDialog.value && !resultDialog.value.open) resultDialog.value.showModal()
}

function closeResultDialog() {
  if (resultDialog.value?.open) resultDialog.value.close()
}

function requestWalletLogin() {
  reopenResultAfterWalletLogin.value = Boolean(result.value && resultDialog.value?.open)
  closeResultDialog()
  emit('open-wallet-login')
}

async function refreshClaimStatus() {
  if (!props.token || !walletMatches.value || claimLoading.value) return
  claimLoading.value = true
  claimError.value = ''
  try {
    activeClaim.value = await fetchCurrentHolderRewardClaim(props.token)
    if (activeClaim.value) emit('holder-reward-claim', activeClaim.value, false)
  } catch (cause) {
    claimError.value = cause instanceof Error ? cause.message : 'Could not load this week’s claim status.'
  } finally {
    claimLoading.value = false
  }
}

async function claimWeeklyReward() {
  if (!props.token || !props.connectedWalletAddress) {
    requestWalletLogin()
    return
  }
  if (!walletMatches.value || !result.value?.eligible) {
    claimError.value = 'Sign in with the same wallet you checked to request a reward.'
    return
  }
  claiming.value = true
  claimError.value = ''
  claimNotice.value = ''
  try {
    const response = await submitHolderRewardClaim(props.token)
    activeClaim.value = response.claim
    emit('holder-reward-claim', response.claim, true)
    claimNotice.value = response.created
      ? 'Your claim is pending processing. Estimated review and transfer time is 1–2 hours; timing may vary.'
      : 'A claim for this wallet is already recorded for this week.'
  } catch (cause) {
    claimError.value = cause instanceof Error ? cause.message : 'Could not submit this week’s claim.'
  } finally {
    claiming.value = false
  }
}

async function checkConnectedWallet() {
  if (!props.connectedWalletAddress) {
    requestWalletLogin()
    return
  }
  walletAddress.value = props.connectedWalletAddress
  await checkWallet()
}

watch(
  () => [props.token, props.connectedWalletAddress],
  () => {
    activeClaim.value = null
    if (walletMatches.value && props.token) void refreshClaimStatus()
    if (reopenResultAfterWalletLogin.value && props.token && props.connectedWalletAddress) {
      reopenResultAfterWalletLogin.value = false
      void openResultDialog()
    }
  },
)

function formatAmount(amount: string) {
  const parsed = Number(amount)
  return Number.isFinite(parsed)
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(parsed)
    : amount
}

function formatRewardToken(amount: number) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(amount)
}

function formatEstimatedRewardTokens(amount: number | null) {
  return amount === null
    ? 'Not verified'
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amount)
}

function formatShare(amount: number) {
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(amount)}%`
}

onMounted(() => {
  void loadConfig()
  void loadDistributions()
  configRefreshTimer = setInterval(() => void loadConfig(true), 30_000)
  balanceRefreshTimer = setInterval(() => void refreshCheckedWallet(), 30_000)
})

onUnmounted(() => {
  if (configRefreshTimer) clearInterval(configRefreshTimer)
  if (balanceRefreshTimer) clearInterval(balanceRefreshTimer)
})
</script>

<template>
  <section class="holder-rewards-page" aria-labelledby="holder-rewards-title">
    <header class="holder-rewards-hero">
      <span class="holder-rewards-eyebrow"><i></i> TOKEN HOLDER CHECK · {{ chainName.toUpperCase() }}</span>
      <h1 id="holder-rewards-title">Holders rewards<span>.</span></h1>
      <p>Verify the actual token balance in a public wallet address. Hold at least {{ config.minimumTokens.toLocaleString() }} whole tokens to qualify. There is no upper limit.</p>
    </header>

    <section class="holder-rewards-estimate" aria-labelledby="holder-rewards-estimate-title">
      <div class="holder-rewards-estimate-heading">
        <span>LIVE ESTIMATE · AUTO-REFRESHES EVERY 30 SECONDS</span>
        <h2 id="holder-rewards-estimate-title">Estimated Rewards for All Holders</h2>
      </div>
      <div v-if="loadingConfig" class="holder-rewards-estimate-state" role="status" aria-live="polite">
        Loading the latest estimate…
      </div>
      <div v-else-if="configError" class="holder-rewards-estimate-state" role="alert">
        <strong>Estimate temporarily unavailable</strong>
        <span>{{ configError }}</span>
        <button type="button" class="holder-rewards-estimate-retry" @click="loadConfig()">RETRY</button>
      </div>
      <div v-else-if="!config.configured" class="holder-rewards-estimate-state" role="status">
        Rewards are not configured yet.
      </div>
      <div v-else-if="!hasCurrentRewardEstimate" class="holder-rewards-estimate-state" role="status" aria-live="polite">
        <strong>Live estimate unavailable</strong>
        <span>{{ config.marketCapTrackingError || 'Waiting for a valid market-data update. No live amount is shown until data is available.' }}</span>
      </div>
      <div v-else class="holder-rewards-estimate-value" aria-live="polite">
        <div class="holder-rewards-src-total-grid">
          <div class="holder-rewards-src-total">
            <img src="/rug-checker-inu-coin.png" alt="$SRC token logo" />
            <div>
              <small>ESTIMATED TOTAL REWARDS POOL</small>
              <strong>{{ formatEstimatedRewardTokens(config.weeklyRewardsPoolTokens) }} <span>$SRC</span></strong>
            </div>
          </div>
          <div class="holder-rewards-holder-allocation">
            <small>ESTIMATED HOLDER ALLOCATION · {{ config.holderRewardsPercent }}%</small>
            <strong>{{ formatEstimatedRewardTokens(config.weeklyHolderRewardsTokens) }} <span>$SRC</span></strong>
            <small>Reserved for eligible holders; bonus rewards use a 1.10× weight.</small>
          </div>
        </div>
        <div class="holder-rewards-funding-state">
          <span>ACTUAL FUNDED: <template v-if="config.actualFundedRewardsTokens === null">Not verified</template><template v-else>{{ formatEstimatedRewardTokens(config.actualFundedRewardsTokens) }} $SRC</template></span>
          <span>AVAILABLE FOR CLAIM REQUESTS: <template v-if="config.claimableRewardsTokens === null">Not verified</template><template v-else>{{ formatEstimatedRewardTokens(config.claimableRewardsTokens) }} $SRC</template></span>
          <small v-if="config.fundingWalletAddress">
            Funding source: configured Solana wallet <code>{{ config.fundingWalletAddress }}</code>. Requests still require manual review.
          </small>
          <small>{{ config.fundingTrackingError || 'The funded balance is verified on-chain; estimates are not guaranteed payouts.' }}</small>
        </div>
        <p class="holder-rewards-estimate-method">
          Estimate formula: 500,000 SRC × live market cap ÷ $10,000; 15% is allocated to eligible holders by weighted balance.
          Market data updated {{ config.marketCapUpdatedAt ? new Date(config.marketCapUpdatedAt).toLocaleString() : 'not yet verified' }}.
          Requests are manually reviewed; estimated amounts are not guaranteed payouts.
        </p>
      </div>
      <p v-if="configRefreshError && hasCurrentRewardEstimate" class="holder-rewards-estimate-stale" role="status">
        Refresh failed. Showing the last successful estimate. {{ configRefreshError }}
      </p>
    </section>

    <section class="holder-rewards-card" aria-label="Check token holder eligibility">
      <div class="holder-rewards-card-head">
        <div><span>ON-CHAIN BALANCE LOOKUP</span><h2>Check a wallet</h2></div>
        <span class="holder-rewards-chain">{{ chainName }}</span>
      </div>

      <p v-if="loadingConfig" class="holder-rewards-status" role="status">Loading holder reward settings…</p>
      <p v-else-if="configError" class="holder-rewards-error" role="alert">{{ configError }}</p>
      <div v-else-if="!config.configured" class="holder-rewards-unavailable" role="status">
        <strong>Token checks are not live yet</strong>
        <span>The owner will set the token mint and enable balance checks from the admin dashboard when the token is live.</span>
      </div>
      <form v-else class="holder-rewards-form" @submit.prevent="checkWallet">
        <label for="holder-wallet-address">Wallet address</label>
        <div class="holder-rewards-input-row">
          <input
            id="holder-wallet-address"
            v-model="walletAddress"
            type="text"
            inputmode="text"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            maxlength="128"
            :placeholder="config.chainId === 'solana' ? 'Paste a Solana wallet address' : 'Paste an EVM wallet address'"
            :disabled="checking"
            required
          />
          <button type="submit" :disabled="checking || !walletAddress.trim()">
            {{ checking ? 'CHECKING…' : 'CHECK ELIGIBILITY' }} <span aria-hidden="true">↗</span>
          </button>
        </div>
        <small>Read-only check. No wallet connection or transaction is required.</small>
      </form>

      <p v-if="error" class="holder-rewards-error" role="alert">{{ error }}</p>
      <button v-if="result" type="button" class="holder-result-reopen" @click="openResultDialog">VIEW LAST ELIGIBILITY RESULT</button>
    </section>

    <dialog
      v-if="result"
      ref="resultDialog"
      class="holder-result-dialog"
      aria-labelledby="holder-result-dialog-title"
      @click.self="closeResultDialog"
    >
      <div class="holder-result-dialog-head">
        <span>WALLET ELIGIBILITY RESULT</span>
        <button type="button" class="holder-result-close" @click="closeResultDialog">CLOSE <span aria-hidden="true">×</span></button>
      </div>
      <article class="holder-result-hero" :class="{ eligible: result.eligible }" aria-live="polite">
        <div class="holder-result-mascot" :class="{ sad: !result.eligible }">
          <img src="/mascot-profile.png" alt="Shiba holder rewards mascot" />
          <span aria-hidden="true">{{ result.eligible ? '🥳' : '😢' }}</span>
        </div>
        <div class="holder-result-content">
          <span class="holder-result-eyebrow">{{ result.eligible ? 'ELIGIBILITY CONFIRMED' : 'HOLDER CHECK COMPLETE' }}</span>
          <h3 id="holder-result-dialog-title">
            <template v-if="result.eligible">CONGRATULATIONS<span v-if="greetingUsername">, {{ greetingUsername }}</span>!</template>
            <template v-else>KEEP HOLDING!</template>
          </h3>
          <p v-if="result.eligible">Your wallet qualifies for this week’s holder rewards.</p>
          <p v-else>Your wallet is not eligible yet. Keep holding and check again when your balance reaches the minimum.</p>
          <div class="holder-result-balance">
            <span>YOUR BALANCE</span>
            <strong>{{ formatAmount(result.amount) }} <small>$SRC</small></strong>
            <small>Minimum {{ result.minimumTokens.toLocaleString() }} $SRC · no upper limit</small>
            <small>Last balance verification: {{ new Date(result.checkedAt).toLocaleString() }}</small>
          </div>
          <small v-if="balanceRefreshError" class="holder-result-warning" role="status">Automatic balance refresh failed: {{ balanceRefreshError }}</small>
          <div v-if="result.eligible" class="holder-result-reward">
            <span>ESTIMATED WEEKLY REWARD</span>
            <strong v-if="result.estimate?.estimatedRewardTokens !== null && result.estimate?.estimatedRewardTokens !== undefined">
              ≈ {{ formatRewardToken(result.estimate.estimatedRewardTokens) }} $SRC
            </strong>
            <strong v-else>Token estimate unavailable</strong>
            <small v-if="result.estimate">
              Base estimate: {{ formatRewardToken(result.estimate.baseEstimatedRewardTokens) }} $SRC · weighted share {{ formatShare(result.estimate.holderSharePercent) }}
            </small>
            <small v-if="result.estimate">
              Allocation balance {{ formatAmount(result.estimate.snapshotHolderBalance) }} $SRC · all-holder snapshot {{ new Date(result.estimate.snapshotUpdatedAt).toLocaleString() }}.
            </small>
            <small v-if="result.estimate">
              Bonus multiplier: {{ result.estimate.bonusMultiplier.toFixed(2) }}×
            </small>
            <small v-if="result.estimate && result.estimate.bonusPercent > 0" class="holder-result-bonus">
              1.10× weight (+{{ result.estimate.bonusPercent }}%): +{{ formatRewardToken(result.estimate.bonusRewardTokens) }} $SRC for holding at least 5M $SRC. Added to the total estimate and claim request; transfers remain subject to review.
            </small>
            <small v-else-if="result.estimate">
              Standard 1.00× weight; the 1.10× bonus applies to balances of at least 5M $SRC.
            </small>
            <small v-if="result.estimateError" class="holder-result-warning" role="status">{{ result.estimateError }}</small>
          </div>
          <div v-if="result.eligible" class="holder-claim-actions">
            <button
              v-if="!token || !connectedWalletAddress"
              type="button"
              class="holder-claim-button"
              @click="requestWalletLogin"
            >CONNECT WALLET TO CLAIM</button>
            <button
              v-else-if="!walletMatches"
              type="button"
              class="holder-claim-button"
              :disabled="checking"
              @click="checkConnectedWallet"
            >{{ checking ? 'CHECKING WALLET…' : 'CHECK MY CONNECTED WALLET' }}</button>
            <button
              v-else-if="!activeClaim"
              type="button"
              class="holder-claim-button"
              :disabled="claiming || claimLoading || !result.estimate?.estimatedRewardTokens"
              @click="claimWeeklyReward"
            >{{ claiming ? 'SUBMITTING…' : 'CLAIM WEEKLY REWARD' }}</button>
            <button
              v-else
              type="button"
              class="holder-claim-button"
              disabled
            >{{ claimStatusText }}</button>
            <p v-if="!token" class="holder-claim-help">Sign in with the wallet you checked to request its weekly reward.</p>
            <p v-else-if="!connectedWalletAddress" class="holder-claim-help">Connect a wallet to make a claim. Email sign-in alone cannot claim on-chain token rewards.</p>
            <p v-else-if="!walletMatches" class="holder-claim-help">Claims are restricted to your signed-in wallet. Check its balance, or switch to the checked wallet.</p>
            <p v-else-if="activeClaim" class="holder-claim-help" role="status">
              {{ activeClaim.status === 'pending' ? 'Pending processing. Manual review and transfer are estimated to take 1–2 hours; timing may vary.' : activeClaim.status === 'processing' ? 'Your reward is being processed manually. Estimated review and transfer time is 1–2 hours; timing may vary.' : activeClaim.status === 'successful' ? 'The finalized on-chain reward transfer has been verified.' : 'This claim was not approved. You can try again next week.' }}
            </p>
            <p v-if="claimNotice" class="holder-claim-help" role="status">{{ claimNotice }}</p>
            <p v-if="claimError" class="holder-claim-error" role="alert">{{ claimError }}</p>
            <button
              v-if="token && connectedWalletAddress && !walletMatches"
              type="button"
              class="holder-claim-switch"
              @click="requestWalletLogin"
            >SWITCH TO CHECKED WALLET</button>
            <a
              v-if="activeClaim?.status === 'successful' && activeClaim.transactionSignature && activeClaim.chainId === 'solana'"
              class="holder-claim-signature"
              :href="`https://explorer.solana.com/tx/${activeClaim.transactionSignature}`"
              target="_blank"
              rel="noopener noreferrer"
            >View transfer</a>
            <button v-if="activeClaim" type="button" class="holder-claim-refresh" :disabled="claimLoading" @click="refreshClaimStatus">
              {{ claimLoading ? 'REFRESHING…' : 'REFRESH CLAIM STATUS' }}
            </button>
          </div>
        </div>
      </article>
    </dialog>

    <section class="holder-rewards-distributions" aria-labelledby="holder-rewards-distributions-title">
      <div class="holder-rewards-distributions-heading">
        <div><span>ON-CHAIN VERIFIED ONLY</span><h2 id="holder-rewards-distributions-title">Distribution history</h2></div>
        <button type="button" :disabled="distributionLoading" @click="loadDistributions">{{ distributionLoading ? 'LOADING…' : 'REFRESH' }}</button>
      </div>
      <p v-if="distributionError" class="holder-rewards-error" role="alert">{{ distributionError }}</p>
      <p v-else-if="!distributions.length" class="holder-rewards-distributions-empty">No finalized holder reward transfers have been verified.</p>
      <article v-for="distribution in distributions" :key="distribution.id" class="holder-rewards-distribution">
        <div>
          <strong>{{ formatAmount(distribution.estimatedRewardTokens) }} $SRC</strong>
          <small>{{ distribution.walletAddress }} · {{ distribution.verifiedAt ? new Date(distribution.verifiedAt).toLocaleString() : 'Verification timestamp unavailable' }}</small>
        </div>
        <a
          v-if="distribution.transactionSignature"
          :href="`https://explorer.solana.com/tx/${distribution.transactionSignature}`"
          target="_blank"
          rel="noopener noreferrer"
        >View finalized transfer</a>
      </article>
      <p class="holder-rewards-distribution-note">Funding is held in the configured public SRC wallet. Claims are reviewed manually; distributions appear here only after a finalized Solana transfer is verified.</p>
    </section>

    <aside class="holder-rewards-note">
      <strong>Holder rewards and task points are separate</strong>
      <p>Claim requests are recorded once per wallet each UTC week and reviewed by the admin. Transfers are sent manually; this page never sends tokens automatically. SHIBA Points are separate and earned through the Tasks page.</p>
    </aside>
  </section>
</template>

<style scoped>
.holder-rewards-page { display: grid; max-width: 900px; gap: 18px; margin: 0 auto; padding: 28px 0 40px; }
.holder-rewards-hero { padding: 8px 0 10px; }
.holder-rewards-eyebrow { display: flex; align-items: center; gap: 8px; color: #e6edda; font: 800 9px 'DM Mono', monospace; letter-spacing: .1em; text-shadow: 0 1px 4px rgb(0 0 0 / 75%); }
.holder-rewards-eyebrow i { width: 15px; height: 2px; background: #d9ef6e; }
.holder-rewards-hero h1 { margin-top: 12px; color: #d9ef6e; font: 800 clamp(30px, 5vw, 46px) / 1.05 Manrope, sans-serif; letter-spacing: -.05em; text-shadow: 0 2px 9px rgb(0 0 0 / 62%); }
.holder-rewards-hero h1 span { color: #d9ef6e; }
.holder-rewards-hero p { max-width: 680px; margin-top: 12px; color: #f5f7f0; font-size: 14px; line-height: 1.7; text-shadow: 0 1px 5px rgb(0 0 0 / 92%); }
.holder-rewards-estimate { display: grid; gap: 18px; padding: clamp(20px, 4vw, 30px); border: 1px solid rgb(205 224 207 / 18%); border-radius: 12px; background: linear-gradient(145deg, #0d1713, #101a18 58%, #0c1518); }
.holder-rewards-estimate-heading > span,.holder-rewards-personal-heading > span { color: #bfd29f; font: 800 8px 'DM Mono', monospace; letter-spacing: .1em; }
.holder-rewards-estimate-heading h2 { margin-top: 7px; color: #f0f5eb; font: 700 clamp(19px, 3vw, 24px) / 1.25 Manrope, sans-serif; letter-spacing: -.025em; }
.holder-rewards-estimate-state { display: grid; justify-items: start; gap: 8px; padding: 18px; border: 1px solid rgb(220 238 222 / 12%); border-radius: 8px; background: rgb(3 13 18 / 42%); color: #c3cec4; font-size: 12px; line-height: 1.55; }
.holder-rewards-estimate-state strong { color: #e8eee1; font: 700 14px Manrope, sans-serif; }
.holder-rewards-estimate-state span { overflow-wrap: anywhere; }
.holder-rewards-estimate-retry { padding: 8px 12px; border: 1px solid rgb(183 223 113 / 35%); border-radius: 4px; background: rgb(183 223 113 / 8%); color: #d9efb0; font: 700 9px 'DM Mono', monospace; cursor: pointer; }
.holder-rewards-estimate-retry:hover { background: rgb(183 223 113 / 14%); }
.holder-rewards-estimate-value { display: grid; justify-items: start; gap: 10px; padding: 18px 20px; border: 1px solid rgb(183 223 113 / 19%); border-radius: 8px; background: rgb(6 17 14 / 58%); }
.holder-rewards-src-total-grid { display: grid; width: 100%; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.holder-rewards-src-total { display: flex; align-items: center; gap: 14px; }
.holder-rewards-src-total > img { width: 48px; height: 48px; border: 1px solid rgb(205 224 207 / 22%); border-radius: 50%; object-fit: cover; }
.holder-rewards-src-total > div { display: grid; gap: 6px; }
.holder-rewards-holder-allocation { display: grid; align-content: center; gap: 6px; min-width: 0; padding: 8px 12px; border-left: 1px solid rgb(183 223 113 / 24%); }
.holder-rewards-holder-allocation > small:last-child { color: #aab8ae; font-size: 10px; line-height: 1.5; letter-spacing: 0; }
.holder-rewards-src-total-grid strong { font-size: clamp(22px, 5vw, 36px); overflow-wrap: anywhere; white-space: normal; }
.holder-rewards-funding-state { display: flex; flex-wrap: wrap; gap: 8px 18px; color: #c3cec4; font: 700 9px 'DM Mono', monospace; }
.holder-rewards-funding-state small { flex-basis: 100%; color: #aab8ae; font: 400 10px/1.5 Manrope, sans-serif; letter-spacing: 0; }
.holder-rewards-estimate-method,.holder-rewards-distribution-note { margin: 0; color: #aab8ae; font-size: 10px; line-height: 1.55; }
.holder-rewards-distributions { display: grid; gap: 12px; margin-top: 20px; padding: 18px; border: 1px solid rgb(205 224 207 / 18%); background: rgb(8 19 23 / 95%); }
.holder-rewards-distributions-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.holder-rewards-distributions-heading span { color: #9baa9d; font: 8px 'DM Mono', monospace; letter-spacing: .08em; }
.holder-rewards-distributions-heading h2 { margin-top: 4px; color: #edf3e8; font: 700 17px Manrope, sans-serif; }
.holder-rewards-distributions-heading button { padding: 8px 10px; border: 1px solid rgb(183 223 113 / 28%); background: rgb(183 223 113 / 7%); color: #d7e9c2; font: 700 8px 'DM Mono', monospace; cursor: pointer; }
.holder-rewards-distributions-heading button:disabled { opacity: .6; cursor: wait; }
.holder-rewards-distribution { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-top: 1px solid rgb(205 224 207 / 12%); }
.holder-rewards-distribution > div { display: grid; gap: 4px; min-width: 0; }
.holder-rewards-distribution strong { color: #d4e7c1; font: 700 12px Manrope, sans-serif; }
.holder-rewards-distribution small { overflow-wrap: anywhere; color: #9eac9f; font-size: 9px; }
.holder-rewards-distribution a { flex: 0 0 auto; color: #c1e49b; font-size: 9px; }
.holder-rewards-distributions-empty { color: #aab8ae; font-size: 11px; }
.holder-rewards-estimate-value small { color: #aab8ae; font: 800 9px 'DM Mono', monospace; letter-spacing: .1em; }
.holder-rewards-estimate-value strong { color: #d5e8bd; font: 700 clamp(34px, 7vw, 48px) / 1.1 Manrope, sans-serif; letter-spacing: -.045em; }
.holder-rewards-estimate-value strong span { margin-left: 5px; color: #aab8ae; font-size: .45em; letter-spacing: .03em; }
.holder-rewards-estimate-stale { padding: 10px 12px; border-left: 2px solid #9db981; background: rgb(183 223 113 / 6%); color: #c9d4c2; font-size: 11px; line-height: 1.5; }
.holder-rewards-card { overflow: hidden; border: 1px solid rgb(205 224 207 / 22%); background: rgb(8 19 23 / 95%); box-shadow: 0 14px 38px rgb(0 0 0 / 28%); }
.holder-rewards-card-head { display: flex; min-height: 68px; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px; border-bottom: 1px solid rgb(220 238 222 / 13%); }
.holder-rewards-card-head > div > span { color: #aab8ae; font: 8px 'DM Mono', monospace; letter-spacing: .08em; }
.holder-rewards-card-head h2 { margin-top: 4px; color: #f0f5eb; font: 700 17px Manrope, sans-serif; }
.holder-rewards-chain { padding: 7px 10px; border: 1px solid rgb(217 239 110 / 26%); background: rgb(217 239 110 / 8%); color: #d9ef6e; font: 9px 'DM Mono', monospace; }
.holder-rewards-form { display: grid; gap: 8px; padding: 17px 18px 19px; }
.holder-rewards-form label { color: #d2dbd0; font: 800 9px 'DM Mono', monospace; }
.holder-rewards-input-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 9px; }
.holder-rewards-input-row input { min-width: 0; min-height: 48px; padding: 0 13px; border: 1px solid rgb(205 224 207 / 22%); border-radius: 6px; outline: 0; background: rgb(3 13 18 / 78%); color: #f0f5eb; font: 13px 'DM Sans', sans-serif; }
.holder-rewards-input-row input::placeholder { color: #9aa79d; }
.holder-rewards-input-row input:focus { border-color: #b7df71; box-shadow: 0 0 0 3px rgb(183 223 113 / 16%); }
.holder-rewards-input-row button { display: inline-flex; min-height: 48px; align-items: center; justify-content: center; gap: 12px; padding: 0 16px; border-radius: 6px; background: #263426; color: #f5f8ef; font: 800 9px 'DM Mono', monospace; letter-spacing: .04em; }
.holder-rewards-input-row button:disabled { cursor: wait; opacity: .58; }
.holder-rewards-input-row button span { color: #b7df71; font-size: 15px; }
.holder-rewards-form > small { color: #aab8ae; font-size: 10px; }
.holder-rewards-status,.holder-rewards-error { margin: 16px 18px; color: #c3cec4; font-size: 11px; }
.holder-rewards-error { color: #ffaaa0; }
.holder-rewards-unavailable { display: grid; gap: 6px; margin: 16px 18px; padding: 14px; border: 1px solid rgb(202 169 126 / 28%); background: rgb(62 45 30 / 48%); }
.holder-rewards-unavailable strong { color: #f1dfbf; font: 700 13px Manrope, sans-serif; }
.holder-rewards-unavailable span { color: #d4c3a9; font-size: 11px; line-height: 1.5; }
.holder-rewards-result { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 18px 18px; padding: 14px; border: 1px solid rgb(211 153 126 / 28%); border-left: 3px solid #c17a56; background: rgb(66 39 31 / 58%); }
.holder-rewards-result.eligible { border-color: rgb(183 223 113 / 28%); border-left-color: #9cc75a; background: rgb(29 55 35 / 68%); }
.holder-rewards-result > div { display: grid; gap: 4px; }
.holder-rewards-result > div > span { color: #f0b391; font: 800 8px 'DM Mono', monospace; letter-spacing: .08em; }
.holder-rewards-result.eligible > div > span { color: #c7e98b; }
.holder-rewards-result strong { color: #f0f5eb; font: 700 13px Manrope, sans-serif; }
.holder-rewards-result small,.holder-rewards-result time { color: #c0c9bd; font-size: 10px; }
.holder-rewards-personal-estimate { display: grid; gap: 6px; margin: -4px 18px 18px; padding: 13px 14px; border: 1px solid rgb(183 223 113 / 24%); background: rgb(25 48 32 / 72%); }
.holder-rewards-personal-heading { display: grid; gap: 5px; }
.holder-rewards-personal-heading strong { color: #d9ef6e; font: 800 20px Manrope, sans-serif; }
.holder-rewards-personal-estimate p { color: #c3cec4; font-size: 10px; line-height: 1.5; }
.holder-rewards-personal-estimate .holder-rewards-estimate-warning { color: #e8c793; }
.holder-rewards-note { padding: 14px 16px; border: 1px solid rgb(205 224 207 / 22%); background: linear-gradient(115deg, rgb(8 22 25 / 94%), rgb(12 23 31 / 94%)); box-shadow: 0 8px 24px rgb(0 0 0 / 24%); }
.holder-rewards-note strong { color: #eaf1e6; font: 700 12px Manrope, sans-serif; }
.holder-rewards-note p { margin-top: 5px; color: #c3cec4; font-size: 11px; line-height: 1.6; }
@media (max-width: 560px) {
  .holder-rewards-page { gap: 13px; padding: 18px 0 28px; }
  .holder-rewards-input-row { grid-template-columns: minmax(0, 1fr); }
  .holder-rewards-input-row button { width: 100%; }
  .holder-rewards-card-head,.holder-rewards-form { padding-right: 13px; padding-left: 13px; }
  .holder-rewards-result,.holder-rewards-unavailable { margin-right: 13px; margin-left: 13px; }
  .holder-rewards-personal-estimate { margin-right: 13px; margin-left: 13px; }
}
@media (max-width: 560px) {
  .holder-rewards-src-total { flex-direction: column; gap: 9px; text-align: center; }
  .holder-rewards-src-total > div { min-width: 0; max-width: 100%; }
  .holder-rewards-estimate-value strong { font-size: clamp(22px, 7.6vw, 34px); letter-spacing: -.035em; white-space: nowrap; }
  .holder-rewards-src-total-grid { grid-template-columns: minmax(0, 1fr); }
  .holder-rewards-holder-allocation { justify-items: center; border-top: 1px solid rgb(183 223 113 / 24%); border-left: 0; padding: 14px 0 0; text-align: center; }
  .holder-rewards-src-total-grid strong { white-space: normal; }
}
.holder-result-hero { position: relative; display: grid; grid-template-columns: 132px minmax(0, 1fr); align-items: center; gap: 20px; margin: 0 18px 18px; padding: 22px; border: 1px solid #3c493d; background: radial-gradient(ellipse at 12% 50%, rgb(73 117 45 / 24%), transparent 48%), linear-gradient(135deg, #0d1712, #121b16 68%, #101712); color: #f3f8ed; }
.holder-result-hero.eligible { border-color: #708e3f; box-shadow: inset 0 0 34px rgb(131 187 49 / 9%), 0 10px 26px rgb(30 55 18 / 12%); }
.holder-result-hero:not(.eligible) { border-color: #554b40; background: radial-gradient(ellipse at 12% 50%, rgb(129 93 66 / 17%), transparent 48%), linear-gradient(135deg, #171714, #201e1a 68%, #171713); }
.holder-result-mascot { position: relative; display: grid; width: 124px; aspect-ratio: 1; place-items: center; overflow: hidden; border: 1px solid rgb(187 224 112 / 32%); border-radius: 50%; background: radial-gradient(circle, #32462b, #121b15 70%); }
.holder-result-mascot img { width: 94%; height: 94%; object-fit: contain; }
.holder-result-mascot > span { position: absolute; right: 3px; bottom: 1px; display: grid; width: 37px; height: 37px; place-items: center; border: 2px solid #172119; border-radius: 50%; background: #b7e765; font-size: 22px; }
.holder-result-mascot.sad { filter: saturate(.5); border-color: rgb(191 160 123 / 38%); background: radial-gradient(circle, #44392d, #171714 70%); }
.holder-result-mascot.sad > span { background: #bc9774; }
.holder-result-content { display: grid; min-width: 0; gap: 8px; }
.holder-result-eyebrow { color: #b7df71; font: 800 9px 'DM Mono', monospace; letter-spacing: .12em; }
.holder-result-hero:not(.eligible) .holder-result-eyebrow { color: #d3a988; }
.holder-result-content h3 { color: #f2f7e9; font: 900 clamp(21px, 3.2vw, 30px) / 1.1 Manrope, sans-serif; letter-spacing: -.04em; }
.holder-result-content > p { color: #b5c0b0; font-size: 11px; line-height: 1.5; }
.holder-result-balance,.holder-result-reward { display: grid; gap: 4px; padding: 10px 12px; border: 1px solid rgb(207 231 181 / 16%); background: rgb(255 255 255 / 4%); }
.holder-result-balance > span,.holder-result-reward > span { color: #aab79e; font: 800 8px 'DM Mono', monospace; letter-spacing: .09em; }
.holder-result-balance > strong { color: #f4f8ef; font: 800 19px Manrope, sans-serif; }
.holder-result-balance > strong small { color: #b7df71; font-size: 11px; }
.holder-result-balance > small,.holder-result-reward > small { color: #aab79e; font-size: 9px; line-height: 1.4; }
.holder-result-reward { border-color: rgb(183 223 113 / 34%); background: rgb(112 151 52 / 11%); }
.holder-result-reward > strong { color: #c5f47c; font: 900 clamp(22px, 3.2vw, 31px) Manrope, sans-serif; }
.holder-result-reward .holder-result-bonus { color: #d7edae; }
.holder-result-reward .holder-result-warning { color: #e2bd82; }
.holder-claim-actions { display: grid; justify-items: start; gap: 7px; }
.holder-claim-button { min-height: 44px; padding: 0 18px; border: 1px solid #d5f09b; border-radius: 3px; background: linear-gradient(100deg, #a4d94d, #d0f584); box-shadow: 0 0 20px rgb(180 226 92 / 17%); color: #1c2a15; font: 900 10px 'DM Mono', monospace; letter-spacing: .06em; cursor: pointer; }
.holder-claim-button:disabled { border-color: #60704e; background: #364332; box-shadow: none; color: #c5d0ba; cursor: default; opacity: 1; }
.holder-claim-help,.holder-claim-error { color: #c0cbbc; font-size: 9px; line-height: 1.5; }
.holder-claim-error { color: #f2a99d; }
.holder-claim-signature,.holder-claim-refresh { color: #c5ef82; font: 800 8px 'DM Mono', monospace; text-decoration: underline; text-underline-offset: 3px; }
.holder-claim-refresh { padding: 4px 0; border: 0; background: transparent; cursor: pointer; }
.holder-claim-refresh:disabled { opacity: .6; }
.holder-claim-switch { justify-self: start; padding: 5px 0; border: 0; background: transparent; color: #c5ef82; font: 800 8px 'DM Mono', monospace; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.holder-result-reopen { justify-self: start; margin: 0 18px 16px; padding: 9px 12px; border: 1px solid rgb(217 239 110 / 35%); background: rgb(217 239 110 / 10%); color: #d9ef6e; font: 800 8px 'DM Mono', monospace; cursor: pointer; }
.holder-result-reopen:hover { background: rgb(217 239 110 / 17%); }
.holder-result-reopen:focus-visible { outline: 2px solid #d9ef6e; outline-offset: 2px; }
.holder-result-dialog { width: min(700px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); overflow-y: auto; margin: auto; padding: 12px; border: 1px solid #506441; background: #0b110d; color: #f3f8ed; box-shadow: 0 24px 80px rgb(0 0 0 / 55%); }
.holder-result-dialog::backdrop { background: rgb(5 8 6 / 78%); backdrop-filter: blur(5px); }
.holder-result-dialog-head { position: sticky; z-index: 1; top: -12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -12px -12px 10px; padding: 12px; border-bottom: 1px solid #273329; background: #0b110d; }
.holder-result-dialog-head > span { color: #b7df71; font: 800 8px 'DM Mono', monospace; letter-spacing: .1em; }
.holder-result-close { display: inline-flex; min-height: 32px; align-items: center; gap: 8px; padding: 0 9px; border: 1px solid #43513e; background: #172019; color: #e8eee1; font: 800 8px 'DM Mono', monospace; cursor: pointer; }
.holder-result-close span { color: #c5f47c; font-size: 15px; }
.holder-result-dialog .holder-result-hero { margin: 0; }
@media (max-width: 650px) {
  .holder-rewards-page { padding-bottom: 110px; }
  .holder-result-hero { grid-template-columns: 1fr auto; gap: 12px; margin-right: 13px; margin-left: 13px; padding: 18px 14px; }
  .holder-result-mascot { grid-column: 1 / -1; width: min(112px, 38vw); justify-self: center; }
  .holder-result-content { grid-column: 1 / -1; }
  .holder-result-reopen { margin-right: 13px; margin-left: 13px; }
  .holder-result-dialog { width: calc(100vw - 16px); max-height: calc(100dvh - 16px); padding: 9px; }
  .holder-result-dialog-head { top: -9px; margin: -9px -9px 8px; padding: 10px 9px; }
  .holder-result-dialog .holder-result-hero { margin: 0; padding: 15px 11px; }
}
</style>
