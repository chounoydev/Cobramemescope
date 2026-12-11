<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fetchRewardsLeaderboard, publicProfileAvatarUrl, type RewardsLeaderboardEntry, type RewardsLeaderboardSort } from '../lib/api'
import { makeProfileAvatar } from '../lib/profileAvatar'

const props = defineProps<{ token?: string }>()
const emit = defineEmits<{ openLogin: [] }>()

const leaders = ref<RewardsLeaderboardEntry[]>([])
const total = ref(0)
const totalPointsHeld = ref(0)
const offset = ref(0)
const pageSize = 20
const sort = ref<RewardsLeaderboardSort>('points')
const loading = ref(false)
const error = ref('')
let refreshTimer: number | undefined
let requestVersion = 0
const podiumLeaders = computed(() => {
  if (offset.value !== 0) return []
  const leadersByRank = new Map(leaders.value.map((leader) => [leader.rank, leader]))
  return [leadersByRank.get(1), leadersByRank.get(2), leadersByRank.get(3)]
    .filter((leader): leader is RewardsLeaderboardEntry => leader !== undefined)
})
const tableLeaders = computed(() => offset.value === 0 ? leaders.value.slice(3) : leaders.value)

async function load(resetOffset = false, preserveCurrent = false) {
  const currentRequest = ++requestVersion
  const token = props.token
  if (!token) {
    leaders.value = []
    total.value = 0
    totalPointsHeld.value = 0
    offset.value = 0
    loading.value = false
    error.value = ''
    return
  }

  if (resetOffset) offset.value = 0
  const requestOffset = offset.value
  if (!preserveCurrent) leaders.value = []
  loading.value = true
  error.value = ''
  try {
    const result = await fetchRewardsLeaderboard(token, pageSize, requestOffset, sort.value)
    if (currentRequest !== requestVersion || props.token !== token || offset.value !== requestOffset) return
    leaders.value = result.leaders
    total.value = result.total
    totalPointsHeld.value = result.totalPointsHeld
  } catch (cause) {
    if (currentRequest !== requestVersion || props.token !== token || offset.value !== requestOffset) return
    error.value = cause instanceof Error ? cause.message : 'Could not load the leaderboard.'
  } finally {
    if (currentRequest === requestVersion && props.token === token && offset.value === requestOffset) loading.value = false
  }
}

function changePage(direction: -1 | 1) {
  const nextOffset = offset.value + direction * pageSize
  if (nextOffset < 0 || nextOffset >= total.value || loading.value) return
  offset.value = nextOffset
  void load()
}

function changeSort() {
  offset.value = 0
  void load()
}

function refreshAfterPointsUpdate() {
  void load(false, true)
}

onMounted(() => {
  void load(true)
  window.addEventListener('cobra:points-updated', refreshAfterPointsUpdate)
  refreshTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshAfterPointsUpdate()
  }, 30_000)
})
onBeforeUnmount(() => {
  window.removeEventListener('cobra:points-updated', refreshAfterPointsUpdate)
  if (refreshTimer !== undefined) window.clearInterval(refreshTimer)
  requestVersion += 1
})
watch(() => props.token, () => load(true))
</script>

