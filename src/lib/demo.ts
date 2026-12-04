import type {
  AdminAuditEntry,
  AppSettings,
  PlatformSuspension,
  AdminOverview,
  BazarDuty,
  BazarExpense,
  ContentReport,
  CycleTotals,
  DailyMeal,
  DepositRequest,
  DuesSettlement,
  LedgerRow,
  FixedUtility,
  GameInvite,
  GameLobby,
  GameRoom,
  GameType,
  GuildLook,
  GuildLookPoll,
  JoinRequest,
  LiveChange,
  ManagerTerm,
  MemberDeposit,
  MemberRequest,
  Mess,
  MessBan,
  MessChallenge,
  MessMember,
  MessMessage,
  MonthlyCycle,
  PlatformAnnouncement,
  PlatformEvent,
  Poll,
  PollVote,
  Profile,
  Role,
  Workspace,
} from './types'
import type {
  AnnouncementInput,
  Backend,
  BazarInput,
  DayMealInput,
  DepositInput,
  DepositRequestInput,
  DutyInput,
  GamePatch,
  MealInput,
  PlatformEventInput,
  PollInput,
  SettlementInput,
  SettlementRecordInput,
  UtilityInput,
} from './backend'
import { managerWinner, pollProgress, removalVerdict } from './governance'
import { applyMove, createLudo, skipTurn, type LudoState } from './games/ludo'
import { closeRoom, leaveRoom, roomStaleReason } from './games/rooms'
import { playBall, type HandCricketState } from './games/handCricket'
import {
  createThief,
  dealThiefRoles,
  pickProblem,
  resolveThief,
  THIEF_HURRY_AFTER,
  THIEF_MAX_PLAYERS,
  THIEF_MIN_PLAYERS,
  type ThiefAction,
  type ThiefRole,
  type ThiefState,
} from './games/thief'
import { round2 } from './calc'
import { monthLabelFor, todayISO } from './format'

/** Mess-vs-mess code that the demo's rival mess has open. */
export const DEMO_RIVAL_CODE = 'RVAL42'
const DEMO_SETTINGS: AppSettings = { chat_enabled: true, games_enabled: true, challenges_enabled: true, notice: '', notice_tone: 'info' }
const DEMO_RIVAL_DELAY = 8000

const STORAGE_KEY = 'messguild.demo.v1'
const DEMO_MONTH = monthLabelFor(new Date())

interface DemoState {
  signedIn: boolean
  profile: Profile
  mess: Mess
  members: MessMember[]
  cycles: MonthlyCycle[]
  meals: DailyMeal[]
  bazar: BazarExpense[]
  utilities: FixedUtility[]
  deposits: MemberDeposit[]
  duty: BazarDuty[]
  polls: Poll[]
  votes: PollVote[]
  messages: MessMessage[]
  games: GameRoom[]
  leaderboard: { id: string; name: string; guild_points: number; guild_emblem: string; guild_banner: string }[]
  requests: MemberRequest[]
  bans: MessBan[]
  managerTerms: ManagerTerm[]
  depositRequests: DepositRequest[]
  settlements: DuesSettlement[]
  joinRequests?: JoinRequest[]
  /** Guild appearance votes (migration 012). */
  lookPolls?: GuildLookPoll[]
  /** Mess-vs-mess challenges (migration 012). */
  challenges?: MessChallenge[]
  /** Owner controls (migration 021). */
  appSettings?: AppSettings
  suspensions?: PlatformSuspension[]
  audit?: AdminAuditEntry[]
  /** Play launch (migration 013). */
  blocks?: string[]
  reports?: ContentReport[]
  proRequests?: { note: string; at: string; status?: 'new' | 'granted' | 'declined' }[]
  /** Platform owner console (migration 014). */
  announcements?: PlatformAnnouncement[]
  events?: PlatformEvent[]
  /** Lobbies and invites (migration 018). */
  lobbies?: GameLobby[]
  invites?: GameInvite[]
  /** Fair play (016): Dhaka dates of paid game wins, for the five-a-day cap. */
  payouts?: string[]
  /** Mess Thief secrets, kept out of the room the way the server keeps them. */
  thief?: Record<string, { roles: Record<string, ThiefRole>; actions: ThiefAction[] }>
  /** Hidden Hand Cricket picks per room and ball slot. */
  cricketPicks?: Record<string, Record<string, number>>
}

