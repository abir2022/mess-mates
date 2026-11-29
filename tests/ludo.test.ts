import { describe, expect, test } from 'bun:test'
import {
  applyMove,
  createLudo,
  LUDO_HOME_STEP,
  movesFor,
  pickBotMove,
  setDice,
  skipTurn,
  tokenCell,
  trackIndex,
  type LudoState,
  type LudoToken,
} from '../src/lib/games/ludo'

const fresh = () => createLudo(['a', 'b', 'a', 'b'])

function place(state: LudoState, id: string, step: number): LudoState {
  return { ...state, tokens: state.tokens.map((token) => (token.id === id ? { ...token, step } : token)) }
}

function seated(state: LudoState, seat: number): LudoState {
  return { ...state, turn: seat }
}

describe('ludo geometry', () => {
  test('each seat starts on its own arm and walks its own home column', () => {
    expect(tokenCell({ id: 'x', seat: 0, step: 0 })).toEqual([6, 1])
    expect(tokenCell({ id: 'x', seat: 1, step: 0 })).toEqual([1, 8])
    expect(tokenCell({ id: 'x', seat: 2, step: 0 })).toEqual([8, 13])
    expect(tokenCell({ id: 'x', seat: 3, step: 0 })).toEqual([13, 6])
    expect(tokenCell({ id: 'x', seat: 0, step: 50 })).toEqual([7, 0])
    expect(tokenCell({ id: 'x', seat: 0, step: 51 })).toEqual([7, 1])
    expect(tokenCell({ id: 'x', seat: 2, step: 51 })).toEqual([7, 13])
    expect(tokenCell({ id: 'x', seat: 0, step: LUDO_HOME_STEP })).toEqual([7, 6])
    expect(tokenCell({ id: 'x', seat: 0, step: -1 })).toBeNull()
  })

  test('track indexes wrap once per lap', () => {
    expect(trackIndex(0, 0)).toBe(0)
    expect(trackIndex(0, 51)).toBeNull()
    expect(trackIndex(1, 39)).toBe(0)
  })
})

describe('ludo rules', () => {
  test('a token only leaves the yard on a six', () => {
    const state = fresh()
    expect(movesFor(state, 0, 5)).toHaveLength(0)
    expect(movesFor(state, 0, 6)).toHaveLength(4)
  })

  test('a six keeps the turn, anything else passes it on', () => {
    let state = setDice(seated(fresh(), 0), 6)
    state = applyMove(state, 's0t0')
    expect(state.turn).toBe(0)
    expect(state.tokens.find((token) => token.id === 's0t0')?.step).toBe(0)

    state = setDice(state, 3)
    state = applyMove(state, 's0t0')
    expect(state.turn).toBe(1)
    expect(state.tokens.find((token) => token.id === 's0t0')?.step).toBe(3)
  })

  test('landing on an opponent sends it back to the yard', () => {
    let state = place(seated(fresh(), 0), 's0t0', 0)
    state = place(state, 's1t0', 40) // (13 + 40) % 52 = 1, the same square as step 1
    state = setDice(state, 1)
    state = applyMove(state, 's0t0')
    expect(trackIndex(1, 40)).toBe(trackIndex(0, 1))
    expect(state.tokens.find((token) => token.id === 's1t0')?.step).toBe(-1)
  })

  test('a partner is never captured, and safe squares protect anyone', () => {
    let state = place(seated(fresh(), 0), 's0t0', 0)
    state = place(state, 's2t0', 1) // seat 2 is seat 0's partner
    state = setDice(state, 1)
    state = applyMove(state, 's0t0')
    expect(state.tokens.find((token) => token.id === 's2t0')?.step).toBe(1)

    // Track 47 is a safe square, so an opponent standing there survives.
    let onSafe = place(seated(fresh(), 0), 's0t0', 46) // (0 + 46) % 52 = 46; a 1 lands on 47
    onSafe = place(onSafe, 's1t0', 34) // (13 + 34) % 52 = 47
    onSafe = setDice(onSafe, 1)
    onSafe = applyMove(onSafe, 's0t0')
    expect(trackIndex(0, 47)).toBe(47)
    expect(onSafe.tokens.find((token) => token.id === 's1t0')?.step).toBe(34)
  })

  test('home needs the exact number; an overshoot is not a legal move', () => {
    let state = place(seated(fresh(), 0), 's0t0', 54)
    expect(movesFor(state, 0, 3)).toHaveLength(0)
    state = setDice(state, 2)
    state = applyMove(state, 's0t0')
    expect(state.tokens.find((token) => token.id === 's0t0')?.step).toBe(LUDO_HOME_STEP)
  })

  test('bringing all four tokens home finishes the game and names the team', () => {
    let state = seated(fresh(), 0)
    state = place(state, 's0t0', LUDO_HOME_STEP)
    state = place(state, 's0t1', LUDO_HOME_STEP)
    state = place(state, 's0t2', LUDO_HOME_STEP)
    state = place(state, 's0t3', 54)
    state = setDice(state, 2)
    state = applyMove(state, 's0t3')
    expect(state.phase).toBe('finished')
    expect(state.winnerSeat).toBe(0)
    expect(state.winnerTeam).toBe('a')
  })

  test('a token from another seat cannot be moved on your turn', () => {
    const state = setDice(seated(fresh(), 0), 6)
    expect(applyMove(state, 's1t0')).toBe(state)
  })

  test('skipping clears the die and passes the turn', () => {
    const state = skipTurn(setDice(seated(fresh(), 2), 2))
    expect(state.dice).toBeNull()
    expect(state.turn).toBe(3)
  })
})

describe('ludo bot', () => {
  test('prefers a capture over a plain advance', () => {
    let state = place(seated(fresh(), 0), 's0t0', 0)
    state = place(state, 's0t1', 10)
    state = place(state, 's1t0', 40) // sits on track 1, reachable by s0t0 with a 1
    state = setDice(state, 1)
    expect(pickBotMove(state)).toBe('s0t0')
  })

  test('returns null when nothing can move', () => {
    const state = setDice(seated(fresh(), 0), 3)
    expect(pickBotMove(state)).toBeNull()
  })

  test('does not trip over a yards-full board', () => {
    const state = setDice(seated(fresh(), 0), 6)
    const choice = pickBotMove(state)
    expect(choice).not.toBeNull()
    expect(state.tokens.filter((token: LudoToken) => token.id === choice)).toHaveLength(1)
  })
})
