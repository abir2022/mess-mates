import type {
  AdminInsights,
  AdminOverview,
  AppSettings,
  PushEvent,
  Restrictions,
  BazarExpense,
  ClientError,
  ContentReport,
  DepositMethod,
  DutyStatus,
  FixedUtility,
  GameLobby,
  GameRoom,
  GameType,
  GuildLook,
  GuildLookPoll,
  AnnouncementAudience,
  LedgerRow,
  MessChallenge,
  LiveChange,
  MealField,
  MemberRequestKind,
  Poll,
  CycleTotals,
  Profile,
  ReportReason,
  ReportTarget,
  Role,
  SettlementDirection,
  SplitType,
  Workspace,
} from './types'
import type { LudoState } from './games/ludo'
import type { ThiefSecret } from './games/thief'
import { createDemoBackend } from './demo'
import { createSupabaseBackend } from './supabaseBackend'
import { outbox, type OutboxOp } from './outbox'
import type { MessageKey } from './i18n'

export interface BazarInput {
  amount: number
  items: string
  date: string
  /** Optional per-item rows behind the free-text summary. */
  itemsList?: string[]
  /** Optional market receipt, stored in the private proof bucket. */
  proofPath?: string | null
}

export interface ReportInput {
  targetType: ReportTarget
  targetId: string
  targetUserId?: string | null
  reason: ReportReason
  details?: string
}

export interface UtilityInput {
  title: string
  amount: number
  split: SplitType
}

export interface AnnouncementInput {
  id?: string | null
  title: string
  body: string
  audience: AnnouncementAudience
  messId?: string | null
  pinned?: boolean
  published?: boolean
}

export interface PlatformEventInput {
  id?: string | null
  title: string
  startsAt: string
  description?: string
  endsAt?: string | null
  location?: string
  messId?: string | null
  published?: boolean
}

export interface DepositInput {
  userId: string
  amount: number
  date: string
  note: string
  method?: DepositMethod
  reference?: string
  proofPath?: string | null
}

export interface DutyInput {
  userId: string
  date: string
  notes: string
  items: string[]
}

export interface PollInput {
  question: string
  options: string[]
  closesAt: string
}

export interface MealInput {
  userId: string
  date: string
  field: MealField
  value: number
}

/** A member's four meal counts for one day, saved as a single row. */
export interface DayMealInput {
  userId: string
  date: string
  breakfast: number
  lunch: number
  dinner: number
  guest_meals: number
}

/** A payment a member says they made; the manager still has to approve it. */
export interface DepositRequestInput {
  amount: number
  date: string
  note: string
  method?: DepositMethod
  reference?: string
  proofPath?: string | null
}

/** A late payment against a month, including one that has already closed. */
export interface SettlementInput {
  /** Omitted only when the member's own ledger row is not loaded yet. */
  cycleId: string
  amount: number
  date: string
  method?: DepositMethod
  reference?: string
  proofPath?: string | null
  note?: string
}

/** A manager recording money they already hold for a member. */
export interface SettlementRecordInput extends SettlementInput {
  userId: string
  direction: SettlementDirection
}

export interface GamePatch {
  state?: Record<string, unknown>
  status?: GameRoom['status']
  winnerUserId?: string | null
}

/**
 * A die the server rolled. `authoritative` is false only when the database has
 * not run migration 011 yet and the fallback rolled it on the device, which the
 * Arena says out loud instead of pretending the roll was verified.
 */
export interface GameRoll {
  dice: number
  state: Record<string, unknown>
  authoritative: boolean
}

/**
 * The database predates migration 011, so it has no `hand_cricket` / `ludo`
 * game type. The Arena turns this into a translated note rather than showing
 * the raw check-constraint text.
 */
export class GamesMigrationError extends Error {
  constructor() {
    super('This database needs migration 011 before Hand Cricket or Ludo rooms can open.')
    this.name = 'GamesMigrationError'
  }
}

/**
 * A newer feature's tables/RPCs are absent because the live project has not run
 * the named migration by hand yet. Screens turn this into a translated note.
 */
export class MigrationError extends Error {
  readonly migration: number

  constructor(migration: number) {
    super(`This database needs migration 0${migration} for that feature.`)
    this.name = 'MigrationError'
    this.migration = migration
  }
}

