<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  convertPointsToSrc,
  fetchSrcConversion,
  reverseSrcToPoints,
  fetchCobraGames,
  playCobraGame,
  type CobraGameConfig,
  type CobraGameId,
  type CobraGameOutcome,
  type CobraGamePlay,
} from '../lib/api'

const props = defineProps<{ token?: string }>()
const emit = defineEmits<{ openLogin: [] }>()
const games = ref<CobraGameConfig[]>([])
const selectedGameId = ref<CobraGameId>('wheel')
const totalPoints = ref(0)
const poolRemaining = ref(0)
const wager = ref(10)
const loading = ref(false)
const playing = ref(false)
const animating = ref(false)
const error = ref('')
const resultMessage = ref('')
const lastPlay = ref<CobraGamePlay | null>(null)
const scratchRevealed = ref([false, false, false])
const pendingRequestId = ref('')
const wheelRotation = ref(0)
const wheelSpinning = ref(false)
const srcBalance = ref(0)
const conversionAmount = ref(30)
const reverseAmount = ref(1)
const maxConvertiblePoints = computed(() => Number.isSafeInteger(totalPoints.value)
  ? Math.floor(Math.max(totalPoints.value, 0) / 30) * 30
  : 0)
const maxConvertibleSrc = computed(() => {
  const amount = Math.floor(Math.max(srcBalance.value, 0))
  return Number.isSafeInteger(amount) ? amount : 0
})
const swapMode = ref<'points-to-src' | 'src-to-points'>('points-to-src')
const converting = ref(false)
const refreshingSrcBalance = ref(false)
const conversionNotice = ref('')
const conversionError = ref('')
const conversionRequestId = ref('')
const conversionRequestSignature = ref('')
let srcBalanceRefreshId = 0
const selectedGame = computed(() => games.value.find((game) => game.id === selectedGameId.value) || null)
const selectedGameMeta = computed(() => gameCatalog.find((game) => game.id === selectedGameId.value) || gameCatalog[0] || {
  id: 'wheel',
  icon: '🎡',
  category: 'LUCKY SPIN',
  tagline: '',
  action: 'SPIN THE WHEEL',
  preview: [],
})
const selectedMaxMultiplier = computed(() => selectedGame.value ? maxMultiplierFor(selectedGame.value) : 0)
const selectedGameHasReachedWinnerLimit = computed(() => Boolean(
  selectedGame.value && selectedGame.value.todayWinners >= selectedGame.value.dailyWinnerCap,
))
const selectedGameIsResting = computed(() => {
  const game = selectedGame.value
  if (!game) return false
  const maxPayout = game.minBet * maxMultiplierFor(game)
  return !game.active
    || game.todayWinners >= game.dailyWinnerCap
    || maxPayout === 0
    || game.todayPaid + maxPayout > game.dailyPayoutCap
    || maxPayout > poolRemaining.value + game.minBet
})
const playLimitMessage = computed(() => {
  const game = selectedGame.value
  const amount = Number(wager.value)
  if (!game) return ''
  if (!game.active) return 'This game is taking a short break.'
  if (game.todayWinners >= game.dailyWinnerCap) return 'Today’s winner limit is reached. Choose another game or come back tomorrow.'
  if (!selectedMaxMultiplier.value) return 'This game has no active prize tiers right now.'
  const minimumPrize = game.minBet * selectedMaxMultiplier.value
  if (game.todayPaid + minimumPrize > game.dailyPayoutCap || minimumPrize > poolRemaining.value + game.minBet) {
    return 'This game is resting for today. Try another one.'
  }
  if (!Number.isSafeInteger(amount) || amount < game.minBet || amount > game.maxBet) return ''
  if (game.todayPaid + amount * selectedMaxMultiplier.value > game.dailyPayoutCap) {
    return 'That wager is too high for today’s remaining prize limit. Try a smaller amount.'
  }
  if (amount * selectedMaxMultiplier.value > poolRemaining.value + amount) {
    return 'That wager is too high for the available prize pool. Try a smaller amount.'
  }
  return ''
})
const canPlay = computed(() => Boolean(
  selectedGame.value
  && selectedGame.value.active
  && !playing.value
  && !playLimitMessage.value
  && Number.isSafeInteger(Number(wager.value))
  && Number(wager.value) >= selectedGame.value.minBet
  && Number(wager.value) <= selectedGame.value.maxBet
  && totalPoints.value >= Number(wager.value),
))
const resultSymbols = computed(() => {
  const outcome = lastPlay.value?.outcome || 'loss'
  if (selectedGameId.value === 'slots') {
    const symbols: Record<CobraGameOutcome, string[]> = {
      loss: ['🍋', '🐾', '💎'],
      normal: ['🐕', '🐕', '🐾'],
      mini_jackpot: ['✨', '✨', '🌙'],
      jackpot: ['7️⃣', '7️⃣', '7️⃣'],
    }
    return symbols[outcome]
  }
  if (selectedGameId.value === 'scratch') {
    const symbols: Record<CobraGameOutcome, string[]> = {
      loss: ['🍒', '💎', '🐾'],
      normal: ['🐕', '🐕', '🌙'],
      mini_jackpot: ['✨', '✨', '🔔'],
      jackpot: ['💎', '💎', '💎'],
    }
    return symbols[outcome]
  }
  if (selectedGameId.value === 'cards') {
    const cards: Record<CobraGameOutcome, string[]> = {
      loss: ['2♣', 'K♠'],
      normal: ['Q♥', '7♦'],
      mini_jackpot: ['A♠', 'K♦'],
      jackpot: ['A♥', '2♣'],
    }
    return cards[outcome]
  }
  if (selectedGameId.value === 'dice') {
    const dice: Record<CobraGameOutcome, string[]> = {
      loss: ['⚀', '⚂', '⚃'],
      normal: ['⚅', '⚄', '⚁'],
      mini_jackpot: ['⚄', '⚄', '⚄'],
      jackpot: ['⚅', '⚅', '⚅'],
    }
    return dice[outcome]
  }
  return []
})

const gameCatalog: { id: CobraGameId; icon: string; category: string; tagline: string; action: string; preview: string[] }[] = [
  { id: 'wheel', icon: '🎡', category: 'LUCKY SPIN', tagline: 'Give the prize wheel a whirl.', action: 'SPIN THE WHEEL', preview: [] },
  { id: 'dice', icon: '🎲', category: 'QUICK ROLL', tagline: 'Roll your way to a points prize.', action: 'ROLL THE DICE', preview: ['⚀', '⚄', '⚂'] },
  { id: 'slots', icon: '🎰', category: 'REEL RUSH', tagline: 'Line up lucky symbols.', action: 'SPIN THE REELS', preview: ['🍋', '⭐', '🐕'] },
  { id: 'scratch', icon: '🎟️', category: 'SCRATCH & WIN', tagline: 'Reveal the hidden symbols.', action: 'REVEAL YOUR TILES', preview: ['?', '?', '?'] },
  { id: 'cards', icon: '🃏', category: 'HIGH CARD', tagline: 'Draw high and take the round.', action: 'DRAW YOUR HAND', preview: ['🂠', '🂠'] },
]

function formatPoints(value: number) {
  return value.toLocaleString()
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds))
}

function getConversionRequestId(direction: 'points-to-src' | 'src-to-points', amount: number) {
  const signature = `${direction}:${amount}`
  if (!conversionRequestId.value || conversionRequestSignature.value !== signature) {
    conversionRequestId.value = crypto.randomUUID()
    conversionRequestSignature.value = signature
  }
  return conversionRequestId.value
}

function clearConversionFeedback() {
  conversionError.value = ''
  conversionNotice.value = ''
}

function setMaxPoints() {
  conversionAmount.value = maxConvertiblePoints.value
  clearConversionFeedback()
}

function setMaxSrc() {
  reverseAmount.value = maxConvertibleSrc.value
  clearConversionFeedback()
}

function cancelSrcBalanceRefresh() {
  srcBalanceRefreshId += 1
  refreshingSrcBalance.value = false
}

async function openSrcToPoints() {
  swapMode.value = 'src-to-points'
  clearConversionFeedback()
  const token = props.token
  if (!token || refreshingSrcBalance.value) return

  const refreshId = ++srcBalanceRefreshId
  refreshingSrcBalance.value = true
  try {
    const data = await fetchSrcConversion(token)
    if (props.token !== token || refreshId !== srcBalanceRefreshId) return
    srcBalance.value = data.srcBalance
    totalPoints.value = data.totalPoints
  } catch (cause) {
    if (props.token === token && refreshId === srcBalanceRefreshId) {
      conversionError.value = cause instanceof Error ? cause.message : 'Could not refresh your $SRC balance.'
    }
  } finally {
    if (refreshId === srcBalanceRefreshId) refreshingSrcBalance.value = false
  }
}

function maxMultiplierFor(game: CobraGameConfig) {
  return Math.max(
    game.normalChance > 0 ? game.normalMultiplier : 0,
    game.miniJackpotChance > 0 ? game.miniJackpotMultiplier : 0,
    game.jackpotChance > 0 ? game.jackpotMultiplier : 0,
  )
}

function chooseWager(amount: number) {
  const game = selectedGame.value
  if (!game) return
  wager.value = Math.max(game.minBet, Math.min(amount, game.maxBet))
  resetPlayRequest()
}

function cardStatus(game?: CobraGameConfig) {
  if (!game) return 'LOADING'
  if (!game.active) return 'PAUSED'
  if (game.todayWinners >= game.dailyWinnerCap) return 'LIMIT REACHED'
  const maxPayout = game.minBet * maxMultiplierFor(game)
  if (!maxPayout || game.todayPaid + maxPayout > game.dailyPayoutCap || maxPayout > poolRemaining.value + game.minBet) return 'RESTING'
  return 'READY'
}

