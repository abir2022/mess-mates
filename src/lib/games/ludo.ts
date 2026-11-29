/**
 * Mess Ludo — 15×15 board, four seats, two teams (0 & 2 against 1 & 3).
 *
 * Pure rules only. The die itself is never rolled here for a live room: the
 * server rolls it through `game_roll` and this reducer is given the result, so
 * a browser cannot choose its own six. `setDice` exists for bots and for the
 * offline demo, and every state carries the roll ledger the server filled in.
 *
 * Seat geometry
 *   seat 0 — top-left yard, starts on the left arm at track 0
 *   seat 1 — top-right yard, starts on the top arm at track 13
 *   seat 2 — bottom-right yard, starts on the right arm at track 26
 *   seat 3 — bottom-left yard, starts on the bottom arm at track 39
 *
 * A token's `step`
 *   -1     in the yard
 *   0–50   on the 52-cell shared track
 *   51–55  in its own five-cell home column
 *   56     home
 */

export const LUDO_SEATS = 4
export const LUDO_TRACK_STEPS = 51
export const LUDO_HOME_STEP = 56

export type LudoCell = [number, number]

/** The 52-cell shared loop, clockwise from seat 0's start square. */
export const LUDO_TRACK: LudoCell[] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0],
]

export const LUDO_START_INDEX = [0, 13, 26, 39]
export const LUDO_SAFE_INDEXES = new Set([0, 8, 13, 21, 26, 34, 39, 47])
export const LUDO_TEAM: Record<number, 'a' | 'b'> = { 0: 'a', 1: 'b', 2: 'a', 3: 'b' }

export const LUDO_HOME_COLUMN: Record<number, LudoCell[]> = {
  0: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  1: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  2: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  3: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
}

export const LUDO_HOME_CELL: Record<number, LudoCell> = {
  0: [7, 6],
  1: [6, 7],
  2: [7, 8],
  3: [8, 7],
}

/** Where a seat's four tokens wait before they enter the board. */
export const LUDO_YARD: Record<number, LudoCell[]> = {
  0: [[1, 1], [1, 4], [4, 1], [4, 4]],
  1: [[1, 10], [1, 13], [4, 10], [4, 13]],
  2: [[10, 10], [10, 13], [13, 10], [13, 13]],
  3: [[10, 1], [10, 4], [13, 1], [13, 4]],
}

export interface LudoToken {
  id: string
  seat: number
  step: number
}

export interface LudoRoll {
  seq: number
  seat: number
  dice: number
  by: string | null
  at?: string
}

export interface LudoState {
  version: 1
  /** Seat owner per chair; null is a bot, and any member may roll for it. */
  seats: (string | null)[]
  tokens: LudoToken[]
  turn: number
  /** The roll waiting to be played, or null. */
  dice: number | null
  seq: number
  rolls: LudoRoll[]
  phase: 'playing' | 'finished'
  winnerSeat: number | null
  winnerTeam: 'a' | 'b' | null
  /**
   * Player names by user id, filled for a mess-vs-mess room so the visiting
   * mess can show the rival seats (its own workspace does not contain them).
   */
  rosters?: Record<string, string>
}

export const LUDO_LEDGER_LIMIT = 40

export function createLudo(seats: (string | null)[]): LudoState {
  const chairs = [0, 1, 2, 3].map((seat) => seats[seat] ?? null)
  return {
    version: 1,
    seats: chairs,
    tokens: [0, 1, 2, 3].flatMap((seat) =>
      [0, 1, 2, 3].map((index) => ({ id: `s${seat}t${index}`, seat, step: -1 })),
    ),
    turn: 0,
    dice: null,
    seq: 0,
    rolls: [],
    phase: 'playing',
    winnerSeat: null,
    winnerTeam: null,
  }
}

export function trackIndex(seat: number, step: number): number | null {
  if (step < 0 || step > 50) return null
  return (LUDO_START_INDEX[seat] + step) % LUDO_TRACK.length
}

/** The board cell a token occupies, or null while it is still in the yard. */
export function tokenCell(token: LudoToken): LudoCell | null {
  if (token.step < 0) return null
  if (token.step <= 50) return LUDO_TRACK[trackIndex(token.seat, token.step) as number]
  if (token.step < LUDO_HOME_STEP) return LUDO_HOME_COLUMN[token.seat][token.step - LUDO_TRACK_STEPS]
  return LUDO_HOME_CELL[token.seat]
}

export function tokensOf(state: LudoState, seat: number): LudoToken[] {
  return state.tokens.filter((token) => token.seat === seat)
}

/** Every token that can legally use `dice` right now. */
export function movesFor(state: LudoState, seat: number, dice: number): LudoToken[] {
  if (dice < 1 || dice > 6) return []
  return tokensOf(state, seat).filter((token) => {
    if (token.step < 0) return dice === 6
    return token.step + dice <= LUDO_HOME_STEP
  })
}

