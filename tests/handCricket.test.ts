import { describe, expect, test } from 'bun:test'
import {
  createHandCricket,
  matchResult,
  playBall,
  type HandCricketState,
} from '../src/lib/games/handCricket'

const fresh = (ballsLimit = 18): HandCricketState => createHandCricket(['a', 'b'], ballsLimit)

describe('hand cricket', () => {
  test('adds the batter number when the numbers differ', () => {
    const state = playBall(fresh(), 4, 2)
    expect(state.innings[0].runs).toBe(4)
    expect(state.innings[0].balls).toBe(1)
    expect(state.last).toEqual({ batter: 4, bowler: 2, runs: 4, out: false })
    expect(state.phase).toBe('playing')
  })

  test('the same number is out, and the chase target is set', () => {
    let state = playBall(fresh(), 3, 1)
    state = playBall(state, 5, 5)
    expect(state.innings[0].out).toBe(true)
    expect(state.innings[0].runs).toBe(3)
    expect(state.turn).toBe(1)
    expect(state.target).toBe(4)
    expect(state.phase).toBe('playing')
  })

  test('an innings also ends when the ball limit runs out', () => {
    let state = fresh(2)
    state = playBall(state, 6, 1)
    state = playBall(state, 6, 2)
    expect(state.innings[0].balls).toBe(2)
    expect(state.turn).toBe(1)
    expect(state.target).toBe(13)
  })

  test('the chase finishes the match the moment the target is passed', () => {
    let state = playBall(fresh(), 2, 1)
    state = playBall(state, 1, 1) // out on 2, target 3
    expect(state.target).toBe(3)
    state = playBall(state, 3, 6)
    expect(state.phase).toBe('finished')
    expect(state.winner).toBe(1)
    expect(matchResult(state)).toBe('away')
  })

  test('equal totals are a draw, and a draw never names a winner', () => {
    let state = playBall(fresh(), 4, 1) // first side 4
    state = playBall(state, 1, 1) // out, target 5
    state = playBall(state, 4, 2) // second side 4
    state = playBall(state, 2, 2) // out on 6
    expect(state.phase).toBe('finished')
    expect(state.winner).toBeNull()
    expect(matchResult(state)).toBe('draw')
  })

  test('out-of-range picks are ignored instead of corrupting the score', () => {
    const state = fresh()
    expect(playBall(state, 0, 3)).toBe(state)
    expect(playBall(state, 7, 3)).toBe(state)
    expect(playBall(state, 2.5, 3)).toBe(state)
  })

  test('a finished match cannot be bowled again', () => {
    let state = playBall(fresh(), 6, 1)
    state = playBall(state, 1, 1)
    state = playBall(state, 6, 1)
    state = playBall(state, 6, 6)
    expect(state.phase).toBe('finished')
    expect(playBall(state, 6, 1)).toBe(state)
  })
})