/** One diagnostics row; the backend attaches the signed-in member and mess. */
export interface ClientErrorInput {
  message: string
  stack: string
  route: string
  userAgent: string
  appVersion: string
}

export interface Backend {
  mode: 'demo' | 'supabase'
  currentUser(): Promise<Profile | null>
  signInWithGoogle(): Promise<void>
  signInWithEmail(email: string): Promise<void>
  signInDemo(): Promise<void>
  signOut(): Promise<void>
  loadWorkspace(): Promise<Workspace | null>
  /** Server-side totals for one month; null when migration 010 is not applied. */
  loadCycleTotals(cycleId: string): Promise<CycleTotals | null>
  /**
   * Live updates: calls back when a row this user is allowed to read changes,
   * so the app can reload instead of waiting for a manual refresh. Returns the
   * unsubscribe function. Demo mode has nothing to broadcast and returns a no-op.
   */
  subscribe(onChange: (change: LiveChange) => void): () => void
  createMess(name: string, currency: string): Promise<void>
  /**
   * Direct join when the database has no join-approval migration yet; a
   * request that an admin must approve otherwise.
   */
  joinMess(code: string): Promise<'joined' | 'requested'>
  /** Admin side of join approval. */
  decideJoinRequest(id: string, approve: boolean): Promise<void>
  updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'avatar_frame'>>): Promise<void>
  /**
   * No paid product is offered in the app: this records a free early-access
   * request so the team can measure demand and switch Pro on manually.
   */
  requestProAccess(note?: string): Promise<void>
  /** The caller's latest early-access request, so the button can say Requested. */
  proRequestStatus(): Promise<'new' | 'granted' | 'declined' | null>
  /** Migration 013: records that this account accepted the terms. */
  acceptTerms(): Promise<void>
  /** Leaves every mess, anonymises the profile and clears the session. */
  deleteAccount(): Promise<void>
  /** Play UGC policy: report content or a member to the mess admins. */
  reportContent(input: ReportInput): Promise<void>
  blockUser(userId: string): Promise<void>
  unblockUser(userId: string): Promise<void>
  loadBlocks(): Promise<string[]>
  /** Mess admins only; RLS limits the rows. */
  loadReports(): Promise<ContentReport[]>
  resolveReport(id: string, action: 'remove' | 'dismiss'): Promise<void>
  updateMess(patch: Partial<{ name: string; currency_symbol: string; guild_banner: string; guild_emblem: string; meal_lock_hour: number }>): Promise<void>
  /** Admin only: promote, demote or keep a mate as a plain member. */
  updateMemberRole(memberId: string, role: Role): Promise<void>
  /**
   * Admin removal now needs a poll result, so this only ever refuses until the
   * mess has voted (see `createGovernancePoll` and `applyPollResult`).
   */
  removeMember(memberId: string): Promise<void>
  /** Legacy call; the request flow below replaces it. */
  leaveMess(): Promise<void>
  /** Asks the mess admin to approve leaving, or deleting the account. */
  requestLeave(kind: MemberRequestKind, note?: string): Promise<void>
  withdrawMemberRequest(id: string): Promise<void>
  decideMemberRequest(id: string, approve: boolean, note?: string): Promise<void>
  /** Leaves while the request is still unanswered; the mess keeps the records. */
  leaveMessAnyway(): Promise<void>
  /** Admin-only: opens a removal poll or a manager election. */
  createGovernancePoll(
    kind: 'member_removal' | 'manager_selection',
    targetUserId: string | null,
    candidateIds: string[],
    closesAt: string,
  ): Promise<void>
  /** Admin-only, after the poll closes with quorum: applies the outcome. */
  applyPollResult(pollId: string): Promise<string>
  /**
   * The name and photo this mess sees for the caller. The account keeps its own
   * name, so a new mess starts clean.
   */
  setMemberIdentity(patch: { displayName: string; avatarUrl?: string | null }): Promise<void>
  /** The caller's own line in every month of every mess they were ever in. */
  loadLedger(): Promise<LedgerRow[]>
  /** Member side: tell the manager a late payment was made. */
  requestSettlement(input: SettlementInput): Promise<void>
  /** Manager side: record money already received (or refunded). */
  recordSettlement(input: SettlementRecordInput): Promise<void>
  decideSettlement(id: string, approve: boolean, note?: string): Promise<void>
  cancelSettlement(id: string): Promise<void>
  /** Member side of the money flow: send a payment to the manager. */
  requestDeposit(input: DepositRequestInput): Promise<void>
  decideDepositRequest(id: string, approve: boolean): Promise<void>
  cancelDepositRequest(id: string): Promise<void>
  /** Saves a Web Push subscription for this account and mess. */
  savePushSubscription(subscription: {
    endpoint: string
    keys: { p256dh: string; auth: string }
    userAgent?: string
  }): Promise<void>
  /** Removes this device's subscription when the user turns push off. */
  removePushSubscription(endpoint: string): Promise<void>
  /** Admin-only diagnostics from the vendor-free error table. */
  loadClientErrors(): Promise<ClientError[]>
  /** Diagnostics: stores one crash row for the signed-in member. */
  reportClientError(row: ClientErrorInput): Promise<void>
  /** Platform support: a mess-level console, separate from mess roles. */
  isPlatformAdmin(): Promise<boolean>
  /** Owner console (migration 014). Financial rows are never returned. */
  adminOverview(): Promise<AdminOverview>
  adminSaveAnnouncement(input: AnnouncementInput): Promise<string>
  adminDeleteAnnouncement(id: string): Promise<void>
  adminSaveEvent(input: PlatformEventInput): Promise<string>
  adminDeleteEvent(id: string): Promise<void>
  adminResolveReport(id: string, action: 'remove' | 'dismiss'): Promise<void>
  adminSetProRequest(id: string, action: 'grant' | 'decline', days?: number): Promise<void>
  adminSetPlatformAdmin(userId: string, enabled: boolean): Promise<void>
  /** Web Push is optional; without VAPID/function setup the feed still works. */
  sendAnnouncementPush(id: string): Promise<'sent' | 'unconfigured' | 'failed'>
  setMessPro(input: { messId: string; until: string | null; plan?: string; reference?: string }): Promise<void>
  /** Owner switches and notice (021). Null before 021: everything is on. */
  loadAppSettings(): Promise<AppSettings | null>
  /** Suspensions that apply to you and your current mess. Null before 021. */
  myRestrictions(): Promise<Restrictions | null>
  /** Owner console extras (021). Null before 021. */
  adminInsights(): Promise<AdminInsights | null>
  adminSuspend(input: { type: 'user' | 'mess'; id: string; reason: string; days: number | null }): Promise<void>
  adminLiftSuspension(type: 'user' | 'mess', id: string): Promise<void>
  adminSaveSettings(settings: AppSettings): Promise<void>
  /** Open reports across the platform; 0 for anyone who is not an owner. */
  adminOpenReportCount(): Promise<number>
  /**
   * Asks the `send-push` function to tell the people involved, even when their
   * app is closed. Best effort: never throws, and does nothing without push set up.
   */
  notifyPush(event: PushEvent, id: string): Promise<void>
  setMeal(input: MealInput): Promise<void>
  /**
   * Writes a whole day at once. Used by "copy previous day" so a five-member
   * mess costs one round trip instead of twenty.
   */
  setDayMeals(rows: DayMealInput[]): Promise<void>
  addBazar(input: BazarInput): Promise<void>
  setBazarStatus(id: string, status: BazarExpense['status']): Promise<void>
  /** Money rows are never deleted; the manager voids them with a reason. */
  voidBazar(id: string, reason: string): Promise<void>
  addUtility(input: UtilityInput): Promise<void>
  /** Kept for old databases; new code voids so the row stays visible. */
  deleteUtility(id: string): Promise<void>
  /** Takes a utility out of the split without losing the record. */
  voidUtility(id: string, reason: string): Promise<void>
  addDeposit(input: DepositInput): Promise<void>
  voidDeposit(id: string, reason: string): Promise<void>
  /** Stores a receipt image and returns the path to keep on the deposit. */
  uploadDepositProof(file: File): Promise<string>
  /** Turns a stored proof path into something the browser can open right now. */
  depositProofUrl(path: string): Promise<string | null>
  addDuty(input: DutyInput): Promise<void>
  updateDuty(id: string, patch: Partial<{ status: DutyStatus; market_route_notes: string; shopping_list: string[] }>): Promise<void>
  deleteDuty(id: string): Promise<void>
  createPoll(input: PollInput): Promise<void>
  deletePoll(id: string): Promise<void>
  vote(pollId: string, optionIndex: number): Promise<void>
  sendMessage(content: string, isAnnouncement: boolean): Promise<void>
  createGame(type: GameType, state: Record<string, unknown>): Promise<GameRoom>
  updateGame(id: string, patch: GamePatch): Promise<void>
  /**
   * Rolls a die on the server and appends it to the room's roll ledger, so a
   * browser can never choose its own number. Returns null when the database
   * predates migration 011; the caller may then roll locally for fun.
   */
  rollGame(roomId: string): Promise<GameRoll | null>
  /**
   * Applies one Ludo move on the server: it checks the turn and the waiting die,
   * moves the token, resolves the capture and decides the win in the same locked
   * row, so a browser cannot edit the board. Null before migration 011.
   */
  moveGame(roomId: string, tokenId: string): Promise<LudoState | null>
  /** Passes a turn the server agrees has no legal move. Null before 011. */
  passGame(roomId: string): Promise<LudoState | null>
  /**
   * Lobbies (migration 018). A game starts as a lobby that mates join or are
   * invited to; the host starts it and empty Ludo/cricket seats become bots.
   * createLobby returns null before 018 (the caller falls back to opening the
   * board directly).
   */
  createLobby(input: {
    game: GameLobby['game_type']
    mode: GameLobby['mode']
    visibility: GameLobby['visibility']
    invite: string[]
  }): Promise<GameLobby | null>
  joinLobby(input: { id?: string; code?: string }): Promise<GameLobby>
  inviteToLobby(lobbyId: string, users: string[]): Promise<void>
  declineInvite(inviteId: string): Promise<void>
  leaveLobby(lobbyId: string): Promise<void>
  /** Host only. Returns the game room the lobby became. */
  startLobby(lobbyId: string): Promise<GameRoom>
  /**
   * Closes this mess's boards that went quiet (migration 017): never started for
   * two hours, or no move for a day (three for chess, six hours for Mess Thief).
   * Returns how many closed, or null before 017.
   */
  tidyGames(): Promise<number | null>
  /**
   * Leaves a board (017). Ludo seats become bots; leaving a started chess or
   * cricket game resigns it; the opener or a manager can close any board.
   * Returns the room as it now stands, or null before 017.
   */
  leaveGame(roomId: string): Promise<GameRoom | null>
  /** Records the winner and pays the guild points once, server-side. */
  finishGame(roomId: string, winnerUserId: string | null): Promise<void>
  /**
   * Opens a Hand Cricket match the server runs (migration 016): each player picks
   * on their own phone and the pick stays hidden until both are in. A null seat
   * is a bot. Returns null before 016; the caller falls back to one-phone play.
   */
  createCricket(seats: [string | null, string | null]): Promise<GameRoom | null>
  /** Sends one hidden pick (1–6) for the current ball of a server match. */
  pickCricket(roomId: string, value: number): Promise<void>
  /** Mess Thief (চোর-পুলিশ, migration 016): 5–7 players. Null before 016. */
  createThief(players: string[]): Promise<GameRoom | null>
  /** The caller's own secret: role, fellow thieves, Police results. */
  thiefMe(roomId: string): Promise<ThiefSecret>
  /** Night pick or day vote; null skips (Mates at night, anyone by day). */
  thiefAct(roomId: string, target: string | null): Promise<void>
  /** Host only, after 90 s: settles a phase someone is stalling. */
  thiefAdvance(roomId: string): Promise<void>
  /** Paid game wins the mess has left today (5 a day), or null before 016. */
  gameWinsLeft(): Promise<number | null>
  /**
   * Guild appearance votes (migration 012). Any active member can open a vote,
   * vote once, and apply the winning look after it closes with quorum. A null
   * list means the project has not run 012 yet.
   */
  listGuildLooks(): Promise<GuildLookPoll[] | null>
  openGuildLook(options: GuildLook[], closesAt: string): Promise<void>
  voteGuildLook(id: string, optionIndex: number): Promise<void>
  applyGuildLook(id: string): Promise<GuildLook | null>
  /** Mess-vs-mess challenges (migration 012). Null when 012 is missing. */
  listChallenges(): Promise<MessChallenge[] | null>
  createChallenge(input: { inviteCode: string; team: string[] }): Promise<void>
  acceptChallenge(id: string, team: string[]): Promise<void>
  declineChallenge(id: string): Promise<void>
  /**
   * Challenge codes (migration 019): open a challenge with no rival yet and get
   * a single-use code that lasts 24 hours. Throws `MigrationError(19)` when the
   * database has no 019, so the screen can fall back to `createChallenge`.
   */
  openChallengeCode(team: string[]): Promise<MessChallenge>
  /** Who sent a code, and how long is left, before accepting. */
  peekChallenge(code: string): Promise<MessChallenge>
  /** Accept a rival's code with two of your own mates; opens the shared board. */
  acceptChallengeCode(code: string, team: string[]): Promise<MessChallenge>
  cancelChallenge(id: string): Promise<void>
  awardGame(roomId: string): Promise<void>
  createCycle(monthLabel: string): Promise<void>
  setCycleStatus(cycleId: string, status: 'open' | 'closed'): Promise<void>
  unlockFrame(frame: string): Promise<void>
}