export function hasMove(state: LudoState, dice: number | null): boolean {
  if (dice === null) return false
  return movesFor(state, state.turn, dice).length > 0
}

function nextSeat(seat: number): number {
  return (seat + 1) % LUDO_SEATS
}

function trimmed(rolls: LudoRoll[]): LudoRoll[] {
  return rolls.length > LUDO_LEDGER_LIMIT ? rolls.slice(rolls.length - LUDO_LEDGER_LIMIT) : rolls
}

/**
 * Applies a die to one token. Returns the same state unchanged when the move is
 * not legal, so a stale tap cannot corrupt a game.
 */
export function applyMove(state: LudoState, tokenId: string, dice: number = state.dice ?? 0): LudoState {
  if (state.phase === 'finished') return state
  if (dice < 1 || dice > 6) return state

  const token = state.tokens.find((entry) => entry.id === tokenId)
  if (!token || token.seat !== state.turn) return state
  if (!movesFor(state, state.turn, dice).some((entry) => entry.id === tokenId)) return state

  const nextStep = token.step < 0 ? 0 : token.step + dice
  let tokens = state.tokens.map((entry) => (entry.id === tokenId ? { ...entry, step: nextStep } : { ...entry }))

  // Capture: an opponent sharing a non-safe track square goes back to the yard.
  const index = trackIndex(token.seat, nextStep)
  if (index !== null && !LUDO_SAFE_INDEXES.has(index)) {
    tokens = tokens.map((entry) => {
      if (entry.seat === token.seat) return entry
      if (LUDO_TEAM[entry.seat] === LUDO_TEAM[token.seat]) return entry
      if (entry.step < 0 || entry.step > 50) return entry
      return trackIndex(entry.seat, entry.step) === index ? { ...entry, step: -1 } : entry
    })
  }

  const homeAll = tokens.filter((entry) => entry.seat === token.seat).every((entry) => entry.step === LUDO_HOME_STEP)

  if (homeAll) {
    return {
      ...state,
      tokens,
      dice: null,
      phase: 'finished',
      winnerSeat: token.seat,
      winnerTeam: LUDO_TEAM[token.seat],
      seq: state.seq + 1,
    }
  }

  // A six earns another roll for the same seat.
  return {
    ...state,
    tokens,
    dice: null,
    turn: dice === 6 ? state.turn : nextSeat(state.turn),
    seq: state.seq + 1,
  }
}

/** Records the die the server returned, or a local one in the demo. */
export function setDice(state: LudoState, dice: number, roll?: LudoRoll): LudoState {
  if (state.phase === 'finished') return state
  if (dice < 1 || dice > 6) return state
  return {
    ...state,
    dice,
    rolls: roll ? trimmed([...state.rolls, roll]) : state.rolls,
  }
}

/** Used when a seat's die has no legal move. */
export function skipTurn(state: LudoState): LudoState {
  if (state.phase === 'finished' || state.dice === null) return state
  return { ...state, dice: null, turn: nextSeat(state.turn), seq: state.seq + 1 }
}

/** A bot's choice: capture first, then home, then the token nearest the finish. */
export function pickBotMove(state: LudoState): string | null {
  const dice = state.dice
  if (dice === null) return null
  const options = movesFor(state, state.turn, dice)
  if (options.length === 0) return null

  const captureScore = (token: LudoToken) => {
    const step = token.step < 0 ? 0 : token.step + dice
    const index = trackIndex(token.seat, step)
    if (index === null || LUDO_SAFE_INDEXES.has(index)) return 0
    return state.tokens.filter(
      (entry) =>
        entry.seat !== token.seat &&
        LUDO_TEAM[entry.seat] !== LUDO_TEAM[token.seat] &&
        entry.step >= 0 &&
        entry.step <= 50 &&
        trackIndex(entry.seat, entry.step) === index,
    ).length
  }

  return [...options]
    .sort((first, second) => {
      const capture = captureScore(second) - captureScore(first)
      if (capture !== 0) return capture
      const home = (second.step < 0 ? 0 : second.step + dice) - (first.step < 0 ? 0 : first.step + dice)
      return home
    })[0].id
}

/** Board cells keyed by "row,col", for the renderer. */
export function boardMap(): Map<string, { kind: 'track' | 'safe' | 'home' | 'homeColumn'; seat?: number; index?: number }> {
  const map = new Map<string, { kind: 'track' | 'safe' | 'home' | 'homeColumn'; seat?: number; index?: number }>()
  LUDO_TRACK.forEach(([row, col], index) => {
    map.set(`${row},${col}`, { kind: LUDO_SAFE_INDEXES.has(index) ? 'safe' : 'track', index })
  })
  for (let seat = 0; seat < LUDO_SEATS; seat += 1) {
    for (const [row, col] of LUDO_HOME_COLUMN[seat]) map.set(`${row},${col}`, { kind: 'homeColumn', seat })
    const [row, col] = LUDO_HOME_CELL[seat]
    map.set(`${row},${col}`, { kind: 'home', seat })
  }
  return map
}
