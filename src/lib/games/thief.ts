/**
 * Mess Thief (চোর-পুলিশ) — a 5–7 player hidden-role game.
 *
 * In a live room the server (migration 016) deals the roles, keeps them secret
 * and settles each phase; this module mirrors those rules so the offline demo
 * plays the same game and the tests can pin them down.
 *
 *   Roles   one Thief (two at seven players), one Police, the rest Mates.
 *   Night   everyone alive picks someone, so nobody can tell who acted. The
 *           Thief's pick goes to bed hungry and is out; the Police learns
 *           whether their pick is a thief; a Mate's pick does nothing.
 *   Day     everyone alive votes; the single top vote is out, a tie spares all.
 *   Win     Mates when every thief is out; thieves when they are at least as
 *           many as everyone else still in.
 */

export type ThiefRole = 'thief' | 'police' | 'mate'
export type ThiefPhase = 'night' | 'day' | 'finished'
export type ThiefWinner = 'mates' | 'thieves'

export const THIEF_MIN_PLAYERS = 5
export const THIEF_MAX_PLAYERS = 7
/** Seconds before the host may move a stuck phase on. */
export const THIEF_HURRY_AFTER = 90

export interface ThiefLogEntry {
  round: number
  kind: 'hungry' | 'quiet' | 'voted' | 'novote'
  user?: string
  role?: ThiefRole
  votes?: number
}

export interface ThiefState {
  version: 1
  mode: 'server' | 'demo'
  players: string[]
  names: Record<string, string>
  alive: string[]
  phase: ThiefPhase
  round: number
  /** Who has picked this phase — never what they picked. */
  acted: string[]
  log: ThiefLogEntry[]
  winner: ThiefWinner | null
  /** Every role, revealed only when the game ends. */
  roles: Record<string, ThiefRole> | null
  host: string
  phaseStartedAt: string
  /** Whether the guild points were paid (false when the daily cap was hit). */
  paid?: boolean
}

/** What the server tells one player about themselves. */
export interface ThiefSecret {
  role: ThiefRole
  /** Fellow thieves (seven-player games). */
  partners: string[]
  /** The Police's results so far. */
  checks: { round: number; target: string; thief: boolean }[]
  /** This phase's own pick, if any. */
  target: string | null
}

export interface ThiefAction {
  round: number
  phase: 'night' | 'day'
  user: string
  target: string | null
  at: number
}

export function thiefCount(players: number): number {
  return players >= 7 ? 2 : 1
}

/** Deals roles in a random order: thieves first, then the Police, then Mates. */
export function dealThiefRoles(players: string[], random: () => number = Math.random): Record<string, ThiefRole> {
  const shuffled = players
    .map((id) => ({ id, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map((entry) => entry.id)
  const thieves = thiefCount(players.length)
  const roles: Record<string, ThiefRole> = {}
  shuffled.forEach((id, index) => {
    roles[id] = index < thieves ? 'thief' : index === thieves ? 'police' : 'mate'
  })
  return roles
}

export function createThief(
  players: string[],
  names: Record<string, string>,
  host: string,
  now: Date = new Date(),
): ThiefState {
  return {
    version: 1,
    mode: 'demo',
    players: [...players],
    names,
    alive: [...players],
    phase: 'night',
    round: 1,
    acted: [],
    log: [],
    winner: null,
    roles: null,
    host,
    phaseStartedAt: now.toISOString(),
  }
}

/** Why a pick is refused, or null when it is allowed. Mirrors thief_act. */
export function pickProblem(
  state: ThiefState,
  roles: Record<string, ThiefRole>,
  user: string,
  target: string | null,
): string | null {
  if (state.phase === 'finished') return 'This game is over.'
  if (!roles[user]) return 'You are not in this game.'
  if (!state.alive.includes(user)) return 'You are out of this round — watch the others.'
  if (target !== null) {
    if (!state.alive.includes(target)) return 'Pick someone who is still in the game.'
    if (target === user) return 'Pick someone other than yourself.'
    if (state.phase === 'night' && roles[user] === 'thief' && roles[target] === 'thief') return 'That one is on your side.'
  } else if (state.phase === 'night' && roles[user] !== 'mate') {
    return 'Pick a player.'
  }
  return null
}

/** The most-picked target among `picks`; ties go to the latest pick (night) or to nobody (day). */
function topTarget(picks: ThiefAction[], tieSparesAll: boolean): { target: string | null; votes: number } {
  const counts = new Map<string, { votes: number; last: number }>()
  for (const pick of picks) {
    if (!pick.target) continue
    const entry = counts.get(pick.target) ?? { votes: 0, last: 0 }
    entry.votes += 1
    entry.last = Math.max(entry.last, pick.at)
    counts.set(pick.target, entry)
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1].votes - a[1].votes || b[1].last - a[1].last)
  if (!ranked.length) return { target: null, votes: 0 }
  const [first, second] = ranked
  if (tieSparesAll && second && second[1].votes === first[1].votes) return { target: null, votes: first[1].votes }
  return { target: first[0], votes: first[1].votes }
}

/** Settles the current phase and decides the winner. Mirrors thief_resolve. */
export function resolveThief(
  state: ThiefState,
  roles: Record<string, ThiefRole>,
  actions: ThiefAction[],
  now: Date = new Date(),
): ThiefState {
  if (state.phase === 'finished') return state
  const alive = new Set(state.alive)
  const picks = actions.filter(
    (action) =>
      action.round === state.round &&
      action.phase === state.phase &&
      alive.has(action.user) &&
      (action.target === null || alive.has(action.target)),
  )
  const log = [...state.log]
  let nextAlive = [...state.alive]
  let next: ThiefState

  if (state.phase === 'night') {
    const { target } = topTarget(
      picks.filter((pick) => roles[pick.user] === 'thief'),
      false,
    )
    if (target) {
      nextAlive = nextAlive.filter((id) => id !== target)
      log.push({ round: state.round, kind: 'hungry', user: target, role: roles[target] })
    } else {
      log.push({ round: state.round, kind: 'quiet' })
    }
    next = { ...state, phase: 'day' }
  } else {
    const { target, votes } = topTarget(picks, true)
    if (target) {
      nextAlive = nextAlive.filter((id) => id !== target)
      log.push({ round: state.round, kind: 'voted', user: target, role: roles[target], votes })
    } else {
      log.push({ round: state.round, kind: 'novote' })
    }
    next = { ...state, phase: 'night', round: state.round + 1 }
  }

  next = { ...next, alive: nextAlive, log, acted: [], phaseStartedAt: now.toISOString() }

  const thieves = nextAlive.filter((id) => roles[id] === 'thief').length
  const others = nextAlive.length - thieves
  const winner: ThiefWinner | null = thieves === 0 ? 'mates' : thieves >= others ? 'thieves' : null
  if (winner) next = { ...next, phase: 'finished', winner, roles: { ...roles } }
  return next
}

/** True when `user` is on the winning side of a finished game. */
export function thiefWon(state: ThiefState, user: string): boolean {
  if (state.phase !== 'finished' || !state.roles || !state.winner) return false
  const role = state.roles[user]
  if (!role) return false
  return state.winner === 'thieves' ? role === 'thief' : role !== 'thief'
}

export function readThiefState(raw: unknown): ThiefState | null {
  const value = raw as Partial<ThiefState> | null
  if (!value || value.version !== 1 || !Array.isArray(value.players) || !Array.isArray(value.alive)) return null
  return {
    ...(value as ThiefState),
    acted: Array.isArray(value.acted) ? value.acted : [],
    log: Array.isArray(value.log) ? value.log : [],
    names: value.names ?? {},
  }
}
