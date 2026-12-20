<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import {
  addStaffWallet,
  awardAdminPoints,
  approveAdminPaidPromotion,
  banAdminUser,
  deleteAdminPartnership,
  deleteLandingEvent,
  deleteStaffWallet,
  fetchAdminEvents,
  fetchAdminInviteLeaderboard,
  fetchAdminHolderRewardsConfig,
  fetchAdminHolderRewardClaims,
  fetchAdminPartnerships,
  fetchAdminPointAwards,
  fetchAdminPaidPromotions,
  fetchAdminStaff,
  fetchAdminUsers,
  fetchSiteTheme,
  fetchAdminRewards,
  createAdminRewardTask,
  updateAdminRewardTask,
  deleteAdminRewardTask,
  fetchAdminRewardSubmissions,
  decideAdminRewardSubmission,
  saveAdminEvent,
  saveAdminPartnership,
  saveAdminHolderRewardsConfig,
  updateAdminHolderRewardClaim,
  saveAdminSiteTheme,
  unbanAdminUser,
  uploadAdminContentImage,
  type AdminUser,
  type AdminPointAward,
  type AdminInviteLeader,
  type LandingEvent,
  type LandingPartnership,
  type SeasonalTheme,
  type CobraTask,
  type StaffWallet,
  type AdminPaidPromotion,
  type HolderRewardsConfig,
  type HolderRewardClaim,
} from '../lib/api'

const props = defineProps<{ token: string; role: 'owner' | 'staff' }>()
const emit = defineEmits<{
  'theme-updated': [theme: SeasonalTheme]
  'partnerships-updated': []
}>()
type AdminContentSection = 'events' | 'partnerships' | 'appearance' | 'staff' | 'invites' | 'users' | 'rewards' | 'promotions' | 'holder-rewards'

const events = ref<LandingEvent[]>([])
const partnerships = ref<LandingPartnership[]>([])
const staff = ref<StaffWallet[]>([])
const users = ref<AdminUser[]>([])
const paidPromotions = ref<AdminPaidPromotion[]>([])
const inviteLeaders = ref<AdminInviteLeader[]>([])
const activeSection = ref<AdminContentSection>('events')
const siteTheme = ref<SeasonalTheme>('new-year')
const themeDraft = ref<SeasonalTheme>('new-year')
const editingId = ref<string | null>(null)
const loading = ref(true)
const databaseReady = ref(false)
const saving = ref(false)
const themeSaving = ref(false)
const error = ref('')
const notice = ref('')
const themeError = ref('')
const themeNotice = ref('')
const staffWallet = ref('')
const imageInput = ref<HTMLInputElement | null>(null)
const imageUploading = ref(false)
const partnershipImageInput = ref<HTMLInputElement | null>(null)
const partnershipImageUploading = ref(false)
const partnershipsLoading = ref(false)
const partnershipsSaving = ref(false)
const partnershipsLoaded = ref(false)
const partnershipsError = ref('')
const partnershipsNotice = ref('')
const editingPartnershipId = ref<string | null>(null)
const partnershipForm = reactive({ name: '', logoUrl: '', displayOrder: 0, active: true })
const userSearch = ref('')
const userOffset = ref(0)
const userTotal = ref(0)
const usersLoading = ref(false)
const userError = ref('')
const userNotice = ref('')
const promotionReviewError = ref('')
const promotionReviewNotice = ref('')
const promotionsLoading = ref(false)
const approvingPromotionId = ref('')
const inviteSearch = ref('')
const inviteOffset = ref(0)
const inviteTotal = ref(0)
const invitesLoading = ref(false)
const inviteError = ref('')
let inviteLoadSequence = 0
let awardHistoryLoadSequence = 0
const banTarget = ref<AdminUser | null>(null)
const banReason = ref('')
const userSaving = ref(false)
let userLoadSequence = 0
let userRefreshTimer: number | undefined
let rewardRefreshInProgress = false
const eventForm = reactive({ badge: '', title: '', description: '', eventDate: '', cta: '', linkUrl: '', imageUrl: '' })
const rewardTasks = ref<CobraTask[]>([])
const rewardSupply = ref(17_000_000)
const rewardRemaining = ref(17_000_000)
const rewardPoolError = ref('')
const rewardTaskForm = reactive({
  title: '', description: '', points: 100, active: true, taskType: 'general' as 'general' | 'social',
  platform: '', actionUrl: '', verification: 'manual' as 'automatic' | 'manual', proofLabel: 'Proof link or username',
})
const adminPointAwards = ref<AdminPointAward[]>([])
const awardHistoryLoading = ref(false)
const awardHistoryError = ref('')
const pointAwardForm = reactive({ username: '', points: 300, note: '' })
const pointAwardSaving = ref(false)
const pointAwardError = ref('')
const pointAwardNotice = ref('')
const pendingPointAwardRequestId = ref('')
const holderRewardConfig = ref<HolderRewardsConfig>({
  enabled: false,
  chainId: 'solana',
  tokenAddress: '',
  fundingWalletAddress: '',
  minimumTokens: 3_000_000,
  maximumTokens: null,
  weeklyCreatorRewardsUsd: 100,
})
const holderRewardChains = ref<{ id: string; name: string }[]>([])
const holderRewardLoading = ref(false)
const holderRewardSaving = ref(false)
const holderRewardError = ref('')
const holderRewardNotice = ref('')
const holderRewardClaims = ref<HolderRewardClaim[]>([])
const holderRewardClaimsLoading = ref(false)
const holderRewardClaimUpdatingId = ref('')
const holderRewardClaimError = ref('')
const holderRewardClaimNotice = ref('')
const holderRewardClaimSignatures = reactive<Record<string, string>>({})
const rewardSubmissions = ref<any[]>([])
const editingRewardTaskId = ref<string | null>(null)
const themeOptions: { id: SeasonalTheme; label: string; description: string; icon: string }[] = [
  { id: 'none', label: 'Default', description: 'Keep the standard SHIBA RUG CHECKER background.', icon: '◐' },
  { id: 'christmas', label: 'Christmas · Santa Claus', description: 'A snowy Christmas village under the northern lights.', icon: '🎅' },
  { id: 'halloween', label: 'Halloween', description: 'A moonlit haunted-castle background with spooky accents.', icon: '🎃' },
  { id: 'new-year', label: 'New Year', description: 'Golden midnight fireworks and a celebratory skyline.', icon: '🎆' },
]
const previewEvents: LandingEvent[] = [
  { id: 'preview-launch-night', badge: 'LIVE EVENT', title: 'SHIBA RUG CHECKER Launch Night', description: 'Track the newest pairs, liquidity shifts, and risk signals before the next wave hits.', eventDate: 'Nov 14 · 6:30 PM', cta: 'Explore market pulse', linkUrl: '', imageUrl: '', displayOrder: 0 },
  { id: 'preview-alpha-brief', badge: 'COMMUNITY DROP', title: 'Solana alpha brief', description: 'Fresh token screening, holder risk snapshots, and launch desk intel for active communities.', eventDate: 'Nov 18 · 8:00 PM', cta: 'Join the briefing', linkUrl: '', imageUrl: '', displayOrder: 1 },
  { id: 'preview-contract-review', badge: 'RISK REPORT', title: 'Contract review masterclass', description: 'Learn how to read holder concentration, creator controls, and live liquidity risk at a glance.', eventDate: 'Nov 21 · 4:00 PM', cta: 'See the event', linkUrl: '', imageUrl: '', displayOrder: 2 },
]

function clearForm() {
  editingId.value = null
  Object.assign(eventForm, { badge: '', title: '', description: '', eventDate: '', cta: '', linkUrl: '', imageUrl: '' })
}

function editEvent(event: LandingEvent) {
  if (imageUploading.value) return
  editingId.value = event.id
  Object.assign(eventForm, event)
  error.value = ''
  notice.value = ''
  document.querySelector('.admin-event-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function uploadEventImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    error.value = 'Choose a JPEG, PNG, WebP, or GIF photo.'
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    error.value = 'Choose a photo smaller than 5 MB.'
    return
  }

  error.value = ''
  notice.value = ''
  imageUploading.value = true
  try {
    eventForm.imageUrl = await uploadAdminContentImage(props.token, file)
    notice.value = 'Photo uploaded. Publish the event to show it to visitors.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not upload the event photo.'
  } finally {
    imageUploading.value = false
  }
}

async function loadDashboard() {
  loading.value = true
  error.value = ''
  themeError.value = ''
  themeNotice.value = ''
  databaseReady.value = false
  try {
    const result = await fetchAdminEvents(props.token)
    events.value = result
    databaseReady.value = true
    if (props.role === 'owner') {
      try {
        siteTheme.value = await fetchSiteTheme()
        themeDraft.value = siteTheme.value
      } catch (cause) {
        themeError.value = cause instanceof Error ? cause.message : 'Could not load the site appearance.'
      }
    }
    if (props.role === 'owner') {
      try {
        staff.value = await fetchAdminStaff(props.token)
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : 'Could not load the staff list.'
      }
    }
    try {
      const rewards = await fetchAdminRewards(props.token)
      rewardTasks.value = rewards.tasks
      rewardSupply.value = rewards.totalSupply
      rewardRemaining.value = rewards.remainingSupply
      rewardPoolError.value = ''
      rewardSubmissions.value = await fetchAdminRewardSubmissions(props.token)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Could not load SHIBA RUG CHECKER rewards.'
    }
  } catch (cause) {
    events.value = previewEvents.map((event) => ({ ...event }))
    error.value = cause instanceof Error ? cause.message : 'Could not load the private editor.'
  } finally {
    loading.value = false
  }
}

async function createRewardTask() {
  if (saving.value || !rewardTaskForm.title.trim() || !rewardTaskForm.description.trim() || rewardTaskForm.points < 1) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const wasEditing = Boolean(editingRewardTaskId.value)
    const task = editingRewardTaskId.value
      ? await updateAdminRewardTask(props.token, editingRewardTaskId.value, { ...rewardTaskForm })
      : await createAdminRewardTask(props.token, { ...rewardTaskForm })
    rewardTasks.value = editingRewardTaskId.value
      ? rewardTasks.value.map((entry) => entry.id === task.id ? task : entry)
      : [task, ...rewardTasks.value]
    rewardTaskForm.title = ''
    rewardTaskForm.description = ''
    rewardTaskForm.points = 100
    rewardTaskForm.taskType = 'general'
    rewardTaskForm.platform = ''
    rewardTaskForm.actionUrl = ''
    rewardTaskForm.verification = 'manual'
    editingRewardTaskId.value = null
    notice.value = wasEditing ? 'SHIBA RUG CHECKER task updated.' : 'SHIBA RUG CHECKER task published.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not create the SHIBA RUG CHECKER task.'
  } finally {
    saving.value = false
  }
}