function outcomeLabel(play: CobraGamePlay) {
  if (play.payout === 0) return 'NO PRIZE'
  if (play.payout === play.wager) return 'WAGER BACK'
  if (play.outcome === 'jackpot') return 'TOP PRIZE!'
  if (play.outcome === 'mini_jackpot') return 'BONUS WIN!'
  if (play.outcome === 'normal') return 'NICE WIN!'
  return 'NEXT TIME!'
}

async function loadGames() {
  const token = props.token
  if (!token) {
    games.value = []
    totalPoints.value = 0
    poolRemaining.value = 0
    srcBalance.value = 0
    conversionNotice.value = ''
    conversionError.value = ''
    conversionRequestId.value = ''
    loading.value = false
    error.value = ''
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [data, srcData] = await Promise.all([
      fetchCobraGames(token),
      fetchSrcConversion(token),
    ])
    if (props.token !== token) return
    games.value = data.games
    totalPoints.value = data.totalPoints
    poolRemaining.value = data.poolRemaining
    srcBalance.value = srcData.srcBalance
    const currentGame = data.games.find((game) => game.id === selectedGameId.value) || data.games[0]
    if (currentGame) {
      selectedGameId.value = currentGame.id
      wager.value = Math.max(currentGame.minBet, Math.min(wager.value, currentGame.maxBet))
    }
  } catch (cause) {
    if (props.token === token) {
      error.value = cause instanceof Error ? cause.message : 'Could not load the points arcade.'
    }
  } finally {
    if (props.token === token) loading.value = false
  }
}

watch(() => props.token, (token) => {
  srcBalanceRefreshId += 1
  refreshingSrcBalance.value = false
  lastPlay.value = null
  pendingRequestId.value = ''
  void loadGames()
})
onMounted(() => {
  void loadGames()
})

function chooseGame(id: CobraGameId) {
  const game = games.value.find((entry) => entry.id === id)
  selectedGameId.value = id
  lastPlay.value = null
  scratchRevealed.value = [false, false, false]
  resultMessage.value = ''
  pendingRequestId.value = ''
  error.value = ''
  if (game) wager.value = game.minBet
}

function resetPlayRequest() {
  pendingRequestId.value = ''
  error.value = ''
  resultMessage.value = ''
}

async function convertPoints() {
  const token = props.token
  if (!token) {
    emit('openLogin')
    return
  }
  const amount = Number(conversionAmount.value)
  conversionError.value = ''
  conversionNotice.value = ''
  if (!Number.isSafeInteger(amount) || amount < 30 || amount % 30 !== 0) {
    conversionError.value = 'Enter points in whole $SRC units of 30 points each.'
    return
  }
  if (amount > totalPoints.value) {
    conversionError.value = `You need ${formatPoints(amount)} points for this conversion.`
    return
  }
  cancelSrcBalanceRefresh()
  const requestId = getConversionRequestId('points-to-src', amount)
  converting.value = true
  try {
    const data = await convertPointsToSrc(token, amount, requestId)
    if (props.token !== token) return
    totalPoints.value = data.totalPoints
    srcBalance.value = data.srcBalance
    conversionNotice.value = `Converted ${formatPoints(data.convertedPoints)} points to ${formatPoints(data.convertedSrc)} $SRC.`
    conversionRequestId.value = ''
    conversionRequestSignature.value = ''
    window.dispatchEvent(new Event('cobra:points-updated'))
  } catch (cause) {
    if (props.token === token) {
      conversionError.value = cause instanceof Error ? cause.message : 'Could not convert points.'
    }
  } finally {
    converting.value = false
  }
}

async function swapSrcForPoints() {
  const token = props.token
  if (!token) {
    emit('openLogin')
    return
  }
  const amount = Number(reverseAmount.value)
  conversionError.value = ''
  conversionNotice.value = ''
  if (!Number.isSafeInteger(amount) || amount < 1) {
    conversionError.value = 'Enter a whole $SRC amount of at least 1.'
    return
  }
  if (!refreshingSrcBalance.value && amount > srcBalance.value) {
    conversionError.value = `You only have ${formatPoints(srcBalance.value)} $SRC available.`
    return
  }
  cancelSrcBalanceRefresh()
  const requestId = getConversionRequestId('src-to-points', amount)
  converting.value = true
  try {
    const data = await reverseSrcToPoints(token, amount, requestId)
    if (props.token !== token) return
    totalPoints.value = data.totalPoints
    srcBalance.value = data.srcBalance
    conversionNotice.value = `Swapped ${formatPoints(data.reversedSrc)} $SRC for ${formatPoints(data.convertedPoints)} points.`
    conversionRequestId.value = ''
    conversionRequestSignature.value = ''
    window.dispatchEvent(new Event('cobra:points-updated'))
  } catch (cause) {
    if (props.token === token) {
      conversionError.value = cause instanceof Error ? cause.message : 'Could not swap $SRC.'
    }
  } finally {
    converting.value = false
  }
}

function revealScratchTile(index: number) {
  scratchRevealed.value = scratchRevealed.value.map((revealed, tileIndex) => tileIndex === index || revealed)
}

async function play() {
  const game = selectedGame.value
  const token = props.token
  const amount = Number(wager.value)
  if (!token) {
    emit('openLogin')
    return
  }
  if (!game || !game.active || playing.value) return
  if (playLimitMessage.value) {
    error.value = playLimitMessage.value
    return
  }
  if (!Number.isSafeInteger(amount) || amount < game.minBet || amount > game.maxBet) {
    error.value = `Enter a whole-number wager from ${formatPoints(game.minBet)} to ${formatPoints(game.maxBet)} points.`
    return
  }

  if (!pendingRequestId.value) pendingRequestId.value = crypto.randomUUID()
  const requestId = pendingRequestId.value
  const gameId = game.id
  playing.value = true
  animating.value = true
  error.value = ''
  resultMessage.value = ''
  lastPlay.value = null
  scratchRevealed.value = [false, false, false]
  wheelSpinning.value = gameId === 'wheel'

  try {
    const [data] = await Promise.all([
      playCobraGame(token, gameId, amount, requestId),
      delay(850),
    ])
    if (props.token !== token) return
    if (gameId === 'wheel') {
      const targetAngle: Record<CobraGameOutcome, number> = {
        loss: 250,
        normal: 80,
        mini_jackpot: 13,
        jackpot: 3,
      }
      wheelSpinning.value = false
      wheelRotation.value = Math.ceil(wheelRotation.value / 360) * 360 + 5 * 360 + targetAngle[data.play.outcome]
      await delay(1200)
      if (props.token !== token) return
    }
    lastPlay.value = data.play
    totalPoints.value = data.totalPoints
    poolRemaining.value = data.poolRemaining
    if (data.game) games.value = games.value.map((entry) => entry.id === data.game?.id ? data.game : entry)
    if (data.play.payout > 0) {
      const netWin = data.play.payout - data.play.wager
      resultMessage.value = netWin > 0
        ? `You won +${formatPoints(netWin)} points! New balance: ${formatPoints(data.totalPoints)}.`
        : `Your wager came back. New balance: ${formatPoints(data.totalPoints)}.`
    } else if (data.play.suppressedReason) {
      resultMessage.value = 'This play was settled before the latest game limits. Refresh the arcade before your next play.'
    } else {
      resultMessage.value = `${formatPoints(amount)} points played. Your balance is ${formatPoints(data.totalPoints)}.`
    }
    pendingRequestId.value = ''
    window.dispatchEvent(new Event('cobra:points-updated'))
  } catch (cause) {
    if (props.token === token) error.value = cause instanceof Error ? cause.message : 'Could not complete this play.'
  } finally {
    animating.value = false
    playing.value = false
    wheelSpinning.value = false
  }
}
</script>