export const depositMethods: { id: DepositMethod; label: MessageKey }[] = [
  { id: 'cash', label: 'method.cash' },
  { id: 'bkash', label: 'method.bkash' },
  { id: 'nagad', label: 'method.nagad' },
  { id: 'bank', label: 'method.bank' },
  { id: 'other', label: 'method.other' },
]

export const guildBanners: { id: string; label: MessageKey; className: string }[] = [
  { id: 'midnight', label: 'banner.midnight', className: 'from-ink-900 via-brand-800 to-brand-600' },
  { id: 'sunrise', label: 'banner.sunrise', className: 'from-flame-600 via-flame-500 to-amber-400' },
  { id: 'stadium', label: 'banner.stadium', className: 'from-indigo-950 via-indigo-700 to-brand-500' },
  { id: 'hills', label: 'banner.hills', className: 'from-emerald-900 via-brand-700 to-lime-500' },
  { id: 'royal', label: 'banner.royal', className: 'from-purple-950 via-fuchsia-800 to-flame-500' },
]

export const guildEmblems = ['🏠', '🦅', '🐯', '⚡', '🍛', '🌙', '🐉', '🛡️', '🔥', '🍀']

export const avatarFrames: { id: string; label: MessageKey; ring: string; premium: boolean }[] = [
  { id: 'ring', label: 'frame.ring', ring: 'ring-brand-400', premium: false },
  { id: 'gold', label: 'frame.gold', ring: 'ring-amber-400', premium: false },
  { id: 'neon', label: 'frame.neon', ring: 'ring-fuchsia-400', premium: true },
  { id: 'flame', label: 'frame.flame', ring: 'ring-flame-500', premium: true },
]

