/**
 * Hand cricket (হাত ক্রিকেট) — the mess version: both players show a number
 * from 1 to 6. Same number means the batter is out, otherwise the batter adds
 * their number. This file is the whole rulebook and nothing else: no React, no
 * backend, so `bun test` can prove every branch of it.
 *
 * An innings ends on the first out or when the ball limit runs out (18 balls,
 * three overs, so a game cannot drag all night). The second side chases a
 * target, so a chase can finish early.
 */

export const HAND_CRICKET_BALLS = 18

export interface HandCricketInnings {
  /** The seat that is batting; also the index into `innings`. */
  batter: number
  runs: number
  balls: number
  out: boolean
}

export interface HandCricketLastBall {
  batter: number
  bowler: number
  runs: number
  out: boolean
}

export interface HandCricketState {
  version: 1
  /** Seat owner per side; null means a bot on this device. */
  seats: [string | null, string | null]
  innings: [HandCricketInnings, HandCricketInnings]
  /** The batting seat right now. */
  turn: number
  /** Runs needed by the chasing side, set when the first innings closes. */
  target: number | null
  ballsLimit: number
  phase: 'playing' | 'finished'
  last: HandCricketLastBall | null
  /** null on a tie. */
  winner: number | null
}

export function isBallNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6
}

export function createHandCricket(
  seats: [string | null, string | null],
  ballsLimit: number = HAND_CRICKET_BALLS,
): HandCricketState {
  return {
    version: 1,
    seats,
    innings: [
      { batter: 0, runs: 0, balls: 0, out: false },
      { batter: 1, runs: 0, balls: 0, out: false },
    ],
    turn: 0,
    target: null,
    ballsLimit: ballsLimit > 0 ? ballsLimit : HAND_CRICKET_BALLS,
    phase: 'playing',
    last: null,
    winner: null,
  }
}

/**
 * One delivery. Both numbers come from the players (or the bot); nothing here
 * is random, so the same call always produces the same state.
 */
export function playBall(state: HandCricketState, batter: number, bowler: number): HandCricketState {
  if (state.phase === 'finished') return state
  if (!isBallNumber(batter) || !isBallNumber(bowler)) return state

  const innings = state.innings.map((entry) => ({ ...entry })) as [HandCricketInnings, HandCricketInnings]
  const active = innings[state.turn]
  const out = batter === bowler
  const runs = out ? 0 : batter
  active.balls += 1
  active.runs += runs
  if (out) active.out = true

  const last: HandCricketLastBall = { batter, bowler, runs, out }
  const inningsOver = out || active.balls >= state.ballsLimit

  if (state.turn === 0) {
    if (!inningsOver) return { ...state, innings, last }
    return {
      ...state,
      innings,
      last,
      turn: 1,
      target: innings[0].runs + 1,
    }
  }

  const chased = state.target !== null && active.runs >= state.target
  if (!inningsOver && !chased) return { ...state, innings, last }

  const winner = innings[1].runs > innings[0].runs ? 1 : innings[1].runs < innings[0].runs ? 0 : null
  return { ...state, innings, last, phase: 'finished', winner }
}

/** A bot's number. Local matches only; nothing here is scored by the server. */
export function botNumber(random: () => number = Math.random): number {
  return 1 + Math.floor(random() * 6)
}

export function inningsSummary(state: HandCricketState) {
  return state.innings.map((entry) => ({
    seat: entry.batter,
    runs: entry.runs,
    balls: entry.balls,
    out: entry.out,
  }))
}

/** Who won, in words the UI can localise. */
export function matchResult(state: HandCricketState): 'home' | 'away' | 'draw' | 'live' {
  if (state.phase !== 'finished') return 'live'
  if (state.winner === null) return 'draw'
  return state.winner === 0 ? 'home' : 'away'
}