<template>
  <section class="points-arcade" aria-labelledby="points-arcade-title">
    <header class="arcade-hero">
      <div class="arcade-hero-copy">
        <div class="arcade-kicker"><span>✦</span> SHIBA RUG CHECKER <b>/</b> COMMUNITY ARCADE</div>
        <h1 id="points-arcade-title">Pick a game.<br /><em>Chase a win.</em></h1>
        <p>Five quick games. Bright lights, lucky moments, and points up for grabs.</p>
        <div class="arcade-hero-chips"><span>5 ARCADE GAMES</span><span>TOP WIN +4×</span></div>
      </div>
      <div class="arcade-hero-art" aria-hidden="true"><span>🎮</span><i>✦</i><b>★</b><em>✧</em></div>
      <button v-if="token" type="button" class="arcade-refresh" :disabled="loading || playing" aria-label="Refresh arcade" @click="loadGames">↻</button>
    </header>

    <aside class="src-conversion-card" aria-label="Convert SHIBA points to $SRC">
      <div class="src-conversion-copy">
        <span class="src-conversion-kicker">$SRC <b>·</b> CONVERSION LIVE</span>
        <strong>Swap points and $SRC</strong>
        <p>30 points = 1 $SRC. 1 $SRC = 30 points.</p>
      </div>
      <div v-if="token" class="src-swap-panel">
        <div class="src-swap-tabs" role="tablist" aria-label="$SRC swap direction">
          <button type="button" role="tab" :aria-selected="swapMode === 'points-to-src'" :class="{ active: swapMode === 'points-to-src' }" @click="swapMode = 'points-to-src'; conversionNotice = ''; conversionError = ''">POINTS → $SRC</button>
          <button type="button" role="tab" :aria-selected="swapMode === 'src-to-points'" :class="{ active: swapMode === 'src-to-points' }" @click="openSrcToPoints">$SRC → POINTS</button>
        </div>
        <form v-if="swapMode === 'points-to-src'" class="src-swap-form" @submit.prevent="convertPoints">
          <div class="src-swap-side">
            <label for="src-conversion-amount">YOU SELL</label>
            <div class="src-swap-value"><input id="src-conversion-amount" v-model.number="conversionAmount" type="number" min="30" step="30" :disabled="converting" @input="clearConversionFeedback" /><button class="src-max-button" type="button" aria-label="Use maximum convertible points" :disabled="converting || maxConvertiblePoints < 30" @click="setMaxPoints">MAX</button><span class="coin-value"><img src="/shiba-rug-checker-points-coin.png" alt="" />POINTS</span></div>
            <small>Balance: {{ formatPoints(totalPoints) }}</small>
          </div>
          <button class="src-swap-direction" type="button" aria-label="Switch swap direction" @click="openSrcToPoints">⇅</button>
          <div class="src-swap-side">
            <label>YOU RECEIVE</label>
            <div class="src-swap-value readonly"><strong>{{ formatPoints(Number(conversionAmount) >= 30 && Number.isInteger(Number(conversionAmount) / 30) ? Number(conversionAmount) / 30 : 0) }}</strong><span class="coin-value"><img src="/rug-checker-inu-coin.png" alt="" />$SRC</span></div>
          </div>
          <button class="src-swap-submit" type="submit" :disabled="converting || totalPoints < 30">{{ converting ? 'SWAPPING…' : 'SWAP POINTS' }}</button>
        </form>
        <form v-else class="src-swap-form" @submit.prevent="swapSrcForPoints">
          <div class="src-swap-side">
            <label for="src-reverse-amount">YOU SELL</label>
            <div class="src-swap-value"><input id="src-reverse-amount" v-model.number="reverseAmount" type="number" min="1" step="1" :disabled="converting" @input="clearConversionFeedback" /><button class="src-max-button" type="button" aria-label="Use maximum whole $SRC balance" :disabled="converting || maxConvertibleSrc < 1" @click="setMaxSrc">MAX</button><span class="coin-value"><img src="/rug-checker-inu-coin.png" alt="" />$SRC</span></div>
            <small>Balance: {{ formatPoints(srcBalance) }}<span v-if="refreshingSrcBalance"> · Refreshing…</span></small>
          </div>
          <button class="src-swap-direction" type="button" aria-label="Switch swap direction" @click="swapMode = 'points-to-src'">⇅</button>
          <div class="src-swap-side">
            <label>YOU RECEIVE</label>
            <div class="src-swap-value readonly"><strong>{{ formatPoints(Math.max(0, Number(reverseAmount) || 0) * 30) }}</strong><span class="coin-value"><img src="/shiba-rug-checker-points-coin.png" alt="" />POINTS</span></div>
            <small>Available instantly</small>
          </div>
          <button class="src-swap-submit" type="submit" :disabled="converting">{{ converting ? 'SWAPPING…' : 'SWAP $SRC' }}</button>
        </form>
      </div>
      <button v-else type="button" class="src-conversion-login" @click="emit('openLogin')">SIGN IN TO CONVERT</button>
      <p v-if="conversionNotice" class="src-conversion-notice" role="status">{{ conversionNotice }}</p>
      <p v-else-if="conversionError" class="src-conversion-notice error-hint" role="alert">{{ conversionError }}</p>
    </aside>

    <div v-if="token" class="arcade-wallet">
      <article class="wallet-points"><span>YOUR POINTS</span><strong>{{ formatPoints(totalPoints) }}</strong><small>Ready when you are</small><i aria-hidden="true">✦</i></article>
      <article class="wallet-pool"><span>PRIZE POOL</span><strong>{{ formatPoints(poolRemaining) }}</strong><small>Shared arcade pool</small><i aria-hidden="true">🎁</i></article>
      <article class="wallet-games"><span>GAMES OPEN</span><strong>{{ games.filter((game) => game.active).length }}<small> / {{ games.length }}</small></strong><small>Pick your next play</small><i aria-hidden="true">🎮</i></article>
    </div>

    <div v-if="!token" class="arcade-login-card">
      <span class="arcade-login-icon">🎮</span>
      <div><h2>Ready to play?</h2><p>Sign in to see your points and jump into the arcade.</p></div>
      <button type="button" @click="emit('openLogin')">SIGN IN</button>
    </div>
    <div v-else-if="loading && games.length === 0" class="arcade-loading" role="status">Loading your games…</div>
    <div v-else-if="error && games.length === 0" class="arcade-alert" role="alert">{{ error }} <button type="button" @click="loadGames">TRY AGAIN</button></div>
    <template v-else-if="games.length">
      <div class="arcade-section-heading">
        <div><span>THE ARCADE</span><h2>Choose your game</h2></div>
        <span>{{ games.length }} GAMES <i>✦</i></span>
      </div>

      <nav class="arcade-game-grid" aria-label="Choose an arcade game">
        <button
          v-for="item in gameCatalog"
          :key="item.id"
          type="button"
          class="arcade-game-card"
          :class="[`game-card-${item.id}`, { selected: selectedGameId === item.id }]"
          :aria-pressed="selectedGameId === item.id"
          :disabled="playing || !games.some((game) => game.id === item.id)"
          @click="chooseGame(item.id)"
        >
          <span class="game-card-cover">
            <span class="game-card-shine"></span>
            <span class="game-card-category">{{ item.category }}</span>
            <span class="game-card-icon" aria-hidden="true">{{ item.icon }}</span>
            <span class="game-card-status" :class="{ paused: cardStatus(games.find((game) => game.id === item.id)) !== 'READY' }">{{ cardStatus(games.find((game) => game.id === item.id)) }}</span>
          </span>
          <span class="game-card-info">
            <strong>{{ games.find((game) => game.id === item.id)?.name || item.id }}</strong>
            <small>{{ item.tagline }}</small>
            <span class="game-card-open">OPEN GAME <b>↗</b></span>
          </span>
        </button>
      </nav>

      <section v-if="selectedGame" class="arcade-play-card" aria-labelledby="selected-game-title">
        <header class="play-card-header">
          <div class="play-card-title">
            <span class="play-card-icon" :class="`game-card-${selectedGame.id}`" aria-hidden="true">{{ selectedGameMeta.icon }}</span>
            <div><span>{{ selectedGameMeta.category }}</span><h2 id="selected-game-title">{{ selectedGame.name }}</h2></div>
          </div>
          <span class="play-status" :class="{ paused: selectedGameIsResting || Boolean(playLimitMessage) }"><i></i>{{ !selectedGame.active ? 'PAUSED' : selectedGameHasReachedWinnerLimit ? 'DAILY LIMIT' : selectedGameIsResting ? 'RESTING' : playLimitMessage ? 'LOWER WAGER' : 'READY TO PLAY' }}</span>
        </header>

        <div class="play-card-stats">
          <div class="daily-stat">
            <span><b>WINNERS TODAY</b><strong>{{ formatPoints(selectedGame.todayWinners) }} <small>/ {{ formatPoints(selectedGame.dailyWinnerCap) }}</small></strong></span>
            <i class="daily-progress"><em :style="{ width: `${selectedGame.dailyWinnerCap ? Math.min(100, selectedGame.todayWinners / selectedGame.dailyWinnerCap * 100) : 100}%` }"></em></i>
          </div>
          <div class="daily-stat">
            <span><b>POINTS WON TODAY</b><strong>{{ formatPoints(selectedGame.todayPaid) }} <small>/ {{ formatPoints(selectedGame.dailyPayoutCap) }}</small></strong></span>
            <i class="daily-progress"><em class="payout-progress" :style="{ width: `${selectedGame.dailyPayoutCap ? Math.min(100, selectedGame.todayPaid / selectedGame.dailyPayoutCap * 100) : 100}%` }"></em></i>
          </div>
        </div>

        <div class="game-screen" :class="[`screen-${selectedGame.id}`, { revealing: playing }]">
          <div v-if="selectedGame.id === 'wheel'" class="arcade-wheel-wrap" aria-label="Prize wheel">
            <span class="arcade-wheel-pointer" aria-hidden="true">▼</span>
            <div class="arcade-wheel" :class="{ 'is-spinning': wheelSpinning }" :style="{ transform: `rotate(${wheelRotation}deg)` }">
              <span class="arcade-wheel-hub">GO!</span>
            </div>
            <span class="wheel-caption">SPIN FOR A SURPRISE</span>
          </div>
          <div v-else-if="playing" class="game-symbols" :class="[`symbols-${selectedGame.id}`, { rolling: animating }]">
            <span v-for="(symbol, index) in selectedGameMeta.preview" :key="index">{{ symbol }}</span>
          </div>
          <div v-else-if="lastPlay && selectedGame.id === 'scratch'" class="scratch-board">
            <button v-for="(symbol, index) in resultSymbols" :key="index" type="button" :class="{ revealed: scratchRevealed[index] }" :aria-label="scratchRevealed[index] ? `Revealed ${symbol}` : `Reveal tile ${index + 1}`" :disabled="scratchRevealed[index]" @click="revealScratchTile(index)">
              {{ scratchRevealed[index] ? symbol : '?' }}
            </button>
            <small>{{ scratchRevealed.every(Boolean) ? 'ALL TILES REVEALED!' : 'TAP A TILE TO REVEAL IT' }}</small>
          </div>
          <div v-else-if="lastPlay" class="game-symbols result-symbols" :class="[`symbols-${selectedGame.id}`]">
            <span v-for="(symbol, index) in resultSymbols" :key="index">{{ symbol }}</span>
          </div>
          <div v-else class="game-ready">
            <span aria-hidden="true">{{ selectedGameMeta.icon }}</span>
            <strong>{{ selectedGameMeta.action }}</strong>
            <small>Pick your wager below to get started</small>
          </div>
          <div v-if="lastPlay && !playing && (selectedGame.id !== 'scratch' || scratchRevealed.every(Boolean))" class="game-result-pop" :class="`result-${lastPlay.outcome}`">
            <span>{{ outcomeLabel(lastPlay) }}</span>
            <strong>{{ lastPlay.payout > lastPlay.wager ? `+${formatPoints(lastPlay.payout - lastPlay.wager)}` : lastPlay.payout > 0 ? 'EVEN' : `-${formatPoints(lastPlay.wager)}` }}</strong>
            <small>{{ lastPlay.payout > lastPlay.wager ? 'NET POINTS' : lastPlay.payout > 0 ? 'POINTS BACK' : 'POINTS' }}</small>
          </div>
          <span class="screen-spark spark-a" aria-hidden="true">✦</span>
          <span class="screen-spark spark-b" aria-hidden="true">✧</span>
        </div>

        <div class="prize-odds">
          <span><i class="odds-normal"></i><b>{{ selectedGame.normalChance }}%</b> NORMAL <strong>+{{ Math.max(0, selectedGame.normalMultiplier - 1) }}×</strong></span>
          <span><i class="odds-mini"></i><b>{{ selectedGame.miniJackpotChance }}%</b> MINI <strong>+{{ Math.max(0, selectedGame.miniJackpotMultiplier - 1) }}×</strong></span>
          <span><i class="odds-mega"></i><b>{{ selectedGame.jackpotChance }}%</b> TOP PRIZE <strong>+{{ Math.max(0, selectedGame.jackpotMultiplier - 1) }}×</strong></span>
        </div>

        <form class="arcade-controls" @submit.prevent="play">
          <div class="wager-control">
            <div class="wager-heading"><label for="arcade-wager">YOUR WAGER</label><span>{{ formatPoints(selectedGame.minBet) }}–{{ formatPoints(selectedGame.maxBet) }} points</span></div>
            <div class="wager-presets" aria-label="Quick wager">
              <button v-for="amount in [10, 25, 50, 100]" :key="amount" type="button" :disabled="playing || amount > selectedGame.maxBet" :class="{ active: wager === Math.max(amount, selectedGame.minBet) }" @click="chooseWager(amount)">{{ formatPoints(Math.max(amount, selectedGame.minBet)) }}</button>
            </div>
            <input id="arcade-wager" v-model.number="wager" type="number" :min="selectedGame.minBet" :max="selectedGame.maxBet" step="1" required :disabled="playing" @input="resetPlayRequest" />
          </div>
          <button class="arcade-play-button" type="submit" :disabled="loading || !canPlay">
            <span>{{ playing ? 'LET IT ROLL…' : !selectedGame.active ? 'GAME PAUSED' : selectedGameHasReachedWinnerLimit ? 'DAILY LIMIT' : selectedGameIsResting ? 'GAME RESTING' : playLimitMessage ? 'LOWER WAGER' : totalPoints < wager ? 'EARN MORE POINTS' : selectedGameMeta.action }}</span>
            <b>{{ playing ? '✦' : '→' }}</b>
          </button>
        </form>

        <p v-if="playLimitMessage" class="arcade-play-hint limit-hint" role="status">{{ playLimitMessage }}</p>
        <p v-else-if="token && totalPoints < selectedGame.minBet" class="arcade-play-hint">Earn points from tasks to unlock your first round.</p>
        <p v-else-if="error" class="arcade-play-hint error-hint" role="alert">{{ error }}</p>
        <p v-else-if="resultMessage && (selectedGame.id !== 'scratch' || scratchRevealed.every(Boolean))" class="arcade-play-hint result-hint" role="status">{{ resultMessage }}</p>
      </section>
    </template>
  </section>