const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`

function isoAt(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString()
}

function daysFromToday(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const BASE_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

interface PersonSeed {
  id: string
  name: string
  email: string
  role: Role
  frame: string
  isPro: boolean
  xp: number
  breakfast: number
  lunch: number
  dinner: number
}

const people: PersonSeed[] = [
  { id: 'u-abir', name: 'Abir Hossain', email: 'abir@messguild.app', role: 'admin', frame: 'ring', isPro: false, xp: 340, breakfast: 1, lunch: 1, dinner: 1 },
  { id: 'u-rakib', name: 'Rakib Hasan', email: 'rakib@messguild.app', role: 'manager', frame: 'gold', isPro: false, xp: 260, breakfast: 0.5, lunch: 1, dinner: 1 },
  { id: 'u-tanvir', name: 'Tanvir Ahmed', email: 'tanvir@messguild.app', role: 'member', frame: 'neon', isPro: false, xp: 180, breakfast: 1, lunch: 1, dinner: 1 },
  { id: 'u-sajid', name: 'Sajid Karim', email: 'sajid@messguild.app', role: 'member', frame: 'ring', isPro: false, xp: 120, breakfast: 0.5, lunch: 1, dinner: 1 },
  { id: 'u-nayeem', name: 'Nayeem Chowdhury', email: 'nayeem@messguild.app', role: 'member', frame: 'flame', isPro: false, xp: 90, breakfast: 1, lunch: 1, dinner: 1 },
]

function seedMonth(
  month: string,
  cycleId: string,
  dayCount: number,
  bazarSpec: { day: number; buyer: string; amount: number; items: string; status?: 'approved' | 'pending' }[],
  utilitySpec: { title: string; amount: number }[],
  depositSpec: { user: string; amount: number }[],
): { meals: DailyMeal[]; bazar: BazarExpense[]; utilities: FixedUtility[]; deposits: MemberDeposit[] } {
  const meals: DailyMeal[] = []
  for (let day = 1; day <= dayCount; day += 1) {
    const date = isoAt(month, day)
    const weekday = new Date(`${date}T12:00:00`).getDay()
    people.forEach((person) => {
      const skipDinner = weekday === 5 && person.id === 'u-tanvir' ? 0 : person.dinner
      meals.push({
        id: `meal-${cycleId}-${person.id}-${day}`,
        cycle_id: cycleId,
        user_id: person.id,
        date,
        breakfast: person.breakfast,
        lunch: person.lunch,
        dinner: skipDinner,
        guest_meals: weekday === 5 && person.id === 'u-abir' ? 2 : 0,
      })
    })
  }

  const bazar: BazarExpense[] = bazarSpec.map((entry) => ({
    id: `bazar-${cycleId}-${entry.day}-${entry.buyer}`,
    cycle_id: cycleId,
    buyer_id: entry.buyer,
    amount: entry.amount,
    items_summary: entry.items,
    expense_date: isoAt(month, entry.day),
    status: entry.status ?? 'approved',
    voided_at: null,
    voided_by: null,
    void_reason: '',
  }))

  const utilities: FixedUtility[] = utilitySpec.map((entry) => ({
    id: `util-${cycleId}-${entry.title}`,
    cycle_id: cycleId,
    title: entry.title,
    total_amount: entry.amount,
    split_type: 'equal',
  }))

  const deposits: MemberDeposit[] = depositSpec.map((entry) => ({
    id: `dep-${cycleId}-${entry.user}`,
    cycle_id: cycleId,
    user_id: entry.user,
    amount: entry.amount,
    paid_date: isoAt(month, Math.min(5, dayCount)),
    note: 'Monthly deposit',
    method: 'bkash',
    reference: '',
    proof_path: null,
    voided_at: null,
    voided_by: null,
    void_reason: '',
  }))

  return { meals, bazar, utilities, deposits }
}

// Sample owner-console content so the dashboard feed is visible in demo mode.
function demoAnnouncements(): PlatformAnnouncement[] {
  return [
    {
      id: 'announcement-launch',
      title: 'MessGuild is free while we launch',
      body: 'Pro tools are open to every mess during the early-access period. No payment, no trial timer — just tell us how it goes.',
      audience: 'everyone',
      mess_id: null,
      pinned: true,
      published: true,
      created_at: hoursAgo(30),
    },
    {
      id: 'announcement-leaderboard',
      title: 'Weekly guild points reset on Sunday',
      body: 'This week’s guild points close at midnight on Sunday. Finish your matches before then.',
      audience: 'everyone',
      mess_id: null,
      pinned: false,
      published: true,
      created_at: hoursAgo(8),
    },
  ]
}

function demoEvents(): PlatformEvent[] {
  return [
    {
      id: 'event-ludo-cup',
      title: 'Inter-mess Ludo Cup',
      description: 'Open to every mess. Bring a team of four and play for the season badge.',
      starts_at: `${daysFromToday(5)}T20:00:00.000Z`,
      ends_at: `${daysFromToday(5)}T23:00:00.000Z`,
      location: 'Online — MessGuild app',
      mess_id: null,
      published: true,
      created_at: hoursAgo(12),
    },
  ]
}

function seedState(): DemoState {
  const currentCycleId = `cycle-${DEMO_MONTH}`
  const previousDate = new Date()
  previousDate.setMonth(previousDate.getMonth() - 1)
  const previousMonth = monthLabelFor(previousDate)
  const previousCycleId = `cycle-${previousMonth}`
  const dayCount = new Date().getDate()

  const current = seedMonth(
    DEMO_MONTH,
    currentCycleId,
    dayCount,
    [
      { day: 1, buyer: 'u-rakib', amount: 1650, items: 'Rice 10kg, soybean oil 2L' },
      { day: 2, buyer: 'u-abir', amount: 720, items: 'Vegetables, eggs, milk' },
      { day: 4, buyer: 'u-tanvir', amount: 2380, items: 'Chicken 4kg, spices' },
      { day: 6, buyer: 'u-sajid', amount: 1980, items: 'Fish, potatoes, onions' },
      { day: 8, buyer: 'u-nayeem', amount: 1420, items: 'Beef 2kg, ginger, garlic' },
      { day: 10, buyer: 'u-abir', amount: 860, items: 'Tea, sugar, biscuits, cleaning' },
      { day: 12, buyer: 'u-rakib', amount: 1540, items: 'Rice 8kg, dal 2kg, salt' },
      { day: 14, buyer: 'u-tanvir', amount: 2240, items: 'Chicken, vegetables, eggs' },
      { day: 16, buyer: 'u-sajid', amount: 1290, items: 'Fish, oil, spices' },
      { day: 18, buyer: 'u-nayeem', amount: 1760, items: 'Beef, onions, potatoes' },
      { day: 20, buyer: 'u-abir', amount: 1660, items: 'Groceries, gas cylinder refill' },
      { day: Math.max(dayCount - 1, 21), buyer: 'u-sajid', amount: 640, items: 'Milk, bread, tea', status: 'pending' },
    ],
    [
      { title: 'Cook / Maid', amount: 6000 },
      { title: 'Electricity', amount: 2400 },
      { title: 'Gas', amount: 1500 },
      { title: 'Wi-Fi', amount: 1200 },
    ],
    [
      { user: 'u-abir', amount: 6000 },
      { user: 'u-rakib', amount: 5500 },
      { user: 'u-tanvir', amount: 5000 },
      { user: 'u-sajid', amount: 4500 },
      { user: 'u-nayeem', amount: 4000 },
    ],
  )

  const previous = seedMonth(
    previousMonth,
    previousCycleId,
    28,
    [
      { day: 2, buyer: 'u-rakib', amount: 1700, items: 'Rice, oil, dal' },
      { day: 5, buyer: 'u-abir', amount: 1450, items: 'Chicken, vegetables' },
      { day: 9, buyer: 'u-tanvir', amount: 2150, items: 'Fish, beef, spices' },
      { day: 13, buyer: 'u-sajid', amount: 1600, items: 'Groceries, eggs, milk' },
      { day: 18, buyer: 'u-nayeem', amount: 1250, items: 'Vegetables, oil' },
      { day: 23, buyer: 'u-abir', amount: 1900, items: 'Rice 10kg, gas refill' },
    ],
    [
      { title: 'Cook / Maid', amount: 6000 },
      { title: 'Electricity', amount: 2650 },
      { title: 'Gas', amount: 1500 },
      { title: 'Wi-Fi', amount: 1200 },
    ],
    [
      { user: 'u-abir', amount: 6000 },
      { user: 'u-rakib', amount: 6000 },
      { user: 'u-tanvir', amount: 5500 },
      { user: 'u-sajid', amount: 5000 },
      { user: 'u-nayeem', amount: 4500 },
    ],
  )

  const profiles = people.map<Profile>((person) => ({
    id: person.id,
    full_name: person.name,
    email: person.email,
    avatar_url: null,
    is_pro: person.isPro,
    xp_points: person.xp,
    avatar_frame: person.frame,
    frame_unlocked_until: null,
  }))

  const members: MessMember[] = people.map((person, index) => ({
    id: `member-${person.id}`,
    mess_id: 'mess-chittagong',
    user_id: person.id,
    role: person.role,
    status: 'active',
    joined_at: new Date(Date.now() - (90 - index * 5) * 86400_000).toISOString(),
    display_name: '',
    avatar_url: null,
    profile: profiles[index],
  }))

  const games: GameRoom[] = [
    {
      id: 'game-welcome',
      mess_id: 'mess-chittagong',
      game_type: 'chess',
      code: 'CHS7QK',
      state: { fen: BASE_FEN, history: [], lastMove: null, orientation: 'white' },
      status: 'active',
      winner_user_id: null,
      points_awarded: false,
      created_by: 'u-rakib',
      created_at: hoursAgo(26),
      updated_at: hoursAgo(26),
    },
  ]

  return {
    signedIn: false,
    profile: profiles[0],
    announcements: demoAnnouncements(),
    events: demoEvents(),
    mess: {
      id: 'mess-chittagong',
      name: 'Chittagong Boys Mess',
      invite_code: 'MM7K2Q',
      currency_symbol: '৳',
      guild_banner_url: null,
      guild_banner: 'midnight',
      guild_emblem: '🦅',
      guild_points: 1840,
      is_pro_mess: false,
      meal_lock_hour: 22,
      created_by: 'u-abir',
    },
    members,
    cycles: [
      { id: currentCycleId, mess_id: 'mess-chittagong', month_label: DEMO_MONTH, status: 'open' },
      { id: previousCycleId, mess_id: 'mess-chittagong', month_label: previousMonth, status: 'closed' },
    ],
    meals: [...current.meals, ...previous.meals],
    bazar: [...current.bazar, ...previous.bazar],
    utilities: [...current.utilities, ...previous.utilities],
    deposits: [...current.deposits, ...previous.deposits],
    duty: [
      {
        id: 'duty-1',
        mess_id: 'mess-chittagong',
        assigned_user_id: 'u-nayeem',
        scheduled_date: daysFromToday(-1),
        market_route_notes: 'Karwan Bazar — vegetables wing',
        shopping_list: ['Vegetables', 'Onions', 'Eggs'],
        status: 'completed',
      },
      {
        id: 'duty-2',
        mess_id: 'mess-chittagong',
        assigned_user_id: 'u-rakib',
        scheduled_date: todayISO(),
        market_route_notes: 'New Market — enter from Gate 2, ask for Rahim Bhai',
        shopping_list: ['Rice 10kg', 'Chicken 3kg', 'Cooking oil 2L', 'Vegetables'],
        status: 'upcoming',
      },
      {
        id: 'duty-3',
        mess_id: 'mess-chittagong',
        assigned_user_id: 'u-abir',
        scheduled_date: daysFromToday(1),
        market_route_notes: 'Karwan Bazar — start 8:30 AM, fish section first',
        shopping_list: ['Rice 10kg', 'Chicken 3kg', 'Vegetables', 'Eggs 2 dozen', 'Cooking oil 2L'],
        status: 'upcoming',
      },
      {
        id: 'duty-4',
        mess_id: 'mess-chittagong',
        assigned_user_id: 'u-tanvir',
        scheduled_date: daysFromToday(3),
        market_route_notes: 'Shantinagar Bazar — weekly spices run',
        shopping_list: ['Spices', 'Dal 2kg', 'Salt', 'Tea'],
        status: 'upcoming',
      },
    ],
    polls: [
      {
        id: 'poll-1',
        mess_id: 'mess-chittagong',
        question: 'Friday Special Menu: Beef vs. Chicken Biryani?',
        options: ['Beef Tehari', 'Chicken Biryani', 'Kacchi Biryani'],
        closes_at: new Date(Date.now() + 2 * 86400_000).toISOString(),
        created_by: 'u-rakib',
        created_at: hoursAgo(20),
        kind: 'general',
        target_user_id: null,
        candidate_ids: [],
        quorum: 0.8,
        result_applied: false,
      },
      {
        id: 'poll-2',
        mess_id: 'mess-chittagong',
        question: 'Approve Cook Salary Hike (৳6,000 → ৳6,800)?',
        options: ['Approve', 'Reject', 'Discuss at meeting'],
        closes_at: new Date(Date.now() + 3 * 86400_000).toISOString(),
        created_by: 'u-abir',
        created_at: hoursAgo(6),
        kind: 'general',
        target_user_id: null,
        candidate_ids: [],
        quorum: 0.8,
        result_applied: false,
      },
    ],
    requests: [
      {
        id: 'request-1',
        mess_id: 'mess-chittagong',
        user_id: 'u-nayeem',
        member_id: 'member-u-nayeem',
        kind: 'leave',
        status: 'pending',
        note: 'Moving to a new city next month.',
        decided_by: null,
        decided_at: null,
        created_at: hoursAgo(14),
      },
    ],
    bans: [],
    managerTerms: [
      {
        id: 'term-1',
        mess_id: 'mess-chittagong',
        user_id: 'u-rakib',
        starts_on: isoAt(DEMO_MONTH, 1),
        ends_on: null,
        note: 'Elected by member vote',
        created_by: 'u-abir',
        created_at: hoursAgo(24 * 20),
      },
    ],
    depositRequests: [
      {
        id: 'deposit-request-1',
        cycle_id: currentCycleId,
        user_id: 'u-tanvir',
        amount: 2000,
        paid_date: todayISO(),
        note: 'Cash handed to Rakib before bazar',
        method: 'cash',
        reference: '',
        proof_path: null,
        status: 'pending',
        requested_by: 'u-tanvir',
        decided_by: null,
        decided_at: null,
        created_at: hoursAgo(4),
      },
    ],
    settlements: [
      {
        id: 'settlement-1',
        mess_id: 'mess-chittagong',
        cycle_id: previousCycleId,
        user_id: 'u-nayeem',
        amount: 500,
        direction: 'member_to_mess',
        paid_date: daysFromToday(-2),
        method: 'bkash',
        reference: 'BKA8812',
        proof_path: null,
        note: 'Paid the rest of last month after the cycle closed',
        status: 'approved',
        requested_by: 'u-nayeem',
        decided_by: 'u-rakib',
        decided_at: hoursAgo(40),
        decision_note: 'Seen on the manager bKash statement',
        created_at: hoursAgo(44),
      },
      {
        id: 'settlement-2',
        mess_id: 'mess-chittagong',
        cycle_id: previousCycleId,
        user_id: 'u-abir',
        amount: 800,
        direction: 'member_to_mess',
        paid_date: todayISO(),
        method: 'cash',
        reference: '',
        proof_path: null,
        note: 'Late top-up for the closed month',
        status: 'pending',
        requested_by: 'u-abir',
        decided_by: null,
        decided_at: null,
        decision_note: '',
        created_at: hoursAgo(2),
      },
    ],
    votes: [
      { id: 'vote-1', poll_id: 'poll-1', user_id: 'u-abir', option_index: 0 },
      { id: 'vote-2', poll_id: 'poll-1', user_id: 'u-rakib', option_index: 0 },
      { id: 'vote-3', poll_id: 'poll-1', user_id: 'u-tanvir', option_index: 1 },
      { id: 'vote-4', poll_id: 'poll-1', user_id: 'u-sajid', option_index: 2 },
      { id: 'vote-5', poll_id: 'poll-1', user_id: 'u-nayeem', option_index: 1 },
      { id: 'vote-6', poll_id: 'poll-2', user_id: 'u-rakib', option_index: 0 },
      { id: 'vote-7', poll_id: 'poll-2', user_id: 'u-tanvir', option_index: 0 },
      { id: 'vote-8', poll_id: 'poll-2', user_id: 'u-sajid', option_index: 2 },
    ],
    messages: [
      {
        id: 'msg-1',
        mess_id: 'mess-chittagong',
        user_id: 'u-rakib',
        content: 'Water supply maintenance this Saturday 10 AM–1 PM. Please store water on Friday night.',
        is_announcement: true,
        created_at: hoursAgo(2),
      },
      {
        id: 'msg-2',
        mess_id: 'mess-chittagong',
        user_id: 'u-abir',
        content: 'Bazar duty list for tomorrow is up — check the roster tab. 🛒',
        is_announcement: false,
        created_at: hoursAgo(3),
      },
      {
        id: 'msg-3',
        mess_id: 'mess-chittagong',
        user_id: 'u-nayeem',
        content: 'Dinner tonight at 9:30, cook is making khichuri 🍲',
        is_announcement: false,
        created_at: hoursAgo(5),
      },
      {
        id: 'msg-4',
        mess_id: 'mess-chittagong',
        user_id: 'u-sajid',
        content: "I'll bring eggs from New Market in the morning.",
        is_announcement: false,
        created_at: hoursAgo(7),
      },
      {
        id: 'msg-5',
        mess_id: 'mess-chittagong',
        user_id: 'u-tanvir',
        content: 'Who finished the last of the milk? 😤',
        is_announcement: false,
        created_at: hoursAgo(9),
      },
      {
        id: 'msg-6',
        mess_id: 'mess-chittagong',
        user_id: 'u-abir',
        content: 'November cycle closes on the 30th. Please clear your dues before settlement.',
        is_announcement: true,
        created_at: hoursAgo(26),
      },
    ],
    games,
    leaderboard: [
      { id: 'mess-greenview', name: 'Green View Boys', guild_points: 2140, guild_emblem: '🌿', guild_banner: 'hills' },
      { id: 'mess-chittagong', name: 'Chittagong Boys Mess', guild_points: 1840, guild_emblem: '🦅', guild_banner: 'midnight' },
      { id: 'mess-mirpur', name: 'Mirpur Warriors', guild_points: 1675, guild_emblem: '⚡', guild_banner: 'stadium' },
      { id: 'mess-sylhet', name: 'Sylhet Spice House', guild_points: 1420, guild_emblem: '🍛', guild_banner: 'sunrise' },
      { id: 'mess-dhaka', name: 'Dhaka Dreamers', guild_points: 1195, guild_emblem: '🌙', guild_banner: 'royal' },
      { id: 'mess-uttara', name: 'Uttara United', guild_points: 980, guild_emblem: '🛡️', guild_banner: 'midnight' },
    ],
  }
}

/** Older demo snapshots predate governance and the ledger; fill the gaps. */
function normalize(parsed: DemoState): DemoState {
  return {
    ...parsed,
    announcements: parsed.announcements ?? demoAnnouncements(),
    events: parsed.events ?? demoEvents(),
    members: (parsed.members ?? []).map((member) => ({
      ...member,
      display_name: member.display_name ?? '',
      avatar_url: member.avatar_url ?? null,
    })),
    bazar: (parsed.bazar ?? []).map((row) => ({
      ...row,
      voided_at: row.voided_at ?? null,
      voided_by: row.voided_by ?? null,
      void_reason: row.void_reason ?? '',
    })),
    deposits: (parsed.deposits ?? []).map((row) => ({
      ...row,
      voided_at: row.voided_at ?? null,
      voided_by: row.voided_by ?? null,
      void_reason: row.void_reason ?? '',
    })),
    settlements: parsed.settlements ?? [],
    lookPolls: parsed.lookPolls ?? [
      {
        id: 'look-poll-welcome',
        mess_id: parsed.mess.id,
        options: [
          { banner: parsed.mess.guild_banner, emblem: parsed.mess.guild_emblem },
          { banner: 'sunrise', emblem: '🔥' },
          { banner: 'royal', emblem: '🐉' },
        ],
        closes_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        created_by: parsed.profile.id,
        created_at: new Date().toISOString(),
        applied: false,
        result_index: null,
        votes: [],
      },
    ],
    challenges: parsed.challenges ?? [],
    polls: (parsed.polls ?? []).map((poll) => ({
      ...poll,
      kind: poll.kind ?? 'general',
      target_user_id: poll.target_user_id ?? null,
      candidate_ids: poll.candidate_ids ?? [],
      quorum: Number(poll.quorum ?? 0.8),
      result_applied: Boolean(poll.result_applied),
    })),
    requests: parsed.requests ?? [],
    bans: parsed.bans ?? [],
    managerTerms: parsed.managerTerms ?? [],
    depositRequests: parsed.depositRequests ?? [],
  }
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState
      if (parsed?.mess?.id && parsed.profile?.id) return normalize(parsed)
    }
  } catch {
    /* ignore corrupt demo state */
  }
  const seeded = seedState()
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
  } catch {
    /* storage may be unavailable */
  }
  return seeded
}

export function createDemoBackend(): Backend {
  const state = load()

  /** Pays +25 guild points and +10 XP to the demo player, five wins a day at most. */
  const payDemo = (room: GameRoom, winners: string[]): boolean => {
    const today = todayISO()
    state.payouts = state.payouts ?? []
    if (state.payouts.filter((day) => day === today).length >= 5) return false
    state.payouts.push(today)
    state.mess.guild_points += 25
    if (winners.includes(state.profile.id)) {
      state.profile.xp_points += 10
      const member = state.members.find((entry) => entry.user_id === state.profile.id)
      if (member) member.profile = state.profile
    }
    room.points_awarded = true
    syncLeaderboardRow()
    return true
  }

  type ThiefSecretStore = { roles: Record<string, ThiefRole>; actions: ThiefAction[] }

  /** Records one pick in the demo's secret ledger and marks the player as acted. */
  const recordThief = (secret: ThiefSecretStore, game: ThiefState, user: string, pick: string | null): ThiefState => {
    secret.actions = secret.actions.filter(
      (action) => !(action.user === user && action.round === game.round && action.phase === game.phase),
    )
    secret.actions.push({ round: game.round, phase: game.phase as 'night' | 'day', user, target: pick, at: Date.now() })
    return game.acted.includes(user) ? game : { ...game, acted: [...game.acted, user] }
  }

  /**
   * The other demo members stand in for mates on their own phones. A thief
   * steals from a random non-thief, the Police checks someone, Mates sleep; by
   * day everyone votes at random. Once the demo player is out they keep playing
   * to the end, so a knocked-out player still sees how it finishes.
   */
  const playThiefBots = (secret: ThiefSecretStore, start: ThiefState): ThiefState => {
    const me = state.profile.id
    let game = start
    for (let guard = 0; guard < 40 && game.phase !== 'finished'; guard += 1) {
      if (game.alive.includes(me) && !game.acted.includes(me)) break
      for (const bot of game.alive) {
        if (bot === me || game.acted.includes(bot)) continue
        const role = secret.roles[bot]
        const options = game.alive.filter(
          (id) => id !== bot && !(game.phase === 'night' && role === 'thief' && secret.roles[id] === 'thief'),
        )
        const pick =
          game.phase === 'night' && role === 'mate' ? null : (options[Math.floor(Math.random() * options.length)] ?? null)
        game = recordThief(secret, game, bot, pick)
      }
      if (game.acted.length < game.alive.length) break
      game = resolveThief(game, secret.roles, secret.actions)
    }
    return game
  }

  const settleThief = (room: GameRoom, game: ThiefState, roles: Record<string, ThiefRole>) => {
    let next = game
    if (next.phase === 'finished' && next.paid === undefined && next.winner) {
      const winners = Object.keys(roles).filter((id) =>
        next.winner === 'thieves' ? roles[id] === 'thief' : roles[id] !== 'thief',
      )
      next = { ...next, paid: payDemo(room, winners) }
    }
    room.state = next as unknown as Record<string, unknown>
    room.status = next.phase === 'finished' ? 'finished' : 'active'
    room.updated_at = new Date().toISOString()
  }

  let liveListener: ((change: LiveChange) => void) | null = null
  const ping = (table: string) => liveListener?.({ table, eventType: 'UPDATE', row: null, oldRow: null })
  const demoAudit = (action: string, targetType: string, targetId: string, summary: Record<string, unknown>) => {
    state.audit = [
      { id: uid('audit'), actor_name: state.profile.full_name, action, target_type: targetType, target_id: targetId, summary, created_at: new Date().toISOString() },
      ...(state.audit ?? []),
    ].slice(0, 100)
  }

  // ---- Demo helpers for challenge codes (019) ----
  const checkDemoTeam = (team: string[]) => {
    if (team.length !== 2 || new Set(team).size !== 2) throw new Error('Pick exactly two different mates for your team.')
    const active = state.members.filter((member) => member.status === 'active' && member.mess_id === state.mess.id)
    if (team.some((id) => !active.some((member) => member.user_id === id))) {
      throw new Error('Every player on your team must be an active member of your own mess.')
    }
  }
  const demoMateName = (id: string) => {
    const member = state.members.find((entry) => entry.user_id === id)
    return member?.display_name?.trim() || member?.profile.full_name || 'Mate'
  }
  const demoRival = () => {
    const row = state.leaderboard.find((entry) => entry.id !== state.mess.id)
    const id = row?.id ?? 'mess-rival'
    return {
      id,
      name: row?.name ?? 'Rival Mess',
      players: [
        { user_id: `${id}-1`, name: 'Rival captain' },
        { user_id: `${id}-2`, name: 'Rival mate' },
      ],
    }
  }
  const demoChallengeCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let code = ''
    for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)]
    return code
  }
  const demoChallengeRoom = (
    challengeId: string,
    seats: (string | null)[],
    players: { user_id: string; name: string }[],
    opponentMessId: string,
  ): GameRoom => {
    const look = {
      ...createLudo(seats),
      challengeId,
      opponentMessId,
      rosters: Object.fromEntries(players.map((player) => [player.user_id, player.name])),
    }
    const room: GameRoom = {
      id: uid('game'),
      mess_id: state.mess.id,
      game_type: 'ludo',
      code: demoChallengeCode(),
      state: look as unknown as Record<string, unknown>,
      status: 'active',
      winner_user_id: null,
      points_awarded: false,
      created_by: state.profile.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    state.games.unshift(room)
    return room
  }
  /** The demo rival takes up any of your codes a few seconds after you open it. */
  const rivalAcceptsWaitingCodes = () => {
    let changed = false
    for (const challenge of state.challenges ?? []) {
      if (challenge.status !== 'open' || challenge.opponent_mess_id || challenge.challenger_mess_id !== state.mess.id) continue
      if (Date.now() - Date.parse(challenge.created_at) < DEMO_RIVAL_DELAY) continue
      if (challenge.expires_at && Date.parse(challenge.expires_at) <= Date.now()) continue
      const rival = demoRival()
      const team = challenge.challenger_team.map((player) => player.user_id)
      challenge.opponent_mess_id = rival.id
      challenge.opponent_mess_name = rival.name
      challenge.opponent_team = rival.players
      challenge.status = 'active'
      challenge.room = demoChallengeRoom(challenge.id, [team[0], null, team[1], null], [...challenge.challenger_team, ...rival.players], rival.id)
      changed = true
    }
    if (changed) persist()
  }

  const lobbySize = (game: GameLobby['game_type'], mode: GameLobby['mode']) =>
    game === 'ludo' ? (mode === 'duo' ? [2, 1] : [4, 1]) : game === 'thief' ? [7, 5] : game === 'chess' ? [2, 2] : [2, 1]

  // A demo mate asks the demo player for a cricket match, so the bell has
  // something to show. Cricket, because demo mates really play it.
  const seedLobbies = () => {
    if (state.lobbies) return
    const mate = state.members.find((member) => member.user_id !== state.profile.id && member.status === 'active')
    state.lobbies = []
    state.invites = []
    if (!mate) return
    const now = new Date()
    const lobby: GameLobby = {
      id: uid('lobby'),
      mess_id: state.mess.id,
      game_type: 'hand_cricket',
      mode: 'squad',
      visibility: 'invite',
      host_id: mate.user_id,
      players: [mate.user_id],
      max_players: 2,
      min_players: 1,
      code: Math.random().toString(36).slice(2, 8).toUpperCase(),
      status: 'open',
      room_id: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
    }
    state.lobbies.push(lobby)
    state.invites.push({
      id: uid('invite'),
      lobby_id: lobby.id,
      mess_id: state.mess.id,
      from_user: mate.user_id,
      to_user: state.profile.id,
      status: 'pending',
      created_at: now.toISOString(),
    })
  }

  const persist = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      /* ignore */
    }
  }

  const activeCycle = (): MonthlyCycle =>
    state.cycles.find((cycle) => cycle.status === 'open') ?? state.cycles[state.cycles.length - 1]

  const myRole = (): Role => state.members.find((member) => member.user_id === state.profile.id)?.role ?? 'member'
  const isManager = () => ['admin', 'manager'].includes(myRole())

  const syncLeaderboardRow = () => {
    const row = state.leaderboard.find((entry) => entry.id === state.mess.id)
    if (row) {
      row.name = state.mess.name
      row.guild_points = state.mess.guild_points
      row.guild_emblem = state.mess.guild_emblem
      row.guild_banner = state.mess.guild_banner
    } else {
      state.leaderboard.push({
        id: state.mess.id,
        name: state.mess.name,
        guild_points: state.mess.guild_points,
        guild_emblem: state.mess.guild_emblem,
        guild_banner: state.mess.guild_banner,
      })
    }
    state.leaderboard.sort((a, b) => b.guild_points - a.guild_points)
  }

  const buildWorkspace = (): Workspace => ({
    profile: state.profile,
    mess: state.mess,
    members: state.members,
    cycles: state.cycles,
    meals: state.meals,
    bazar: state.bazar,
    utilities: state.utilities,
    deposits: state.deposits,
    duty: state.duty,
    polls: state.polls,
    votes: state.votes,
    messages: state.messages,
    games: state.games,
    leaderboard: state.leaderboard.map((row) => ({ ...row, is_own: row.id === state.mess.id })),
    requests: state.requests,
    bans: state.bans,
    managerTerms: state.managerTerms,
    depositRequests: state.depositRequests,
    settlements: state.settlements,
    joinRequests: state.joinRequests ?? [],
    announcements: state.announcements ?? [],
    events: state.events ?? [],
    lobbies: (state.lobbies ?? []).filter((lobby) => Date.now() - new Date(lobby.updated_at).getTime() < 60 * 60 * 1000),
    invites: state.invites ?? [],
  })

  const resetIfNeeded = () => {
    if (!state.members.some((member) => member.user_id === state.profile.id)) {
      state.members.push({
        id: uid('member'),
        mess_id: state.mess.id,
        user_id: state.profile.id,
        role: 'admin',
        status: 'active',
        joined_at: new Date().toISOString(),
        display_name: '',
        avatar_url: null,
        profile: state.profile,
      })
    }
  }

  return {
    mode: 'demo',

    async currentUser() {
      return state.signedIn ? state.profile : null
    },

    async signInWithGoogle() {
      state.signedIn = true
      persist()
    },

    async signInWithEmail() {
      state.signedIn = true
      persist()
    },

    async signInDemo() {
      state.signedIn = true
      persist()
    },

    async signOut() {
      state.signedIn = false
      persist()
    },

    // The demo workspace lives in one browser and has no server to broadcast
    // from, so there is nothing to subscribe to.
    // Lobbies are the exception: demo mates join and start a little later,
    // and the screen has to hear about it.
    subscribe(onChange: (change: LiveChange) => void) {
      liveListener = onChange
      return () => {
        if (liveListener === onChange) liveListener = null
      }
    },

    async loadWorkspace() {
      if (!state.signedIn) return null
      resetIfNeeded()
      seedLobbies()
      for (const lobby of state.lobbies ?? []) {
        if (lobby.status === 'open' && new Date(lobby.expires_at).getTime() < Date.now()) {
          lobby.status = 'expired'
          for (const invite of state.invites ?? []) if (invite.lobby_id === lobby.id && invite.status === 'pending') invite.status = 'expired'
        }
      }
      const mine = state.members.find(
        (member) => member.user_id === state.profile.id && member.status === 'active',
      )
      if (!mine) return null
      return buildWorkspace()
    },

    async createMess(name, currency) {
      const now = new Date()
      const cycleId = uid('cycle')
      state.mess = {
        id: uid('mess'),
        name,
        invite_code: Math.random().toString(36).slice(2, 8).toUpperCase(),
        currency_symbol: currency,
        guild_banner_url: null,
        guild_banner: 'midnight',
        guild_emblem: '🏠',
        guild_points: 0,
        is_pro_mess: false,
        meal_lock_hour: 22,
        created_by: state.profile.id,
      }
      state.members = [
        {
          id: uid('member'),
          mess_id: state.mess.id,
          user_id: state.profile.id,
          role: 'admin',
          status: 'active',
          joined_at: now.toISOString(),
          display_name: '',
          avatar_url: null,
          profile: { ...state.profile, is_pro: state.profile.is_pro },
        },
      ]
      state.cycles = [{ id: cycleId, mess_id: state.mess.id, month_label: monthLabelFor(now), status: 'open' }]
      state.meals = []
      state.bazar = []
      state.utilities = []
      state.deposits = []
      state.duty = []
      state.polls = []
      state.votes = []
      state.messages = []
      state.games = []
      state.requests = []
      state.bans = []
      state.managerTerms = []
      state.depositRequests = []
      state.settlements = []
      state.joinRequests = []
      syncLeaderboardRow()
      persist()
    },

    async joinMess(code): Promise<'joined' | 'requested'> {
      if (code.trim().toUpperCase() !== state.mess.invite_code) {
        throw new Error('Invalid invite code. Ask your mess admin for the 6-character code.')
      }
      const mine = state.members.find((member) => member.user_id === state.profile.id)
      if (mine) {
        mine.status = 'active'
      } else {
        state.members.push({
          id: uid('member'),
          mess_id: state.mess.id,
          user_id: state.profile.id,
          role: 'member',
          status: 'active',
          joined_at: new Date().toISOString(),
          display_name: '',
          avatar_url: null,
          profile: state.profile,
        })
      }
      persist()
      return 'joined'
    },

    async savePushSubscription() {
      // Demo mode has no server to send from; the in-app reminder still works.
    },

    async removePushSubscription() {
      // Nothing stored locally.
    },

    async decideJoinRequest(id, approve) {
      const request = (state.joinRequests ?? []).find((entry) => entry.id === id)
      if (!request) throw new Error('That join request no longer exists.')
      request.status = approve ? 'approved' : 'rejected'
      request.decided_by = state.profile.id
      request.decided_at = new Date().toISOString()
      persist()
    },

    async updateProfile(patch) {
      state.profile = { ...state.profile, ...patch }
      const member = state.members.find((entry) => entry.user_id === state.profile.id)
      if (member) member.profile = state.profile
      persist()
    },

    async requestProAccess(note) {
      state.proRequests = state.proRequests ?? []
      if (state.proRequests.some((entry) => entry.note === (note ?? ''))) return
      state.proRequests.push({ note: note ?? '', at: new Date().toISOString() })
      persist()
    },

    async proRequestStatus() {
      return state.proRequests?.length ? 'new' : null
    },

    async acceptTerms() {
      state.profile.terms_accepted_at = new Date().toISOString()
      persist()
    },

    async deleteAccount() {
      state.signedIn = false
      state.profile.deleted_at = new Date().toISOString()
      persist()
    },

    async reportContent(input) {
      state.reports = state.reports ?? []
      if (
        state.reports.some(
          (entry) =>
            entry.status === 'open' &&
            entry.target_type === input.targetType &&
            entry.target_id === input.targetId,
        )
      ) {
        return
      }
      state.reports.push({
        id: uid('report'),
        mess_id: state.mess.id,
        reporter_id: state.profile.id,
        target_type: input.targetType,
        target_id: input.targetId,
        target_user_id: input.targetUserId ?? null,
        reason: input.reason,
        details: input.details ?? '',
        status: 'open',
        created_at: new Date().toISOString(),
        resolved_by: null,
        resolved_at: null,
      })
      persist()
    },

    async blockUser(userId) {
      state.blocks = state.blocks ?? []
      if (!state.blocks.includes(userId)) state.blocks.push(userId)
      persist()
    },

    async unblockUser(userId) {
      state.blocks = (state.blocks ?? []).filter((id) => id !== userId)
      persist()
    },

    async loadBlocks() {
      return state.blocks ?? []
    },

    async loadReports() {
      return (state.reports ?? [])
        .filter((entry) => entry.status === 'open')
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    },

    async resolveReport(id, action) {
      const report = (state.reports ?? []).find((entry) => entry.id === id)
      if (!report) throw new Error('That report no longer exists.')
      if (action === 'remove' && report.target_type === 'message') {
        state.messages = state.messages.filter((message) => message.id !== report.target_id)
      }
      report.status = action === 'remove' ? 'actioned' : 'dismissed'
      report.resolved_by = state.profile.id
      report.resolved_at = new Date().toISOString()
      persist()
    },

    async updateMess(patch) {
      state.mess = { ...state.mess, ...patch }
      syncLeaderboardRow()
      persist()
    },

    async setMeal(input: MealInput) {
      const cycle = activeCycle()
      const existing = state.meals.find(
        (meal) => meal.cycle_id === cycle.id && meal.user_id === input.userId && meal.date === input.date,
      )
      const value = Math.max(0, Math.round(input.value * 2) / 2)
      if (existing) {
        existing[input.field] = value
      } else {
        state.meals.push({
          id: uid('meal'),
          cycle_id: cycle.id,
          user_id: input.userId,
          date: input.date,
          breakfast: 0,
          lunch: 0,
          dinner: 0,
          guest_meals: 0,
          [input.field]: value,
        })
      }
      persist()
    },

    async setDayMeals(rows: DayMealInput[]) {
      const cycle = activeCycle()
      for (const row of rows) {
        const existing = state.meals.find(
          (meal) => meal.cycle_id === cycle.id && meal.user_id === row.userId && meal.date === row.date,
        )
        const values = {
          breakfast: Math.max(0, Math.round(row.breakfast * 2) / 2),
          lunch: Math.max(0, Math.round(row.lunch * 2) / 2),
          dinner: Math.max(0, Math.round(row.dinner * 2) / 2),
          guest_meals: Math.max(0, Math.round(row.guest_meals * 2) / 2),
        }
        if (existing) Object.assign(existing, values)
        else
          state.meals.push({
            id: uid('meal'),
            cycle_id: cycle.id,
            user_id: row.userId,
            date: row.date,
            ...values,
          })
      }
      persist()
    },

    async addBazar(input: BazarInput) {
      const cycle = activeCycle()
      state.bazar.push({
        id: uid('bazar'),
        cycle_id: cycle.id,
        buyer_id: state.profile.id,
        amount: input.amount,
        items_summary: input.items,
        items: input.itemsList ?? [],
        proof_path: input.proofPath ?? null,
        expense_date: input.date,
        status: isManager() ? 'approved' : 'pending',
        voided_at: null,
        voided_by: null,
        void_reason: '',
      })
      persist()
    },

    async setBazarStatus(id, status) {
      const entry = state.bazar.find((item) => item.id === id)
      if (entry) entry.status = status
      persist()
    },

    async voidBazar(id, reason) {
      const entry = state.bazar.find((item) => item.id === id)
      if (!entry) throw new Error('That bazar entry does not exist.')
      if (!isManager()) throw new Error('Only the mess admin or manager can void a bazar entry.')
      if (entry.voided_at) throw new Error('That entry is already voided.')
      if (!reason.trim()) throw new Error('Give a reason so the record explains itself.')
      entry.voided_at = new Date().toISOString()
      entry.voided_by = state.profile.id
      entry.void_reason = reason.trim()
      persist()
    },

    async addUtility(input: UtilityInput) {
      state.utilities.push({
        id: uid('util'),
        cycle_id: activeCycle().id,
        title: input.title,
        total_amount: input.amount,
        split_type: input.split,
      })
      persist()
    },

    async deleteUtility(id) {
      state.utilities = state.utilities.filter((item) => item.id !== id)
      persist()
    },

    async voidUtility(id, reason) {
      const entry = state.utilities.find((item) => item.id === id)
      if (!entry) throw new Error('That utility does not exist.')
      if (!isManager()) throw new Error('Only the mess admin or manager can void a utility.')
      if (entry.voided_at) throw new Error('That utility is already voided.')
      if (!reason.trim()) throw new Error('Give a reason so the record explains itself.')
      entry.voided_at = new Date().toISOString()
      entry.voided_by = state.profile.id
      entry.void_reason = reason.trim()
      persist()
    },

    async addDeposit(input: DepositInput) {
      state.deposits.push({
        id: uid('dep'),
        cycle_id: activeCycle().id,
        user_id: input.userId,
        amount: input.amount,
        paid_date: input.date,
        note: input.note,
        method: input.method ?? 'cash',
        reference: input.reference ?? '',
        proof_path: input.proofPath ?? null,
        voided_at: null,
        voided_by: null,
        void_reason: '',
      })
      persist()
    },

    async uploadDepositProof(file: File) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('Could not read that receipt file.'))
        reader.readAsDataURL(file)
      })
    },

    async depositProofUrl(path: string) {
      return path
    },

    async voidDeposit(id, reason) {
      const entry = state.deposits.find((item) => item.id === id)
      if (!entry) throw new Error('That payment does not exist.')
      if (!isManager()) throw new Error('Only the mess admin or manager can void a payment.')
      if (entry.voided_at) throw new Error('That payment is already voided.')
      if (!reason.trim()) throw new Error('Give a reason so the record explains itself.')
      entry.voided_at = new Date().toISOString()
      entry.voided_by = state.profile.id
      entry.void_reason = reason.trim()
      persist()
    },

    async setMemberIdentity(patch) {
      const member = state.members.find(
        (entry) => entry.user_id === state.profile.id && entry.status === 'active',
      )
      if (!member) throw new Error('Join a mess before setting a name for it.')
      member.display_name = (patch.displayName ?? '').trim().slice(0, 40)
      if (patch.avatarUrl !== undefined) member.avatar_url = patch.avatarUrl
      persist()
    },

    // The demo has one mess, so this is the same arithmetic `my_ledger()` does
    // in SQL: split the month across everyone who ate or paid in it, then show
    // only the caller's own line.
    async loadLedger(): Promise<LedgerRow[]> {
      const me = state.profile.id
      const membership = state.members.find((entry) => entry.user_id === me)
      if (!membership) return []

      const cycles = [...state.cycles].sort((a, b) => b.month_label.localeCompare(a.month_label))
      return cycles.map((cycle) => {
        const meals = state.meals.filter((row) => row.cycle_id === cycle.id)
        const bazar = state.bazar.filter(
          (row) => row.cycle_id === cycle.id && row.status === 'approved' && !row.voided_at,
        )
        const utilities = state.utilities.filter((row) => row.cycle_id === cycle.id)
        const deposits = state.deposits.filter((row) => row.cycle_id === cycle.id && !row.voided_at)
        const totalMeals = round2(
          meals.reduce(
            (sum, row) => sum + row.breakfast + row.lunch + row.dinner + row.guest_meals,
            0,
          ),
        )
        const totalBazar = round2(bazar.reduce((sum, row) => sum + Number(row.amount), 0))
        const heads =
          new Set([...meals.map((row) => row.user_id), ...deposits.map((row) => row.user_id)]).size || 1
        const myMeals = round2(
          meals
            .filter((row) => row.user_id === me)
            .reduce((sum, row) => sum + row.breakfast + row.lunch + row.dinner + row.guest_meals, 0),
        )
        const mealCost = totalMeals > 0 ? round2(myMeals * (totalBazar / totalMeals)) : 0
        const utilityShare = round2(
          utilities.reduce((sum, row) => sum + Number(row.total_amount), 0) / heads,
        )
        const payable = round2(mealCost + utilityShare)
        const myDeposits = round2(
          deposits.filter((row) => row.user_id === me).reduce((sum, row) => sum + Number(row.amount), 0),
        )
        const myBazar = round2(
          bazar.filter((row) => row.buyer_id === me).reduce((sum, row) => sum + Number(row.amount), 0),
        )
        const settled = (direction: DuesSettlement['direction']) =>
          round2(
            state.settlements
              .filter(
                (row) =>
                  row.cycle_id === cycle.id &&
                  row.user_id === me &&
                  row.status === 'approved' &&
                  row.direction === direction,
              )
              .reduce((sum, row) => sum + Number(row.amount), 0),
          )
        const settledIn = settled('member_to_mess')
        const settledOut = settled('mess_to_member')

        return {
          mess_id: state.mess.id,
          mess_name: state.mess.name,
          currency_symbol: state.mess.currency_symbol,
          cycle_id: cycle.id,
          month_label: cycle.month_label,
          cycle_status: cycle.status,
          member_status: membership.status,
          meals: myMeals,
          meal_cost: mealCost,
          utility_share: utilityShare,
          payable,
          deposits: myDeposits,
          bazar_paid: myBazar,
          settled_in: settledIn,
          settled_out: settledOut,
          outstanding: round2(payable - myDeposits - settledIn + settledOut),
        }
      })
    },

    async requestSettlement(input: SettlementInput) {
      if (!(input.amount > 0)) throw new Error('Enter an amount greater than zero.')
      const cycle = state.cycles.find((row) => row.id === input.cycleId)
      if (!cycle) throw new Error('That month does not exist.')
      if (!state.members.some((member) => member.mess_id === cycle.mess_id && member.user_id === state.profile.id)) {
        throw new Error('Only a member or a former member of this mess can settle against it.')
      }
      if (
        state.settlements.some(
          (row) => row.cycle_id === input.cycleId && row.user_id === state.profile.id && row.status === 'pending',
        )
      ) {
        throw new Error('You already have a payment waiting for the manager.')
      }
      state.settlements.unshift({
        id: uid('settlement'),
        mess_id: cycle.mess_id,
        cycle_id: cycle.id,
        user_id: state.profile.id,
        amount: round2(input.amount),
        direction: 'member_to_mess',
        paid_date: input.date,
        method: input.method ?? 'cash',
        reference: input.reference ?? '',
        proof_path: input.proofPath ?? null,
        note: input.note ?? '',
        status: 'pending',
        requested_by: state.profile.id,
        decided_by: null,
        decided_at: null,
        decision_note: '',
        created_at: new Date().toISOString(),
      })
      persist()
    },

    async recordSettlement(input: SettlementRecordInput) {
      if (!isManager()) throw new Error('Only the mess admin or manager can record a settlement.')
      if (!(input.amount > 0)) throw new Error('Enter an amount greater than zero.')
      const cycle = state.cycles.find((row) => row.id === input.cycleId)
      if (!cycle) throw new Error('That month does not exist.')
      if (!state.members.some((member) => member.mess_id === cycle.mess_id && member.user_id === input.userId)) {
        throw new Error('That person was never in this mess.')
      }
      state.settlements.unshift({
        id: uid('settlement'),
        mess_id: cycle.mess_id,
        cycle_id: cycle.id,
        user_id: input.userId,
        amount: round2(input.amount),
        direction: input.direction,
        paid_date: input.date,
        method: input.method ?? 'cash',
        reference: input.reference ?? '',
        proof_path: input.proofPath ?? null,
        note: input.note ?? '',
        status: 'approved',
        requested_by: state.profile.id,
        decided_by: state.profile.id,
        decided_at: new Date().toISOString(),
        decision_note: 'Recorded by the mess manager',
        created_at: new Date().toISOString(),
      })
      persist()
    },

    async decideSettlement(id, approve, note = '') {
      const row = state.settlements.find((entry) => entry.id === id)
      if (!row) throw new Error('That settlement does not exist.')
      if (!isManager()) throw new Error('Only the mess admin or manager can decide a settlement.')
      if (row.status !== 'pending') throw new Error(`That settlement is already ${row.status}.`)
      if (row.user_id === state.profile.id) {
        throw new Error('A payment cannot be approved by the person it belongs to. Ask another manager or the admin.')
      }
      row.status = approve ? 'approved' : 'rejected'
      row.decided_by = state.profile.id
      row.decided_at = new Date().toISOString()
      row.decision_note = note
      persist()
    },

    async cancelSettlement(id) {
      const row = state.settlements.find((entry) => entry.id === id)
      if (!row) throw new Error('That settlement does not exist.')
      if (row.requested_by !== state.profile.id && !isManager()) {
        throw new Error('Only the person who sent it can cancel it.')
      }
      if (row.status !== 'pending') throw new Error(`That settlement is already ${row.status}.`)
      row.status = 'cancelled'
      row.decided_by = state.profile.id
      row.decided_at = new Date().toISOString()
      persist()
    },

    async addDuty(input: DutyInput) {
      state.duty.push({
        id: uid('duty'),
        mess_id: state.mess.id,
        assigned_user_id: input.userId,
        scheduled_date: input.date,
        market_route_notes: input.notes,
        shopping_list: input.items,
        status: 'upcoming',
      })
      persist()
    },

    async updateDuty(id, patch) {
      const entry = state.duty.find((item) => item.id === id)
      if (entry) Object.assign(entry, patch)
      persist()
    },

    async deleteDuty(id) {
      state.duty = state.duty.filter((item) => item.id !== id)
      persist()
    },

    async createPoll(input: PollInput) {
      state.polls.push({
        id: uid('poll'),
        mess_id: state.mess.id,
        question: input.question,
        options: input.options,
        closes_at: input.closesAt,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        kind: 'general',
        target_user_id: null,
        candidate_ids: [],
        quorum: 0.8,
        result_applied: false,
      })
      persist()
    },

    async deletePoll(id) {
      state.polls = state.polls.filter((poll) => poll.id !== id)
      state.votes = state.votes.filter((vote) => vote.poll_id !== id)
      persist()
    },

    async vote(pollId, optionIndex) {
      const existing = state.votes.find((v) => v.poll_id === pollId && v.user_id === state.profile.id)
      if (existing) {
        existing.option_index = optionIndex
      } else {
        state.votes.push({ id: uid('vote'), poll_id: pollId, user_id: state.profile.id, option_index: optionIndex })
      }
      persist()
    },

    async sendMessage(content, isAnnouncement) {
      state.messages.push({
        id: uid('msg'),
        mess_id: state.mess.id,
        user_id: state.profile.id,
        content,
        is_announcement: isAnnouncement,
        created_at: new Date().toISOString(),
      })
      state.messages.sort((a, b) => a.created_at.localeCompare(b.created_at))
      if (state.messages.length > 100) {
        state.messages = state.messages.slice(state.messages.length - 100)
      }
      persist()
    },

    async createGame(type: GameType, gameState) {
      const room: GameRoom = {
        id: uid('game'),
        mess_id: state.mess.id,
        game_type: type,
        code: Math.random().toString(36).slice(2, 8).toUpperCase(),
        state: gameState,
        status: 'active',
        winner_user_id: null,
        points_awarded: false,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      state.games.unshift(room)
      persist()
      return room
    },

    async updateGame(id: string, patch: GamePatch) {
      const room = state.games.find((game) => game.id === id)
      if (!room) return
      if (patch.state) room.state = patch.state
      if (patch.status) room.status = patch.status
      if (patch.winnerUserId !== undefined) room.winner_user_id = patch.winnerUserId
      room.updated_at = new Date().toISOString()
      persist()
    },

    async awardGame(roomId) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room || room.points_awarded) return
      // Same rule as the database: a practice board (no two named players) pays nothing.
      const seats = (room.state.players ?? null) as { w?: string | null; b?: string | null } | null
      if (!seats?.w || !seats?.b || seats.w === seats.b) return
      payDemo(room, [state.profile.id])
      persist()
    },

    async rollGame(roomId) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room || room.status === 'finished') return null
      const current = room.state as { rolls?: unknown[]; seq?: number; turn?: number }
      const seq = typeof current.seq === 'number' ? current.seq : 0
      const dice = 1 + Math.floor(Math.random() * 6)
      // Demo mode has no server to ask, so the die is honest but unverified. The
      // Arena labels it instead of implying a signature that does not exist.
      const nextState: Record<string, unknown> = {
        ...room.state,
        dice,
        seq: seq + 1,
        rolls: [
          ...(Array.isArray(current.rolls) ? current.rolls : []),
          { seq, seat: current.turn ?? 0, dice, by: state.profile.id, at: new Date().toISOString() },
        ],
      }
      room.state = nextState
      room.status = 'active'
      room.updated_at = new Date().toISOString()
      persist()
      return { dice, state: nextState, authoritative: false }
    },

        // Demo mode still runs the real rules engine, so the board behaves the same
    // offline; only the authority differs, and the Arena says so on screen.
    async moveGame(roomId, tokenId) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room || room.status === 'finished') return null
      const current = room.state as unknown as LudoState
      const next = applyMove(current, tokenId)
      if (next === current) return current
      room.state = next as unknown as Record<string, unknown>
      room.status = next.phase === 'finished' ? 'finished' : 'active'
      room.updated_at = new Date().toISOString()
      persist()
      return next
    },

    async passGame(roomId) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room || room.status === 'finished') return null
      const current = room.state as unknown as LudoState
      const next = skipTurn(current)
      if (next === current) return current
      room.state = next as unknown as Record<string, unknown>
      room.updated_at = new Date().toISOString()
      persist()
      return next
    },

    // ---- Lobbies (018) ----------------------------------------------------
    // Demo mates join cricket and Mess Thief lobbies (they play those as bots)
    // and leave Ludo and chess invites unanswered, the way a busy mate might.

    async createLobby(input) {
      const lobbies = (state.lobbies ??= [])
      const invites = (state.invites ??= [])
      if (lobbies.some((lobby) => lobby.host_id === state.profile.id && lobby.game_type === input.game && lobby.status === 'open' && new Date(lobby.expires_at).getTime() > Date.now())) {
        throw new Error('You already have an open lobby for this game. Start it or cancel it first.')
      }
      const [max, min] = lobbySize(input.game, input.mode)
      const now = new Date()
      const lobby: GameLobby = {
        id: uid('lobby'),
        mess_id: state.mess.id,
        game_type: input.game,
        mode: input.game === 'ludo' ? input.mode : 'squad',
        visibility: input.visibility,
        host_id: state.profile.id,
        players: [state.profile.id],
        max_players: max,
        min_players: min,
        code: Math.random().toString(36).slice(2, 8).toUpperCase(),
        status: 'open',
        room_id: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
      }
      lobbies.unshift(lobby)
      for (const user of new Set(input.invite)) {
        if (user === state.profile.id) continue
        invites.push({ id: uid('invite'), lobby_id: lobby.id, mess_id: state.mess.id, from_user: state.profile.id, to_user: user, status: 'pending', created_at: now.toISOString() })
      }
      persist()

      if (input.game === 'hand_cricket' || input.game === 'thief') {
        const invited = invites.filter((invite) => invite.lobby_id === lobby.id).map((invite) => invite.to_user)
        const others = state.members.filter((member) => member.status === 'active' && member.user_id !== state.profile.id).map((member) => member.user_id)
        const joiners = input.visibility === 'invite' ? invited : [...invited, ...others.filter((id) => !invited.includes(id))]
        joiners.slice(0, max - 1).forEach((user, index) => {
          window.setTimeout(() => {
            const live = (state.lobbies ?? []).find((entry) => entry.id === lobby.id)
            if (!live || live.status !== 'open' || live.players.includes(user) || live.players.length >= live.max_players) return
            live.players = [...live.players, user]
            live.updated_at = new Date().toISOString()
            const invite = (state.invites ?? []).find((entry) => entry.lobby_id === lobby.id && entry.to_user === user)
            if (invite) invite.status = 'accepted'
            persist()
            ping('game_lobbies')
          }, 1200 + index * 700)
        })
      }
      return lobby
    },

    async joinLobby(input) {
      const lobby = (state.lobbies ?? []).find((entry) =>
        input.id ? entry.id === input.id : entry.code === (input.code ?? '').trim().toUpperCase() && entry.status === 'open',
      )
      if (!lobby) throw new Error('No open game with that code.')
      if (lobby.status !== 'open' || new Date(lobby.expires_at).getTime() < Date.now()) throw new Error('This lobby has closed.')
      if (lobby.players.includes(state.profile.id)) return lobby
      const invite = (state.invites ?? []).find((entry) => entry.lobby_id === lobby.id && entry.to_user === state.profile.id && entry.status === 'pending')
      if (lobby.visibility === 'invite' && !invite && !input.code) throw new Error('This game is invite-only. Ask the host for the code.')
      if (lobby.players.length >= lobby.max_players) throw new Error('This lobby is full.')
      lobby.players = [...lobby.players, state.profile.id]
      lobby.updated_at = new Date().toISOString()
      if (invite) invite.status = 'accepted'
      persist()
      // A demo mate who hosts starts the match once you sit down.
      if (lobby.host_id !== state.profile.id && lobby.players.length >= lobby.min_players) {
        window.setTimeout(async () => {
          if (lobby.status !== 'open') return
          await (this as unknown as { startLobby(id: string, asHost: boolean): Promise<GameRoom> }).startLobby(lobby.id, true)
          ping('game_lobbies')
        }, 2000)
      }
      return lobby
    },

    async inviteToLobby(lobbyId, users) {
      const lobby = (state.lobbies ?? []).find((entry) => entry.id === lobbyId)
      if (!lobby || lobby.status !== 'open') throw new Error('This lobby has closed.')
      const invites = (state.invites ??= [])
      for (const user of new Set(users)) {
        if (lobby.players.includes(user) || invites.some((entry) => entry.lobby_id === lobbyId && entry.to_user === user && entry.status === 'pending')) continue
        invites.push({ id: uid('invite'), lobby_id: lobbyId, mess_id: state.mess.id, from_user: state.profile.id, to_user: user, status: 'pending', created_at: new Date().toISOString() })
      }
      persist()
    },

    async declineInvite(inviteId) {
      const invite = (state.invites ?? []).find((entry) => entry.id === inviteId && entry.to_user === state.profile.id)
      if (invite && invite.status === 'pending') invite.status = 'declined'
      persist()
    },

    async leaveLobby(lobbyId) {
      const lobby = (state.lobbies ?? []).find((entry) => entry.id === lobbyId)
      if (!lobby || lobby.status !== 'open') return
      if (lobby.host_id === state.profile.id) {
        lobby.status = 'cancelled'
        for (const invite of state.invites ?? []) if (invite.lobby_id === lobbyId && invite.status === 'pending') invite.status = 'expired'
      } else {
        lobby.players = lobby.players.filter((id) => id !== state.profile.id)
      }
      lobby.updated_at = new Date().toISOString()
      persist()
    },

    async startLobby(lobbyId: string, asHost = false) {
      const lobby = (state.lobbies ?? []).find((entry) => entry.id === lobbyId)
      if (!lobby || lobby.status !== 'open') throw new Error('This lobby has closed.')
      if (!asHost && lobby.host_id !== state.profile.id) throw new Error('Only the host can start the game.')
      const p = lobby.players
      if (p.length < lobby.min_players) throw new Error('Not enough players yet.')
      let room: GameRoom | null
      if (lobby.game_type === 'ludo') {
        const seats = lobby.mode === 'duo' ? [p[0] ?? null, p[1] ?? null, p[0] ?? null, p[1] ?? null] : [p[0] ?? null, p[1] ?? null, p[2] ?? null, p[3] ?? null]
        room = await this.createGame('ludo', createLudo(seats) as unknown as Record<string, unknown>)
      } else if (lobby.game_type === 'chess') {
        room = await this.createGame('chess', {
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          history: [],
          lastMove: null,
          players: { w: p[0], b: p[1] },
        })
      } else if (lobby.game_type === 'hand_cricket') {
        room = await this.createCricket([p[0] ?? null, p[1] ?? null])
      } else {
        room = await this.createThief(p)
      }
      if (!room) throw new Error('Could not start the game.')
      lobby.status = 'started'
      lobby.room_id = room.id
      lobby.updated_at = new Date().toISOString()
      for (const invite of state.invites ?? []) if (invite.lobby_id === lobbyId && invite.status === 'pending') invite.status = 'expired'
      persist()
      return room
    },

    async tidyGames() {
      const now = Date.now()
      let closed = 0
      state.games = state.games.map((room) => {
        const reason = roomStaleReason(room, now)
        if (!reason) return room
        closed += 1
        return closeRoom(room, reason)
      })
      if (closed) persist()
      return closed
    },

    async leaveGame(roomId) {
      const index = state.games.findIndex((game) => game.id === roomId)
      if (index < 0) throw new Error('Game room not found')
      const next = leaveRoom(state.games[index], state.profile.id, isManager())
      state.games[index] = next
      persist()
      return next
    },

    async finishGame(roomId, winnerUserId) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room) return
      room.status = 'finished'
      room.winner_user_id = winnerUserId
      room.updated_at = new Date().toISOString()
      if (winnerUserId && winnerUserId === state.profile.id && !room.points_awarded) {
        room.points_awarded = true
        state.mess.guild_points += 25
        state.profile.xp_points += 10
        const member = state.members.find((entry) => entry.user_id === state.profile.id)
        if (member) member.profile = state.profile
        syncLeaderboardRow()
      }
      persist()
    },

    // ---- Fair play and Mess Thief (016) ----------------------------------
    // The other demo members stand in for mates on their own phones: they pick
    // at random as soon as the demo player has acted.

    async createCricket(seats) {
      if (!seats[0] && !seats[1]) throw new Error('Pick at least one player.')
      if (seats[0] && seats[0] === seats[1]) throw new Error('Pick two different players.')
      const room = await this.createGame('hand_cricket', {
        version: 1,
        mode: 'server',
        seats,
        innings: [
          { batter: 0, runs: 0, balls: 0, out: false },
          { batter: 1, runs: 0, balls: 0, out: false },
        ],
        turn: 0,
        target: null,
        ballsLimit: 18,
        phase: 'playing',
        last: null,
        winner: null,
        picked: [false, false],
      })
      return room
    },

    async pickCricket(roomId, value) {
      const room = state.games.find((game) => game.id === roomId)
      if (!room || room.game_type !== 'hand_cricket') throw new Error('That match does not exist.')
      const match = room.state as unknown as HandCricketState & { picked?: boolean[] }
      if (match.phase === 'finished') throw new Error('This match is over.')
      const me = state.profile.id
      const mySeat = match.seats.indexOf(me)
      if (mySeat < 0) throw new Error('Only the two players can pick.')
      const slot = `${match.turn}:${match.innings[match.turn].balls}`
      state.cricketPicks = state.cricketPicks ?? {}
      const picks = (state.cricketPicks[roomId] = state.cricketPicks[roomId] ?? {})
      if (picks[`${slot}:${me}`]) throw new Error('You already picked for this ball.')
      picks[`${slot}:${me}`] = value
      // The other side answers at once, as a mate on another phone would.
      const otherSeat = 1 - mySeat
      const other = match.seats[otherSeat]
      const otherPick = 1 + Math.floor(Math.random() * 6)
      if (other) picks[`${slot}:${other}`] = otherPick
      const batter = mySeat === match.turn ? value : otherPick
      const bowler = mySeat === match.turn ? otherPick : value
      const next = { ...playBall(match, batter, bowler), picked: [false, false] }
      room.state = next as unknown as Record<string, unknown>
      room.updated_at = new Date().toISOString()
      if (next.phase === 'finished') {
        room.status = 'finished'
        room.winner_user_id = next.winner === null ? null : next.seats[next.winner]
        const humans = new Set(next.seats.filter(Boolean)).size
        if (humans >= 2 && room.winner_user_id === me) payDemo(room, [me])
      }
      persist()
    },

    async createThief(players) {
      const me = state.profile.id
      const unique = [...new Set(players)]
      if (unique.length < THIEF_MIN_PLAYERS || unique.length > THIEF_MAX_PLAYERS) {
        throw new Error('Mess Thief needs 5 to 7 players.')
      }
      if (!unique.includes(me)) throw new Error('Include yourself to host a game.')
      const names = Object.fromEntries(
        unique.map((id) => {
          const member = state.members.find((entry) => entry.user_id === id)
          return [id, member?.display_name?.trim() || member?.profile.full_name || 'Mate']
        }),
      )
      const room = await this.createGame('thief', createThief(unique, names, me) as unknown as Record<string, unknown>)
      state.thief = state.thief ?? {}
      state.thief[room.id] = { roles: dealThiefRoles(unique), actions: [] }
      persist()
      return room
    },

    async thiefMe(roomId) {
      const secret = state.thief?.[roomId]
      const room = state.games.find((game) => game.id === roomId)
      const me = state.profile.id
      if (!secret || !room) throw new Error('That game does not exist.')
      const role = secret.roles[me]
      if (!role) throw new Error('You are not in this game.')
      const game = room.state as unknown as ThiefState
      const resolved = (action: ThiefAction) => action.round < game.round || game.phase !== 'night'
      return {
        role,
        partners: role === 'thief' ? Object.keys(secret.roles).filter((id) => id !== me && secret.roles[id] === 'thief') : [],
        checks:
          role === 'police'
            ? secret.actions
                .filter((action) => action.user === me && action.phase === 'night' && action.target && resolved(action))
                .map((action) => ({ round: action.round, target: action.target as string, thief: secret.roles[action.target as string] === 'thief' }))
            : [],
        target:
          secret.actions.find((action) => action.user === me && action.round === game.round && action.phase === game.phase)
            ?.target ?? null,
      }
    },

    async thiefAct(roomId, target) {
      const secret = state.thief?.[roomId]
      const room = state.games.find((game) => game.id === roomId)
      const me = state.profile.id
      if (!secret || !room) throw new Error('That game does not exist.')
      const game = room.state as unknown as ThiefState
      const problem = pickProblem(game, secret.roles, me, target)
      if (problem) throw new Error(problem)
      settleThief(room, playThiefBots(secret, recordThief(secret, game, me, target)), secret.roles)
      persist()
    },

    async thiefAdvance(roomId) {
      const secret = state.thief?.[roomId]
      const room = state.games.find((game) => game.id === roomId)
      if (!secret || !room) throw new Error('That game does not exist.')
      const game = room.state as unknown as ThiefState
      if (game.host !== state.profile.id) throw new Error('Only the host can hurry the game along.')
      if (Date.now() - new Date(game.phaseStartedAt).getTime() < THIEF_HURRY_AFTER * 1000) {
        throw new Error('Give everyone a minute and a half first.')
      }
      settleThief(room, playThiefBots(secret, resolveThief(game, secret.roles, secret.actions)), secret.roles)
      persist()
    },

    async gameWinsLeft() {
      const today = todayISO()
      return Math.max(0, 5 - (state.payouts ?? []).filter((day) => day === today).length)
    },

    // ---- Guild look votes (012) -----------------------------------------

    async listGuildLooks() {
      return state.lookPolls ?? []
    },

    async openGuildLook(options: GuildLook[], closesAt: string) {
      if (options.length < 2 || options.length > 4) {
        throw new Error('A look vote needs two to four options.')
      }
      state.lookPolls = state.lookPolls ?? []
      state.lookPolls.unshift({
        id: uid('look-poll'),
        mess_id: state.mess.id,
        options,
        closes_at: closesAt,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        applied: false,
        result_index: null,
        votes: [],
      })
      persist()
    },

    async voteGuildLook(id: string, optionIndex: number) {
      const poll = (state.lookPolls ?? []).find((entry) => entry.id === id)
      if (!poll) throw new Error('That look vote does not exist.')
      if (poll.applied) throw new Error('This look vote is already settled.')
      if (new Date(poll.closes_at).getTime() <= Date.now()) {
        throw new Error('Voting on this look has closed.')
      }
      const existing = poll.votes.find((vote) => vote.user_id === state.profile.id)
      if (existing) existing.option_index = optionIndex
      else poll.votes.push({ user_id: state.profile.id, option_index: optionIndex })
      persist()
    },

    async applyGuildLook(id: string) {
      const poll = (state.lookPolls ?? []).find((entry) => entry.id === id)
      if (!poll) throw new Error('That look vote does not exist.')
      if (!poll.applied && new Date(poll.closes_at).getTime() > Date.now()) {
        throw new Error('This vote is still open.')
      }
      const active = state.members.filter((member) => member.status === 'active').length
      const required = Math.max(1, Math.ceil(active * 0.6))
      if (!poll.applied && poll.votes.length < required) {
        throw new Error(`Only ${poll.votes.length} of ${active} mates voted; ${required} votes are needed.`)
      }
      const tally = poll.options.map((_, index) => ({
        index,
        total: poll.votes.filter((vote) => vote.option_index === index).length,
      }))
      const winner = tally.sort((a, b) => b.total - a.total || a.index - b.index)[0]
      const look = poll.options[winner?.index ?? 0]
      state.mess.guild_banner = look.banner
      state.mess.guild_emblem = look.emblem
      poll.applied = true
      poll.result_index = winner?.index ?? 0
      syncLeaderboardRow()
      persist()
      return look
    },

    // ---- Mess-vs-mess challenges (012) ----------------------------------

    async listChallenges() {
      rivalAcceptsWaitingCodes()
      return (state.challenges ?? [])
        .filter((challenge) => challenge.challenger_mess_id === state.mess.id || challenge.opponent_mess_id === state.mess.id)
        .filter((challenge) => challenge.status !== 'cancelled' && challenge.status !== 'declined')
        .map((challenge) => ({
          ...challenge,
          status:
            challenge.status === 'open' && challenge.expires_at && Date.parse(challenge.expires_at) <= Date.now()
              ? ('expired' as const)
              : challenge.status,
          room: challenge.room
            ? (state.games.find((room) => room.id === challenge.room?.id) ?? challenge.room)
            : null,
        }))
    },

    async createChallenge({ inviteCode, team }) {
      if (team.length !== 2 || new Set(team).size !== 2) {
        throw new Error('Pick exactly two different mates for your team.')
      }
      const active = state.members.filter(
        (member) => member.status === 'active' && member.mess_id === state.mess.id,
      )
      if (team.some((id) => !active.some((member) => member.user_id === id))) {
        throw new Error('Every player on your team must be an active member of your own mess.')
      }
      if (inviteCode.trim().toUpperCase() === state.mess.invite_code.toUpperCase()) {
        throw new Error('That is your own mess code.')
      }
      const rival = state.leaderboard.find((row) => row.id !== state.mess.id)
      const rivalId = rival?.id ?? 'mess-rival'
      const rivalName = rival?.name ?? 'Rival Mess'
      const rivalPlayers = [
        { user_id: `${rivalId}-1`, name: 'Rival captain' },
        { user_id: `${rivalId}-2`, name: 'Rival mate' },
      ]
      const challengeId = uid('challenge')
      const own = (id: string) => active.find((member) => member.user_id === id)
      const nameOf = (id: string) => own(id)?.display_name?.trim() || own(id)?.profile.full_name || 'Mate'
      const look: LudoState = {
        ...createLudo([team[0], null, team[1], null]),
        ...({
          teams: { a: team, b: [] },
          opponentMessId: rivalId,
          challengeId,
          rosters: Object.fromEntries([
            ...team.map((id) => [id, nameOf(id)] as const),
            ...rivalPlayers.map((player) => [player.user_id, player.name] as const),
          ]),
        } as unknown as Partial<LudoState>),
      }
      const room: GameRoom = {
        id: uid('game'),
        mess_id: state.mess.id,
        game_type: 'ludo',
        code: Math.random().toString(36).slice(2, 8).toUpperCase(),
        state: look as unknown as Record<string, unknown>,
        status: 'active',
        winner_user_id: null,
        points_awarded: false,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      state.games.unshift(room)
      state.challenges = state.challenges ?? []
      state.challenges.unshift({
        id: challengeId,
        code: Math.random().toString(36).slice(2, 8).toUpperCase(),
        game_type: 'ludo',
        status: 'active',
        challenger_mess_id: state.mess.id,
        challenger_mess_name: state.mess.name,
        challenger_team: team.map((id) => ({ user_id: id, name: nameOf(id) })),
        opponent_mess_id: rivalId,
        opponent_mess_name: rivalName,
        opponent_team: rivalPlayers,
        room,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        expires_at: null,
      })
      persist()
    },

    async acceptChallenge(id: string, team: string[]) {
      const challenge = (state.challenges ?? []).find((entry) => entry.id === id)
      if (!challenge) throw new Error('That challenge does not exist.')
      if (challenge.status !== 'open') throw new Error('That challenge is no longer open.')
      if (team.length !== 2 || new Set(team).size !== 2) {
        throw new Error('Pick exactly two different mates for your team.')
      }
      challenge.opponent_team = team.map((userId) => ({ user_id: userId, name: 'Mate' }))
      challenge.status = 'active'
      persist()
    },

    async declineChallenge(id: string) {
      const challenge = (state.challenges ?? []).find((entry) => entry.id === id)
      if (!challenge) throw new Error('That challenge does not exist.')
      challenge.status = 'declined'
      persist()
    },

    // ---- Challenge codes (019) ------------------------------------------
    // The demo has one other mess. A code you open is accepted by it a few
    // seconds later; the rival's own code is DEMO_RIVAL_CODE.

    async openChallengeCode(team: string[]) {
      checkDemoTeam(team)
      const waiting = (state.challenges ?? []).filter(
        (entry) => entry.challenger_mess_id === state.mess.id && entry.status === 'open' && entry.expires_at && Date.parse(entry.expires_at) > Date.now(),
      )
      if (waiting.length >= 3) throw new Error('Your mess already has three challenges waiting. Cancel one first.')
      const challenge: MessChallenge = {
        id: uid('challenge'),
        code: demoChallengeCode(),
        game_type: 'ludo',
        status: 'open',
        challenger_mess_id: state.mess.id,
        challenger_mess_name: state.mess.name,
        challenger_team: team.map((id) => ({ user_id: id, name: demoMateName(id) })),
        opponent_mess_id: null,
        opponent_mess_name: null,
        opponent_team: [],
        room: null,
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      }
      state.challenges = [challenge, ...(state.challenges ?? [])]
      persist()
      window.setTimeout(() => ping('mess_challenges'), DEMO_RIVAL_DELAY + 300)
      return challenge
    },

    async peekChallenge(code: string) {
      const wanted = code.trim().toUpperCase()
      const own = (state.challenges ?? []).find((entry) => entry.code === wanted)
      if (own) return { ...own, status: own.status === 'open' && own.expires_at && Date.parse(own.expires_at) <= Date.now() ? 'expired' : own.status }
      if (wanted !== DEMO_RIVAL_CODE) throw new Error('No challenge uses that code.')
      const rival = demoRival()
      return {
        id: 'challenge-demo-rival',
        code: DEMO_RIVAL_CODE,
        game_type: 'ludo',
        status: 'open',
        challenger_mess_id: rival.id,
        challenger_mess_name: rival.name,
        challenger_team: rival.players,
        opponent_mess_id: null,
        opponent_mess_name: null,
        opponent_team: [],
        room: null,
        created_by: '',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 20 * 3600_000).toISOString(),
      }
    },

    async acceptChallengeCode(code: string, team: string[]) {
      const wanted = code.trim().toUpperCase()
      const known = (state.challenges ?? []).find((entry) => entry.code === wanted)
      if (known) {
        if (known.status === 'cancelled') throw new Error('The other mess cancelled this challenge.')
        if (known.status !== 'open') throw new Error('This challenge code was already used.')
        if (known.challenger_mess_id === state.mess.id) {
          throw new Error("You cannot accept your own mess's challenge. Send the code to the rival mess.")
        }
      }
      if (wanted !== DEMO_RIVAL_CODE) throw new Error('No challenge uses that code.')
      checkDemoTeam(team)
      const rival = demoRival()
      const challengeId = uid('challenge')
      const mine = team.map((id) => ({ user_id: id, name: demoMateName(id) }))
      const room = demoChallengeRoom(challengeId, [null, team[0], null, team[1]], [...rival.players, ...mine], rival.id)
      const challenge: MessChallenge = {
        id: challengeId,
        code: DEMO_RIVAL_CODE,
        game_type: 'ludo',
        status: 'active',
        challenger_mess_id: rival.id,
        challenger_mess_name: rival.name,
        challenger_team: rival.players,
        opponent_mess_id: state.mess.id,
        opponent_mess_name: state.mess.name,
        opponent_team: mine,
        room,
        created_by: '',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 20 * 3600_000).toISOString(),
      }
      state.challenges = [challenge, ...(state.challenges ?? [])]
      persist()
      ping('mess_challenges')
      return challenge
    },

    async cancelChallenge(id: string) {
      const challenge = (state.challenges ?? []).find((entry) => entry.id === id)
      if (!challenge) throw new Error('That challenge does not exist.')
      if (challenge.status !== 'open') throw new Error('That challenge is no longer waiting.')
      challenge.status = 'cancelled'
      persist()
      ping('mess_challenges')
    },

    async createCycle(month: string) {
      if (state.cycles.some((cycle) => cycle.month_label === month)) return
      state.cycles.unshift({ id: uid('cycle'), mess_id: state.mess.id, month_label: month, status: 'open' })
      state.cycles.forEach((cycle) => {
        if (cycle.month_label !== month) cycle.status = 'closed'
      })
      persist()
    },

    async setCycleStatus(cycleId, status) {
      const cycle = state.cycles.find((entry) => entry.id === cycleId)
      if (cycle) cycle.status = status
      persist()
    },

    async updateMemberRole(memberId: string, role: Role) {
      if (myRole() !== 'admin') throw new Error('Only an admin can change roles.')
      const target = state.members.find((member) => member.id === memberId)
      if (!target) throw new Error('That member is no longer in the mess.')
      const admins = state.members.filter((member) => member.status === 'active' && member.role === 'admin')
      if (target.role === 'admin' && role !== 'admin' && admins.length <= 1) {
        throw new Error('Keep at least one admin in the mess.')
      }
      target.role = role
      persist()
    },

    async removeMember() {
      throw new Error('Removing a member needs a removal poll. Open one from Mess Hub → Council.')
    },

    async leaveMess() {
      throw new Error(
        'Leaving now needs a leave request: Mess Hub → Council. An admin can approve it, or you can leave without waiting.',
      )
    },

    async requestLeave(kind, note = '') {
      const mine = state.members.find(
        (member) => member.user_id === state.profile.id && member.status === 'active',
      )
      if (!mine) throw new Error('You are not in a mess.')
      if (state.requests.some((request) => request.user_id === state.profile.id && request.status === 'pending')) {
        throw new Error('You already have a request waiting for the admin.')
      }
      state.requests.unshift({
        id: uid('request'),
        mess_id: state.mess.id,
        user_id: state.profile.id,
        member_id: mine.id,
        kind,
        status: 'pending',
        note,
        decided_by: null,
        decided_at: null,
        created_at: new Date().toISOString(),
      })
      persist()
    },

    async withdrawMemberRequest(id) {
      const request = state.requests.find(
        (entry) => entry.id === id && entry.user_id === state.profile.id && entry.status === 'pending',
      )
      if (!request) throw new Error('That request is no longer pending.')
      request.status = 'withdrawn'
      request.decided_at = new Date().toISOString()
      persist()
    },

    async decideMemberRequest(id, approve, note = '') {
      if (myRole() !== 'admin') throw new Error('Only a mess admin can decide this request.')
      const request = state.requests.find((entry) => entry.id === id && entry.mess_id === state.mess.id)
      if (!request || request.status !== 'pending') throw new Error('That request was already handled.')
      const target = state.members.find((member) => member.id === request.member_id)
      if (!target) throw new Error('That member is no longer in the mess.')

      if (approve) {
        const admins = state.members.filter((member) => member.status === 'active' && member.role === 'admin')
        if (target.role === 'admin' && admins.length <= 1) {
          throw new Error('Keep at least one admin in the mess.')
        }
        target.status = 'left'
      }

      request.status = approve ? 'approved' : 'rejected'
      request.decided_by = state.profile.id
      request.decided_at = new Date().toISOString()
      if (note) request.note = note
      persist()
    },

    async leaveMessAnyway() {
      const request = state.requests.find(
        (entry) => entry.user_id === state.profile.id && entry.status === 'pending',
      )
      if (!request) throw new Error('Send a leave request first.')
      if (request.kind === 'delete') {
        throw new Error('An account deletion request needs the admin to approve it.')
      }
      const mine = state.members.find((member) => member.id === request.member_id)
      if (!mine) return
      const admins = state.members.filter((member) => member.status === 'active' && member.role === 'admin')
      if (mine.role === 'admin' && admins.length <= 1) {
        throw new Error('Make another member an admin before you leave.')
      }
      mine.status = 'left'
      request.status = 'auto_left'
      request.decided_at = new Date().toISOString()
      persist()
    },

    async createGovernancePoll(kind, targetUserId, candidateIds, closesAt) {
      if (myRole() !== 'admin') throw new Error('Only an admin can open this poll.')
      const close = new Date(closesAt)
      if (Number.isNaN(close.getTime()) || close.getTime() <= Date.now()) {
        throw new Error('Pick a closing time in the future.')
      }

      let options: string[]
      let candidates: string[] = []
      let question: string
      let target: string | null = null

      if (kind === 'member_removal') {
        if (!targetUserId) throw new Error('Pick the member this poll is about.')
        if (targetUserId === state.profile.id) throw new Error('You cannot open a removal poll about yourself.')
        const member = state.members.find(
          (entry) => entry.user_id === targetUserId && entry.status === 'active',
        )
        if (!member) throw new Error('That member is no longer active.')
        if (
          state.polls.some(
            (poll) =>
              poll.kind === 'member_removal' &&
              poll.target_user_id === targetUserId &&
              !poll.result_applied &&
              new Date(poll.closes_at).getTime() > Date.now(),
          )
        ) {
          throw new Error('A removal poll for that member is already open.')
        }
        options = ['Remove from mess', 'Keep in mess']
        question = `Remove ${member.profile.full_name} from the mess?`
        target = targetUserId
      } else {
        candidates = candidateIds.length
          ? candidateIds.filter((id) =>
              state.members.some((member) => member.user_id === id && member.status === 'active'),
            )
          : state.members.filter((member) => member.status === 'active').map((member) => member.user_id)
        if (candidates.length < 2) throw new Error('A manager election needs at least two candidates.')
        options = candidates.map(
          (id) => state.members.find((member) => member.user_id === id)?.profile.full_name ?? 'Member',
        )
        question = 'Who should be the mess manager?'
      }

      state.polls.unshift({
        id: uid('poll'),
        mess_id: state.mess.id,
        question,
        options,
        closes_at: close.toISOString(),
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
        kind,
        target_user_id: target,
        candidate_ids: candidates,
        quorum: 0.8,
        result_applied: false,
      })
      persist()
    },

    async applyPollResult(pollId) {
      if (myRole() !== 'admin') throw new Error('Only an admin can apply a poll result.')
      const poll = state.polls.find((entry) => entry.id === pollId)
      if (!poll) throw new Error('Poll not found')
      if (poll.kind === 'general') throw new Error('This is an ordinary poll; there is no result to apply.')
      if (poll.result_applied) throw new Error('This poll result was already applied.')
      if (new Date(poll.closes_at).getTime() > Date.now()) {
        throw new Error('Wait for the poll to close before applying its result.')
      }

      const active = state.members.filter((member) => member.status === 'active')
      const progress = pollProgress(poll, state.votes, active.length)
      if (!progress.quorumMet) {
        throw new Error(
          `Only ${progress.votes} of ${progress.activeMembers} active members voted. At least ${progress.required} votes are needed.`,
        )
      }

      if (poll.kind === 'member_removal') {
        const verdict = removalVerdict(poll, state.votes, active.length)
        if (verdict === 'waiting') throw new Error('The vote did not decide a removal.')
        const member = state.members.find(
          (entry) => entry.user_id === poll.target_user_id && entry.status === 'active',
        )
        if (!member) throw new Error('That member already left the mess.')
        const admins = state.members.filter((entry) => entry.status === 'active' && entry.role === 'admin')
        if (member.role === 'admin' && admins.length <= 1) {
          throw new Error('Keep at least one admin in the mess.')
        }

        member.status = 'left'
        if (verdict === 'remove_and_ban') {
          if (!state.bans.some((ban) => ban.user_id === member.user_id)) {
            state.bans.push({
              id: uid('ban'),
              mess_id: state.mess.id,
              user_id: member.user_id,
              reason: 'Removed by a member vote',
              banned_by: state.profile.id,
              created_at: new Date().toISOString(),
            })
          }
        } else {
          state.bans = state.bans.filter((ban) => ban.user_id !== member.user_id)
        }
        poll.result_applied = true
        persist()
        return verdict === 'remove_and_ban' ? 'removed_and_banned' : 'removed_can_rejoin'
      }

      const winnerId = managerWinner(poll, state.votes, active.length)
      if (!winnerId) throw new Error('The vote did not elect a manager.')

      state.managerTerms.forEach((term) => {
        if (!term.ends_on) {
          const yesterday = new Date()
          yesterday.setDate(yesterday.getDate() - 1)
          term.ends_on = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(
            yesterday.getDate(),
          ).padStart(2, '0')}`
        }
      })
      state.members.forEach((member) => {
        if (member.status === 'active' && member.role === 'manager') member.role = 'member'
      })
      const winner = state.members.find((member) => member.user_id === winnerId && member.status === 'active')
      if (!winner) throw new Error('The winning candidate is no longer active.')
      winner.role = 'manager'
      state.managerTerms.unshift({
        id: uid('term'),
        mess_id: state.mess.id,
        user_id: winnerId,
        starts_on: todayISO(),
        ends_on: null,
        note: 'Elected by member vote',
        created_by: state.profile.id,
        created_at: new Date().toISOString(),
      })
      poll.result_applied = true
      persist()
      return 'manager_elected'
    },

    async requestDeposit(input: DepositRequestInput) {
      const cycle = activeCycle()
      if (cycle.status === 'closed') throw new Error('This monthly cycle is closed.')
      if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error('Enter the amount you paid.')
      state.depositRequests.unshift({
        id: uid('deposit-request'),
        cycle_id: cycle.id,
        user_id: state.profile.id,
        amount: input.amount,
        paid_date: input.date,
        note: input.note,
        method: input.method ?? 'bkash',
        reference: input.reference ?? '',
        proof_path: input.proofPath ?? null,
        status: 'pending',
        requested_by: state.profile.id,
        decided_by: null,
        decided_at: null,
        created_at: new Date().toISOString(),
      })
      persist()
    },

    async decideDepositRequest(id, approve) {
      if (!isManager()) throw new Error('Only the mess manager can approve payments.')
      const request = state.depositRequests.find((entry) => entry.id === id)
      if (!request || request.status !== 'pending') throw new Error('That payment was already handled.')
      if (approve) {
        state.deposits.push({
          id: uid('dep'),
          cycle_id: request.cycle_id,
          user_id: request.user_id,
          amount: request.amount,
          paid_date: request.paid_date,
          note: request.note,
          method: request.method,
          reference: request.reference,
          proof_path: request.proof_path,
          voided_at: null,
          voided_by: null,
          void_reason: '',
        })
      }
      request.status = approve ? 'approved' : 'rejected'
      request.decided_by = state.profile.id
      request.decided_at = new Date().toISOString()
      persist()
    },

    async cancelDepositRequest(id) {
      state.depositRequests = state.depositRequests.filter(
        (entry) => !(entry.id === id && entry.user_id === state.profile.id && entry.status === 'pending'),
      )
      persist()
    },

    async loadCycleTotals(cycleId): Promise<CycleTotals | null> {
      const cycle = state.cycles.find((entry) => entry.id === cycleId)
      if (!cycle) return null
      const meals = state.meals.filter((meal) => meal.cycle_id === cycleId)
      const bazar = state.bazar.filter((expense) => expense.cycle_id === cycleId)
      const utilities = state.utilities.filter((utility) => utility.cycle_id === cycleId && !utility.voided_at)
      const deposits = state.deposits.filter((deposit) => deposit.cycle_id === cycleId && !deposit.voided_at)
      const totalMeals = round2(
        meals.reduce((sum, meal) => sum + meal.breakfast + meal.lunch + meal.dinner + meal.guest_meals, 0),
      )
      const totalBazar = round2(
        bazar.filter((expense) => expense.status === 'approved' && !expense.voided_at).reduce((sum, expense) => sum + expense.amount, 0),
      )
      return {
        cycle_id: cycleId,
        total_meals: totalMeals,
        meal_rate: totalMeals > 0 ? round2(totalBazar / totalMeals) : 0,
        total_bazar: totalBazar,
        pending_bazar: round2(
          bazar.filter((expense) => expense.status === 'pending' && !expense.voided_at).reduce((sum, expense) => sum + expense.amount, 0),
        ),
        total_utilities: round2(utilities.reduce((sum, utility) => sum + utility.total_amount, 0)),
        total_deposits: round2(deposits.reduce((sum, deposit) => sum + deposit.amount, 0)),
        active_members: state.members.filter((member) => member.status === 'active').length,
      }
    },

    async loadClientErrors() {
      return []
    },

    async isPlatformAdmin() {
      // The demo is the only place a signed-in account can try the console.
      return true
    },

    async adminOverview(): Promise<AdminOverview> {
      const latest = [...state.cycles].sort((a, b) => b.month_label.localeCompare(a.month_label))[0] ?? null
      const users = state.members.map((member) => ({
        id: member.user_id,
        full_name: member.profile.full_name,
        email: member.profile.email,
        created_at: new Date(0).toISOString(),
        terms_accepted_at: member.profile.terms_accepted_at ?? null,
        deleted_at: member.profile.deleted_at ?? null,
        mess_count: member.status === 'active' ? 1 : 0,
        is_platform_admin: member.user_id === state.profile.id,
      }))
      const proRequests = (state.proRequests ?? []).map((entry, index) => ({
        id: `pro-${index}`,
        mess_id: state.mess.id,
        mess_name: state.mess.name,
        user_id: state.profile.id,
        user_name: state.profile.full_name,
        user_email: state.profile.email,
        note: entry.note,
        status: entry.status ?? 'new',
        created_at: entry.at,
      }))
      return {
        allowed: true,
        users,
        messes: [
          {
            id: state.mess.id,
            name: state.mess.name,
            invite_code: state.mess.invite_code,
            member_count: state.members.filter((member) => member.status === 'active').length,
            is_pro_mess: state.mess.is_pro_mess,
            pro_until: state.mess.pro_until ?? null,
            cycle_label: latest?.month_label ?? null,
            cycle_status: latest?.status ?? null,
            open_reports: (state.reports ?? []).filter((report) => report.status === 'open').length,
            created_at: new Date(0).toISOString(),
          },
        ],
        reports: state.reports ?? [],
        pro_requests: proRequests,
        announcements: state.announcements ?? [],
        events: state.events ?? [],
      }
    },

    async adminSaveAnnouncement(input: AnnouncementInput) {
      state.announcements = state.announcements ?? []
      const now = new Date().toISOString()
      const id = input.id ?? uid('announcement')
      const row: PlatformAnnouncement = {
        id,
        title: input.title.trim().slice(0, 120),
        body: input.body.trim().slice(0, 2000),
        audience: input.audience,
        mess_id: input.audience === 'mess' ? input.messId ?? state.mess.id : null,
        mess_name: input.audience === 'mess' ? state.mess.name : null,
        pinned: input.pinned ?? false,
        published: input.published ?? true,
        created_at: now,
      }
      const index = state.announcements.findIndex((entry) => entry.id === id)
      if (index >= 0) state.announcements[index] = row
      else state.announcements.unshift(row)
      persist()
      return id
    },

    async adminDeleteAnnouncement(id) {
      state.announcements = (state.announcements ?? []).filter((entry) => entry.id !== id)
      persist()
    },

    async adminSaveEvent(input: PlatformEventInput) {
      state.events = state.events ?? []
      const now = new Date().toISOString()
      const id = input.id ?? uid('event')
      const row: PlatformEvent = {
        id,
        title: input.title.trim().slice(0, 120),
        description: (input.description ?? '').slice(0, 2000),
        starts_at: input.startsAt,
        ends_at: input.endsAt ?? null,
        location: (input.location ?? '').slice(0, 200),
        mess_id: input.messId ?? null,
        mess_name: input.messId === state.mess.id ? state.mess.name : null,
        published: input.published ?? true,
        created_at: now,
      }
      const index = state.events.findIndex((entry) => entry.id === id)
      if (index >= 0) state.events[index] = row
      else state.events.unshift(row)
      persist()
      return id
    },

    async adminDeleteEvent(id) {
      state.events = (state.events ?? []).filter((entry) => entry.id !== id)
      persist()
    },

    async adminResolveReport(id, action) {
      const report = (state.reports ?? []).find((entry) => entry.id === id)
      if (!report) throw new Error('Report not found')
      if (report.status !== 'open') throw new Error('That report was already handled.')
      if (action === 'remove' && report.target_type === 'message') {
        state.messages = state.messages.filter((message) => message.id !== report.target_id)
      }
      report.status = action === 'remove' ? 'actioned' : 'dismissed'
      report.resolved_by = state.profile.id
      report.resolved_at = new Date().toISOString()
      persist()
    },

    async adminSetProRequest(id, action, days = 30) {
      const index = Number(id.replace('pro-', ''))
      const entry = state.proRequests?.[index]
      if (!entry) throw new Error('That request no longer exists.')
      if ((entry.status ?? 'new') !== 'new') throw new Error('That request was already handled.')
      entry.status = action === 'grant' ? 'granted' : 'declined'
      if (action === 'grant') {
        state.mess.is_pro_mess = true
        state.mess.pro_until = new Date(Date.now() + days * 86400_000).toISOString()
        state.mess.pro_plan = 'early-access'
        state.mess.pro_reference = 'admin-grant'
      }
      persist()
    },

    async adminSetPlatformAdmin(userId, enabled) {
      if (!enabled && userId === state.profile.id) {
        throw new Error('You cannot remove your own owner access.')
      }
    },

    // ---- Owner controls (021) --------------------------------------------

    async loadAppSettings() {
      return state.appSettings ?? DEMO_SETTINGS
    },

    async myRestrictions() {
      const active = (state.suspensions ?? []).filter((entry) => !entry.until || Date.parse(entry.until) > Date.now())
      const user = active.find((entry) => entry.target_type === 'user' && entry.target_id === state.profile.id)
      const mess = active.find((entry) => entry.target_type === 'mess' && entry.target_id === state.mess.id)
      return {
        user: user ? { reason: user.reason, until: user.until } : null,
        mess: mess ? { reason: mess.reason, until: mess.until } : null,
      }
    },

    async adminInsights() {
      const active = (state.suspensions ?? []).filter((entry) => !entry.until || Date.parse(entry.until) > Date.now())
      const week = Date.now() - 7 * 86400_000
      return {
        users_total: state.members.length,
        users_new_week: 0,
        messes_total: 1 + state.leaderboard.filter((row) => row.id !== state.mess.id).length,
        messes_new_week: 0,
        messes_active_week: 1,
        messages_week: state.messages.filter((message) => Date.parse(message.created_at) >= week).length,
        games_week: state.games.filter((room) => Date.parse(room.created_at) >= week).length,
        open_reports: (state.reports ?? []).filter((report) => report.status === 'open').length,
        errors_day: 0,
        push_devices: 0,
        suspended_users: active.filter((entry) => entry.target_type === 'user').length,
        suspended_messes: active.filter((entry) => entry.target_type === 'mess').length,
        suspensions: active,
        errors: [],
        audit: state.audit ?? [],
      }
    },

    async adminSuspend({ type, id, reason, days }) {
      if (type === 'user' && id === state.profile.id) throw new Error('You cannot suspend yourself.')
      if (reason.trim().length < 3) throw new Error('Give a reason the member will see (at least 3 characters).')
      const name =
        type === 'user'
          ? (state.members.find((member) => member.user_id === id)?.profile.full_name ?? null)
          : id === state.mess.id
            ? state.mess.name
            : (state.leaderboard.find((row) => row.id === id)?.name ?? null)
      state.suspensions = [
        {
          id: uid('suspension'),
          target_type: type,
          target_id: id,
          target_name: name,
          reason: reason.trim(),
          until: days ? new Date(Date.now() + days * 86400_000).toISOString() : null,
          created_at: new Date().toISOString(),
        },
        ...(state.suspensions ?? []).filter((entry) => !(entry.target_type === type && entry.target_id === id)),
      ]
      demoAudit('platform_suspensions.insert', 'platform_suspensions', id, { target_type: type, reason: reason.trim(), days })
      persist()
    },

    async adminLiftSuspension(type, id) {
      const before = (state.suspensions ?? []).length
      state.suspensions = (state.suspensions ?? []).filter((entry) => !(entry.target_type === type && entry.target_id === id))
      if (state.suspensions.length === before) throw new Error('There is no active suspension to lift.')
      demoAudit('platform_suspensions.update', 'platform_suspensions', id, { lifted_at: { from: null, to: new Date().toISOString() } })
      persist()
    },

    async adminSaveSettings(settings) {
      if (settings.notice.length > 280) throw new Error('Keep the notice under 280 characters.')
      const before = state.appSettings ?? DEMO_SETTINGS
      const changes: Record<string, unknown> = {}
      for (const key of Object.keys(settings) as (keyof AppSettings)[]) {
        if (before[key] !== settings[key]) changes[key] = { from: before[key], to: settings[key] }
      }
      state.appSettings = { ...settings, notice: settings.notice.trim() }
      if (Object.keys(changes).length) demoAudit('app_settings.update', 'app_settings', 'true', changes)
      persist()
      ping('app_settings')
    },

    async adminOpenReportCount() {
      return (state.reports ?? []).filter((report) => report.status === 'open').length
    },

    async notifyPush() {
      // The demo has no push server.
    },

    async sendAnnouncementPush() {
      return 'unconfigured' as const
    },

    async reportClientError() {
      // Demo data lives on this device only; there is no server to log to.
    },

    async setMessPro({ messId, until, plan, reference }) {
      if (state.mess.id !== messId) throw new Error('That mess is not in this demo.')
      state.mess.pro_until = until
      state.mess.is_pro_mess = Boolean(until && new Date(until).getTime() > Date.now())
      state.mess.pro_plan = plan ?? ''
      state.mess.pro_reference = reference ?? ''
      persist()
    },

    async unlockFrame(frame) {
      state.profile.avatar_frame = frame
      state.profile.frame_unlocked_until = new Date(Date.now() + 24 * 3600_000).toISOString()
      const member = state.members.find((entry) => entry.user_id === state.profile.id)
      if (member) member.profile = state.profile
      persist()
    },
  }
}

export function resetDemoData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}


