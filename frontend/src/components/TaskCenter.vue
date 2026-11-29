<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  claimDailyLoginReward,
  completeCobraTask,
  fetchCobraTasks,
  fetchDailyLoginReward,
  fetchReferralStats,
  fetchRewardsLeaderboard,
  type CobraTask,
  type DailyLoginReward,
  type RewardsLeaderboardEntry,
} from '../lib/api'

const props = defineProps<{ token?: string }>()
const emit = defineEmits<{ openLogin: []; openLeaderboard: [] }>()

const loading = ref(false)
const error = ref('')
const tasks = ref<CobraTask[]>([])
const totalPoints = ref(0)
const referralCode = ref('')
const invitedCount = ref(0)
const referralLoading = ref(false)
const referralError = ref('')
const referralNotice = ref('')
const leaderboard = ref<RewardsLeaderboardEntry[]>([])
const leaderboardLoading = ref(false)
const leaderboardError = ref('')
const inviteLink = computed(() => {
  if (!referralCode.value) return ''
  const url = new URL('/', import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin)
  url.searchParams.set('ref', referralCode.value)
  return url.toString()
})
const daily = ref<DailyLoginReward>({
  totalPoints: 0,
  streak: 0,
  longestStreak: 0,
  claimedToday: false,
  nextPoints: 50,
})
const proofTaskId = ref('')
const proofDraft = ref('')
const proofNotice = ref('')

async function load() {
  if (!props.token) {
    referralCode.value = ''
    invitedCount.value = 0
    referralLoading.value = false
    referralError.value = ''
    referralNotice.value = ''
    leaderboard.value = []
    leaderboardLoading.value = false
    leaderboardError.value = ''
    return
  }
  void loadReferralStats()
  void loadRewardsLeaderboard()
  loading.value = true
  error.value = ''
  try {
    const [taskData, dailyData] = await Promise.all([
      fetchCobraTasks(props.token),
      fetchDailyLoginReward(props.token),
    ])
    tasks.value = taskData.tasks
    totalPoints.value = Math.max(taskData.totalPoints, dailyData.totalPoints)
    daily.value = dailyData
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not load the Task Center.'
  } finally {
    loading.value = false
  }
}

async function loadReferralStats() {
  const token = props.token
  if (!token) return
  referralCode.value = ''
  invitedCount.value = 0
  referralLoading.value = true
  referralError.value = ''
  referralNotice.value = ''
  try {
    const stats = await fetchReferralStats(token)
    if (props.token !== token) return
    referralCode.value = stats.inviteCode
    invitedCount.value = stats.invitedCount
  } catch (cause) {
    if (props.token !== token) return
    referralError.value = cause instanceof Error ? cause.message : 'Could not load your invite link.'
  } finally {
    if (props.token === token) referralLoading.value = false
  }
}

async function loadRewardsLeaderboard() {
  const token = props.token
  if (!token) return
  leaderboard.value = []
  leaderboardLoading.value = true
  leaderboardError.value = ''
  try {
    const result = await fetchRewardsLeaderboard(token, 10, 0)
    if (props.token !== token) return
    leaderboard.value = result.leaders
  } catch (cause) {
    if (props.token !== token) return
    leaderboardError.value = cause instanceof Error ? cause.message : 'Could not load the points leaderboard.'
  } finally {
    if (props.token === token) leaderboardLoading.value = false
  }
}

async function copyInviteLink() {
  if (!inviteLink.value) return
  referralError.value = ''
  referralNotice.value = ''
  try {
    await navigator.clipboard.writeText(inviteLink.value)
    referralNotice.value = 'Invite link copied. Share it with your friends.'
  } catch (cause) {
    referralError.value = cause instanceof Error
      ? `Could not copy the invite link: ${cause.message}`
      : 'Could not copy the invite link. Select and copy it manually.'
  }
}

async function claimLogin() {
  if (!props.token || daily.value.claimedToday) return
  error.value = ''
  try {
    const result = await claimDailyLoginReward(props.token)
    daily.value = result
    totalPoints.value = result.totalPoints
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not claim the daily reward.'
  }
}