</template>

<style scoped>
.points-arcade { width: min(100%, 1120px); margin: 0 auto; padding: 34px 0 42px; color: #e8eee1; }
.arcade-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; padding-bottom: 20px; border-bottom: 1px solid rgb(177 197 158 / 17%); }
.arcade-eyebrow { display: flex; align-items: center; gap: 8px; color: #9da997; font: 9px 'DM Mono', monospace; letter-spacing: .1em; }
.arcade-eyebrow > span { width: 7px; height: 7px; border-radius: 50%; background: #d3ef76; box-shadow: 0 0 12px rgb(211 239 118 / 60%); }
.arcade-eyebrow b { color: #657160; font-weight: 400; }
.arcade-header h1 { margin-top: 12px; color: #f0f3eb; font: 800 36px Manrope, sans-serif; letter-spacing: -.04em; }
.arcade-header h1 em { color: #d3ef76; font-style: normal; }
.arcade-header p { margin-top: 7px; color: #9da997; font-size: 11px; }
.arcade-refresh { width: 38px; height: 38px; border: 1px solid #384638; background: #182319; color: #d6e3c9; font-size: 20px; cursor: pointer; }
.arcade-refresh:disabled { opacity: .6; cursor: wait; }
.arcade-wallet { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 15px 0; }
.arcade-wallet article { display: grid; gap: 5px; padding: 13px 15px; border: 1px solid #29382b; background: linear-gradient(135deg, #172219, #111a14); }
.arcade-wallet article > span,.arcade-daily-stats span { color: #899786; font: 8px 'DM Mono', monospace; letter-spacing: .08em; }
.arcade-wallet article > strong { color: #eaf3dc; font: 700 22px Manrope, sans-serif; }
.arcade-wallet article > strong small { color: #92a086; font: 8px 'DM Mono', monospace; }
.arcade-wallet article > small { color: #899786; font-size: 9px; }
.arcade-login-card { display: flex; align-items: center; gap: 16px; margin-top: 18px; padding: 20px; border: 1px solid #334333; background: #172219; }
.arcade-login-icon { display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center; border: 1px solid #506438; color: #d3ef76; font-size: 20px; }
.arcade-login-card > div { flex: 1; }
.arcade-login-card h2 { color: #eff3ea; font: 700 15px Manrope, sans-serif; }
.arcade-login-card p { margin-top: 5px; color: #9da997; font-size: 10px; line-height: 1.5; }
.arcade-login-card button,.arcade-bet-form button { min-height: 39px; padding: 0 16px; border: 1px solid #d5ef7a; background: #d5ef7a; color: #172117; font: 800 9px 'DM Mono', monospace; cursor: pointer; }
.arcade-login-card button:hover,.arcade-bet-form button:hover:not(:disabled) { background: #e2f79a; }
.arcade-layout { display: grid; grid-template-columns: minmax(210px, .34fr) minmax(0, 1fr); align-items: start; gap: 14px; margin-top: 16px; }
.arcade-game-list { display: grid; gap: 7px; }
.arcade-game-list button { display: grid; min-width: 0; grid-template-columns: 38px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px; border: 1px solid #29382b; background: #141d16; color: #dae4d2; text-align: left; cursor: pointer; }
.arcade-game-list button:hover,.arcade-game-list button.selected { border-color: #839a50; background: #1b291d; }
.arcade-game-list button:disabled { opacity: .5; cursor: not-allowed; }
.arcade-game-icon { display: grid; width: 36px; height: 36px; place-items: center; border: 1px solid #354834; background: #202d21; color: #d3ef76; font: 19px Manrope, sans-serif; }
.arcade-game-text { display: grid; min-width: 0; gap: 4px; }
.arcade-game-text strong { overflow: hidden; color: #ecf1e7; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.arcade-game-text small { overflow: hidden; color: #8f9b8a; font-size: 8px; text-overflow: ellipsis; white-space: nowrap; }
.arcade-game-state { color: #9bc276; font: 7px 'DM Mono', monospace; }
.arcade-table { min-width: 0; border: 1px solid #304032; background: #141d16; }
.arcade-table-head { display: flex; min-height: 65px; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 15px; border-bottom: 1px solid #2c392d; }
.arcade-table-head > div > span { color: #8c9986; font: 8px 'DM Mono', monospace; letter-spacing: .1em; }
.arcade-table-head h2 { margin-top: 5px; color: #f0f3eb; font: 700 17px Manrope, sans-serif; }
.arcade-live-dot { display: inline-flex; align-items: center; gap: 7px; color: #aed484; font: 7px 'DM Mono', monospace; }
.arcade-live-dot::before { width: 6px; height: 6px; border-radius: 50%; background: #a4d275; content: ''; }
.arcade-live-dot.paused { color: #d5a28f; }
.arcade-live-dot.paused::before { background: #d17d64; }
.arcade-daily-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 11px 14px; border-bottom: 1px solid #29372a; }
.arcade-daily-stats div { display: grid; gap: 4px; }
.arcade-daily-stats strong { color: #e5eddb; font: 700 13px Manrope, sans-serif; }
.arcade-daily-stats strong small { color: #899786; font-size: 9px; font-weight: 500; }
.arcade-cap-warning { margin: 10px 14px 0; padding: 9px 10px; border: 1px solid #655634; background: #29261a; color: #dfc87c; font-size: 9px; line-height: 1.5; }
.arcade-stage { position: relative; display: grid; min-height: 224px; place-items: center; overflow: hidden; margin: 12px 14px; border: 1px solid #29382b; background: radial-gradient(ellipse at center, #202e21 0, #141d16 64%); }
.arcade-wheel-wrap { position: relative; display: grid; width: 190px; height: 190px; place-items: center; }
.arcade-wheel-pointer { position: absolute; z-index: 2; top: -3px; left: 50%; color: #e6f4a1; font-size: 21px; transform: translateX(-50%); }
.arcade-wheel { position: relative; width: 174px; height: 174px; border: 5px solid #81934d; border-radius: 50%; background: conic-gradient(#304d3a 0 20%, #7a6735 20% 27%, #263b32 27% 48%, #795845 48% 55%, #304d3a 55% 75%, #7a6735 75% 82%, #263b32 82% 100%); box-shadow: 0 0 0 5px #1a251b, 0 0 34px rgb(169 209 100 / 14%); transition: transform 1.4s cubic-bezier(.12,.72,.08,1); }
.arcade-wheel-label { position: absolute; color: #edf4df; font: 800 8px 'DM Mono', monospace; }
.label-one { top: 21px; left: 40px; transform: rotate(-35deg); }.label-two { top: 62px; right: 19px; transform: rotate(38deg); }.label-three { right: 44px; bottom: 19px; transform: rotate(140deg); }.label-four { bottom: 36px; left: 18px; transform: rotate(220deg); }
.arcade-wheel-hub { position: absolute; top: 50%; left: 50%; display: grid; width: 48px; height: 48px; place-items: center; border: 3px solid #9cad6c; border-radius: 50%; background: #19241b; color: #d9e8ba; font: 800 8px 'DM Mono', monospace; transform: translate(-50%, -50%); }
.arcade-symbol-row { display: flex; align-items: center; justify-content: center; gap: 13px; }
.arcade-symbol-row > span { display: grid; min-width: 58px; height: 74px; place-items: center; border: 1px solid #465942; border-radius: 8px; background: linear-gradient(145deg, #293a2a, #19251b); color: #f0f3eb; font-size: 31px; box-shadow: 0 8px 18px rgb(0 0 0 / 22%); }
.arcade-card-row > span { min-width: 60px; height: 84px; border-radius: 6px; background: #f3f1e9; color: #242a23; font: 700 24px Georgia, serif; }
.arcade-card-row > span:first-child { color: #a2393c; }
.arcade-stage-prompt { display: grid; justify-items: center; gap: 7px; padding: 15px; text-align: center; }
.arcade-stage-prompt strong { color: #e6efd9; font: 800 11px 'DM Mono', monospace; letter-spacing: .1em; }
.arcade-stage-prompt span { color: #899786; font-size: 9px; }
.arcade-result { position: absolute; right: 10px; bottom: 10px; display: grid; gap: 3px; padding: 7px 9px; border: 1px solid #465b3c; background: #19251a; text-align: right; }
.arcade-result strong { color: #c3e38a; font: 800 8px 'DM Mono', monospace; }
.arcade-result small { color: #e3aa83; font: 800 7px 'DM Mono', monospace; }
.arcade-result span { color: #a8b79e; font-size: 8px; }
.arcade-result.result-loss strong { color: #c5a998; }.arcade-result.result-mini_jackpot strong { color: #e8c86d; }.arcade-result.result-jackpot strong { color: #e8b675; }.arcade-result.suppressed strong { color: #e3aa83; }
.arcade-odds { display: flex; flex-wrap: wrap; gap: 8px 16px; padding: 0 14px 12px; color: #a4b09d; font: 8px 'DM Mono', monospace; }
.arcade-odds > span { display: inline-flex; align-items: center; gap: 6px; }
.odds-dot { width: 6px; height: 6px; border-radius: 50%; background: #9fc875; }.odds-dot.mini { background: #e3c267; }.odds-dot.mega { background: #d99165; }
.arcade-bet-form { display: grid; grid-template-columns: minmax(140px, .7fr) minmax(190px, 1fr); align-items: end; gap: 9px; padding: 13px 14px; border-top: 1px solid #29372a; }
.arcade-bet-form label { display: grid; gap: 5px; color: #b6c1af; font: 8px 'DM Mono', monospace; }
.arcade-bet-form label small { color: #84917f; font: 8px 'DM Sans', sans-serif; }
.arcade-bet-form input { width: 100%; height: 39px; padding: 0 11px; border: 1px solid #3b4b3b; outline: 0; background: #101811; color: #edf2e8; font: 600 12px 'DM Sans', sans-serif; }
.arcade-bet-form input:focus { border-color: #aecb6e; box-shadow: 0 0 0 2px rgb(211 239 118 / 15%); }
.arcade-bet-form button { width: 100%; }.arcade-bet-form button:disabled { border-color: #455144; background: #293329; color: #899786; cursor: not-allowed; }
.arcade-rules { padding: 0 14px 13px; color: #859281; font-size: 8px; line-height: 1.55; }
.arcade-alert,.arcade-message { margin: 10px 14px; padding: 9px 10px; border: 1px solid #604039; background: #291d1b; color: #e1b5aa; font-size: 9px; line-height: 1.5; }
.arcade-alert button { margin-left: 8px; border: 0; background: transparent; color: #e2c36d; font: 800 8px 'DM Mono', monospace; cursor: pointer; }
.arcade-message { border-color: #3c5732; background: #1c2a1c; color: #c6dfa7; }
.arcade-loading { padding: 30px 0; color: #a4b09d; font-size: 10px; }
.arcade-layout + .arcade-alert { margin-top: 12px; }
.arcade-stage.animating .arcade-symbol-row { animation: arcade-result-reveal .55s infinite alternate ease-in-out; }
@keyframes arcade-result-reveal { from { opacity: .35; transform: translateY(3px) scale(.97); } to { opacity: 1; transform: translateY(-2px) scale(1.02); } }
@media (max-width: 780px) {
  .arcade-layout { grid-template-columns: 1fr; }
  .arcade-game-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .arcade-game-list button { grid-template-columns: 32px minmax(0, 1fr); }
  .arcade-game-icon { width: 31px; height: 31px; }
  .arcade-game-state { grid-column: 2; }
}
@media (max-width: 560px) {
  .points-arcade { padding-top: 22px; }
  .arcade-header h1 { font-size: 29px; }
  .src-conversion-card { grid-template-columns: 1fr; align-items: flex-start; gap: 11px; }
  .src-swap-form { grid-template-columns: 1fr; }
  .src-swap-direction { margin: 0; justify-self: center; }
  .arcade-wallet { grid-template-columns: 1fr; gap: 7px; }
  .arcade-wallet article { grid-template-columns: 1fr auto; align-items: center; }
  .arcade-wallet article > strong { grid-column: 2; grid-row: 1 / span 2; }
  .arcade-wallet article > small { grid-column: 1; }
  .arcade-game-list { grid-template-columns: 1fr; }
  .arcade-game-list button { grid-template-columns: 36px minmax(0, 1fr) auto; }
  .arcade-game-icon { width: 34px; height: 34px; }
  .arcade-game-state { grid-column: auto; }
  .arcade-table-head { align-items: flex-start; flex-direction: column; }
  .arcade-daily-stats { grid-template-columns: 1fr; }
  .arcade-bet-form { grid-template-columns: 1fr; }
  .arcade-login-card { align-items: flex-start; flex-wrap: wrap; }
  .arcade-login-card button { width: 100%; }
}

.points-arcade {
  --arcade-card: #151328;
  --arcade-line: #302b4d;
  --arcade-muted: #a7a2bc;
  width: min(100%, 1120px);
  margin: 0 auto;
  padding: 28px 0 44px;
  color: #f5f2ff;
  background: radial-gradient(ellipse at 50% 0, rgb(130 84 219 / 14%), transparent 55%);
}
.arcade-hero {
  position: relative;
  display: grid;
  min-height: 215px;
  grid-template-columns: minmax(0, 1fr) 170px auto;
  align-items: center;
  gap: 18px;
  overflow: hidden;
  padding: 26px 30px;
  border: 1px solid #3c315e;
  border-radius: 20px;
  background: linear-gradient(112deg, #21183d 0%, #17132d 54%, #111225 100%);
  box-shadow: 0 18px 55px rgb(3 2 17 / 25%);
}
.arcade-hero::before,.arcade-hero::after { position: absolute; z-index: 0; border-radius: 50%; content: ''; pointer-events: none; }
.arcade-hero::before { top: -110px; right: 70px; width: 280px; height: 280px; border: 1px solid rgb(205 151 255 / 15%); box-shadow: 0 0 0 24px rgb(205 151 255 / 3%), 0 0 0 48px rgb(205 151 255 / 2%); }
.arcade-hero::after { right: 210px; bottom: -180px; width: 290px; height: 290px; background: radial-gradient(circle, rgb(125 72 215 / 25%), transparent 70%); }
.arcade-hero-copy { position: relative; z-index: 1; }
.arcade-kicker { color: #c3b4eb; font: 800 9px 'DM Mono', monospace; letter-spacing: .12em; }
.arcade-kicker > span { margin-right: 5px; color: #ffce68; }
.arcade-kicker b { padding: 0 5px; color: #786e98; font-weight: 400; }
.arcade-hero h1 { margin-top: 13px; color: #fbf8ff; font: 900 clamp(28px, 4vw, 42px)/1.02 Manrope, sans-serif; letter-spacing: -.055em; }
.arcade-hero h1 em { color: #f8c56d; font-style: normal; }
.arcade-hero p { margin-top: 9px; color: #b7b0ca; font-size: 11px; }
.arcade-hero-chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 15px; }
.arcade-hero-chips span { padding: 6px 9px; border: 1px solid rgb(196 165 255 / 24%); border-radius: 99px; background: rgb(255 255 255 / 5%); color: #d7cdf2; font: 800 7px 'DM Mono', monospace; letter-spacing: .06em; }
.arcade-hero-art { position: relative; z-index: 1; display: grid; width: 150px; height: 150px; place-items: center; border: 1px solid rgb(209 175 255 / 23%); border-radius: 50%; background: radial-gradient(circle at 34% 28%, #7043ae, #29204b 58%, #17142d); box-shadow: 0 0 35px rgb(149 93 237 / 19%), inset 0 0 22px rgb(212 182 255 / 13%); }
.arcade-hero-art > span { font-size: 68px; filter: drop-shadow(0 8px 14px rgb(0 0 0 / 35%)); transform: rotate(-8deg); }
.arcade-hero-art i,.arcade-hero-art b,.arcade-hero-art em { position: absolute; color: #ffce68; font-style: normal; }
.arcade-hero-art i { top: 20px; right: 24px; font-size: 18px; }.arcade-hero-art b { bottom: 23px; left: 21px; font-size: 15px; }.arcade-hero-art em { top: 52px; left: 13px; color: #dc9eff; font-size: 16px; }
.arcade-refresh { position: relative; z-index: 1; display: grid; width: 36px; height: 36px; place-items: center; border: 1px solid #594d78; border-radius: 11px; background: rgb(255 255 255 / 6%); color: #eee8ff; font-size: 19px; cursor: pointer; }
.arcade-refresh:hover:not(:disabled) { background: rgb(255 255 255 / 12%); transform: rotate(35deg); }
.arcade-refresh:disabled { opacity: .5; cursor: wait; }
.src-conversion-card { display: grid; grid-template-columns: minmax(190px, .7fr) minmax(360px, 1.3fr); align-items: center; gap: 8px 18px; margin-top: 12px; padding: 14px 17px; border: 1px solid #5b4b36; border-radius: 14px; background: linear-gradient(110deg, rgb(255 205 104 / 9%), rgb(28 24 43 / 94%) 58%); }
.src-conversion-copy { display: grid; gap: 5px; }
.src-conversion-kicker { color: #ffd27b; font: 800 8px 'DM Mono', monospace; letter-spacing: .1em; }
.src-conversion-kicker b { color: #8d7d60; }
.src-conversion-copy > strong { color: #fff7e8; font: 800 13px Manrope, sans-serif; }
.src-conversion-copy > p { max-width: 660px; color: #b7aec0; font-size: 9px; line-height: 1.5; }
.src-swap-panel { display: grid; gap: 7px; }
.src-swap-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.src-swap-tabs button { border: 1px solid #504665; border-radius: 8px; background: #171427; color: #aaa2b9; font: 800 7px 'DM Mono', monospace; padding: 7px 6px; cursor: pointer; }
.src-swap-tabs button.active { border-color: #ffd27b; background: rgb(255 210 123 / 12%); color: #ffe0a2; }
.src-swap-form { display: grid; grid-template-columns: minmax(0, 1fr) 28px minmax(0, 1fr); align-items: end; gap: 7px; }
.src-swap-side { display: grid; gap: 5px; }
.src-swap-side > label { color: #b6a98f; font: 800 7px 'DM Mono', monospace; letter-spacing: .08em; }
.src-swap-side > small { color: #938aa1; font-size: 8px; }
.src-swap-value { display: flex; min-height: 38px; align-items: center; justify-content: space-between; gap: 6px; border: 1px solid #504665; border-radius: 9px; background: #171427; padding: 7px 8px; }
.src-swap-value input { width: 100%; min-width: 0; flex: 1; border: 0; outline: 0; background: transparent; color: #fff7e8; font: 800 14px 'DM Mono', monospace; }
.src-swap-value .src-max-button { flex: 0 0 auto; padding: 5px 6px; border: 1px solid #6b5b3e; border-radius: 6px; background: rgb(255 210 123 / 9%); color: #ffd27b; font: 900 7px 'DM Mono', monospace; cursor: pointer; }
.src-swap-value .src-max-button:hover:not(:disabled) { background: rgb(255 210 123 / 18%); }
.src-swap-value .src-max-button:focus-visible { outline: 2px solid #ffe0a2; outline-offset: 2px; }
.src-swap-value .src-max-button:disabled { opacity: .5; cursor: not-allowed; }
.src-swap-value > span { flex: 0 0 auto; color: #ddd5e8; font: 800 8px 'DM Mono', monospace; }
.src-swap-value > span b { display: inline-grid; width: 20px; height: 20px; margin-right: 4px; place-items: center; border-radius: 50%; background: #d5ae55; color: #20182d; }
.src-swap-value .coin-value { display: inline-flex; align-items: center; gap: 5px; }
.src-swap-value .coin-value img { width: 24px; height: 24px; object-fit: contain; filter: drop-shadow(0 3px 5px rgb(0 0 0 / 28%)); }
.src-swap-value strong { color: #ffe0a2; font: 900 15px 'DM Mono', monospace; }
.src-swap-direction { width: 28px; height: 28px; margin-bottom: 17px; border: 1px solid #504665; border-radius: 50%; background: #211a36; color: #d9c5ff; font-size: 12px; cursor: pointer; }
.src-swap-submit, .src-conversion-login { grid-column: 1 / -1; border: 0; border-radius: 9px; background: linear-gradient(135deg, #ffd27b, #c99a45); color: #231a0d; font: 900 8px 'DM Mono', monospace; padding: 9px 12px; cursor: pointer; }
.src-swap-submit:disabled { opacity: .55; cursor: wait; }
.src-conversion-login { justify-self: end; }
.src-conversion-notice { grid-column: 1 / -1; margin: 2px 0 0; color: #bfe9d5; font-size: 9px; }
.arcade-wallet { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 11px; margin: 14px 0 27px; }
.arcade-wallet article { position: relative; display: grid; min-width: 0; gap: 5px; overflow: hidden; padding: 14px 15px; border: 1px solid var(--arcade-line); border-radius: 15px; background: linear-gradient(140deg, #1a1731, #121223 85%); }
.arcade-wallet article > span { color: #a7a1bb; font: 800 8px 'DM Mono', monospace; letter-spacing: .1em; }
.arcade-wallet article > strong { color: #faf7ff; font: 800 clamp(17px, 2.4vw, 23px) Manrope, sans-serif; }
.arcade-wallet article > strong small { color: #918ba8; font: 700 10px 'DM Mono', monospace; }
.arcade-wallet article > small { color: #a39db6; font-size: 9px; }
.arcade-wallet article > i { position: absolute; top: 17px; right: 15px; color: #ffce68; font-size: 22px; font-style: normal; opacity: .7; }
.wallet-points { border-color: #534172 !important; background: linear-gradient(135deg, #24183b, #171429 78%) !important; }
.wallet-points > strong { color: #dbc5ff !important; }.wallet-pool > strong { color: #ffd682 !important; }.wallet-games > strong { color: #98e9d8 !important; }
.arcade-section-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin: 0 0 12px; }
.arcade-section-heading > div > span { color: #c094ff; font: 800 8px 'DM Mono', monospace; letter-spacing: .13em; }
.arcade-section-heading h2 { margin-top: 4px; color: #f7f4ff; font: 800 19px Manrope, sans-serif; letter-spacing: -.02em; }
.arcade-section-heading > span { color: #aca5c0; font: 800 8px 'DM Mono', monospace; }
.arcade-section-heading > span i { margin-left: 4px; color: #ffce68; font-style: normal; }
.arcade-game-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.arcade-game-card { display: grid; min-width: 0; overflow: hidden; padding: 0; border: 1px solid #302a49; border-radius: 16px; background: #151328; color: #f5f2ff; text-align: left; cursor: pointer; transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease; }
.arcade-game-card:hover:not(:disabled) { z-index: 1; border-color: #8d68c5; box-shadow: 0 12px 30px rgb(0 0 0 / 27%); transform: translateY(-3px); }
.arcade-game-card.selected { border-color: #b991f2; box-shadow: 0 0 0 2px rgb(169 119 236 / 15%), 0 12px 30px rgb(0 0 0 / 25%); }
.arcade-game-card:focus-visible,.arcade-play-button:focus-visible,.wager-presets button:focus-visible { outline: 2px solid #ffd47c; outline-offset: 3px; }
.arcade-game-card:disabled { opacity: .55; cursor: wait; }
.game-card-cover { position: relative; display: grid; min-height: 128px; place-items: center; overflow: hidden; isolation: isolate; background: linear-gradient(135deg, #4a2d84, #251c47); }
.game-card-cover::before,.game-card-cover::after { position: absolute; z-index: -1; border-radius: 50%; content: ''; }
.game-card-cover::before { top: -40px; right: -25px; width: 140px; height: 140px; border: 1px solid rgb(255 255 255 / 18%); box-shadow: 0 0 0 16px rgb(255 255 255 / 4%), 0 0 0 33px rgb(255 255 255 / 3%); }
.game-card-cover::after { bottom: -48px; left: -28px; width: 110px; height: 110px; background: rgb(255 255 255 / 10%); filter: blur(1px); }
.game-card-wheel .game-card-cover { background: linear-gradient(140deg, #6c3e9e, #32265f 72%, #241d4d); }
.game-card-dice .game-card-cover { background: linear-gradient(140deg, #137c86, #194a80 65%, #23245f); }
.game-card-slots .game-card-cover { background: linear-gradient(140deg, #b83b7e, #70399b 62%, #392c78); }
.game-card-scratch .game-card-cover { background: linear-gradient(140deg, #bc693f, #8b3f69 60%, #452e77); }
.game-card-cards .game-card-cover { background: linear-gradient(140deg, #2565a2, #384291 60%, #712f84); }
.game-card-shine { position: absolute; top: -50%; left: -75%; width: 45%; height: 200%; background: linear-gradient(90deg, transparent, rgb(255 255 255 / 13%), transparent); transform: rotate(22deg); transition: left .5s ease; }
.arcade-game-card:hover .game-card-shine { left: 130%; }
.game-card-category { position: absolute; top: 10px; left: 10px; padding: 5px 7px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 6px; background: rgb(12 10 25 / 38%); color: #fff4d8; font: 800 7px 'DM Mono', monospace; letter-spacing: .06em; }
.game-card-icon { display: grid; width: 74px; height: 74px; place-items: center; border: 1px solid rgb(255 255 255 / 25%); border-radius: 23px; background: linear-gradient(145deg, rgb(255 255 255 / 25%), rgb(255 255 255 / 5%)); box-shadow: 0 12px 25px rgb(9 5 24 / 25%), inset 0 1px 0 rgb(255 255 255 / 18%); font-size: 40px; transform: rotate(-5deg); transition: transform .2s ease; }
.arcade-game-card:hover .game-card-icon { transform: rotate(5deg) scale(1.08); }
.game-card-status { position: absolute; right: 10px; bottom: 10px; padding: 5px 7px; border-radius: 6px; background: #173a39; color: #a6f2d8; font: 800 7px 'DM Mono', monospace; }
.game-card-status.paused { background: #47302e; color: #ffd0a1; }
.game-card-info { display: grid; gap: 5px; padding: 11px 12px 12px; }
.game-card-info > strong { overflow: hidden; color: #f7f3ff; font: 800 12px Manrope, sans-serif; text-overflow: ellipsis; white-space: nowrap; }
.game-card-info > small { min-height: 25px; color: #aaa4bd; font-size: 9px; line-height: 1.4; }
.game-card-open { display: flex; align-items: center; justify-content: space-between; margin-top: 3px; padding-top: 8px; border-top: 1px solid rgb(255 255 255 / 8%); color: #d2b3ff; font: 800 8px 'DM Mono', monospace; letter-spacing: .05em; }
.game-card-open b { color: #ffce68; font-size: 13px; }
.arcade-play-card { overflow: hidden; margin-top: 20px; border: 1px solid #383051; border-radius: 19px; background: linear-gradient(155deg, #18152c, #11111f 80%); box-shadow: 0 18px 45px rgb(0 0 0 / 22%); }
.play-card-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 15px 17px; }
.play-card-title { display: flex; min-width: 0; align-items: center; gap: 11px; }
.play-card-icon { display: grid; width: 43px; height: 43px; flex: 0 0 auto; place-items: center; border: 1px solid #50416c; border-radius: 13px; background: linear-gradient(145deg, #4c3373, #24203f); font-size: 24px; }
.play-card-icon.game-card-dice { background: linear-gradient(145deg, #176b7e, #23345f); }.play-card-icon.game-card-slots { background: linear-gradient(145deg, #943866, #4c326f); }.play-card-icon.game-card-scratch { background: linear-gradient(145deg, #9d573c, #56366e); }.play-card-icon.game-card-cards { background: linear-gradient(145deg, #315c99, #4f3678); }
.play-card-title > div > span { color: #bf9eff; font: 800 7px 'DM Mono', monospace; letter-spacing: .1em; }
.play-card-title h2 { margin-top: 3px; color: #fbf8ff; font: 800 17px Manrope, sans-serif; }
.play-status { display: inline-flex; flex: 0 0 auto; align-items: center; gap: 6px; color: #a8eed8; font: 800 7px 'DM Mono', monospace; }
.play-status i { width: 7px; height: 7px; border-radius: 50%; background: #6de3b8; box-shadow: 0 0 12px rgb(109 227 184 / 55%); }
.play-status.paused { color: #ffd09a; }.play-status.paused i { background: #ffac68; box-shadow: 0 0 10px rgb(255 172 104 / 45%); }
.play-card-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 12px 17px; border-top: 1px solid rgb(255 255 255 / 7%); border-bottom: 1px solid rgb(255 255 255 / 7%); background: rgb(255 255 255 / 2%); }
.daily-stat { display: grid; gap: 7px; }
.daily-stat > span { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.daily-stat b { color: #9c95b2; font: 800 7px 'DM Mono', monospace; letter-spacing: .07em; }
.daily-stat strong { color: #eee9fb; font: 800 11px Manrope, sans-serif; }
.daily-stat strong small { color: #9790aa; font-size: 8px; font-weight: 600; }
.daily-progress { display: block; height: 4px; overflow: hidden; border-radius: 99px; background: #302b44; }
.daily-progress em { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #9d68ec, #e99cff); }
.daily-progress em.payout-progress { background: linear-gradient(90deg, #ffae5d, #ffdc7c); }
.game-screen { position: relative; display: grid; min-height: 240px; place-items: center; overflow: hidden; margin: 14px; border: 1px solid rgb(255 255 255 / 9%); border-radius: 15px; background: radial-gradient(ellipse at 50% 42%, #30224f, #1c1832 64%, #171528); }
.screen-dice { background: radial-gradient(ellipse at 50% 42%, #174e67, #1b294b 64%, #17172d); }
.screen-slots { background: radial-gradient(ellipse at 50% 42%, #66305f, #36224f 64%, #19162e); }
.screen-scratch { background: radial-gradient(ellipse at 50% 42%, #75442f, #422b52 64%, #19162e); }
.screen-cards { background: radial-gradient(ellipse at 50% 42%, #264d77, #28274f 64%, #18162d); }
.arcade-wheel-wrap { position: relative; display: grid; width: 190px; height: 190px; place-items: center; }
.arcade-wheel-pointer { position: absolute; z-index: 2; top: 0; left: 50%; color: #ffe192; font-size: 22px; filter: drop-shadow(0 3px 4px rgb(0 0 0 / 45%)); transform: translateX(-50%); }
.arcade-wheel { position: relative; width: 166px; height: 166px; border: 6px solid #f5d477; border-radius: 50%; background: conic-gradient(#43265b 0deg 220deg, #d96f80 220deg 340deg, #ffbd5b 340deg 354deg, #77d7bd 354deg 360deg); box-shadow: 0 0 0 5px #31254a, 0 0 35px rgb(241 175 103 / 32%), inset 0 0 0 2px rgb(255 255 255 / 17%); transition: transform 1.2s cubic-bezier(.12,.72,.08,1); }
.arcade-wheel::before { position: absolute; inset: 12px; border: 1px dashed rgb(255 255 255 / 40%); border-radius: 50%; content: ''; }
.arcade-wheel.is-spinning { animation: wheel-spin .45s linear infinite; transition: none; }
.arcade-wheel-hub { position: absolute; top: 50%; left: 50%; display: grid; width: 48px; height: 48px; place-items: center; border: 3px solid #ffe192; border-radius: 50%; background: linear-gradient(145deg, #5f3c8c, #271d44); color: #fff4cf; font: 900 10px 'DM Mono', monospace; box-shadow: 0 3px 15px rgb(0 0 0 / 35%); transform: translate(-50%, -50%); }
.wheel-caption { position: absolute; bottom: -2px; color: #ead9ff; font: 800 7px 'DM Mono', monospace; letter-spacing: .1em; }
.game-ready { display: grid; justify-items: center; gap: 6px; text-align: center; }
.game-ready > span { font-size: 55px; filter: drop-shadow(0 5px 10px rgb(0 0 0 / 24%)); }
.game-ready strong { color: #fbf4ff; font: 900 11px 'DM Mono', monospace; letter-spacing: .1em; }
.game-ready small { color: #c1b6d6; font-size: 9px; }
.game-symbols { display: flex; align-items: center; justify-content: center; gap: 12px; }
.game-symbols > span { display: grid; width: 68px; height: 78px; place-items: center; border: 1px solid rgb(255 255 255 / 22%); border-radius: 15px; background: linear-gradient(145deg, rgb(255 255 255 / 17%), rgb(255 255 255 / 5%)); color: #fff; font-size: 37px; box-shadow: 0 9px 22px rgb(0 0 0 / 23%), inset 0 1px 0 rgb(255 255 255 / 16%); }
.scratch-board { display: grid; grid-template-columns: repeat(3, 70px); justify-content: center; gap: 8px; text-align: center; }
.scratch-board button { height: 78px; border: 2px solid #ffe091; border-radius: 13px; background: linear-gradient(145deg, #ffca6c, #c15a67); color: #fff7dd; font-size: 32px; font-weight: 900; cursor: pointer; box-shadow: 0 8px 18px rgb(0 0 0 / 23%); transition: transform .15s ease, background .15s ease; }
.scratch-board button:hover:not(:disabled) { transform: translateY(-4px) rotate(3deg); }
.scratch-board button.revealed { background: linear-gradient(145deg, #fff4ca, #ffbb6c); color: #61335d; cursor: default; }
.scratch-board > small { grid-column: 1 / -1; color: #f6dbac; font: 800 7px 'DM Mono', monospace; letter-spacing: .08em; }
.symbols-dice > span { border-radius: 17px; background: linear-gradient(145deg, #f8ffff, #b7f4ee); color: #305274; font-size: 39px; }
.symbols-slots > span { border: 2px solid #f6d17b; border-radius: 11px; background: linear-gradient(145deg, #fff4ca, #ffbb6c); color: #63285e; font-size: 35px; }
.symbols-scratch > span { border: 2px solid #ffe091; background: linear-gradient(145deg, #ffcd72, #dc7e52); font-size: 31px; }
.symbols-cards > span { width: 62px; height: 88px; border: 1px solid #e8e4f0; border-radius: 9px; background: linear-gradient(145deg, #fffdf6, #e6deee); color: #312644; font: 800 23px Georgia, serif; }
.symbols-cards.result-symbols > span:first-child { color: #c34257; }
.game-screen.revealing .game-symbols > span { animation: symbol-bounce .35s ease-in-out infinite alternate; }
.game-screen.revealing .game-symbols > span:nth-child(2) { animation-delay: .08s; }.game-screen.revealing .game-symbols > span:nth-child(3) { animation-delay: .16s; }
.game-result-pop { position: absolute; right: 12px; bottom: 12px; display: grid; min-width: 94px; justify-items: center; gap: 2px; padding: 8px 10px; border: 1px solid rgb(255 255 255 / 20%); border-radius: 11px; background: rgb(18 15 34 / 88%); box-shadow: 0 5px 20px rgb(0 0 0 / 23%); animation: result-pop .3s ease-out both; }
.game-result-pop > span { color: #b9a2dc; font: 800 7px 'DM Mono', monospace; }
.game-result-pop > strong { color: #a7f1cf; font: 900 18px Manrope, sans-serif; }
.game-result-pop > small { color: #aaa3ba; font: 800 6px 'DM Mono', monospace; }
.game-result-pop.result-loss > strong { color: #ffd09a; }.game-result-pop.result-mini_jackpot > strong { color: #ffd878; }.game-result-pop.result-jackpot > strong { color: #a7f1cf; }
.screen-spark { position: absolute; color: rgb(255 255 255 / 28%); font-size: 16px; pointer-events: none; }
.spark-a { top: 24px; left: 28px; }.spark-b { right: 32px; top: 54px; color: rgb(255 214 135 / 55%); }
.prize-odds { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 16px 13px; }
.prize-odds > span { display: inline-flex; align-items: center; gap: 6px; padding: 7px 9px; border: 1px solid #332b4b; border-radius: 8px; background: #19162b; color: #aaa3bf; font: 800 7px 'DM Mono', monospace; }
.prize-odds > span b { color: #f1eaff; }.prize-odds > span strong { color: #ffe08d; font-size: 8px; }
.prize-odds i { width: 6px; height: 6px; border-radius: 50%; background: #b891f2; }.prize-odds i.odds-mini { background: #ffc96f; }.prize-odds i.odds-mega { background: #80e0c3; }
.arcade-controls { display: grid; grid-template-columns: minmax(0, .9fr) minmax(200px, 1.1fr); align-items: end; gap: 13px; padding: 14px 17px 16px; border-top: 1px solid rgb(255 255 255 / 8%); background: rgb(255 255 255 / 2%); }
.wager-control { display: grid; gap: 8px; }
.wager-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.wager-heading label { color: #ded6f0; font: 800 8px 'DM Mono', monospace; letter-spacing: .08em; }
.wager-heading > span { color: #a19ab3; font-size: 8px; }
.wager-presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.wager-presets button { min-height: 28px; border: 1px solid #39324f; border-radius: 7px; background: #1d1930; color: #beb5d2; font: 800 8px 'DM Mono', monospace; cursor: pointer; }
.wager-presets button:hover:not(:disabled),.wager-presets button.active { border-color: #aa81e0; background: #3a2a57; color: #fff1ca; }
.wager-presets button:disabled { opacity: .45; cursor: not-allowed; }
.wager-control input { width: 100%; height: 40px; padding: 0 11px; border: 1px solid #443a5e; border-radius: 9px; outline: 0; background: #100f1e; color: #fbf8ff; font: 700 13px Manrope, sans-serif; }
.wager-control input:focus { border-color: #bd94f2; box-shadow: 0 0 0 3px rgb(189 148 242 / 13%); }
.arcade-play-button { display: flex; min-height: 45px; align-items: center; justify-content: space-between; gap: 10px; padding: 0 14px; border: 1px solid #ffdc85; border-radius: 10px; background: linear-gradient(105deg, #ffcb68, #f39d78); color: #342144; font: 900 9px 'DM Mono', monospace; letter-spacing: .04em; cursor: pointer; box-shadow: 0 7px 18px rgb(255 176 97 / 17%); transition: transform .15s ease, filter .15s ease; }
.arcade-play-button:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-2px); }
.arcade-play-button > b { display: grid; width: 25px; height: 25px; place-items: center; border-radius: 8px; background: rgb(255 255 255 / 32%); font-size: 15px; }
.arcade-play-button:disabled { border-color: #423a50; background: #302c3c; color: #9992a9; box-shadow: none; cursor: not-allowed; }
.arcade-play-hint { margin: 0; padding: 0 17px 14px; color: #b2abc2; font-size: 9px; line-height: 1.5; }
.limit-hint { color: #ffd18f; }.error-hint { color: #ffaaa7; }.result-hint { color: #9ce8c8; }
.arcade-login-card { display: flex; align-items: center; gap: 15px; margin-top: 16px; padding: 18px; border: 1px solid #403458; border-radius: 15px; background: linear-gradient(140deg, #211a39, #141327); }
.arcade-login-icon { display: grid; width: 48px; height: 48px; flex: 0 0 auto; place-items: center; border: 1px solid #69548d; border-radius: 15px; background: #30234c; color: #f5d388; font-size: 24px; }
.arcade-login-card > div { flex: 1; }.arcade-login-card h2 { color: #f7f3ff; font: 800 15px Manrope, sans-serif; }.arcade-login-card p { margin-top: 4px; color: #b2abc2; font-size: 10px; line-height: 1.5; }
.arcade-login-card button { min-height: 38px; padding: 0 15px; border: 0; border-radius: 9px; background: #f6c971; color: #342144; font: 900 8px 'DM Mono', monospace; cursor: pointer; }
.arcade-loading { padding: 28px 0; color: #d4c7ee; font-size: 11px; }.arcade-alert { margin-top: 12px; padding: 10px 12px; border: 1px solid #75484f; border-radius: 10px; background: #2a1c2a; color: #ffc1b7; font-size: 10px; line-height: 1.5; }
.arcade-alert button { margin-left: 8px; border: 0; background: transparent; color: #ffd37c; font: 800 8px 'DM Mono', monospace; cursor: pointer; }
@keyframes wheel-spin { to { transform: rotate(360deg); } }
@keyframes symbol-bounce { to { transform: translateY(-7px) rotate(4deg); } }
@keyframes result-pop { from { opacity: 0; transform: translateY(8px) scale(.92); } to { opacity: 1; transform: translateY(0) scale(1); } }
@media (max-width: 780px) {
  .arcade-game-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .arcade-hero { grid-template-columns: minmax(0, 1fr) 125px auto; padding: 22px; }
  .arcade-hero-art { width: 118px; height: 118px; }.arcade-hero-art > span { font-size: 55px; }
}
@media (max-width: 560px) {
  .points-arcade { padding: 18px 0 32px; }
  .arcade-hero { min-height: 176px; grid-template-columns: minmax(0, 1fr) 80px auto; gap: 7px; padding: 17px 14px; border-radius: 16px; }
  .arcade-kicker { font-size: 7px; }.arcade-hero h1 { margin-top: 10px; font-size: 27px; }.arcade-hero p { max-width: 220px; font-size: 9px; line-height: 1.45; }
  .arcade-hero-chips { gap: 5px; margin-top: 11px; }.arcade-hero-chips span { padding: 5px 6px; font-size: 6px; }
  .arcade-hero-art { width: 75px; height: 75px; }.arcade-hero-art > span { font-size: 38px; }.arcade-hero-art i { top: 9px; right: 9px; font-size: 13px; }.arcade-hero-art b { bottom: 10px; left: 9px; font-size: 11px; }.arcade-hero-art em { top: 27px; left: 4px; font-size: 12px; }
  .arcade-refresh { width: 30px; height: 30px; font-size: 15px; }
  .arcade-wallet { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 9px 0 20px; }
  .arcade-wallet article { min-height: 77px; gap: 4px; padding: 9px 8px; border-radius: 11px; }
  .arcade-wallet article > span { font-size: 6px; letter-spacing: .05em; }.arcade-wallet article > strong { font-size: 14px; }.arcade-wallet article > strong small { font-size: 7px; }.arcade-wallet article > small { font-size: 7px; }.arcade-wallet article > i { top: 8px; right: 8px; font-size: 14px; }
  .arcade-section-heading h2 { font-size: 17px; }.arcade-section-heading > span { font-size: 7px; }
  .arcade-game-grid { gap: 8px; }.arcade-game-card { border-radius: 12px; }.game-card-cover { min-height: 102px; }.game-card-icon { width: 59px; height: 59px; border-radius: 19px; font-size: 32px; }.game-card-category { top: 7px; left: 7px; padding: 4px 5px; font-size: 6px; }.game-card-status { right: 7px; bottom: 7px; padding: 4px 5px; font-size: 6px; }
  .game-card-info { gap: 4px; padding: 8px 9px 9px; }.game-card-info > strong { font-size: 10px; }.game-card-info > small { min-height: 25px; font-size: 8px; }.game-card-open { padding-top: 6px; font-size: 7px; }
  .arcade-play-card { margin-top: 15px; border-radius: 15px; }.play-card-header { align-items: flex-start; padding: 12px; }.play-card-icon { width: 38px; height: 38px; font-size: 21px; }.play-card-title h2 { font-size: 15px; }.play-status { padding-top: 4px; font-size: 6px; }
  .play-card-stats { gap: 9px; padding: 10px 12px; }.daily-stat b { font-size: 6px; }.daily-stat strong { font-size: 9px; }.daily-stat strong small { font-size: 7px; }
  .game-screen { min-height: 200px; margin: 10px; border-radius: 12px; }.arcade-wheel { width: 144px; height: 144px; }.arcade-wheel-wrap { width: 168px; height: 168px; }.arcade-wheel-hub { width: 42px; height: 42px; }.wheel-caption { font-size: 6px; }
  .game-symbols { gap: 7px; }.game-symbols > span { width: 56px; height: 66px; border-radius: 12px; font-size: 29px; }.symbols-cards > span { width: 53px; height: 75px; font-size: 19px; }
  .scratch-board { grid-template-columns: repeat(3, 56px); gap: 6px; }.scratch-board button { height: 66px; border-radius: 10px; font-size: 27px; }
  .game-result-pop { right: 8px; bottom: 8px; min-width: 80px; padding: 6px 8px; }.game-result-pop > strong { font-size: 15px; }.game-result-pop > span { font-size: 6px; }
  .prize-odds { gap: 5px; padding: 0 11px 11px; }.prize-odds > span { gap: 4px; padding: 6px; font-size: 6px; }.prize-odds > span strong { font-size: 7px; }
  .arcade-controls { grid-template-columns: 1fr; gap: 10px; padding: 12px; }.wager-heading label { font-size: 7px; }.wager-heading > span { font-size: 7px; }
  .arcade-play-button { min-height: 42px; font-size: 8px; }.arcade-play-hint { padding: 0 12px 12px; font-size: 8px; }
  .arcade-login-card { align-items: flex-start; flex-wrap: wrap; padding: 14px; }.arcade-login-card > div { min-width: calc(100% - 65px); }.arcade-login-card button { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .arcade-game-card,.game-card-icon,.arcade-play-button,.arcade-refresh { transition: none; }
  .arcade-wheel.is-spinning { animation-duration: 2s; }
  .game-screen.revealing .game-symbols > span { animation: none; }
}
</style>