function editRewardTask(task: CobraTask) {
  editingRewardTaskId.value = task.id
  Object.assign(rewardTaskForm, {
    title: task.title,
    description: task.description,
    points: task.points,
    active: task.active !== false,
    taskType: task.taskType || 'general',
    platform: task.platform || '',
    actionUrl: task.actionUrl || '',
    verification: 'manual',
    proofLabel: task.proofLabel || 'Proof link or username',
  })
  document.querySelector('.admin-reward-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function cancelRewardTaskEdit() {
  editingRewardTaskId.value = null
  Object.assign(rewardTaskForm, {
    title: '', description: '', points: 100, active: true, taskType: 'general',
    platform: '', actionUrl: '', verification: 'manual', proofLabel: 'Proof link or username',
  })
}

async function removeRewardTask(task: CobraTask) {
  if (!window.confirm(`Delete the mission "${task.title}"?`)) return
  saving.value = true
  error.value = ''
  try {
    await deleteAdminRewardTask(props.token, task.id)
    rewardTasks.value = rewardTasks.value.filter((entry) => entry.id !== task.id)
    if (editingRewardTaskId.value === task.id) cancelRewardTaskEdit()
    notice.value = 'SHIBA RUG CHECKER task deleted.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not delete the SHIBA RUG CHECKER task.'
  } finally {
    saving.value = false
  }
}

async function reviewRewardSubmission(submissionId: string, decision: 'approve' | 'reject') {
  saving.value = true
  error.value = ''
  try {
    await decideAdminRewardSubmission(props.token, submissionId, decision)
    rewardSubmissions.value = await fetchAdminRewardSubmissions(props.token)
    notice.value = decision === 'approve' ? 'Submission approved and points awarded.' : 'Submission rejected.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not review the submission.'
  } finally {
    saving.value = false
  }
}

async function saveTheme() {
  if (props.role !== 'owner' || !databaseReady.value || themeSaving.value) return
  themeError.value = ''
  themeNotice.value = ''
  themeSaving.value = true
  try {
    siteTheme.value = await saveAdminSiteTheme(props.token, themeDraft.value)
    themeDraft.value = siteTheme.value
    emit('theme-updated', siteTheme.value)
    themeNotice.value = 'Site appearance updated for all visitors.'
  } catch (cause) {
    themeError.value = cause instanceof Error ? cause.message : 'Could not save the site appearance.'
  } finally {
    themeSaving.value = false
  }
}

async function saveEvent() {
  if (!databaseReady.value) return
  error.value = ''
  notice.value = ''
  if (!eventForm.badge.trim() || !eventForm.title.trim() || !eventForm.description.trim() || !eventForm.cta.trim()) {
    error.value = 'Badge, title, description, and button text are required.'
    return
  }
  saving.value = true
  try {
    const saved = await saveAdminEvent(props.token, { ...eventForm }, editingId.value)
    const index = events.value.findIndex((event) => event.id === saved.id)
    if (index < 0) events.value.push(saved)
    else events.value[index] = saved
    events.value.sort((left, right) => left.displayOrder - right.displayOrder || left.id.localeCompare(right.id))
    clearForm()
    notice.value = 'Event saved. The public landing page now uses this content.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not save the event.'
  } finally {
    saving.value = false
  }
}

async function removeEvent(event: LandingEvent) {
  if (!databaseReady.value) return
  if (!window.confirm(`Delete “${event.title}”? This removes it from the landing page.`)) return
  error.value = ''
  notice.value = ''
  try {
    await deleteLandingEvent(props.token, event.id)
    events.value = events.value.filter((item) => item.id !== event.id)
    if (editingId.value === event.id) clearForm()
    notice.value = 'Event deleted.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not delete the event.'
  }
}

async function loadPartnerships() {
  if (partnershipsLoading.value) return
  if (!databaseReady.value) {
    partnershipsError.value = 'The database is required to manage homepage partnerships.'
    return
  }
  partnershipsLoading.value = true
  partnershipsError.value = ''
  try {
    partnerships.value = await fetchAdminPartnerships(props.token)
    partnershipsLoaded.value = true
  } catch (cause) {
    partnershipsError.value = cause instanceof Error ? cause.message : 'Could not load partnerships.'
  } finally {
    partnershipsLoading.value = false
  }
}

function openPartnershipsSection() {
  activeSection.value = 'partnerships'
  partnershipsNotice.value = ''
  if (!partnershipsLoaded.value) void loadPartnerships()
}

function clearPartnershipForm() {
  editingPartnershipId.value = null
  Object.assign(partnershipForm, {
    name: '',
    logoUrl: '',
    displayOrder: partnerships.value.reduce((maximum, partnership) => Math.max(maximum, partnership.displayOrder), -1) + 1,
    active: true,
  })
}

function editPartnership(partnership: LandingPartnership) {
  if (partnershipImageUploading.value || partnershipsSaving.value) return
  editingPartnershipId.value = partnership.id
  Object.assign(partnershipForm, partnership)
  partnershipsError.value = ''
  partnershipsNotice.value = ''
  document.querySelector('.admin-partnership-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function uploadPartnershipLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    partnershipsError.value = 'Choose a JPEG, PNG, WebP, or GIF logo.'
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    partnershipsError.value = 'Choose a logo smaller than 5 MB.'
    return
  }

  partnershipsError.value = ''
  partnershipsNotice.value = ''
  partnershipImageUploading.value = true
  try {
    partnershipForm.logoUrl = await uploadAdminContentImage(props.token, file)
    partnershipsNotice.value = 'Logo uploaded. Save the partnership to publish it.'
  } catch (cause) {
    partnershipsError.value = cause instanceof Error ? cause.message : 'Could not upload the partner logo.'
  } finally {
    partnershipImageUploading.value = false
  }
}

async function savePartnership() {
  if (!databaseReady.value || partnershipImageUploading.value || partnershipsSaving.value) return
  if (!partnershipForm.name.trim() || !partnershipForm.logoUrl.trim()) {
    partnershipsError.value = 'Enter a partner name and upload a logo.'
    return
  }
  partnershipsError.value = ''
  partnershipsNotice.value = ''
  partnershipsSaving.value = true
  try {
    const saved = await saveAdminPartnership(props.token, {
      ...partnershipForm,
      name: partnershipForm.name.trim(),
      logoUrl: partnershipForm.logoUrl.trim(),
      displayOrder: Number(partnershipForm.displayOrder),
    }, editingPartnershipId.value)
    const index = partnerships.value.findIndex((partnership) => partnership.id === saved.id)
    if (index < 0) partnerships.value.push(saved)
    else partnerships.value[index] = saved
    partnerships.value.sort((left, right) => left.displayOrder - right.displayOrder || left.id.localeCompare(right.id))
    partnershipsLoaded.value = true
    clearPartnershipForm()
    partnershipsNotice.value = 'Partnership saved and the homepage carousel updated.'
    emit('partnerships-updated')
  } catch (cause) {
    partnershipsError.value = cause instanceof Error ? cause.message : 'Could not save the partnership.'
  } finally {
    partnershipsSaving.value = false
  }
}

async function removePartnership(partnership: LandingPartnership) {
  if (!databaseReady.value || partnershipsSaving.value) return
  if (!window.confirm(`Remove ${partnership.name} from the homepage partnership carousel?`)) return
  partnershipsError.value = ''
  partnershipsNotice.value = ''
  partnershipsSaving.value = true
  try {
    await deleteAdminPartnership(props.token, partnership.id)
    partnerships.value = partnerships.value.filter((item) => item.id !== partnership.id)
    if (editingPartnershipId.value === partnership.id) clearPartnershipForm()
    partnershipsNotice.value = 'Partnership removed from the homepage.'
    emit('partnerships-updated')
  } catch (cause) {
    partnershipsError.value = cause instanceof Error ? cause.message : 'Could not remove the partnership.'
  } finally {
    partnershipsSaving.value = false
  }
}

async function grantStaffAccess() {
  if (!databaseReady.value) return
  error.value = ''
  notice.value = ''
  try {
    const added = await addStaffWallet(props.token, staffWallet.value.trim())
    staff.value.push(added)
    staffWallet.value = ''
    notice.value = 'Staff wallet added. It can sign in with that Solana wallet to edit events.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not add the staff wallet.'
  }
}

async function revokeStaffAccess(member: StaffWallet) {
  if (!databaseReady.value) return
  if (!window.confirm(`Remove staff access for ${member.walletAddress}?`)) return
  error.value = ''
  try {
    await deleteStaffWallet(props.token, member.walletAddress)
    staff.value = staff.value.filter((item) => item.walletAddress !== member.walletAddress)
    notice.value = 'Staff access removed.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not remove staff access.'
  }
}

async function loadUsers(offset = 0, quiet = false) {
  const sequence = ++userLoadSequence
  usersLoading.value = true
  if (!quiet) {
    userError.value = ''
    userNotice.value = ''
  }
  try {
    const result = await fetchAdminUsers(props.token, userSearch.value.trim(), 'all', offset)
    if (sequence !== userLoadSequence) return
    users.value = result.users
    userTotal.value = result.total
    userOffset.value = result.offset
  } catch (cause) {
    if (sequence !== userLoadSequence) return
    userError.value = cause instanceof Error ? cause.message : 'Could not load user accounts.'
  } finally {
    if (sequence === userLoadSequence) usersLoading.value = false
  }
}

async function loadInviteLeaderboard(offset = 0) {
  const sequence = ++inviteLoadSequence
  invitesLoading.value = true
  inviteError.value = ''
  try {
    const result = await fetchAdminInviteLeaderboard(props.token, inviteSearch.value.trim(), offset)
    if (sequence !== inviteLoadSequence) return
    inviteLeaders.value = result.leaders
    inviteTotal.value = result.total
    inviteOffset.value = result.offset
  } catch (cause) {
    if (sequence !== inviteLoadSequence) return
    inviteError.value = cause instanceof Error ? cause.message : 'Could not load the invite leaderboard.'
  } finally {
    if (sequence === inviteLoadSequence) invitesLoading.value = false
  }
}

async function loadPaidPromotions() {
  promotionsLoading.value = true
  promotionReviewError.value = ''
  promotionReviewNotice.value = ''
  try {
    paidPromotions.value = await fetchAdminPaidPromotions(props.token)
  } catch (cause) {
    promotionReviewError.value = cause instanceof Error ? cause.message : 'Could not load paid promotion submissions.'
  } finally {
    promotionsLoading.value = false
  }
}

function openPromotionSection() {
  activeSection.value = 'promotions'
  void loadPaidPromotions()
}

async function approvePromotion(promotion: AdminPaidPromotion) {
  if (approvingPromotionId.value || !window.confirm(`Approve ${promotion.name} (${promotion.symbol}) for its paid ${promotion.days}-day Market Tape placement?`)) return
  approvingPromotionId.value = promotion.id
  promotionReviewError.value = ''
  promotionReviewNotice.value = ''
  try {
    await approveAdminPaidPromotion(props.token, promotion.id)
    paidPromotions.value = paidPromotions.value.filter((entry) => entry.id !== promotion.id)
    promotionReviewNotice.value = `${promotion.name} was approved and pinned to the top of the Market Tape.`
  } catch (cause) {
    promotionReviewError.value = cause instanceof Error ? cause.message : 'Could not approve this paid promotion.'
  } finally {
    approvingPromotionId.value = ''
  }
}

async function refreshRewardPanel() {
  if (rewardRefreshInProgress || pointAwardSaving.value) return
  rewardRefreshInProgress = true
  try {
    const rewards = await fetchAdminRewards(props.token)
    rewardSupply.value = rewards.totalSupply
    rewardRemaining.value = rewards.remainingSupply
    rewardPoolError.value = ''
  } catch (cause) {
    rewardPoolError.value = cause instanceof Error ? cause.message : 'Could not refresh the points pool.'
  } finally {
    rewardRefreshInProgress = false
  }
}

async function loadAdminPointAwards() {
  if (props.role !== 'owner') return
  const sequence = ++awardHistoryLoadSequence
  awardHistoryLoading.value = true
  awardHistoryError.value = ''
  try {
    const awards = await fetchAdminPointAwards(props.token)
    if (sequence === awardHistoryLoadSequence) adminPointAwards.value = awards
  } catch (cause) {
    if (sequence === awardHistoryLoadSequence) {
      awardHistoryError.value = cause instanceof Error ? cause.message : 'Could not load the points award history.'
    }
  } finally {
    if (sequence === awardHistoryLoadSequence) awardHistoryLoading.value = false
  }
}

async function loadHolderRewardConfig() {
  if (props.role !== 'owner' || holderRewardLoading.value) return
  holderRewardLoading.value = true
  holderRewardError.value = ''
  try {
    const result = await fetchAdminHolderRewardsConfig(props.token)
    holderRewardConfig.value = result.config
    holderRewardChains.value = result.chains
  } catch (cause) {
    holderRewardError.value = cause instanceof Error ? cause.message : 'Could not load holder reward settings.'
  } finally {
    holderRewardLoading.value = false
  }
}

function openHolderRewardsSection() {
  activeSection.value = 'holder-rewards'
  void loadHolderRewardConfig()
  void loadHolderRewardClaims()
}

async function loadHolderRewardClaims() {
  if (props.role !== 'owner' || holderRewardClaimsLoading.value) return
  holderRewardClaimsLoading.value = true
  holderRewardClaimError.value = ''
  try {
    holderRewardClaims.value = await fetchAdminHolderRewardClaims(props.token)
  } catch (cause) {
    holderRewardClaimError.value = cause instanceof Error ? cause.message : 'Could not load holder reward claims.'
  } finally {
    holderRewardClaimsLoading.value = false
  }
}

async function updateHolderClaimStatus(claim: HolderRewardClaim, status: 'processing' | 'successful' | 'rejected') {
  if (holderRewardClaimUpdatingId.value) return
  if (status === 'successful' && !window.confirm('Confirm that you have manually sent this reward to the holder wallet?')) return
  holderRewardClaimUpdatingId.value = claim.id
  holderRewardClaimError.value = ''
  holderRewardClaimNotice.value = ''
  try {
    const updated = await updateAdminHolderRewardClaim(
      props.token,
      claim.id,
      status,
      holderRewardClaimSignatures[claim.id] || '',
    )
    holderRewardClaims.value = holderRewardClaims.value.map((entry) => entry.id === updated.id ? updated : entry)
    holderRewardClaimSignatures[claim.id] = ''
    holderRewardClaimNotice.value = `Claim for ${claim.walletAddress} marked ${status}.`
  } catch (cause) {
    holderRewardClaimError.value = cause instanceof Error ? cause.message : 'Could not update the holder claim.'
  } finally {
    holderRewardClaimUpdatingId.value = ''
  }
}

async function saveHolderRewardConfig() {
  if (props.role !== 'owner' || holderRewardSaving.value || holderRewardLoading.value) return
  holderRewardSaving.value = true
  holderRewardError.value = ''
  holderRewardNotice.value = ''
  try {
    holderRewardConfig.value = await saveAdminHolderRewardsConfig(props.token, holderRewardConfig.value)
    holderRewardNotice.value = 'Holder reward settings saved.'
  } catch (cause) {
    holderRewardError.value = cause instanceof Error ? cause.message : 'Could not save holder reward settings.'
  } finally {
    holderRewardSaving.value = false
  }
}

function openRewardsSection() {
  activeSection.value = 'rewards'
  if (props.role === 'owner') {
    void loadAdminPointAwards()
  }
}

function resetPointAwardRequest() {
  pendingPointAwardRequestId.value = ''
  pointAwardError.value = ''
  pointAwardNotice.value = ''
}

async function awardPointsToUser() {
  const username = pointAwardForm.username.trim()
  const points = Number(pointAwardForm.points)
  const note = pointAwardForm.note.trim()
  if (props.role !== 'owner' || pointAwardSaving.value) return
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    pointAwardError.value = 'Enter the user’s exact username (3–24 letters, numbers, or underscores).'
    return
  }
  if (!Number.isSafeInteger(points) || points < 1 || points > 100000) {
    pointAwardError.value = 'Enter a whole-number award from 1 to 100,000 points.'
    return
  }
  if (!note || note.length > 300) {
    pointAwardError.value = 'Enter an award reason of up to 300 characters.'
    return
  }
  if (!window.confirm(`Award ${points.toLocaleString()} points to @${username}?\n\nReason: ${note}\n\nThis grant will be recorded in the admin audit history.`)) return

  pointAwardSaving.value = true
  pointAwardError.value = ''
  pointAwardNotice.value = ''
  try {
    if (!pendingPointAwardRequestId.value) pendingPointAwardRequestId.value = crypto.randomUUID()
    const result = await awardAdminPoints(props.token, {
      username,
      points,
      note,
      requestId: pendingPointAwardRequestId.value,
    })
    rewardRemaining.value = result.remainingSupply
    pointAwardNotice.value = result.alreadyProcessed
      ? `This grant was already recorded for @${result.award.username}. Their current total is ${result.totalPoints.toLocaleString()} points.`
      : `Recorded ${result.award.points.toLocaleString()} points for @${result.award.username}. Their new total is ${result.totalPoints.toLocaleString()} points.`
    pointAwardForm.username = ''
    pointAwardForm.points = 300
    pointAwardForm.note = ''
    pendingPointAwardRequestId.value = ''
    await loadAdminPointAwards()
  } catch (cause) {
    pointAwardError.value = cause instanceof Error ? cause.message : 'Could not record this points award.'
  } finally {
    pointAwardSaving.value = false
  }
}