async function completeTask(task: CobraTask) {
  if (!props.token || task.completed || task.submissionStatus === 'pending') return
  proofNotice.value = ''
  if (proofTaskId.value !== task.id) {
    proofTaskId.value = task.id
    proofDraft.value = ''
    if (task.actionUrl) window.open(task.actionUrl, '_blank', 'noopener,noreferrer')
    return
  }
  await submitTaskProof(task)
}

async function submitTaskProof(task: CobraTask) {
  if (!props.token) return
  error.value = ''
  try {
    const proof = proofDraft.value.trim().replace(/^@/, '')
    if (!proof) {
      error.value = 'Enter your username before submitting the task.'
      return
    }
    const result = await completeCobraTask(props.token, task.id, proof.trim())
    if (result.pending) {
      task.submissionStatus = 'pending'
      proofTaskId.value = ''
      proofDraft.value = ''
      proofNotice.value = 'Proof submitted. Your points will be added after an admin verifies the task.'
      return
    }
    task.completed = true
    totalPoints.value = result.totalPoints
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not complete this task.'
  }
}

onMounted(load)
watch(() => props.token, load)
</script>

<template>
  <section class="task-center-page">
    <header class="task-center-header">
      <div>
        <div class="scan-eyebrow"><span></span> SHIBA RUG CHECKER COMMUNITY <b>/</b> TASK CENTER</div>
        <h1>Complete tasks. Earn <em>SHIBA points.</em></h1>
        <p>Build your streak, invite friends, and take part in community missions.</p>
      </div>
      <div class="task-balances">
        <div class="task-balance task-token-balance" role="status" aria-label="Rug Checker Inu balance is 0 coins. The token is not launched.">
          <img src="/rug-checker-inu-coin.png" alt="" />
          <div>
            <span>RUG CHECKER INU</span>
            <strong>0 <small>COINS</small></strong>
            <em>NOT LAUNCHED</em>
          </div>
        </div>
        <div class="task-balance task-points-balance" role="status" :aria-label="`${totalPoints.toLocaleString()} SHIBA RUG CHECKER points`">
          <img src="/shiba-rug-checker-points-coin.png" alt="" />
          <div>
            <span>SHIBA RUG CHECKER</span>
            <strong>{{ totalPoints.toLocaleString() }} <small>POINTS</small></strong>
          </div>
        </div>
      </div>
    </header>

    <div v-if="!token" class="task-login-panel">
      <span>COMMUNITY REWARDS</span>
      <h2>Sign in to start earning</h2>
      <p>Daily streaks, invite rewards, and public missions are connected to your account.</p>
      <button type="button" @click="emit('openLogin')">SIGN IN / CREATE ACCOUNT</button>
    </div>

    <template v-else>
      <p v-if="error" class="task-center-error" role="alert">{{ error }}</p>
      <p v-if="proofNotice" class="task-proof-notice" role="status">{{ proofNotice }}</p>
      <div class="daily-login-card">
        <div class="daily-login-copy">
          <span class="task-label">DAILY LOGIN</span>
          <h2>{{ daily.claimedToday ? 'Today’s reward collected' : 'Your next reward is ready' }}</h2>
          <p>Keep logging in every day. Rewards increase from 50 points to 100 points across a 100-day streak.</p>
        </div>
        <div class="streak-score">
          <span>{{ daily.streak }}<small>DAY STREAK</small></span>
          <span>{{ daily.longestStreak }}<small>BEST STREAK</small></span>
        </div>
        <button type="button" :disabled="loading || daily.claimedToday" @click="claimLogin">
          <img v-if="!daily.claimedToday" src="/shiba-rug-checker-points-coin.png" alt="" />
          <span>{{ daily.claimedToday ? 'CLAIMED TODAY' : `CLAIM +${daily.nextPoints} POINTS` }}</span>
        </button>
      </div>

      <section class="task-referral-card" aria-labelledby="task-referral-heading">
        <div class="task-referral-copy">
          <span class="task-label">INVITE REWARDS</span>
          <h2 id="task-referral-heading">Earn 1,000 points per successful invite</h2>
          <p>Share your personal link. Points are awarded when a new user signs up with it.</p>
        </div>
        <div class="task-referral-link">
          <label class="sr-only" for="task-invite-link">Your personal invite link</label>
          <input id="task-invite-link" :value="inviteLink" readonly placeholder="Loading your invite link…" />
          <button type="button" :disabled="referralLoading || !inviteLink" @click="copyInviteLink">
            {{ referralLoading ? 'LOADING…' : 'COPY LINK' }}
          </button>
        </div>
        <p class="task-referral-count"><strong>{{ invitedCount.toLocaleString() }}</strong> successful {{ invitedCount === 1 ? 'invite' : 'invites' }}</p>
        <p v-if="referralError" class="task-referral-error" role="alert">{{ referralError }}</p>
        <p v-if="referralNotice" class="task-referral-notice" role="status">{{ referralNotice }}</p>
      </section>

      <section class="task-leaderboard-panel" aria-labelledby="task-leaderboard-heading">
        <div class="task-section-head">
          <div><span class="task-label">COMMUNITY LEADERBOARD</span><h2 id="task-leaderboard-heading">Top 10 SHIBA point holders</h2></div>
          <span>RANKED BY POINTS</span>
        </div>
        <p class="task-leaderboard-caption">See the community’s current SHIBA RUG CHECKER point balances and successful invites. Rug Checker Inu coins remain not launched.</p>
        <p v-if="leaderboardLoading" class="task-leaderboard-message" role="status">Loading the top point holders…</p>
        <p v-else-if="leaderboardError" class="task-leaderboard-message task-leaderboard-error" role="alert">{{ leaderboardError }}</p>
        <p v-else-if="leaderboard.length === 0" class="task-leaderboard-message">No SHIBA points have been earned yet.</p>
        <div v-else class="task-leaderboard-table-wrap">
          <table class="task-leaderboard-table">
            <thead>
              <tr><th scope="col">RANK</th><th scope="col">MEMBER</th><th scope="col">SUCCESSFUL INVITES</th><th scope="col">SHIBA POINTS</th></tr>
            </thead>
            <tbody>
              <tr v-for="leader in leaderboard" :key="leader.rank" :class="{ 'task-leaderboard-top-three': leader.rank <= 3 }">
                <td><span class="task-leaderboard-rank">{{ String(leader.rank).padStart(2, '0') }}</span></td>
                <th scope="row">{{ leader.username || 'SHIBA MEMBER' }}</th>
                <td>{{ leader.invitedCount.toLocaleString() }}</td>
                <td><span class="task-leaderboard-points"><img src="/shiba-rug-checker-points-coin.png" alt="" />{{ leader.points.toLocaleString() }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <button type="button" class="task-leaderboard-link" @click="emit('openLeaderboard')">VIEW FULL LEADERBOARD <span aria-hidden="true">→</span></button>
      </section>

      <section class="task-mission-panel" aria-labelledby="task-missions-heading">
        <div class="task-section-head">
          <div><span class="task-label">COMMUNITY MISSIONS</span><h2 id="task-missions-heading">Available tasks</h2></div>
          <span>{{ tasks.filter((task) => !task.completed).length }} ACTIVE</span>
        </div>
        <p v-if="loading">Loading missions…</p>
        <article v-for="task in tasks" :key="task.id" class="task-mission-row">
          <div class="task-status-icon">{{ task.completed ? '✓' : '+' }}</div>
          <div>
            <strong>{{ task.title }}</strong>
            <p>{{ task.description }}</p>
            <small v-if="task.taskType === 'social'" class="task-social-meta">{{ task.platform || 'SOCIAL' }} · {{ task.verification === 'manual' ? 'ADMIN VERIFIED' : 'SOCIAL TASK' }}</small>
            <a v-if="task.actionUrl" :href="task.actionUrl" target="_blank" rel="noopener noreferrer">OPEN {{ task.platform || 'TASK' }}</a>
            <small v-if="task.submissionStatus === 'rejected'" class="task-rejected-note">Review rejected: {{ task.submissionReviewNote || 'Update your proof and submit again.' }}</small>
          </div>
          <span class="task-reward" :aria-label="`${task.points.toLocaleString()} SHIBA RUG CHECKER points`">
            <img src="/shiba-rug-checker-points-coin.png" alt="" />
            +{{ task.points.toLocaleString() }} <small>POINTS</small>
          </span>
          <button type="button" :disabled="task.completed || task.submissionStatus === 'pending'" @click="completeTask(task)">
            {{ task.completed ? 'COMPLETED' : task.submissionStatus === 'pending' ? 'AWAITING REVIEW' : task.submissionStatus === 'rejected' ? 'RESUBMIT PROOF' : task.actionUrl ? 'OPEN POST & VERIFY' : 'SUBMIT PROOF' }}
          </button>
          <div v-if="proofTaskId === task.id" class="task-proof-form">
            <label>{{ task.proofLabel || 'Your social username' }}
              <input v-model="proofDraft" maxlength="120" :placeholder="task.platform ? `${task.platform} username` : 'username'" autocomplete="off" />
            </label>
            <small>1. Complete the action on the opened post. 2. Enter the {{ task.platform || 'social' }} username used. 3. Wait for admin verification. Points are not claimed until verification.</small>
            <button type="button" :disabled="!proofDraft.trim()" @click="submitTaskProof(task)">SUBMIT FOR REVIEW</button>
          </div>
        </article>
        <p v-if="!loading && tasks.length === 0">No public missions are live yet.</p>
      </section>
    </template>
  </section>
</template>

    <style scoped>
    .task-center-page {
      width: min(1180px, 100%);
      display: grid;
      gap: 20px;
      padding: 0 0 64px;
    }
    .task-center-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; }
    .task-center-header h1 { margin: 10px 0 8px; color: #edf4f4; font-size: clamp(2rem, 5vw, 4rem); line-height: 1; }
    .task-center-header h1 em { color: #89f0b1; font-style: normal; }
    .task-center-header p { margin: 0; color: #91a0a4; }
    .task-balances { display: grid; min-width: 460px; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .task-balance { display: flex; min-width: 0; align-items: center; gap: 10px; padding: 12px; border: 1px solid; border-radius: 12px; }
    .task-balance > img { width: 48px; height: 48px; flex: 0 0 48px; object-fit: contain; }
    .task-balance > div { display: grid; min-width: 0; gap: 4px; }
    .task-balance > div > span { font: 800 .55rem 'DM Mono', monospace; letter-spacing: .08em; line-height: 1.35; }
    .task-balance strong { color: #f5f2e8; font-size: 1.38rem; line-height: 1; }
    .task-balance small { font-size: .58rem; letter-spacing: .04em; }
    .task-token-balance { border-color: rgba(238, 181, 54, .3); background: linear-gradient(120deg, rgba(111, 73, 16, .22), rgba(7, 18, 19, .92)); }
    .task-token-balance > img { filter: drop-shadow(0 3px 8px rgba(242, 174, 36, .3)); }
    .task-token-balance > div > span { color: #e6bd67; }
    .task-token-balance strong { color: #fff3d4; }
    .task-token-balance small { color: #d7bd81; }
    .task-token-balance em { color: #b7a16e; font: 700 .48rem 'DM Mono', monospace; font-style: normal; letter-spacing: .08em; }
    .task-points-balance { border-color: rgba(193, 124, 255, .36); background: linear-gradient(120deg, rgba(79, 35, 113, .32), rgba(12, 16, 29, .94)); }
    .task-points-balance > img { filter: drop-shadow(0 3px 8px rgba(172, 91, 255, .34)); }
    .task-points-balance > div > span { color: #d9b2ff; }
    .task-points-balance strong { color: #f3e7ff; }
    .task-points-balance small { color: #d9b2ff; }
    .task-label { color: #78d99d; font: 700 .68rem 'DM Mono', monospace; letter-spacing: .12em; }
    .scan-eyebrow { color: #8a999d; font: 700 .66rem 'DM Mono', monospace; letter-spacing: .09em; }
    .scan-eyebrow span { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: #8ff0b1; box-shadow: 0 0 12px rgba(143, 240, 177, .8); }
    .scan-eyebrow b { margin: 0 5px; color: #5f7074; }
    .task-login-panel, .daily-login-card, .task-referral-card, .task-leaderboard-panel, .task-mission-panel { border: 1px solid rgba(174, 195, 199, .14); border-radius: 16px; background: rgba(7, 18, 19, .92); }
    .task-login-panel { padding: 38px; text-align: center; }
    .task-login-panel > span { color: #78d99d; font: 700 .68rem 'DM Mono', monospace; letter-spacing: .12em; }
    .task-login-panel h2 { margin: 12px 0 8px; font-size: 2rem; }
    .task-login-panel p { color: #91a0a4; }
    .task-login-panel button, .daily-login-card button, .task-mission-row button { min-height: 42px; border: 0; border-radius: 8px; background: #8ff0b1; color: #092019; font: 800 .72rem 'DM Mono', monospace; letter-spacing: .06em; cursor: pointer; }
    .task-login-panel button { padding: 0 18px; }
    .task-login-panel button:hover, .daily-login-card button:hover, .task-mission-row button:hover { transform: translateY(-1px); }
    button:disabled { opacity: .55; cursor: not-allowed; transform: none !important; }
    .daily-login-card { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(150px, .25fr); gap: 24px; align-items: center; padding: 28px; }
    .daily-login-copy h2, .task-section-head h2 { margin: 7px 0 6px; font-size: 1.35rem; }
    .daily-login-copy p { max-width: 620px; margin: 0; color: #91a0a4; line-height: 1.55; }
    .streak-score { display: flex; gap: 12px; }
    .streak-score span { min-width: 96px; padding: 12px; border-radius: 10px; background: rgba(141, 240, 177, .07); text-align: center; color: #dff9e8; font-size: 1.8rem; font-weight: 800; }
    .streak-score small { display: block; color: #819096; font-size: .58rem; }
    .daily-login-card button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 0 18px; }
    .daily-login-card button img { width: 24px; height: 24px; object-fit: contain; }
    .task-referral-card { display: grid; gap: 14px; padding: 24px; }
    .task-referral-copy h2 { margin: 7px 0 6px; font-size: 1.35rem; }
    .task-referral-copy p { margin: 0; color: #91a0a4; }
    .task-referral-link { display: flex; gap: 10px; }
    .task-referral-link input { min-width: 0; flex: 1; min-height: 42px; padding: 0 12px; border: 1px solid rgba(174,195,199,.18); border-radius: 8px; background: #091719; color: #dce8e8; }
    .task-referral-link button { min-width: 120px; min-height: 42px; padding: 0 14px; border: 0; border-radius: 8px; background: #8ff0b1; color: #092019; font: 800 .72rem 'DM Mono', monospace; letter-spacing: .06em; cursor: pointer; }
    .task-referral-count { margin: 0; color: #b7c5c6; font-size: .85rem; }
    .task-referral-count strong { color: #d9b2ff; }
    .task-referral-error, .task-referral-notice { margin: 0; font-size: .82rem; }
    .task-referral-error { color: #ffc3c3; }
    .task-referral-notice { color: #a9f1c4; }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    .task-leaderboard-panel { overflow: hidden; }
    .task-leaderboard-link { display: flex; min-height: 40px; align-items: center; justify-content: center; gap: 7px; margin: 0 24px 18px; padding: 8px 11px; border: 1px solid rgba(143,240,177,.25); border-radius: 7px; background: rgba(143,240,177,.06); color: #a9f1c4; font: 700 .6rem 'DM Mono', monospace; letter-spacing: .06em; white-space: nowrap; cursor: pointer; }
    .task-leaderboard-link:hover { border-color: rgba(143,240,177,.52); background: rgba(143,240,177,.11); }
    .task-leaderboard-caption, .task-leaderboard-message { margin: 0; padding: 16px 24px; color: #91a0a4; font-size: .82rem; }
    .task-leaderboard-error { color: #ffc3c3; }
    .task-leaderboard-table-wrap { overflow-x: auto; }
    .task-leaderboard-table { width: 100%; min-width: 560px; border-collapse: collapse; text-align: left; }
    .task-leaderboard-table th, .task-leaderboard-table td { padding: 13px 20px; border-top: 1px solid rgba(174, 195, 199, .08); }
    .task-leaderboard-table thead th { color: #819096; font: 700 .61rem 'DM Mono', monospace; letter-spacing: .08em; white-space: nowrap; }
    .task-leaderboard-table tbody td, .task-leaderboard-table tbody th { color: #dce8e8; font-size: .83rem; }
    .task-leaderboard-table tbody th { font-weight: 700; text-align: left; }
    .task-leaderboard-rank { display: inline-grid; min-width: 32px; min-height: 28px; place-items: center; border-radius: 7px; background: rgba(174, 195, 199, .08); color: #aab8bb; font: 700 .72rem 'DM Mono', monospace; }
    .task-leaderboard-top-three .task-leaderboard-rank { background: rgba(143, 240, 177, .12); color: #8ff0b1; }
    .task-leaderboard-points { display: inline-flex; align-items: center; gap: 7px; color: #dfc3ff; font: 700 .8rem 'DM Mono', monospace; white-space: nowrap; }
    .task-leaderboard-points img { width: 25px; height: 25px; object-fit: contain; }
    .task-center-error { margin: 0; padding: 12px 14px; border: 1px solid rgba(255, 112, 112, .28); border-radius: 8px; background: rgba(255, 72, 72, .08); color: #ffc3c3; }
    .task-mission-panel { overflow: hidden; }
    .task-section-head { display: flex; align-items: center; justify-content: space-between; padding: 22px 24px; border-bottom: 1px solid rgba(174, 195, 199, .1); }
    .task-section-head > span { color: #819096; font: 700 .65rem 'DM Mono', monospace; letter-spacing: .08em; }
    .task-mission-panel > p { padding: 18px 24px; color: #91a0a4; }
    .task-mission-row { display: grid; grid-template-columns: 42px minmax(0, 1fr) 120px 130px; gap: 16px; align-items: center; padding: 18px 24px; border-bottom: 1px solid rgba(174, 195, 199, .08); }
    .task-mission-row:last-child { border-bottom: 0; }
    .task-status-icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: rgba(143, 240, 177, .1); color: #8ff0b1; font-weight: 800; }
    .task-mission-row strong { color: #edf4f4; }
    .task-mission-row p { margin: 4px 0 0; color: #819096; font-size: .86rem; }
    .task-mission-row .task-reward { display: flex; align-items: center; justify-content: flex-end; gap: 6px; color: #d9b2ff; font: 700 .72rem 'DM Mono', monospace; text-align: right; white-space: nowrap; }
    .task-reward img { width: 30px; height: 30px; flex: 0 0 30px; object-fit: contain; }
    .task-reward small { color: #c99af4; font-size: .58rem; }
    .task-mission-row button { padding: 0 12px; }
    .task-proof-form { grid-column: 2 / -1; display: grid; gap: 7px; margin-top: 4px; padding: 12px; border: 1px solid rgba(143,240,177,.18); border-radius: 8px; background: rgba(143,240,177,.04); }
    .task-proof-form label { display: grid; gap: 5px; color: #d9e7e8; font-size: .75rem; font-weight: 700; }
    .task-proof-form input { min-height: 38px; border: 1px solid rgba(174,195,199,.18); border-radius: 6px; background: #091719; color: #edf4f4; padding: 0 10px; }
    .task-proof-form small { color: #819096; }
    .task-proof-form button { justify-self: start; padding: 0 12px; }
    .task-proof-notice { margin: 0; padding: 12px 14px; border: 1px solid rgba(143,240,177,.24); border-radius: 8px; background: rgba(143,240,177,.07); color: #a9f1c4; font-size: .82rem; }
    @media (max-width: 760px) {
      .task-center-header, .daily-login-card { align-items: stretch; flex-direction: column; display: grid; grid-template-columns: 1fr; }
      .task-balances { min-width: 0; grid-template-columns: 1fr; }
      .task-referral-link { flex-direction: column; }
      .task-referral-link button { width: 100%; }
      .task-leaderboard-table th, .task-leaderboard-table td { padding: 12px 14px; }
      .streak-score span { flex: 1; }
      .task-mission-row { grid-template-columns: 42px 1fr; }
      .task-mission-row .task-reward { grid-column: 2; justify-content: flex-start; text-align: left; }
      .task-mission-row button { grid-column: 2; }
    }
    </style>
