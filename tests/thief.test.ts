import { describe, expect, test } from 'bun:test'
import {
  createThief,
  dealThiefRoles,
  pickProblem,
  resolveThief,
  thiefWon,
  type ThiefAction,
  type ThiefRole,
} from '../src/lib/games/thief'

const players = ['a', 'b', 'c', 'd', 'e']
const roles: Record<string, ThiefRole> = { a: 'thief', b: 'police', c: 'mate', d: 'mate', e: 'mate' }
const names = Object.fromEntries(players.map((id) => [id, id.toUpperCase()]))
const act = (round: number, phase: 'night' | 'day', user: string, target: string | null, at = 1): ThiefAction => ({
  round,
  phase,
  user,
  target,
  at,
})

describe('Mess Thief', () => {
  test('deals one thief and one police up to six players, two thieves at seven', () => {
    const five = Object.values(dealThiefRoles(players))
    expect(five.filter((role) => role === 'thief')).toHaveLength(1)
    expect(five.filter((role) => role === 'police')).toHaveLength(1)
    const seven = Object.values(dealThiefRoles([...players, 'f', 'g']))
    expect(seven.filter((role) => role === 'thief')).toHaveLength(2)
    expect(seven.filter((role) => role === 'police')).toHaveLength(1)
  })

  test('night: the thief pick goes hungry, then it is day', () => {
    const state = createThief(players, names, 'a')
    const next = resolveThief(state, roles, [act(1, 'night', 'a', 'c'), act(1, 'night', 'b', 'a'), act(1, 'night', 'd', 'e')])
    expect(next.phase).toBe('day')
    expect(next.alive).not.toContain('c')
    expect(next.log.at(-1)).toMatchObject({ kind: 'hungry', user: 'c', role: 'mate' })
  })

  test('a mate pick at night never removes anyone', () => {
    const state = createThief(players, names, 'a')
    const next = resolveThief(state, roles, [act(1, 'night', 'd', 'e'), act(1, 'night', 'b', 'a')])
    expect(next.alive).toHaveLength(5)
    expect(next.log.at(-1)?.kind).toBe('quiet')
  })

  test('day: a tied vote spares everyone and starts the next night', () => {
    const state = { ...createThief(players, names, 'a'), phase: 'day' as const }
    const next = resolveThief(state, roles, [act(1, 'day', 'a', 'b'), act(1, 'day', 'b', 'a'), act(1, 'day', 'c', 'd')])
    expect(next.alive).toHaveLength(5)
    expect(next.phase).toBe('night')
    expect(next.round).toBe(2)
  })

  test('voting out the only thief wins it for the mates and reveals roles', () => {
    const state = { ...createThief(players, names, 'a'), phase: 'day' as const }
    const votes = ['b', 'c', 'd', 'e'].map((user) => act(1, 'day', user, 'a'))
    const next = resolveThief(state, roles, [...votes, act(1, 'day', 'a', 'b')])
    expect(next.phase).toBe('finished')
    expect(next.winner).toBe('mates')
    expect(next.roles?.a).toBe('thief')
    expect(thiefWon(next, 'c')).toBe(true)
    expect(thiefWon(next, 'a')).toBe(false)
  })

  test('the thief wins once they match everyone else still in', () => {
    const state = { ...createThief(players, names, 'a'), alive: ['a', 'b', 'c'] }
    const next = resolveThief(state, roles, [act(1, 'night', 'a', 'b')])
    expect(next.winner).toBe('thieves')
    expect(thiefWon(next, 'a')).toBe(true)
  })

  test('picks are checked the same way the server checks them', () => {
    const state = createThief(players, names, 'a')
    expect(pickProblem(state, roles, 'a', 'a')).toMatch(/other than yourself/)
    expect(pickProblem(state, roles, 'b', null)).toMatch(/Pick a player/)
    expect(pickProblem(state, roles, 'c', null)).toBeNull()
    expect(pickProblem({ ...state, alive: ['a', 'b', 'd', 'e'] }, roles, 'c', 'a')).toMatch(/out of this round/)
    const seven: Record<string, ThiefRole> = { ...roles, f: 'thief', g: 'mate' }
    expect(pickProblem(createThief([...players, 'f', 'g'], names, 'a'), seven, 'a', 'f')).toMatch(/your side/)
  })
})