function openUserSection(section: 'users') {
  activeSection.value = section
  void loadUsers()
}

function openInviteSection() {
  activeSection.value = 'invites'
  void loadInviteLeaderboard()
}

function searchUsers() {
  void loadUsers()
}

function searchInviteLeaders() {
  void loadInviteLeaderboard()
}

function beginBan(user: AdminUser) {
  banTarget.value = user
  banReason.value = ''
  userError.value = ''
  userNotice.value = ''
}

async function banUser() {
  const target = banTarget.value
  const reason = banReason.value.trim()
  if (!target || !reason || userSaving.value) return
  userSaving.value = true
  userError.value = ''
  userNotice.value = ''
  try {
    const result = await banAdminUser(props.token, target.identityKey, reason)
    const user = users.value.find((item) => item.identityKey === target.identityKey)
    if (user) {
      user.bannedAt = result.bannedAt
      user.banReason = result.banReason
    }
    banTarget.value = null
    banReason.value = ''
    userNotice.value = `${target.username || target.email || 'User'} was banned.`
  } catch (cause) {
    userError.value = cause instanceof Error ? cause.message : 'Could not ban this user.'
  } finally {
    userSaving.value = false
  }
}

async function unbanUser(user: AdminUser) {
  if (userSaving.value || !window.confirm(`Unban ${user.username || user.email || user.identityKey}?`)) return
  userSaving.value = true
  userError.value = ''
  userNotice.value = ''
  try {
    await unbanAdminUser(props.token, user.identityKey)
    const currentUser = users.value.find((item) => item.identityKey === user.identityKey)
    if (currentUser) {
      currentUser.bannedAt = null
      currentUser.banReason = null
    }
    userNotice.value = `${user.username || user.email || 'User'} was unbanned.`
  } catch (cause) {
    userError.value = cause instanceof Error ? cause.message : 'Could not unban this user.'
  } finally {
    userSaving.value = false
  }
}