export function bannerClass(id: string): string {
  return guildBanners.find((banner) => banner.id === id)?.className ?? guildBanners[0].className
}

export function frameRing(id: string): string {
  return avatarFrames.find((frame) => frame.id === id)?.ring ?? 'ring-brand-300'
}

function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /failed to fetch|fetch failed|networkerror|network error|load failed|network request failed|internet disconnected|err_internet|timed? ?out|\b(502|503|504)\b/i.test(
    message,
  )
}

type QueueableWriter = () => Promise<unknown>

/**
 * Wraps the live backend so writes survive a dropped connection: when the
 * request cannot reach Supabase the change is kept in the offline outbox and
 * replayed in order once the connection is back. The last server snapshot is
 * cached so the app still opens (and shows queued changes) offline.
 */
function createOfflineBackend(inner: Backend): Backend {
  async function queued(op: OutboxOp, write: QueueableWriter): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      outbox.queue(op)
      return
    }
    try {
      await write()
    } catch (error) {
      if (!isNetworkError(error)) throw error
      outbox.queue(op)
    }
  }

  const offline: Backend = {
    ...inner,

    async currentUser() {
      try {
        return await inner.currentUser()
      } catch (error) {
        if (!isNetworkError(error)) throw error
        return outbox.cachedWorkspace()?.profile ?? null
      }
    },

    async loadWorkspace() {
      try {
        const workspace = await inner.loadWorkspace()
        if (workspace) {
          outbox.cacheWorkspace(workspace)
          return outbox.applyPending(workspace)
        }
        outbox.clearCache()
        return null
      } catch (error) {
        if (!isNetworkError(error)) throw error
        const cached = outbox.cachedWorkspace()
        if (!cached) throw error
        return outbox.applyPending(cached)
      }
    },

    async signOut() {
      if (outbox.count() > 0) await outbox.flush().catch(() => undefined)
      await inner.signOut()
      outbox.clear()
    },

    async setMeal(input) {
      await queued({ kind: 'setMeal', input }, () => inner.setMeal(input))
    },

    async setDayMeals(rows) {
      if (!rows.length) return
      await queued({ kind: 'setDayMeals', rows }, () => inner.setDayMeals(rows))
    },

    async addBazar(input) {
      await queued({ kind: 'addBazar', input }, () => inner.addBazar(input))
    },

    async setBazarStatus(id, status) {
      await queued({ kind: 'setBazarStatus', id, status }, () => inner.setBazarStatus(id, status))
    },

    async voidBazar(id, reason) {
      await queued({ kind: 'voidBazar', id, reason }, () => inner.voidBazar(id, reason))
    },

    async addUtility(input) {
      await queued({ kind: 'addUtility', input }, () => inner.addUtility(input))
    },

    async deleteUtility(id) {
      await queued({ kind: 'deleteUtility', id }, () => inner.deleteUtility(id))
    },

    async voidUtility(id, reason) {
      await queued({ kind: 'voidUtility', id, reason }, () => inner.voidUtility(id, reason))
    },

    async requestSettlement(input) {
      await queued({ kind: 'requestSettlement', input }, () => inner.requestSettlement(input))
    },

    async recordSettlement(input) {
      await queued({ kind: 'recordSettlement', input }, () => inner.recordSettlement(input))
    },

    async decideSettlement(id, approve, note) {
      await queued({ kind: 'decideSettlement', id, approve, note: note ?? '' }, () =>
        inner.decideSettlement(id, approve, note),
      )
    },

    async cancelSettlement(id) {
      await queued({ kind: 'cancelSettlement', id }, () => inner.cancelSettlement(id))
    },

    async requestDeposit(input) {
      await queued({ kind: 'requestDeposit', input }, () => inner.requestDeposit(input))
    },

    async decideDepositRequest(id, approve) {
      await queued({ kind: 'decideDepositRequest', id, approve }, () =>
        inner.decideDepositRequest(id, approve),
      )
    },

    async cancelDepositRequest(id) {
      await queued({ kind: 'cancelDepositRequest', id }, () => inner.cancelDepositRequest(id))
    },

    async addDeposit(input) {
      await queued({ kind: 'addDeposit', input }, () => inner.addDeposit(input))
    },

    async voidDeposit(id, reason) {
      await queued({ kind: 'voidDeposit', id, reason }, () => inner.voidDeposit(id, reason))
    },

    async addDuty(input) {
      await queued({ kind: 'addDuty', input }, () => inner.addDuty(input))
    },

    async updateDuty(id, patch) {
      await queued({ kind: 'updateDuty', id, patch }, () => inner.updateDuty(id, patch))
    },

    async deleteDuty(id) {
      await queued({ kind: 'deleteDuty', id }, () => inner.deleteDuty(id))
    },

    async createPoll(input) {
      await queued({ kind: 'createPoll', input }, () => inner.createPoll(input))
    },

    async deletePoll(id) {
      await queued({ kind: 'deletePoll', id }, () => inner.deletePoll(id))
    },

    async vote(pollId, optionIndex) {
      await queued({ kind: 'vote', pollId, optionIndex }, () => inner.vote(pollId, optionIndex))
    },

    async sendMessage(content, isAnnouncement) {
      await queued({ kind: 'sendMessage', content, isAnnouncement }, () =>
        inner.sendMessage(content, isAnnouncement),
      )
    },

    async updateProfile(patch) {
      await queued({ kind: 'updateProfile', patch }, () => inner.updateProfile(patch))
    },

    async updateMess(patch) {
      await queued({ kind: 'updateMess', patch }, () => inner.updateMess(patch))
    },
  }

  // Replaying always goes straight to the live backend, never back through the
  // outbox, so a still-offline flush cannot duplicate an operation.
  outbox.setReplayer(async (op) => {
    switch (op.kind) {
      case 'setMeal':
        return inner.setMeal(op.input)
      case 'setDayMeals':
        return inner.setDayMeals(op.rows)
      case 'addBazar':
        return inner.addBazar(op.input)
      case 'setBazarStatus':
        return inner.setBazarStatus(op.id, op.status)
      case 'voidBazar':
        return inner.voidBazar(op.id, op.reason)
      case 'addUtility':
        return inner.addUtility(op.input)
      case 'deleteUtility':
        return inner.deleteUtility(op.id)
      case 'voidUtility':
        return inner.voidUtility(op.id, op.reason)
      case 'requestSettlement':
        return inner.requestSettlement(op.input)
      case 'recordSettlement':
        return inner.recordSettlement(op.input)
      case 'decideSettlement':
        return inner.decideSettlement(op.id, op.approve, op.note)
      case 'cancelSettlement':
        return inner.cancelSettlement(op.id)
      case 'requestDeposit':
        return inner.requestDeposit(op.input)
      case 'decideDepositRequest':
        return inner.decideDepositRequest(op.id, op.approve)
      case 'cancelDepositRequest':
        return inner.cancelDepositRequest(op.id)
      case 'addDeposit':
        return inner.addDeposit(op.input)
      case 'voidDeposit':
        return inner.voidDeposit(op.id, op.reason)
      case 'addDuty':
        return inner.addDuty(op.input)
      case 'updateDuty':
        return inner.updateDuty(op.id, op.patch)
      case 'deleteDuty':
        return inner.deleteDuty(op.id)
      case 'createPoll':
        return inner.createPoll(op.input)
      case 'deletePoll':
        return inner.deletePoll(op.id)
      case 'vote':
        return inner.vote(op.pollId, op.optionIndex)
      case 'sendMessage':
        return inner.sendMessage(op.content, op.isAnnouncement)
      case 'updateProfile':
        return inner.updateProfile(op.patch)
      case 'updateMess':
        return inner.updateMess(op.patch)
    }
  })

  return offline
}

