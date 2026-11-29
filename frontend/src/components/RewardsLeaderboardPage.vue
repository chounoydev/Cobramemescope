<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { fetchRewardsLeaderboard, type RewardsLeaderboardEntry } from '../lib/api'

const props = defineProps<{ token?: string }>()
const emit = defineEmits<{ openLogin: [] }>()

const leaders = ref<RewardsLeaderboardEntry[]>([])
const total = ref(0)
const offset = ref(0)
const pageSize = 20
const loading = ref(false)
const error = ref('')

async function load(resetOffset = false) {
  const token = props.token
  if (!token) {
    leaders.value = []
    total.value = 0
    offset.value = 0
    loading.value = false
    error.value = ''
    return
  }

  if (resetOffset) offset.value = 0
  const requestOffset = offset.value
  leaders.value = []
  loading.value = true
  error.value = ''
  try {
    const result = await fetchRewardsLeaderboard(token, pageSize, requestOffset)
    if (props.token !== token || offset.value !== requestOffset) return
    leaders.value = result.leaders
    total.value = result.total
  } catch (cause) {
    if (props.token !== token || offset.value !== requestOffset) return
    error.value = cause instanceof Error ? cause.message : 'Could not load the leaderboard.'
  } finally {
    if (props.token === token && offset.value === requestOffset) loading.value = false
  }
}

function changePage(direction: -1 | 1) {
  const nextOffset = offset.value + direction * pageSize
  if (nextOffset < 0 || nextOffset >= total.value || loading.value) return
  offset.value = nextOffset
  void load()
}

onMounted(() => load(true))
watch(() => props.token, () => load(true))
</script>

<template>
  <section class="rewards-leaderboard-page">
    <header class="leaderboard-page-header">
      <div>
        <div class="leaderboard-eyebrow"><span></span> SHIBA RUG CHECKER COMMUNITY <b>/</b> LEADERBOARD</div>
        <h1>Community <em>leaderboard.</em></h1>
        <p>Celebrating the members earning the most SHIBA RUG CHECKER points.</p>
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
          <span>MEMBERS ON THE BOARD</span>
          <strong>{{ total.toLocaleString() }}</strong>
          <small>Ranked by current SHIBA points</small>
        </article>
        <article class="leaderboard-summary-card leaderboard-coin-note">
          <img src="/rug-checker-inu-coin.png" alt="" />
          <div><span>RUG CHECKER INU</span><strong>Not launched</strong><small>Token coins are not included in this ranking.</small></div>
        </article>
        <article v-if="leaders[0]" class="leaderboard-summary-card leaderboard-leader-card">
          <span>NO. 1 MEMBER</span>
          <strong>{{ leaders[0].username || 'SHIBA MEMBER' }}</strong>
          <small>{{ leaders[0].points.toLocaleString() }} SHIBA points · {{ leaders[0].invitedCount.toLocaleString() }} successful invites</small>
        </article>
      </div>

      <section class="leaderboard-table-panel" aria-labelledby="leaderboard-table-heading">
        <header class="leaderboard-table-heading">
          <div><span>POINTS SEASON</span><h2 id="leaderboard-table-heading">Community rankings</h2></div>
          <span>SHOWING {{ offset + 1 }}–{{ Math.min(offset + leaders.length, total) }} OF {{ total.toLocaleString() }}</span>
        </header>
        <p v-if="loading && leaders.length === 0" class="leaderboard-message" role="status">Loading community rankings…</p>
        <p v-else-if="error" class="leaderboard-message leaderboard-error" role="alert">{{ error }}</p>
        <p v-else-if="leaders.length === 0" class="leaderboard-message">No SHIBA points have been earned yet.</p>
        <div v-else class="leaderboard-table-wrap">
          <table class="leaderboard-table">
            <thead>
              <tr><th scope="col">RANK</th><th scope="col">MEMBER</th><th scope="col">SUCCESSFUL INVITES</th><th scope="col">SHIBA RUG CHECKER POINTS</th></tr>
            </thead>
            <tbody>
              <tr v-for="leader in leaders" :key="leader.rank" :class="{ 'leaderboard-top-three': leader.rank <= 3 }">
                <td><span class="leaderboard-rank" :class="`leaderboard-rank-${leader.rank}`">{{ String(leader.rank).padStart(2, '0') }}</span></td>
                <th scope="row">
                  <span class="leaderboard-member">
                    <span class="leaderboard-avatar" aria-hidden="true">{{ (leader.username || 'S').slice(0, 1).toUpperCase() }}</span>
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

      <p class="leaderboard-footnote">Rankings reflect SHIBA RUG CHECKER points earned from community rewards and invites. Rug Checker Inu coins remain not launched.</p>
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
.leaderboard-leader-card { border-color: rgba(193,124,255,.28); background: linear-gradient(135deg, rgba(79,35,113,.24), rgba(12,16,29,.94)); }
.leaderboard-leader-card > span { color: #d9b2ff; }
.leaderboard-table-panel { overflow: hidden; border: 1px solid rgba(174,195,199,.14); border-radius: 16px; background: rgba(7,18,19,.94); }
.leaderboard-table-heading { display: flex; min-height: 76px; align-items: center; justify-content: space-between; gap: 12px; padding: 17px 22px; border-bottom: 1px solid rgba(174,195,199,.12); }
.leaderboard-table-heading > div > span, .leaderboard-table-heading > span { color: #819096; font: 700 .61rem 'DM Mono', monospace; letter-spacing: .08em; }
.leaderboard-table-heading h2 { margin: 5px 0 0; color: #edf4f4; font-size: 1.35rem; }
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
.leaderboard-avatar { display: grid; width: 34px; height: 34px; flex: 0 0 34px; place-items: center; border: 1px solid rgba(143,240,177,.22); border-radius: 50%; background: linear-gradient(135deg, rgba(143,240,177,.2), rgba(75,41,108,.5)); color: #e3f7e9; font-size: .78rem; }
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
  .leaderboard-table-heading { align-items: flex-start; flex-direction: column; }
  .leaderboard-table th, .leaderboard-table td { padding: 12px 14px; }
  .leaderboard-pagination { align-items: flex-start; flex-direction: column; }
}
</style>