function formatCreatedAt(date: string) {
  return new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function shortAddress(address: string) {
  return `${address.slice(0, 7)}…${address.slice(-6)}`
}

onMounted(() => {
  void loadDashboard()
  userRefreshTimer = window.setInterval(() => {
    if (activeSection.value === 'users' && !usersLoading.value) {
      void loadUsers(userOffset.value, true)
    } else if (activeSection.value === 'rewards') {
      void refreshRewardPanel()
    } else if (activeSection.value === 'promotions' && !promotionsLoading.value && !approvingPromotionId.value) {
      void loadPaidPromotions()
    }
  }, 30_000)
})

onUnmounted(() => {
  if (userRefreshTimer !== undefined) window.clearInterval(userRefreshTimer)
})
</script>

<template>
  <section class="admin-content-page" aria-labelledby="content-admin-title">
    <header class="admin-content-head">
      <div>
        <div class="admin-content-eyebrow"><span></span> PRIVATE CONSOLE <b>/</b> {{ role === 'owner' ? 'OWNER' : 'STAFF' }}</div>
        <h1 id="content-admin-title">Admin workspace<em>.</em></h1>
        <p>Manage public content, paid token promotion reviews, site appearance, and editor access.</p>
      </div>
      <button type="button" class="admin-refresh" :disabled="loading" aria-label="Refresh dashboard data" @click="loadDashboard">↻</button>
    </header>

    <div v-if="error" class="admin-message admin-error" role="alert"><strong>{{ databaseReady ? 'Could not complete that action' : 'Showing preview: database unavailable' }}</strong><span>{{ error }}</span></div>
    <div v-if="notice" class="admin-message admin-notice" role="status">{{ notice }}</div>
    <div v-if="loading" class="admin-loading" role="status"><span class="scan-spinner"></span>Loading saved events…</div>
    <template v-else>
      <nav class="admin-content-nav" aria-label="Admin workspace sections">
        <button type="button" :class="{ active: activeSection === 'events' }" :aria-current="activeSection === 'events' ? 'page' : undefined" @click="activeSection = 'events'"><span>01</span> Events & content</button>
        <button v-if="role === 'owner'" type="button" :class="{ active: activeSection === 'appearance' }" :aria-current="activeSection === 'appearance' ? 'page' : undefined" @click="activeSection = 'appearance'"><span>02</span> Site appearance</button>
        <button v-if="role === 'owner'" type="button" :class="{ active: activeSection === 'staff' }" :aria-current="activeSection === 'staff' ? 'page' : undefined" @click="activeSection = 'staff'"><span>03</span> Staff access</button>
        <button v-if="role === 'owner'" type="button" :class="{ active: activeSection === 'invites' }" :aria-current="activeSection === 'invites' ? 'page' : undefined" @click="openInviteSection"><span>04</span> Invite leaderboard</button>
        <button v-if="role === 'owner'" type="button" :class="{ active: activeSection === 'users' }" :aria-current="activeSection === 'users' ? 'page' : undefined" @click="openUserSection('users')"><span>05</span> User directory</button>
        <button v-if="role === 'owner'" type="button" :class="{ active: activeSection === 'holder-rewards' }" :aria-current="activeSection === 'holder-rewards' ? 'page' : undefined" @click="openHolderRewardsSection"><span>06</span> Holder rewards</button>
        <button type="button" :class="{ active: activeSection === 'rewards' }" :aria-current="activeSection === 'rewards' ? 'page' : undefined" @click="openRewardsSection"><span>07</span> SHIBA RUG CHECKER points</button>
        <button type="button" :class="{ active: activeSection === 'promotions' }" :aria-current="activeSection === 'promotions' ? 'page' : undefined" @click="openPromotionSection"><span>08</span> Paid token promotions</button>
        <button type="button" :class="{ active: activeSection === 'partnerships' }" :aria-current="activeSection === 'partnerships' ? 'page' : undefined" @click="openPartnershipsSection"><span>09</span> Partnership carousel</button>
      </nav>

      <section v-if="activeSection === 'holder-rewards' && role === 'owner'" class="admin-theme-panel" aria-labelledby="admin-holder-rewards-title">
        <div class="admin-section-head">
          <div><span>ON-CHAIN BALANCE CHECK · OWNER CONFIGURATION</span><h2 id="admin-holder-rewards-title">Holder reward eligibility</h2></div>
          <button type="button" class="admin-primary" :disabled="holderRewardLoading || holderRewardSaving" @click="loadHolderRewardConfig">{{ holderRewardLoading ? 'LOADING…' : 'REFRESH SETTINGS' }}</button>
        </div>
        <p class="admin-staff-note">The estimated rewards pool is 500,000 $SRC at a $10,000 market cap and scales with live market cap. 15% is allocated to eligible holders using their verified balance weights (1.00× standard, 1.10× at 5M+ $SRC). Estimates are not proof of funding; configure the public funding wallet to verify funded and claimable balances.</p>
        <p v-if="holderRewardError" class="admin-message admin-error" role="alert">{{ holderRewardError }}</p>
        <p v-else-if="holderRewardNotice" class="admin-message admin-notice" role="status">{{ holderRewardNotice }}</p>
        <form class="admin-event-form admin-holder-reward-form" @submit.prevent="saveHolderRewardConfig">
          <label for="holder-reward-chain">Token network
            <select id="holder-reward-chain" v-model="holderRewardConfig.chainId" :disabled="holderRewardLoading || holderRewardSaving" required>
              <option v-for="chain in holderRewardChains" :key="chain.id" :value="chain.id">{{ chain.name }}</option>
            </select>
          </label>
          <label for="holder-reward-token-address">Token mint / contract address
            <input id="holder-reward-token-address" v-model.trim="holderRewardConfig.tokenAddress" maxlength="128" autocomplete="off" placeholder="Set the live token mint address" :disabled="holderRewardLoading || holderRewardSaving" />
          </label>
          <label for="holder-reward-funding-wallet">SRC funding wallet (public address only)
            <input id="holder-reward-funding-wallet" v-model.trim="holderRewardConfig.fundingWalletAddress" maxlength="128" autocomplete="off" placeholder="Optional Solana wallet holding funded SRC" :disabled="holderRewardLoading || holderRewardSaving" />
          </label>
          <label class="admin-holder-reward-toggle"><input v-model="holderRewardConfig.enabled" type="checkbox" :disabled="holderRewardLoading || holderRewardSaving || !holderRewardConfig.tokenAddress" /> Enable holder checks</label>
          <button type="submit" class="admin-primary admin-save" :disabled="holderRewardLoading || holderRewardSaving">{{ holderRewardSaving ? 'SAVING…' : 'SAVE HOLDER REWARD SETTINGS' }}</button>
        </form>

        <section class="admin-holder-claims" aria-labelledby="admin-holder-claims-title">
          <div class="admin-section-head">
            <div><span>MANUAL PAYOUT REVIEW</span><h2 id="admin-holder-claims-title">Weekly claim queue <small>{{ holderRewardClaims.length }}</small></h2></div>
            <button type="button" class="admin-primary" :disabled="holderRewardClaimsLoading" @click="loadHolderRewardClaims">{{ holderRewardClaimsLoading ? 'LOADING…' : 'REFRESH QUEUE' }}</button>
          </div>
          <p class="admin-staff-note">Process the request, manually send the reward to the holder, then mark it successful and enter the transfer transaction signature. This dashboard does not send tokens.</p>
          <p v-if="holderRewardClaimError" class="admin-message admin-error" role="alert">{{ holderRewardClaimError }}</p>
          <p v-else-if="holderRewardClaimNotice" class="admin-message admin-notice" role="status">{{ holderRewardClaimNotice }}</p>
          <p v-if="holderRewardClaimsLoading && !holderRewardClaims.length" class="admin-empty">Loading holder claims…</p>
          <p v-else-if="!holderRewardClaims.length" class="admin-empty">No holder claims have been submitted yet.</p>
          <article v-for="claim in holderRewardClaims" :key="claim.id" class="admin-holder-claim">
            <div class="admin-holder-claim-top">
              <div><code>{{ claim.walletAddress }}</code><small>{{ claim.chainId }} · week of {{ new Date(`${claim.periodStart}T00:00:00Z`).toLocaleDateString() }}</small></div>
              <span class="admin-holder-claim-status" :class="claim.status">{{ claim.status }}</span>
            </div>
            <div class="admin-holder-claim-reward">
              <strong>{{ new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(Number(claim.estimatedRewardTokens)) }} $SRC</strong>
              <span>≈ {{ new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(claim.estimatedRewardUsd) }}</span>
              <small>Balance at request: {{ new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(Number(claim.tokenBalance)) }} tokens</small>
            </div>
            <a v-if="claim.transactionSignature && claim.chainId === 'solana'" class="admin-holder-claim-signature" :href="`https://explorer.solana.com/tx/${claim.transactionSignature}`" target="_blank" rel="noopener noreferrer">View transaction</a>
            <div v-if="claim.status === 'pending' || claim.status === 'processing'" class="admin-holder-claim-actions">
              <button v-if="claim.status === 'pending'" type="button" class="admin-user-action" :disabled="Boolean(holderRewardClaimUpdatingId)" @click="updateHolderClaimStatus(claim, 'processing')">
                {{ holderRewardClaimUpdatingId === claim.id ? 'UPDATING…' : 'MARK PROCESSING' }}
              </button>
              <template v-if="claim.status === 'processing'">
                <input
                  v-model.trim="holderRewardClaimSignatures[claim.id]"
                  type="text"
                  maxlength="128"
                  autocomplete="off"
                  :aria-label="`Transfer transaction signature for claim ${claim.id}`"
                  placeholder="Transfer transaction signature (required)"
                  :disabled="Boolean(holderRewardClaimUpdatingId)"
                />
                <button type="button" class="admin-user-action admin-holder-claim-success" :disabled="Boolean(holderRewardClaimUpdatingId) || !holderRewardClaimSignatures[claim.id]" @click="updateHolderClaimStatus(claim, 'successful')">
                  {{ holderRewardClaimUpdatingId === claim.id ? 'UPDATING…' : 'MARK SUCCESSFUL' }}
                </button>
              </template>
              <button type="button" class="admin-user-action admin-holder-claim-reject" :disabled="Boolean(holderRewardClaimUpdatingId)" @click="updateHolderClaimStatus(claim, 'rejected')">
                {{ holderRewardClaimUpdatingId === claim.id ? 'UPDATING…' : 'REJECT CLAIM' }}
              </button>
            </div>
          </article>
        </section>
      </section>

      <section v-if="activeSection === 'promotions'" class="admin-users-section" aria-labelledby="admin-promotions-title">
        <div class="admin-section-head">
          <div><span>PAYMENT VERIFIED · ADMIN REVIEW REQUIRED</span><h2 id="admin-promotions-title">Paid token promotions <small>{{ paidPromotions.length }}</small></h2></div>
          <button type="button" class="admin-primary" :disabled="promotionsLoading || Boolean(approvingPromotionId)" @click="loadPaidPromotions">{{ promotionsLoading ? 'LOADING…' : 'REFRESH QUEUE' }}</button>
        </div>
        <p class="admin-staff-note">Only promotions with verified payment appear here. Approval starts the purchased listing period and pins the token to the top of the Market Tape. Promotion is not a safety endorsement.</p>
        <p v-if="promotionReviewError" class="admin-message admin-error" role="alert">{{ promotionReviewError }}</p>
        <p v-else-if="promotionReviewNotice" class="admin-message admin-notice" role="status">{{ promotionReviewNotice }}</p>
        <div v-if="promotionsLoading && paidPromotions.length === 0" class="admin-empty">Loading paid submissions…</div>
        <article v-for="promotion in paidPromotions" :key="promotion.id" class="admin-event-row admin-paid-promotion">
          <img v-if="promotion.image" :src="promotion.image" :alt="`${promotion.name} token logo`" />
          <div v-else class="admin-event-placeholder">{{ promotion.symbol.slice(0, 2) }}</div>
          <div class="admin-event-copy">
            <span>{{ promotion.days }} DAYS · {{ promotion.price_amount }} {{ promotion.currency }} · PAID</span>
            <strong>{{ promotion.name }} ({{ promotion.symbol }})</strong>
            <small>{{ promotion.description }} · Mint {{ shortAddress(promotion.address) }} · Payment {{ shortAddress(promotion.payment_signature) }}</small>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="admin-primary" :disabled="Boolean(approvingPromotionId)" @click="approvePromotion(promotion)">{{ approvingPromotionId === promotion.id ? 'APPROVING…' : 'APPROVE & LIST' }}</button>
          </div>
        </article>
        <p v-if="!promotionsLoading && paidPromotions.length === 0" class="admin-empty">No verified paid promotions are waiting for approval.</p>
      </section>

      <section v-if="activeSection === 'rewards'" class="admin-theme-panel" aria-labelledby="admin-rewards-title">
        <div class="admin-section-head">
          <div><span>17M POINTS ECOSYSTEM</span><h2 id="admin-rewards-title">SHIBA RUG CHECKER rewards tasks</h2></div>
        </div>
        <div class="admin-reward-supply">
          <div><span>TOTAL SUPPLY</span><strong>{{ rewardSupply.toLocaleString() }}</strong></div>
          <div><span>AVAILABLE TO AWARD</span><strong>{{ rewardRemaining.toLocaleString() }}</strong></div>
          <div><span>POINTS DISTRIBUTED</span><strong>{{ (rewardSupply - rewardRemaining).toLocaleString() }}</strong></div>
        </div>
        <p v-if="rewardPoolError" class="admin-message admin-error admin-pool-error" role="alert">{{ rewardPoolError }}</p>
        <section v-if="role === 'owner'" class="admin-point-award" aria-labelledby="admin-point-award-title">
          <div class="admin-section-head"><div><span>OWNER ONLY · ACCOUNT CREDIT</span><h2 id="admin-point-award-title">Grant points to a user</h2></div></div>
          <p class="admin-staff-note">Enter the user’s exact username. Each grant is deducted from the available supply and permanently recorded with your admin account and reason.</p>
          <form class="admin-event-form admin-point-award-form" @submit.prevent="awardPointsToUser">
            <label for="point-award-username">Username<input id="point-award-username" v-model="pointAwardForm.username" maxlength="24" minlength="3" pattern="[A-Za-z0-9_]{3,24}" autocomplete="off" required placeholder="Exact username, without @" @input="resetPointAwardRequest" /></label>
            <label for="point-award-points">Points to grant<input id="point-award-points" v-model.number="pointAwardForm.points" type="number" min="1" max="100000" step="1" required @input="resetPointAwardRequest" /></label>
            <label for="point-award-reason">Reason for this grant<textarea id="point-award-reason" v-model="pointAwardForm.note" maxlength="300" rows="3" required placeholder="For example: Community event winner" @input="resetPointAwardRequest" /></label>
            <p v-if="pointAwardError" class="admin-message admin-error" role="alert">{{ pointAwardError }}</p>
            <p v-else-if="pointAwardNotice" class="admin-message admin-notice" role="status">{{ pointAwardNotice }}</p>
            <button type="submit" class="admin-primary admin-save" :disabled="pointAwardSaving || !databaseReady">{{ pointAwardSaving ? 'RECORDING AWARD…' : 'AWARD POINTS' }}</button>
          </form>
        </section>
        <section v-if="role === 'owner'" class="admin-point-history" aria-labelledby="admin-point-history-title">
          <div class="admin-section-head">
            <div><span>IMMUTABLE ADMIN AUDIT TRAIL</span><h2 id="admin-point-history-title">Recent manual awards</h2></div>
            <button type="button" class="admin-primary" :disabled="awardHistoryLoading" @click="loadAdminPointAwards">{{ awardHistoryLoading ? 'LOADING…' : 'REFRESH HISTORY' }}</button>
          </div>
          <p v-if="awardHistoryError" class="admin-message admin-error" role="alert">{{ awardHistoryError }}</p>
          <div class="admin-user-table-wrap">
            <table class="admin-user-table admin-point-history-table">
              <thead><tr><th>User</th><th>Points</th><th>Reason</th><th>Admin</th><th>Recorded</th></tr></thead>
              <tbody>
                <tr v-for="award in adminPointAwards" :key="award.id">
                  <td><strong>@{{ award.username }}</strong><small>{{ award.identityKey }}</small></td>
                  <td><strong>+{{ award.points.toLocaleString() }}</strong></td>
                  <td>{{ award.note }}</td>
                  <td><small>{{ award.adminIdentityKey }}</small></td>
                  <td>{{ new Date(award.createdAt).toLocaleString() }}</td>
                </tr>
                <tr v-if="!awardHistoryLoading && adminPointAwards.length === 0"><td colspan="5" class="admin-empty">No manual points awards have been recorded.</td></tr>
                <tr v-if="awardHistoryLoading && adminPointAwards.length === 0"><td colspan="5" class="admin-empty">Loading award history…</td></tr>
              </tbody>
            </table>
          </div>
        </section>
        <form class="admin-event-form admin-reward-form" @submit.prevent="createRewardTask">
          <div class="admin-section-head"><div><span>{{ editingRewardTaskId ? 'UPDATE MISSION' : 'CREATE MISSION' }}</span><h2>{{ editingRewardTaskId ? 'Edit task' : 'New task' }}</h2></div><button v-if="editingRewardTaskId" type="button" class="admin-cancel" @click="cancelRewardTaskEdit">CANCEL</button></div>
          <label>Task title<input v-model="rewardTaskForm.title" maxlength="120" required placeholder="Follow SHIBA RUG CHECKER" /></label>
          <label>Description<textarea v-model="rewardTaskForm.description" maxlength="500" rows="4" required placeholder="Explain what users need to do" /></label>
          <label>Points reward<input v-model.number="rewardTaskForm.points" type="number" min="1" max="100000" required /></label>
          <label>Task type<select v-model="rewardTaskForm.taskType"><option value="general">General task</option><option value="social">Social media task</option></select></label>
          <template v-if="rewardTaskForm.taskType === 'social'">
            <label>Social platform<select v-model="rewardTaskForm.platform"><option value="">Select platform</option><option>X / Twitter</option><option>Discord</option><option>Telegram</option><option>TikTok</option><option>YouTube</option><option>Instagram</option></select></label>
            <label>Action link<input v-model="rewardTaskForm.actionUrl" type="url" maxlength="500" placeholder="https://x.com/cobramemescope" /></label>
            <label>Verification<select v-model="rewardTaskForm.verification" disabled><option value="manual">Admin proof review required</option></select></label>
            <label>Proof label<input v-model="rewardTaskForm.proofLabel" maxlength="80" placeholder="Proof link or username" /></label>
          </template>
          <button type="submit" class="admin-primary admin-save" :disabled="saving || !databaseReady">{{ saving ? 'SAVING…' : editingRewardTaskId ? 'SAVE CHANGES' : 'PUBLISH TASK' }}</button>
        </form>
        <div class="admin-reward-submissions">
          <div class="admin-section-head"><div><span>VERIFICATION QUEUE</span><h2>Pending social proofs</h2></div></div>
          <article v-for="submission in rewardSubmissions" :key="submission.id" class="admin-reward-submission">
            <div><strong>{{ submission.taskTitle }}</strong><small>{{ submission.identityKey }}</small><a :href="submission.taskActionUrl || undefined" target="_blank" rel="noopener">{{ submission.taskActionUrl || 'Open task post' }}</a><a :href="submission.proof.match(/^https?:\/\//i) ? submission.proof : undefined" target="_blank" rel="noopener">{{ submission.proof }}</a></div>
            <span>+{{ submission.points.toLocaleString() }} PTS</span>
            <button type="button" :disabled="saving" @click="reviewRewardSubmission(submission.id, 'approve')">APPROVE</button>
            <button type="button" class="admin-delete" :disabled="saving" @click="reviewRewardSubmission(submission.id, 'reject')">REJECT</button>
          </article>
          <p v-if="rewardSubmissions.length === 0">No social proof submissions waiting.</p>
        </div>
        <div class="admin-reward-task-list">
          <article v-for="task in rewardTasks" :key="task.id"><div><strong>{{ task.title }}</strong><small>{{ task.description }}</small></div><div class="admin-reward-task-side"><span>+{{ task.points.toLocaleString() }} PTS</span><button type="button" @click="editRewardTask(task)">EDIT</button><button type="button" class="admin-delete" @click="removeRewardTask(task)">DELETE</button></div></article>
          <p v-if="rewardTasks.length === 0">No reward tasks created yet.</p>
        </div>
      </section>

      <section v-if="activeSection === 'events'" class="admin-content-layout" aria-label="Landing page content">
        <section class="admin-event-list" aria-labelledby="event-list-title">
          <div class="admin-section-head"><div><span>{{ databaseReady ? 'PUBLIC LANDING PAGE' : 'BUILT-IN PUBLIC EVENTS · PREVIEW ONLY' }}</span><h2 id="event-list-title">Events <small>{{ events.length }}</small></h2></div><button type="button" class="admin-primary" :disabled="!databaseReady || imageUploading" @click="clearForm">+ NEW EVENT</button></div>
          <article v-for="(event, index) in events" :key="event.id" class="admin-event-row">
            <img v-if="event.imageUrl" :src="event.imageUrl" alt="" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'" />
            <span v-else class="admin-event-placeholder">0{{ index + 1 }}</span>
            <div class="admin-event-copy"><span>{{ event.badge }}<template v-if="event.eventDate"> · {{ event.eventDate }}</template></span><strong>{{ event.title }}</strong><small>{{ event.description }}</small></div>
            <div class="admin-row-actions"><button type="button" :disabled="!databaseReady || imageUploading" :aria-label="`Edit ${event.title}`" @click="editEvent(event)">EDIT</button><button type="button" class="admin-delete" :disabled="!databaseReady || imageUploading" :aria-label="`Delete ${event.title}`" @click="removeEvent(event)">DELETE</button></div>
          </article>
          <div v-if="events.length === 0" class="admin-empty">No events have been published yet.</div>
        </section>

        <form class="admin-event-form" @submit.prevent="saveEvent">
          <div class="admin-section-head"><div><span>{{ editingId ? 'UPDATE PUBLISHED EVENT' : 'CREATE CONTENT' }}</span><h2>{{ editingId ? 'Edit event' : 'New event' }}</h2></div><button v-if="editingId" type="button" class="admin-cancel" @click="clearForm">CANCEL</button></div>
          <label>Badge<input v-model="eventForm.badge" maxlength="60" required placeholder="LIVE EVENT" /></label>
          <label>Title<input v-model="eventForm.title" maxlength="140" required placeholder="Event title" /></label>
          <label>Description<textarea v-model="eventForm.description" maxlength="1000" rows="4" required placeholder="Describe the event" /></label>
          <div class="admin-form-pair"><label>Date / time<input v-model="eventForm.eventDate" maxlength="100" placeholder="Nov 14 · 6:30 PM" /></label><label>Button text<input v-model="eventForm.cta" maxlength="80" required placeholder="Explore event" /></label></div>
          <label>Button link <small>When visitors click the event button, open this website. Leave blank to move to the next event.</small><input v-model="eventForm.linkUrl" type="url" maxlength="2048" placeholder="https://example.com/event" /></label>
          <div class="admin-image-picker">
            <span class="admin-image-label">Event photo <small>Choose a photo from your device. JPEG, PNG, WebP, or GIF · up to 5 MB.</small></span>
            <input ref="imageInput" class="admin-image-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Choose an event photo from your device" :disabled="!databaseReady || imageUploading" @change="uploadEventImage" />
            <button type="button" class="admin-image-choose" :disabled="!databaseReady || imageUploading" @click="imageInput?.click()">{{ imageUploading ? 'UPLOADING PHOTO…' : eventForm.imageUrl ? 'CHANGE PHOTO' : 'CHOOSE FROM GALLERY' }}</button>
            <img v-if="eventForm.imageUrl" class="admin-image-preview" :src="eventForm.imageUrl" alt="Selected event photo preview" />
            <button v-if="eventForm.imageUrl" type="button" class="admin-image-remove" :disabled="imageUploading" @click="eventForm.imageUrl = ''">REMOVE PHOTO</button>
          </div>
          <button type="submit" class="admin-primary admin-save" :disabled="saving || imageUploading || !databaseReady">{{ !databaseReady ? 'DATABASE REQUIRED' : imageUploading ? 'UPLOADING PHOTO…' : saving ? 'SAVING…' : editingId ? 'SAVE CHANGES' : 'PUBLISH EVENT' }}</button>
        </form>
      </section>

      <section v-if="activeSection === 'partnerships'" class="admin-partnership-panel" aria-labelledby="admin-partnerships-title">
        <div class="admin-section-head">
          <div><span>PUBLIC HOMEPAGE · LOGO SLIDER</span><h2 id="admin-partnerships-title">Partners &amp; investors <small>{{ partnerships.length }}</small></h2></div>
          <div class="admin-partnership-head-actions">
            <button type="button" class="admin-cancel" :disabled="partnershipsLoading || partnershipsSaving" @click="loadPartnerships">{{ partnershipsLoading ? 'LOADING…' : 'REFRESH' }}</button>
            <button type="button" class="admin-primary" :disabled="!databaseReady || partnershipImageUploading || partnershipsSaving" @click="clearPartnershipForm">+ ADD PARTNER</button>
          </div>
        </div>
        <p class="admin-staff-note">Upload each partner or investor logo and set its display order. Active logos slide across the public homepage; only the logo is shown, and disabled entries stay saved in this dashboard.</p>
        <p v-if="partnershipsError" class="admin-message admin-error" role="alert">{{ partnershipsError }}</p>
        <p v-else-if="partnershipsNotice" class="admin-message admin-notice" role="status">{{ partnershipsNotice }}</p>
        <div class="admin-partnership-layout">
          <section class="admin-partnership-list" aria-label="Saved partners and investors">
            <div v-if="partnershipsLoading && !partnerships.length" class="admin-empty" role="status">Loading partnerships…</div>
            <article v-for="partnership in partnerships" :key="partnership.id" class="admin-partnership-row" :class="{ inactive: !partnership.active }">
              <img :src="partnership.logoUrl" :alt="`${partnership.name} logo`" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'" />
              <div class="admin-partnership-copy">
                <strong>{{ partnership.name }}</strong>
                <small>ORDER {{ partnership.displayOrder }} · {{ partnership.active ? 'LIVE ON HOMEPAGE' : 'HIDDEN' }}</small>
              </div>
              <div class="admin-row-actions">
                <button type="button" :disabled="partnershipImageUploading || partnershipsSaving" :aria-label="`Edit ${partnership.name}`" @click="editPartnership(partnership)">EDIT</button>
                <button type="button" class="admin-delete" :disabled="partnershipImageUploading || partnershipsSaving" :aria-label="`Remove ${partnership.name}`" @click="removePartnership(partnership)">DELETE</button>
              </div>
            </article>
            <div v-if="!partnershipsLoading && !partnerships.length" class="admin-empty">No partners or investors added yet. Add the first logo to start the homepage slider.</div>
          </section>

          <form class="admin-event-form admin-partnership-form" @submit.prevent="savePartnership">
            <div class="admin-section-head">
              <div><span>{{ editingPartnershipId ? 'UPDATE HOMEPAGE LOGO' : 'ADD TO PARTNER SLIDER' }}</span><h2>{{ editingPartnershipId ? 'Edit partnership' : 'New partnership' }}</h2></div>
              <button v-if="editingPartnershipId" type="button" class="admin-cancel" @click="clearPartnershipForm">CANCEL</button>
            </div>
            <label>Partner or investor name<input v-model="partnershipForm.name" maxlength="100" required placeholder="Organization name" /></label>
            <label>Display order <small>Lower numbers appear first in the sliding row.</small><input v-model.number="partnershipForm.displayOrder" type="number" min="0" max="9999" step="1" required /></label>
            <div class="admin-image-picker">
              <span class="admin-image-label">Logo image <small>JPEG, PNG, WebP, or GIF · up to 5 MB.</small></span>
              <input ref="partnershipImageInput" class="admin-image-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Choose a partner logo from your device" :disabled="!databaseReady || partnershipImageUploading" @change="uploadPartnershipLogo" />
              <button type="button" class="admin-image-choose" :disabled="!databaseReady || partnershipImageUploading" @click="partnershipImageInput?.click()">{{ partnershipImageUploading ? 'UPLOADING LOGO…' : partnershipForm.logoUrl ? 'CHANGE LOGO' : 'UPLOAD LOGO' }}</button>
              <img v-if="partnershipForm.logoUrl" class="admin-partnership-preview" :src="partnershipForm.logoUrl" alt="Partner logo preview" />
              <button v-if="partnershipForm.logoUrl" type="button" class="admin-image-remove" :disabled="partnershipImageUploading" @click="partnershipForm.logoUrl = ''">REMOVE LOGO</button>
            </div>
            <label class="admin-partnership-toggle"><input v-model="partnershipForm.active" type="checkbox" :disabled="!databaseReady || partnershipsSaving" /> Show this logo on the public homepage</label>
            <button type="submit" class="admin-primary admin-save" :disabled="!databaseReady || partnershipImageUploading || partnershipsSaving">
              {{ !databaseReady ? 'DATABASE REQUIRED' : partnershipImageUploading ? 'UPLOADING LOGO…' : partnershipsSaving ? 'SAVING…' : editingPartnershipId ? 'SAVE CHANGES' : 'PUBLISH PARTNERSHIP' }}
            </button>
          </form>
        </div>
      </section>

      <section v-if="role === 'owner' && activeSection === 'appearance'" class="admin-theme-panel" aria-labelledby="admin-theme-title">
        <div class="admin-section-head">
          <div><span>PUBLIC SITE · ALL VISITORS</span><h2 id="admin-theme-title">Seasonal background</h2></div>
          <button type="button" class="admin-primary" :disabled="!databaseReady || themeSaving || themeDraft === siteTheme" @click="saveTheme">
            {{ !databaseReady ? 'DATABASE REQUIRED' : themeSaving ? 'PUBLISHING…' : 'PUBLISH THEME' }}
          </button>
        </div>
        <p class="admin-theme-description">Choose the background shown to everyone. Changes are saved centrally and apply across devices.</p>
        <div class="admin-theme-options" role="group" aria-label="Choose the public seasonal background">
          <button
            v-for="option in themeOptions"
            :key="option.id"
            type="button"
            class="admin-theme-option"
            :class="[`admin-theme-option-${option.id}`, { selected: themeDraft === option.id }]"
            :aria-pressed="themeDraft === option.id"
            :disabled="!databaseReady || themeSaving"
            @click="themeDraft = option.id; themeError = ''; themeNotice = ''"
          >
            <span class="admin-theme-icon" aria-hidden="true">{{ option.icon }}</span>
            <span class="admin-theme-copy"><strong>{{ option.label }}</strong><small>{{ option.description }}</small></span>
            <span class="admin-theme-check" aria-hidden="true">{{ themeDraft === option.id ? '✓' : '' }}</span>
          </button>
        </div>
        <p v-if="themeError" class="admin-theme-message admin-theme-error" role="alert">{{ themeError }}</p>
        <p v-else-if="themeNotice" class="admin-theme-message admin-theme-notice" role="status">{{ themeNotice }}</p>
      </section>

      <section v-if="role === 'owner' && activeSection === 'staff'" class="admin-staff-section" aria-labelledby="staff-title">
        <div class="admin-section-head"><div><span>DEVELOPER WALLET ONLY</span><h2 id="staff-title">Staff access <small>{{ staff.length }}</small></h2></div></div>
        <p class="admin-staff-note">Staff can edit landing events but cannot manage wallets or access donor analytics. They must sign in with the wallet address added here.</p>
        <form class="admin-staff-form" @submit.prevent="grantStaffAccess"><label for="staff-wallet">Solana wallet address</label><input id="staff-wallet" v-model="staffWallet" :disabled="!databaseReady" required spellcheck="false" placeholder="Paste a staff wallet address" /><button type="submit" class="admin-primary" :disabled="!databaseReady">GRANT EDITOR ACCESS</button></form>
        <div v-for="member in staff" :key="member.walletAddress" class="admin-staff-row"><code :title="member.walletAddress">{{ shortAddress(member.walletAddress) }}</code><small>EDITOR</small><button type="button" class="admin-row-actions admin-delete" :disabled="!databaseReady" @click="revokeStaffAccess(member)">REMOVE ACCESS</button></div>
      </section>

      <section v-if="role === 'owner' && activeSection === 'invites'" class="admin-users-section" aria-labelledby="invite-leaderboard-title">
        <div class="admin-section-head">
          <div>
            <span>DEVELOPER WALLET ONLY · REFERRAL ACTIVITY</span>
            <h2 id="invite-leaderboard-title">Invite leaderboard <small>{{ inviteTotal }}</small></h2>
          </div>
          <button type="button" class="admin-primary" :disabled="invitesLoading" @click="loadInviteLeaderboard(inviteOffset)">{{ invitesLoading ? 'LOADING…' : 'REFRESH LIST' }}</button>
        </div>
        <p class="admin-staff-note">See which users brought in new accounts and how many signups each invite link generated. Only signups attributed to a valid invite link are counted.</p>
        <form class="admin-user-search" role="search" @submit.prevent="searchInviteLeaders">
          <label for="invite-search-input">Search inviters</label>
          <input id="invite-search-input" v-model="inviteSearch" type="search" maxlength="100" placeholder="Enter a username, email, or wallet address" />
          <button type="submit" class="admin-primary" :disabled="invitesLoading">{{ invitesLoading ? 'SEARCHING…' : 'SEARCH' }}</button>
          <button v-if="inviteSearch" type="button" class="admin-cancel" :disabled="invitesLoading" @click="inviteSearch = ''; searchInviteLeaders()">CLEAR</button>
        </form>
        <p v-if="inviteError" class="admin-message admin-error" role="alert">{{ inviteError }}</p>
        <div class="admin-user-table-wrap">
          <table class="admin-user-table">
            <thead><tr><th>Rank</th><th>Inviter</th><th>Account</th><th>Joined</th><th>Successful invites</th></tr></thead>
            <tbody>
              <tr v-for="(leader, index) in inviteLeaders" :key="leader.identityKey">
                <td>#{{ inviteOffset + index + 1 }}</td>
                <td><strong>{{ leader.username || '—' }}</strong></td>
                <td><strong>{{ leader.email || 'Wallet account' }}</strong><small v-if="leader.authType === 'wallet'">{{ leader.identityKey }}</small><small v-else>EMAIL ACCOUNT</small></td>
                <td>{{ formatCreatedAt(leader.createdAt) }}</td>
                <td><strong>{{ leader.invitedCount }}</strong></td>
              </tr>
              <tr v-if="!invitesLoading && inviteLeaders.length === 0"><td colspan="5" class="admin-empty">{{ inviteSearch ? 'No inviters match this search.' : 'No attributed invite signups have been recorded yet.' }}</td></tr>
              <tr v-if="invitesLoading && inviteLeaders.length === 0"><td colspan="5" class="admin-empty">Loading invite leaderboard…</td></tr>
            </tbody>
          </table>
        </div>
        <div class="admin-user-pagination">
          <span>Showing {{ inviteTotal ? inviteOffset + 1 : 0 }}–{{ Math.min(inviteOffset + inviteLeaders.length, inviteTotal) }} of {{ inviteTotal }}</span>
          <div><button type="button" class="admin-cancel" :disabled="invitesLoading || inviteOffset === 0" @click="loadInviteLeaderboard(Math.max(0, inviteOffset - 50))">PREVIOUS</button><button type="button" class="admin-cancel" :disabled="invitesLoading || inviteOffset + inviteLeaders.length >= inviteTotal" @click="loadInviteLeaderboard(inviteOffset + 50)">NEXT</button></div>
        </div>
      </section>

      <section v-if="role === 'owner' && activeSection === 'users'" class="admin-users-section" aria-labelledby="users-title">
        <div class="admin-section-head">
          <div>
            <span>DEVELOPER WALLET ONLY · PRIVATE ACCOUNT DATA</span>
            <h2 id="users-title">User directory <small>{{ userTotal }}</small></h2>
          </div>
          <button type="button" class="admin-primary" :disabled="usersLoading" @click="loadUsers(userOffset)">{{ usersLoading ? 'LOADING…' : 'REFRESH LIST' }}</button>
        </div>
        <p class="admin-staff-note">Email and wallet signups appear here and refresh automatically while this directory is open. Search by username, email, or wallet address. Ban actions require a recorded violation reason; banned users can be unbanned here.</p>
        <form class="admin-user-search" role="search" @submit.prevent="searchUsers">
          <label for="user-search-input">Search accounts</label>
          <input id="user-search-input" v-model="userSearch" type="search" maxlength="100" placeholder="Enter a username, email, or wallet address" />
          <button type="submit" class="admin-primary" :disabled="usersLoading">{{ usersLoading ? 'SEARCHING…' : 'SEARCH' }}</button>
          <button v-if="userSearch" type="button" class="admin-cancel" :disabled="usersLoading" @click="userSearch = ''; searchUsers()">CLEAR</button>
        </form>
        <p v-if="userError" class="admin-message admin-error" role="alert">{{ userError }}</p>
        <p v-else-if="userNotice" class="admin-message admin-notice" role="status">{{ userNotice }}</p>
        <div class="admin-user-table-wrap">
          <table class="admin-user-table">
            <thead><tr><th>Account</th><th>Username</th><th>Joined</th><th>Invited</th><th>Status / violation</th><th>Action</th></tr></thead>
            <tbody>
              <tr v-for="user in users" :key="user.identityKey">
                <td><strong>{{ user.email || 'Wallet account' }}</strong><small v-if="user.authType === 'wallet'">{{ user.identityKey }}</small><small v-else>EMAIL ACCOUNT</small></td>
                <td>{{ user.username || '—' }}</td>
                <td>{{ formatCreatedAt(user.createdAt) }}</td>
                <td>{{ user.invitedCount }}</td>
                <td><span :class="['admin-user-status', user.bannedAt ? 'banned' : 'active']">{{ user.bannedAt ? 'BANNED' : 'ACTIVE' }}</span><small v-if="user.banReason" class="admin-user-reason">{{ user.banReason }}</small></td>
                <td><button v-if="user.bannedAt" type="button" class="admin-user-action admin-user-unban" :disabled="userSaving" @click="unbanUser(user)">UNBAN</button><button v-else type="button" class="admin-user-action admin-user-ban" :disabled="userSaving" @click="beginBan(user)">BAN USER</button></td>
              </tr>
              <tr v-if="!usersLoading && users.length === 0"><td colspan="6" class="admin-empty">No user accounts match this search.</td></tr>
              <tr v-if="usersLoading && users.length === 0"><td colspan="6" class="admin-empty">Loading user accounts…</td></tr>
            </tbody>
          </table>
        </div>
        <div class="admin-user-pagination">
          <span>Showing {{ userTotal ? userOffset + 1 : 0 }}–{{ Math.min(userOffset + users.length, userTotal) }} of {{ userTotal }}</span>
          <div><button type="button" class="admin-cancel" :disabled="usersLoading || userOffset === 0" @click="loadUsers(Math.max(0, userOffset - 50))">PREVIOUS</button><button type="button" class="admin-cancel" :disabled="usersLoading || userOffset + users.length >= userTotal" @click="loadUsers(userOffset + 50)">NEXT</button></div>
        </div>
        <div v-if="banTarget" class="admin-ban-backdrop" @click.self="banTarget = null">
          <form class="admin-ban-dialog" aria-labelledby="ban-dialog-title" @submit.prevent="banUser">
            <span>USER MODERATION</span>
            <h3 id="ban-dialog-title">Ban {{ banTarget.username || banTarget.email || 'this account' }}?</h3>
            <p>This account will lose access immediately. The violation reason will be shown to the user if they try to sign in.</p>
            <label for="ban-reason">Violation reason</label>
            <textarea id="ban-reason" v-model="banReason" maxlength="500" rows="4" required placeholder="Describe the policy violation (up to 500 characters)." />
            <small>{{ banReason.trim().length }}/500 characters</small>
            <div class="admin-ban-actions"><button type="button" class="admin-cancel" :disabled="userSaving" @click="banTarget = null">CANCEL</button><button type="submit" class="admin-user-action admin-user-ban" :disabled="userSaving || !banReason.trim()">{{ userSaving ? 'BANNING…' : 'CONFIRM BAN' }}</button></div>
          </form>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.admin-reward-supply { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 14px; }
.admin-reward-supply div { display: grid; gap: 5px; padding: 14px; border: 1px solid #d7ddce; background: #f6f8f3; }
.admin-reward-supply span { color: #74806c; font-size: 8px; font-weight: 800; letter-spacing: .08em; }
.admin-reward-supply strong { color: #35442f; font-size: 18px; }
.admin-point-award,.admin-point-history { margin: 14px; border: 1px solid #dce0d7; background: #fff; }
.admin-point-award-form { margin-top: 0; border: 0; }
.admin-point-history-table { min-width: 760px; }
.admin-point-history-table td:nth-child(3) { min-width: 170px; max-width: 280px; overflow-wrap: anywhere; }
.admin-point-history-table td:nth-child(2) strong { color: #56743d; }
.admin-reward-form { margin-top: 14px; }
.admin-reward-submissions { display: grid; gap: 8px; margin: 14px; }
.admin-reward-submission { display: grid; min-width: 0; grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; gap: 10px; padding: 12px; border: 1px solid #d8ddd2; background: #f8faf5; }
.admin-reward-submission > div { display: grid; min-width: 0; gap: 4px; }
.admin-reward-submission > div > strong { overflow-wrap: anywhere; color: #30382e; font-size: 11px; }
.admin-reward-submission > div > small { overflow-wrap: anywhere; color: #747d70; font-size: 8px; }
.admin-reward-submission > div > a { display: block; min-width: 0; overflow-wrap: anywhere; color: #5573a4; font-size: 8px; line-height: 1.45; text-decoration: underline; text-underline-offset: 2px; }
.admin-reward-submission > div > a:last-child { color: #4f6b3a; }
.admin-reward-submission > span { flex: 0 0 auto; color: #617d2f; font-size: 10px; font-weight: 800; white-space: nowrap; }
.admin-reward-submission > button { min-height: 32px; padding: 0 10px; border: 1px solid #ccd4c4; background: transparent; color: #53634b; font-size: 9px; font-weight: 800; white-space: nowrap; cursor: pointer; }
.admin-reward-submission > button.admin-delete { border-color: #dfb1a8; color: #a54d3d; }
.admin-reward-submission > button:disabled { cursor: wait; opacity: .6; }
.admin-reward-task-list { display: grid; gap: 8px; margin: 14px; }
.admin-reward-task-list article { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border: 1px solid #d8ddd2; background: #f8faf5; }
.admin-reward-task-list article div { display: grid; gap: 4px; }
.admin-reward-task-list small { color: #747d70; }
.admin-reward-task-list span { flex: 0 0 auto; color: #617d2f; font-size: 10px; font-weight: 800; }
.admin-reward-task-side { display: flex !important; align-items: center; flex-direction: row !important; gap: 7px !important; }
.admin-reward-task-side button { min-height: 30px; padding: 0 9px; border: 1px solid #ccd4c4; background: transparent; color: #53634b; font-size: 9px; font-weight: 800; cursor: pointer; }
.admin-reward-task-side button.admin-delete { border-color: #dfb1a8; color: #a54d3d; }
.admin-content-nav { display: flex; flex-wrap: wrap; gap: 7px; margin: 20px 0 16px; padding: 5px; border: 1px solid #dce0d7; background: #e9ede5; }
.admin-content-nav button { display: inline-flex; min-height: 38px; align-items: center; gap: 9px; padding: 0 13px; border: 1px solid transparent; background: transparent; color: #64705e; font: 600 10px 'DM Sans', sans-serif; cursor: pointer; }
.admin-content-nav button > span { color: #87917f; font: 8px 'DM Mono', monospace; }
.admin-content-nav button:hover { color: #293526; }
.admin-content-nav button.active { border-color: #d7ddce; background: #fff; color: #283426; box-shadow: 0 1px 2px rgb(26 39 22 / 7%); }
.admin-content-nav button.active > span { color: #708741; }
.admin-theme-panel { margin-top: 18px; }
.admin-theme-description { margin: 12px 14px; color: #70796d; font-size: 10px; line-height: 1.5; }
.admin-theme-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; padding: 0 14px 14px; }
.admin-image-picker { display: grid; gap: 8px; padding: 0 14px; }
.admin-image-label { display: grid; gap: 5px; color: #5d6757; font: 8px 'DM Mono', monospace; }
.admin-image-label small { color: #8a9186; font: 8px 'DM Sans', sans-serif; line-height: 1.5; }
.admin-image-input { display: none; }
.admin-image-choose,.admin-image-remove { min-height: 34px; padding: 0 11px; border: 1px solid #dce0d7; background: #f8faf6; color: #56604f; font: 8px 'DM Mono', monospace; cursor: pointer; }
.admin-image-choose { justify-self: start; }
.admin-image-remove { justify-self: start; color: #9b473d; }
.admin-image-choose:hover,.admin-image-remove:hover { border-color: #9aa782; }
.admin-image-choose:disabled,.admin-image-remove:disabled { cursor: not-allowed; opacity: .6; }
.admin-image-preview { width: 100%; max-height: 240px; border: 1px solid #dce0d7; background: #f2f4ef; object-fit: contain; }
.admin-partnership-panel { margin-top: 18px; border: 1px solid #dce0d7; background: #fff; }
.admin-partnership-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.admin-partnership-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, .8fr); align-items: start; gap: 14px; padding: 14px; }
.admin-partnership-list { min-width: 0; border: 1px solid #e1e5dc; background: #fbfcf9; }
.admin-partnership-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto; align-items: center; gap: 11px; padding: 11px; border-bottom: 1px solid #e8ebe4; }
.admin-partnership-row:last-child { border-bottom: 0; }
.admin-partnership-row > img { width: 72px; height: 54px; padding: 6px; border: 1px solid #e4e9df; background: #fff; object-fit: contain; }
.admin-partnership-row.inactive { opacity: .68; }
.admin-partnership-copy { display: grid; min-width: 0; gap: 4px; }
.admin-partnership-copy > strong { overflow: hidden; color: #30382e; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.admin-partnership-copy > small { color: #81897d; font: 7px 'DM Mono', monospace; }
.admin-partnership-form { min-width: 0; }
.admin-event-form > label.admin-partnership-toggle { display: flex; align-items: center; gap: 8px; font: 9px 'DM Sans', sans-serif; }
.admin-partnership-toggle input { width: 16px; height: 16px; margin: 0; accent-color: #71864f; }
.admin-partnership-preview { width: calc(100% - 28px); max-height: 130px; justify-self: center; border: 1px solid #dce0d7; background: #f8faf6; object-fit: contain; }
.admin-partnership-head-actions button:disabled { cursor: not-allowed; opacity: .55; }
.admin-theme-option { display: grid; min-width: 0; min-height: 82px; grid-template-columns: 35px minmax(0, 1fr) 18px; align-items: center; gap: 10px; padding: 10px; border: 1px solid #dce0d7; background: #f8faf6; color: #30382e; text-align: left; cursor: pointer; }
.admin-theme-option:hover { border-color: #9aa782; }
.admin-theme-option.selected { border-color: #809443; box-shadow: inset 0 0 0 1px #809443; }
.admin-theme-option:disabled { cursor: not-allowed; opacity: .6; }
.admin-theme-icon { display: grid; width: 35px; height: 35px; place-items: center; border: 1px solid #e1e5db; background: #eef2e8; font-size: 18px; }
.admin-theme-option-christmas .admin-theme-icon { background: linear-gradient(145deg, #dcecf4, #eff4f4); }
.admin-theme-option-halloween .admin-theme-icon { background: linear-gradient(145deg, #38263e, #8b451f); }
.admin-theme-option-new-year .admin-theme-icon { background: linear-gradient(145deg, #121d3b, #72502a); }
.admin-theme-copy { display: grid; min-width: 0; gap: 4px; }
.admin-theme-copy strong { font-size: 10px; }
.admin-theme-copy small { color: #70796d; font-size: 8px; line-height: 1.4; }
.admin-theme-check { display: grid; width: 18px; height: 18px; place-items: center; border: 1px solid #aeb6a5; border-radius: 50%; color: #547638; font-size: 11px; }
.admin-theme-message { margin: 0 14px 14px; font-size: 9px; line-height: 1.5; }
.admin-theme-error { color: #9b4137; }
.admin-theme-notice { color: #52713e; }
.admin-holder-reward-form select { width: 100%; min-height: 36px; padding: 8px 10px; border: 1px solid #dce0d7; background: #fbfcf9; color: #313a2f; font: 10px 'DM Sans', sans-serif; }
.admin-holder-reward-form select:focus { border-color: #859743; outline: 0; box-shadow: 0 0 0 2px rgb(219 244 106 / 24%); }
.admin-holder-reward-form .admin-holder-reward-toggle { display: flex; align-items: center; gap: 8px; }
.admin-holder-reward-form .admin-holder-reward-toggle input { width: 16px; height: 16px; margin: 0; accent-color: #71864f; }
.admin-content-page { max-width: 1160px; margin: 0 auto; padding: 37px 0 24px; }.admin-content-head { display: flex; align-items: end; justify-content: space-between; gap: 18px; padding-bottom: 22px; border-bottom: 1px solid #d9ddd4; }.admin-content-eyebrow { display: flex; align-items: center; gap: 8px; color: #737c6f; font-family: 'DM Mono', monospace; font-size: 8px; letter-spacing: .9px; }.admin-content-eyebrow > span { width: 8px; height: 8px; border-radius: 50%; background: #d9ef6e; }.admin-content-eyebrow b { color: #adb3a8; font-weight: 400; }.admin-content-head h1 { margin-top: 12px; color: #20261e; font-family: Manrope, sans-serif; font-size: 34px; font-weight: 800; }.admin-content-head h1 em { color: #879744; font-style: normal; }.admin-content-head p { margin-top: 7px; color: #7d8579; font-size: 10px; }.admin-refresh { width: 32px; height: 32px; border: 1px solid #dce0d7; background: #fff; color: #606b5a; font-size: 17px; }.admin-content-layout { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(300px, .75fr); gap: 16px; margin-top: 18px; align-items: start; }.admin-event-list,.admin-event-form,.admin-staff-section,.admin-theme-panel { min-width: 0; border: 1px solid #dce0d7; background: #fff; }.admin-section-head { display: flex; min-height: 64px; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 14px; border-bottom: 1px solid #e5e8e1; }.admin-section-head > div > span { color: #81897d; font-family: 'DM Mono', monospace; font-size: 7px; letter-spacing: .6px; }.admin-section-head h2 { margin-top: 4px; color: #30382e; font-family: Manrope, sans-serif; font-size: 14px; }.admin-section-head h2 small { margin-left: 5px; color: #828a7e; font: 9px 'DM Mono', monospace; }.admin-primary { min-height: 31px; padding: 0 10px; background: #273126; color: #f4f6ed; font: 8px 'DM Mono', monospace; }.admin-primary:hover { background: #394734; }.admin-primary:disabled { opacity: .6; }.admin-event-row { display: grid; grid-template-columns: 54px minmax(0, 1fr) auto; align-items: center; gap: 11px; padding: 11px 13px; border-bottom: 1px solid #eef0eb; }.admin-event-row:last-of-type { border-bottom: 0; }.admin-event-row > img,.admin-event-placeholder { display: grid; width: 54px; height: 54px; place-items: center; background: #edf2df; color: #607149; object-fit: cover; font: 11px Manrope, sans-serif; }.admin-event-copy { display: grid; min-width: 0; gap: 4px; }.admin-event-copy > span { color: #81897d; font: 7px 'DM Mono', monospace; }.admin-event-copy > strong { overflow: hidden; color: #30382e; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }.admin-event-copy > small { display: -webkit-box; overflow: hidden; color: #828a7e; font-size: 8px; line-height: 1.45; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }.admin-row-actions { display: flex; gap: 5px; }.admin-row-actions button,.admin-cancel { min-height: 27px; padding: 0 7px; border: 1px solid #dce0d7; background: #fff; color: #56604f; font: 7px 'DM Mono', monospace; }.admin-row-actions .admin-delete,.admin-staff-row .admin-delete { color: #9b473d; }.admin-empty { padding: 24px 16px; color: #848b80; font-size: 9px; }.admin-event-form { display: grid; gap: 12px; padding-bottom: 14px; scroll-margin-top: 20px; }.admin-event-form > label,.admin-form-pair label { display: grid; gap: 5px; padding: 0 14px; color: #5d6757; font: 8px 'DM Mono', monospace; }.admin-event-form input,.admin-event-form textarea,.admin-staff-form input { width: 100%; min-width: 0; padding: 9px 10px; border: 1px solid #dce0d7; outline: 0; background: #fbfcf9; color: #313a2f; font: 10px 'DM Sans', sans-serif; }.admin-event-form textarea { resize: vertical; line-height: 1.5; }.admin-event-form input:focus,.admin-event-form textarea:focus,.admin-staff-form input:focus { border-color: #859743; box-shadow: 0 0 0 2px rgb(219 244 106 / 24%); }.admin-event-form label > small { color: #8a9186; font: 8px 'DM Sans', sans-serif; }.admin-form-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }.admin-image-preview { width: calc(100% - 28px); max-height: 150px; justify-self: center; object-fit: cover; }.admin-save { margin: 0 14px; }.admin-message { display: grid; gap: 5px; margin-top: 12px; padding: 11px 13px; font-size: 9px; }.admin-error { border: 1px solid #e7c7c0; background: #fbefec; color: #813a31; }.admin-error span { color: #8d5149; }.admin-notice { border: 1px solid #d3dfc4; background: #f2f7e9; color: #526943; }.admin-loading { display: flex; align-items: center; gap: 10px; padding: 25px 0; color: #6f786a; font-size: 10px; }.admin-staff-section { margin-top: 16px; }.admin-staff-note { padding: 11px 14px 0; color: #7d8579; font-size: 9px; line-height: 1.5; }.admin-staff-form { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 8px; padding: 12px 14px; }.admin-staff-form label { grid-column: 1 / -1; color: #5d6757; font: 8px 'DM Mono', monospace; }.admin-staff-form input { height: 33px; }.admin-staff-row { display: grid; grid-template-columns: minmax(0, 1fr) 60px auto; align-items: center; gap: 12px; padding: 9px 14px; border-top: 1px solid #eef0eb; }.admin-staff-row code { overflow: hidden; color: #56604f; font-size: 9px; text-overflow: ellipsis; }.admin-staff-row > small { color: #7d8579; font: 7px 'DM Mono', monospace; }.admin-staff-row .admin-row-actions { min-height: 27px; border: 1px solid #dce0d7; background: #fff; color: #9b473d; font: 7px 'DM Mono', monospace; }
.admin-users-section { margin-top: 16px; border: 1px solid #dce0d7; background: #fff; }.admin-user-search { display: flex; align-items: end; gap: 8px; padding: 12px 14px; }.admin-user-search label { display: grid; flex: 1; gap: 5px; color: #5d6757; font: 8px 'DM Mono', monospace; }.admin-user-search input,.admin-ban-dialog textarea { width: 100%; min-width: 0; padding: 9px 10px; border: 1px solid #dce0d7; outline: 0; background: #fbfcf9; color: #313a2f; font: 10px 'DM Sans', sans-serif; }.admin-user-search input:focus,.admin-ban-dialog textarea:focus { border-color: #859743; box-shadow: 0 0 0 2px rgb(219 244 106 / 24%); }.admin-user-table-wrap { overflow-x: auto; }.admin-user-table { width: 100%; min-width: 720px; border-collapse: collapse; text-align: left; }.admin-user-table th { padding: 9px 12px; background: #f5f7f2; color: #798273; font: 7px 'DM Mono', monospace; letter-spacing: .04em; text-transform: uppercase; }.admin-user-table td { padding: 11px 12px; border-top: 1px solid #eef0eb; color: #4a5444; font-size: 9px; vertical-align: top; }.admin-user-table td:first-child { max-width: 260px; }.admin-user-table td > strong,.admin-user-table td > small { display: block; overflow-wrap: anywhere; }.admin-user-table td > strong { color: #30382e; font-size: 9px; }.admin-user-table td > small { margin-top: 4px; color: #848b80; font: 7px 'DM Mono', monospace; }.admin-user-table .admin-empty { text-align: center; }.admin-user-status { display: inline-flex; padding: 4px 6px; border-radius: 20px; font: 7px 'DM Mono', monospace; }.admin-user-status.active { background: #edf4e5; color: #54713e; }.admin-user-status.banned { background: #f9e9e6; color: #9b473d; }.admin-user-table td > .admin-user-reason { max-width: 240px; color: #9b473d; font: 8px 'DM Sans', sans-serif; line-height: 1.4; }.admin-user-action { min-height: 28px; padding: 0 9px; border: 1px solid #dce0d7; background: #fff; font: 7px 'DM Mono', monospace; cursor: pointer; }.admin-user-action:disabled { cursor: wait; opacity: .6; }.admin-user-ban { border-color: #e3c2bd; background: #fbefec; color: #973f35; }.admin-user-unban { border-color: #d3dfc4; background: #f2f7e9; color: #526943; }.admin-user-pagination { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-top: 1px solid #eef0eb; color: #7d8579; font-size: 8px; }.admin-user-pagination > div { display: flex; gap: 7px; }.admin-user-pagination button:disabled,.admin-ban-actions button:disabled { cursor: not-allowed; opacity: .5; }.admin-ban-backdrop { position: fixed; z-index: 1000; inset: 0; display: grid; place-items: center; padding: 16px; background: rgb(17 22 17 / 62%); }.admin-ban-dialog { display: grid; width: min(100%, 440px); gap: 10px; padding: 20px; border: 1px solid #dce0d7; background: #fff; box-shadow: 0 18px 60px rgb(0 0 0 / 24%); }.admin-ban-dialog > span { color: #9b473d; font: 8px 'DM Mono', monospace; letter-spacing: .08em; }.admin-ban-dialog h3 { color: #30382e; font: 700 18px Manrope, sans-serif; }.admin-ban-dialog p { color: #70796d; font-size: 10px; line-height: 1.5; }.admin-ban-dialog label { color: #5d6757; font: 8px 'DM Mono', monospace; }.admin-ban-dialog textarea { resize: vertical; }.admin-ban-dialog > small { color: #848b80; font-size: 8px; text-align: right; }.admin-ban-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
@media (max-width: 900px) { .admin-content-layout { grid-template-columns: 1fr; } }
@media (max-width: 650px) { .admin-content-page { padding-top: 24px; }.admin-content-head h1 { font-size: 27px; }.admin-content-head p { max-width: 270px; line-height: 1.5; }.admin-event-row { grid-template-columns: 42px minmax(0, 1fr); }.admin-event-row > img,.admin-event-placeholder { width: 42px; height: 42px; }.admin-event-row .admin-row-actions { grid-column: 2; }.admin-form-pair { grid-template-columns: 1fr; }.admin-staff-form { grid-template-columns: 1fr; }.admin-staff-form label { grid-column: 1; }.admin-staff-row { grid-template-columns: minmax(0, 1fr) auto; }.admin-staff-row > small { display: none; }.admin-staff-row .admin-row-actions { grid-column: 2; }.admin-user-search { align-items: stretch; flex-wrap: wrap; }.admin-user-search label { flex-basis: 100%; }.admin-user-search .admin-primary { flex: 1; }.admin-reward-submission { grid-template-columns: minmax(0, 1fr) auto; }.admin-reward-submission > div { grid-column: 1 / -1; }.admin-reward-submission > span { grid-column: 1 / -1; }.admin-reward-submission > button { width: 100%; }.admin-reward-supply { grid-template-columns: 1fr; }.admin-reward-task-list article { align-items: flex-start; flex-direction: column; }.admin-reward-task-side { width: 100%; flex-wrap: wrap; }.admin-reward-task-side button { flex: 1; }.admin-point-award,.admin-point-history { margin: 10px; }.admin-point-award-form .admin-save { margin: 0 14px; }.admin-point-history .admin-section-head { align-items: flex-start; flex-direction: column; }.admin-point-history .admin-primary { width: 100%; } }
@media (max-width: 540px) { .admin-theme-options { grid-template-columns: 1fr; }.admin-theme-panel > .admin-section-head { align-items: flex-start; flex-direction: column; }.admin-theme-panel > .admin-section-head .admin-primary { width: 100%; } }
.admin-holder-claims { margin-top: 18px; border-top: 1px solid #e5e8e1; }
.admin-holder-claim { display: grid; gap: 10px; padding: 13px 14px; border-top: 1px solid #eef0eb; }
.admin-holder-claim-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.admin-holder-claim-top > div { display: grid; min-width: 0; gap: 5px; }
.admin-holder-claim-top code { overflow-wrap: anywhere; color: #30382e; font: 9px 'DM Mono', monospace; }
.admin-holder-claim-top small,.admin-holder-claim-reward small { color: #838b7d; font: 8px 'DM Mono', monospace; }
.admin-holder-claim-status { flex: 0 0 auto; padding: 4px 7px; background: #f3f1e8; color: #797149; font: 800 7px 'DM Mono', monospace; text-transform: uppercase; }
.admin-holder-claim-status.processing { background: #edf2fb; color: #4a6793; }
.admin-holder-claim-status.successful { background: #edf4e5; color: #54713e; }
.admin-holder-claim-status.rejected { background: #f9e9e6; color: #9b473d; }
.admin-holder-claim-reward { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; }
.admin-holder-claim-reward strong { color: #405d33; font: 800 13px Manrope, sans-serif; }
.admin-holder-claim-reward span { color: #6d7765; font-size: 9px; }
.admin-holder-claim-reward small { flex-basis: 100%; }
.admin-holder-claim-signature { color: #5b7448; font: 8px 'DM Mono', monospace; }
.admin-holder-claim-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.admin-holder-claim-actions input { flex: 1 1 230px; min-width: 0; min-height: 30px; padding: 6px 8px; border: 1px solid #dce0d7; background: #fbfcf9; color: #313a2f; font: 9px 'DM Sans', sans-serif; }
.admin-holder-claim-actions .admin-holder-claim-success { border-color: #d3dfc4; background: #f2f7e9; color: #526943; }
.admin-holder-claim-actions .admin-holder-claim-reject { border-color: #e3c2bd; color: #9b473d; }
@media (max-width: 760px) {
  .admin-partnership-layout { grid-template-columns: minmax(0, 1fr); padding: 10px; }
  .admin-partnership-row { grid-template-columns: 58px minmax(0, 1fr); }
  .admin-partnership-row > img { width: 58px; height: 48px; }
  .admin-partnership-row .admin-row-actions { grid-column: 2; }
  .admin-partnership-head-actions { width: 100%; }
  .admin-partnership-head-actions button { flex: 1; }
}
@media (max-width: 540px) {
  .admin-holder-claims > .admin-section-head { align-items: flex-start; flex-direction: column; }
  .admin-holder-claims > .admin-section-head .admin-primary { width: 100%; }
  .admin-holder-claim-actions { align-items: stretch; flex-direction: column; }
  .admin-holder-claim-actions > * { width: 100%; }
}
</style>