<template>
  <section class="rewards-leaderboard-page">
    <header class="leaderboard-page-header">
      <div>
        <div class="leaderboard-eyebrow"><span></span> SHIBA RUG CHECKER COMMUNITY <b>/</b> LEADERBOARD</div>
        <h1>Community <em>leaderboard.</em></h1>
        <p>See members’ current SHIBA points balances and how they rank.</p>
      </div>
      <button v-if="token" type="button" class="leaderboard-refresh" :disabled="loading" @click="load()">
        {{ loading ? 'UPDATING…' : 'REFRESH BOARD' }} <span aria-hidden="true">↻</span>
      </button>
    </header>

    <div v-if="!token" class="leaderboard-login-panel">
      <span>COMMUNITY RANKINGS</span>
      <h2>Sign in to view the leaderboard</h2>
      <p>Your SHIBA points and successful invite totals are connected to your account.</p>
      <button type="button" @click="emit('openLogin')">SIGN IN / CREATE ACCOUNT</button>
    </div>

    <template v-else>
      <div class="leaderboard-summary-grid">
        <article class="leaderboard-summary-card">
          <span>MEMBERS HOLDING POINTS</span>
          <strong>{{ total.toLocaleString() }}</strong>
          <small>Members with a positive balance</small>
        </article>
        <article class="leaderboard-summary-card">
          <span>POINTS CURRENTLY HELD</span>
          <strong>{{ totalPointsHeld.toLocaleString() }}</strong>
          <small>Combined current member balances</small>
        </article>
        <article class="leaderboard-summary-card leaderboard-coin-note">
          <img src="/rug-checker-inu-coin.png" alt="" />
          <div><span>SHIBA RUG CHECKER</span><strong>Coming soon</strong><small>Token coins are not included in this ranking.</small></div>
        </article>
      </div>

      <section v-if="podiumLeaders.length" class="leaderboard-podium" aria-label="Top three community members">
        <article
          v-for="leader in podiumLeaders"
          :key="leader.rank"
          class="leaderboard-podium-card"
          :class="`leaderboard-podium-rank-${leader.rank}`"
        >
          <span class="leaderboard-podium-medal">{{ leader.rank === 1 ? '♛' : `#${leader.rank}` }}</span>
          <img
            class="leaderboard-podium-avatar"
            :src="leader.hasAvatar ? publicProfileAvatarUrl(leader.username, leader.avatarVersion) : makeProfileAvatar(leader.avatarSeed)"
            alt=""
            aria-hidden="true"
          />
          <strong>{{ leader.username || 'SHIBA MEMBER' }}</strong>
          <span class="leaderboard-podium-score" :class="`leaderboard-podium-score-${sort}`">
            <img v-if="sort === 'points'" src="/shiba-rug-checker-points-coin.png" alt="" />
            {{ sort === 'points' ? leader.points.toLocaleString() : leader.invitedCount.toLocaleString() }}
          </span>
          <small>{{ sort === 'points' ? 'SHIBA POINTS' : 'SUCCESSFUL INVITES' }}</small>
          <p>{{ sort === 'points' ? `${leader.invitedCount.toLocaleString()} successful invites` : `${leader.points.toLocaleString()} SHIBA points` }}</p>
        </article>
      </section>

      <section class="leaderboard-table-panel" aria-labelledby="leaderboard-table-heading">
        <header class="leaderboard-table-heading">
          <div><span>COMMUNITY STANDINGS</span><h2 id="leaderboard-table-heading">{{ sort === 'points' ? 'Top point holders' : 'Top inviters' }}</h2></div>
          <label class="leaderboard-sort-control">
            <span>RANK BY</span>
            <select v-model="sort" :disabled="loading" aria-label="Rank leaderboard by" @change="changeSort">
              <option value="points">Current points</option>
              <option value="invites">Successful invites</option>
            </select>
          </label>
        </header>
        <p v-if="loading && leaders.length === 0" class="leaderboard-message" role="status">Loading community rankings…</p>
        <p v-else-if="error" class="leaderboard-message leaderboard-error" role="alert">{{ error }}</p>
        <p v-else-if="leaders.length === 0" class="leaderboard-message">No SHIBA points have been earned yet.</p>
        <div v-else class="leaderboard-table-wrap">
          <table class="leaderboard-table">
            <thead>
              <tr><th scope="col">RANK</th><th scope="col">MEMBER</th><th scope="col">SUCCESSFUL INVITES</th><th scope="col">CURRENT POINT BALANCE</th></tr>
            </thead>
            <tbody>
              <tr v-for="leader in tableLeaders" :key="leader.rank">
                <td><span class="leaderboard-rank" :class="`leaderboard-rank-${leader.rank}`">{{ String(leader.rank).padStart(2, '0') }}</span></td>
                <th scope="row">
                  <span class="leaderboard-member">
                    <img
                      class="leaderboard-avatar"
                      :src="leader.hasAvatar ? publicProfileAvatarUrl(leader.username, leader.avatarVersion) : makeProfileAvatar(leader.avatarSeed)"
                      alt=""
                      aria-hidden="true"
                    />
                    {{ leader.username || 'SHIBA MEMBER' }}
                  </span>
                </th>
                <td>{{ leader.invitedCount.toLocaleString() }}</td>
                <td><span class="leaderboard-points"><img src="/shiba-rug-checker-points-coin.png" alt="" />{{ leader.points.toLocaleString() }} <small>PTS</small></span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="error" class="leaderboard-retry-row"><button type="button" :disabled="loading" @click="load()">TRY AGAIN</button></p>
        <footer v-if="leaders.length" class="leaderboard-pagination">
          <span>Showing {{ (offset + 1).toLocaleString() }}–{{ Math.min(offset + leaders.length, total).toLocaleString() }} of {{ total.toLocaleString() }} members</span>
          <div>
            <button type="button" :disabled="loading || offset === 0" @click="changePage(-1)">← PREVIOUS</button>
            <button type="button" :disabled="loading || offset + leaders.length >= total" @click="changePage(1)">NEXT →</button>
          </div>
        </footer>
      </section>

      <p class="leaderboard-footnote">Rankings use current SHIBA points balances, including rewards, game results, and points converted to $SRC. Only members with a positive balance are listed; $SRC holdings are not included.</p>
    </template>
  </section>