let instance: Backend | null = null

const DEMO_KEY = 'mm_force_demo'
const DEMO_AUTOSTART = 'mm_demo_autostart'

/** A reviewer can open the demo from the live sign-in screen, without an account. */
export function isDemoRequested(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return (
      new URLSearchParams(window.location.search).get('demo') === '1' ||
      window.localStorage.getItem(DEMO_KEY) === '1'
    )
  } catch {
    return false
  }
}

export function enterDemoMode(): void {
  try {
    window.localStorage.setItem(DEMO_KEY, '1')
    window.sessionStorage.setItem(DEMO_AUTOSTART, '1')
  } catch {
    // Private mode: the query string still switches the backend.
  }
  const next = new URL(window.location.href)
  next.searchParams.set('demo', '1')
  next.hash = '#/signin'
  window.location.assign(next.toString())
}

export function exitDemoMode(): void {
  try {
    window.localStorage.removeItem(DEMO_KEY)
    window.sessionStorage.removeItem(DEMO_AUTOSTART)
  } catch {
    // Nothing to clear.
  }
  const next = new URL(window.location.href)
  next.searchParams.delete('demo')
  next.hash = '#/signin'
  window.location.assign(next.toString())
}

/** Consumed once, so signing out of the demo does not immediately sign back in. */
export function consumeDemoAutostart(): boolean {
  try {
    if (window.sessionStorage.getItem(DEMO_AUTOSTART) !== '1') return false
    window.sessionStorage.removeItem(DEMO_AUTOSTART)
    return true
  } catch {
    return false
  }
}

export function getBackend(): Backend {
  if (instance) return instance
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (url && key && !isDemoRequested()) {
    instance = createOfflineBackend(createSupabaseBackend(url, key))
    return instance
  }
  // Demo data is a reviewer tool, not a silent fallback. It still starts on its
  // own in development, but a production build with no Supabase keys must not
  // dress itself up as a working mess: it says what the deploy is missing.
  if (isDemoRequested() || !import.meta.env.PROD) {
    instance = createDemoBackend()
    return instance
  }
  throw new Error(
    'MessGuild is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for this deployment.',
  )
}

export type { FixedUtility, Poll }