</template>

<style scoped>
.rewards-leaderboard-page { width: min(1180px, 100%); display: grid; gap: 20px; padding: 0 0 64px; }
.leaderboard-page-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; }
.leaderboard-eyebrow { color: #8a999d; font: 700 .66rem 'DM Mono', monospace; letter-spacing: .09em; }
.leaderboard-eyebrow span { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: #8ff0b1; box-shadow: 0 0 12px rgba(143,240,177,.8); }
.leaderboard-eyebrow b { margin: 0 5px; color: #5f7074; }
.leaderboard-page-header h1 { margin: 10px 0 8px; color: #edf4f4; font-size: clamp(2.2rem, 5vw, 4rem); line-height: 1; }
.leaderboard-page-header h1 em { color: #89f0b1; font-style: normal; }
.leaderboard-page-header p { margin: 0; color: #91a0a4; }
.leaderboard-refresh { min-height: 40px; padding: 0 14px; border: 1px solid rgba(143,240,177,.25); border-radius: 8px; background: rgba(143,240,177,.06); color: #a9f1c4; font: 700 .65rem 'DM Mono', monospace; letter-spacing: .06em; white-space: nowrap; cursor: pointer; }
.leaderboard-refresh span { margin-left: 6px; font-size: 1rem; }
.leaderboard-summary-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.leaderboard-summary-card { display: grid; min-height: 128px; align-content: center; gap: 7px; padding: 18px; border: 1px solid rgba(174,195,199,.14); border-radius: 14px; background: linear-gradient(135deg, rgba(10,25,32,.98), rgba(7,18,19,.94)); }
.leaderboard-summary-card > span, .leaderboard-coin-note > div > span { color: #87dba4; font: 700 .62rem 'DM Mono', monospace; letter-spacing: .1em; }
.leaderboard-summary-card > strong { overflow: hidden; color: #f0f5f2; font-size: 1.5rem; text-overflow: ellipsis; white-space: nowrap; }
.leaderboard-summary-card > small, .leaderboard-coin-note small { color: #91a0a4; font-size: .75rem; }
.leaderboard-coin-note { display: flex; align-items: center; gap: 12px; border-color: rgba(238,181,54,.24); }
.leaderboard-coin-note > img { width: 48px; height: 48px; flex: 0 0 48px; object-fit: contain; }
.leaderboard-coin-note > div { display: grid; gap: 5px; }
.leaderboard-coin-note > div > span { color: #e6bd67; }
.leaderboard-coin-note > div > strong { color: #fff3d4; font-size: 1rem; }
.leaderboard-podium { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: end; gap: 12px; }
.leaderboard-podium-card { display: grid; min-width: 0; min-height: 210px; justify-items: center; align-content: center; gap: 8px; padding: 18px 12px; border: 1px solid rgba(174,195,199,.16); border-radius: 14px; background: linear-gradient(155deg, rgba(14,32,45,.96), rgba(7,18,19,.96)); text-align: center; }
.leaderboard-podium-rank-1 { order: 2; min-height: 236px; border-color: rgba(244,190,67,.4); background: linear-gradient(155deg, rgba(95,67,22,.45), rgba(9,20,29,.98)); }
.leaderboard-podium-rank-2 { order: 1; }
.leaderboard-podium-rank-3 { order: 3; }
.leaderboard-podium-medal { display: grid; width: 30px; height: 30px; place-items: center; border-radius: 50%; background: rgba(196,211,219,.1); color: #d4e0e5; font: 800 .72rem 'DM Mono', monospace; }
.leaderboard-podium-rank-1 .leaderboard-podium-medal { background: rgba(244,190,67,.17); color: #ffd36f; font-size: 1.15rem; }
.leaderboard-podium-rank-3 .leaderboard-podium-medal { background: rgba(202,132,88,.13); color: #dfa17a; }
.leaderboard-podium-avatar { display: grid; width: 48px; height: 48px; place-items: center; border: 1px solid rgba(143,240,177,.28); border-radius: 50%; background: linear-gradient(135deg, rgba(143,240,177,.24), rgba(75,41,108,.5)); object-fit: cover; }
.leaderboard-podium-rank-1 .leaderboard-podium-avatar { width: 56px; height: 56px; border-color: rgba(244,190,67,.55); background: linear-gradient(135deg, rgba(244,190,67,.27), rgba(75,41,108,.5)); }
.leaderboard-podium-card > strong { max-width: 100%; overflow: hidden; color: #edf4f4; font-size: 1rem; text-overflow: ellipsis; white-space: nowrap; }
.leaderboard-podium-score { display: inline-flex; align-items: center; gap: 6px; font: 800 1.12rem 'DM Mono', monospace; }
.leaderboard-podium-score-points { color: #e0c3ff; }
.leaderboard-podium-score-invites { color: #a9f1c4; }
.leaderboard-podium-score img { width: 25px; height: 25px; object-fit: contain; }
.leaderboard-podium-card > small { color: #aab8bb; font: 700 .57rem 'DM Mono', monospace; letter-spacing: .08em; }
.leaderboard-podium-card > p { margin: 0; color: #91a0a4; font-size: .73rem; }
.leaderboard-table-panel { overflow: hidden; border: 1px solid rgba(174,195,199,.14); border-radius: 16px; background: rgba(7,18,19,.94); }
.leaderboard-table-heading { display: flex; min-height: 76px; align-items: center; justify-content: space-between; gap: 12px; padding: 17px 22px; border-bottom: 1px solid rgba(174,195,199,.12); }
.leaderboard-table-heading > div > span { color: #819096; font: 700 .61rem 'DM Mono', monospace; letter-spacing: .08em; }
.leaderboard-table-heading h2 { margin: 5px 0 0; color: #edf4f4; font-size: 1.35rem; }
.leaderboard-sort-control { display: flex; align-items: center; gap: 9px; color: #819096; font: 700 .59rem 'DM Mono', monospace; letter-spacing: .08em; }
.leaderboard-sort-control select { min-height: 38px; min-width: 170px; padding: 0 30px 0 12px; border: 1px solid rgba(244,190,67,.35); border-radius: 999px; appearance: auto; background: #182332; color: #ffe091; font: 700 .72rem 'DM Mono', monospace; letter-spacing: 0; cursor: pointer; }
.leaderboard-sort-control select:focus-visible { outline: 2px solid #ffd36f; outline-offset: 2px; }
.leaderboard-table-wrap { overflow-x: auto; }
.leaderboard-table { width: 100%; min-width: 610px; border-collapse: collapse; text-align: left; }
.leaderboard-table th, .leaderboard-table td { padding: 13px 20px; border-bottom: 1px solid rgba(174,195,199,.08); }
.leaderboard-table thead th { color: #819096; font: 700 .61rem 'DM Mono', monospace; letter-spacing: .08em; white-space: nowrap; }
.leaderboard-table tbody td, .leaderboard-table tbody th { color: #dce8e8; font-size: .84rem; }
.leaderboard-table tbody th { font-weight: 700; text-align: left; }
.leaderboard-table tbody tr:last-child td, .leaderboard-table tbody tr:last-child th { border-bottom: 0; }
.leaderboard-rank { display: inline-grid; min-width: 34px; min-height: 30px; place-items: center; border-radius: 8px; background: rgba(174,195,199,.08); color: #b7c5c6; font: 700 .72rem 'DM Mono', monospace; }
.leaderboard-rank-1 { background: rgba(244,190,67,.16); color: #ffd36f; }
.leaderboard-rank-2 { background: rgba(196,211,219,.13); color: #d4e0e5; }
.leaderboard-rank-3 { background: rgba(202,132,88,.13); color: #dfa17a; }
.leaderboard-member { display: inline-flex; align-items: center; gap: 9px; }
.leaderboard-avatar { display: grid; width: 34px; height: 34px; flex: 0 0 34px; place-items: center; border: 1px solid rgba(143,240,177,.22); border-radius: 50%; background: linear-gradient(135deg, rgba(143,240,177,.2), rgba(75,41,108,.5)); object-fit: cover; }
.leaderboard-points { display: inline-flex; align-items: center; gap: 7px; color: #e0c3ff; font: 700 .8rem 'DM Mono', monospace; white-space: nowrap; }
.leaderboard-points img { width: 28px; height: 28px; object-fit: contain; }
.leaderboard-points small { color: #be91e9; font-size: .57rem; }
.leaderboard-message { margin: 0; padding: 30px 22px; color: #91a0a4; text-align: center; }
.leaderboard-error { color: #ffc3c3; }
.leaderboard-retry-row { margin: 0; padding: 0 22px 18px; text-align: center; }
.leaderboard-retry-row button { padding: 9px 14px; border: 1px solid rgba(255,112,112,.25); border-radius: 7px; background: rgba(255,72,72,.06); color: #ffc3c3; font: 700 .63rem 'DM Mono', monospace; cursor: pointer; }
.leaderboard-pagination { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-top: 1px solid rgba(174,195,199,.1); color: #91a0a4; font-size: .75rem; }
.leaderboard-pagination > div { display: flex; gap: 8px; }
.leaderboard-pagination button { min-height: 34px; padding: 0 10px; border: 1px solid rgba(143,240,177,.2); border-radius: 7px; background: rgba(143,240,177,.05); color: #a9f1c4; font: 700 .59rem 'DM Mono', monospace; cursor: pointer; }
.leaderboard-pagination button:disabled { opacity: .45; cursor: not-allowed; }
.leaderboard-footnote { margin: 0; color: #819096; font-size: .75rem; line-height: 1.5; }
.leaderboard-login-panel { padding: 38px; border: 1px solid rgba(174,195,199,.14); border-radius: 16px; background: rgba(7,18,19,.92); text-align: center; }
.leaderboard-login-panel > span { color: #78d99d; font: 700 .68rem 'DM Mono', monospace; letter-spacing: .12em; }
.leaderboard-login-panel h2 { margin: 12px 0 8px; color: #edf4f4; font-size: 1.7rem; }
.leaderboard-login-panel p { margin: 0 0 18px; color: #91a0a4; }
.leaderboard-login-panel button { min-height: 42px; padding: 0 18px; border: 0; border-radius: 8px; background: #8ff0b1; color: #092019; font: 800 .72rem 'DM Mono', monospace; cursor: pointer; }
@media (max-width: 760px) {
  .leaderboard-page-header { align-items: flex-start; flex-direction: column; }
  .leaderboard-summary-grid { grid-template-columns: 1fr; }
  .leaderboard-summary-card { min-height: 100px; }
  .leaderboard-podium { grid-template-columns: 1fr; align-items: stretch; }
  .leaderboard-podium-card, .leaderboard-podium-rank-1 { order: initial; min-height: 190px; }
  .leaderboard-table-heading { align-items: flex-start; flex-direction: column; }
  .leaderboard-sort-control { width: 100%; align-items: flex-start; flex-direction: column; }
  .leaderboard-sort-control select { width: 100%; }
  .leaderboard-table th, .leaderboard-table td { padding: 12px 14px; }
  .leaderboard-pagination { align-items: flex-start; flex-direction: column; }
}
</style>
