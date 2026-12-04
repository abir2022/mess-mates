import { describe, expect, test } from 'bun:test'
import { groupRooms, leaveRoom, roomClosedReason, roomPlayers, roomStaleReason, roomStarted } from '../src/lib/games/rooms'
import { createLudo } from '../src/lib/games/ludo'
import type { GameRoom } from '../src/lib/types'

const NOW = Date.parse('2026-12-04T12:00:00Z')
const HOUR = 60 * 60 * 1000
const ago = (ms: number) => new Date(NOW - ms).toISOString()

function room(partial: Partial<GameRoom> & Pick<GameRoom, 'game_type'>): GameRoom {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    mess_id: 'm',
    code: 'ABC123',
    state: {},
    status: 'active',
    winner_user_id: null,
    points_awarded: false,
    created_by: 'u1',
    created_at: ago(30 * HOUR),
    updated_at: ago(0),
    ...partial,
  }
}

const ludo = (rolls: number, seats: (string | null)[] = ['u1', null, null, null]) => ({
  ...(createLudo(seats) as unknown as Record<string, unknown>),
  rolls: Array.from({ length: rolls }, (_, seq) => ({ seq, seat: 0, dice: 3, by: null })),
})

describe('roomStarted', () => {
  test('per game', () => {
    expect(roomStarted(room({ game_type: 'ludo', state: ludo(0) }))).toBe(false)
    expect(roomStarted(room({ game_type: 'ludo', state: ludo(1) }))).toBe(true)
    expect(roomStarted(room({ game_type: 'chess', state: { history: [] } }))).toBe(false)
    expect(roomStarted(room({ game_type: 'chess', state: { history: ['e4'] } }))).toBe(true)
    expect(roomStarted(room({ game_type: 'hand_cricket', state: { innings: [{ balls: 0 }, { balls: 0 }] } }))).toBe(false)
    expect(roomStarted(room({ game_type: 'hand_cricket', state: { innings: [{ balls: 2 }, { balls: 0 }] } }))).toBe(true)
    expect(roomStarted(room({ game_type: 'thief', state: {} }))).toBe(true)
  })
})

describe('roomStaleReason', () => {
  test('an untouched board expires after two hours', () => {
    expect(roomStaleReason(room({ game_type: 'ludo', state: ludo(0), updated_at: ago(1 * HOUR) }), NOW)).toBeNull()
    expect(roomStaleReason(room({ game_type: 'ludo', state: ludo(0), updated_at: ago(3 * HOUR) }), NOW)).toBe('expired')
  })

  test('a started board is abandoned after its idle limit', () => {
    expect(roomStaleReason(room({ game_type: 'ludo', state: ludo(4), updated_at: ago(23 * HOUR) }), NOW)).toBeNull()
    expect(roomStaleReason(room({ game_type: 'ludo', state: ludo(4), updated_at: ago(25 * HOUR) }), NOW)).toBe('abandoned')
    expect(roomStaleReason(room({ game_type: 'chess', state: { history: ['e4'] }, updated_at: ago(48 * HOUR) }), NOW)).toBeNull()
    expect(roomStaleReason(room({ game_type: 'chess', state: { history: ['e4'] }, updated_at: ago(73 * HOUR) }), NOW)).toBe('abandoned')
    expect(roomStaleReason(room({ game_type: 'thief', updated_at: ago(7 * HOUR) }), NOW)).toBe('abandoned')
  })

  test('a finished board is never stale; a stored reason wins', () => {
    expect(roomStaleReason(room({ game_type: 'ludo', status: 'finished', updated_at: ago(99 * HOUR) }), NOW)).toBeNull()
    expect(roomClosedReason(room({ game_type: 'chess', status: 'finished', closed_reason: 'resigned' }), NOW)).toBe('resigned')
    expect(roomClosedReason(room({ game_type: 'chess', status: 'finished' }), NOW)).toBeNull()
  })
})

describe('roomPlayers', () => {
  test('chess, thief and seated games, a duo player once', () => {
    expect(roomPlayers({ state: { players: { w: 'a', b: 'b' } } })).toEqual(['a', 'b'])
    expect(roomPlayers({ state: { players: ['a', 'b', 'c'] } })).toEqual(['a', 'b', 'c'])
    expect(roomPlayers({ state: { seats: ['a', 'b', 'a', null] } })).toEqual(['a', 'b'])
    expect(roomPlayers({ state: {} })).toEqual([])
  })
})

describe('groupRooms', () => {
  test('splits live boards by seat and moves old ones to recent', () => {
    const mine = room({ id: 'mine', game_type: 'ludo', state: ludo(3) })
    const theirs = room({ id: 'theirs', game_type: 'chess', state: { players: { w: 'u2', b: 'u3' }, history: [] } })
    const justWon = room({ id: 'won', game_type: 'chess', status: 'finished', state: { players: { w: 'u1', b: 'u2' } }, updated_at: ago(0.5 * HOUR) })
    const oldWin = room({ id: 'old', game_type: 'chess', status: 'finished', updated_at: ago(5 * HOUR) })
    const quiet = room({ id: 'quiet', game_type: 'ludo', state: ludo(0), updated_at: ago(5 * HOUR) })
    const closed = room({ id: 'closed', game_type: 'ludo', status: 'finished', closed_reason: 'left', updated_at: ago(0.1 * HOUR) })
    const ancient = room({ id: 'ancient', game_type: 'ludo', status: 'finished', updated_at: ago(30 * 24 * HOUR) })
    const dice = room({ id: 'dice', game_type: 'dice' })

    const groups = groupRooms([oldWin, mine, theirs, justWon, quiet, closed, ancient, dice], 'u1', NOW)
    expect(groups.mine.map((entry) => entry.id)).toEqual(['mine', 'won'])
    expect(groups.others.map((entry) => entry.id)).toEqual(['theirs'])
    expect(groups.recent.map((entry) => entry.id)).toEqual(['closed', 'old', 'quiet'])
  })

  test('recent results are capped', () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      room({ id: `r${index}`, game_type: 'chess', status: 'finished', updated_at: ago((2 + index) * HOUR) }),
    )
    expect(groupRooms(many, 'u1', NOW).recent).toHaveLength(5)
  })
})

describe('leaveRoom', () => {
  test('a Ludo player becomes a bot; the last one closes the board', () => {
    const board = room({ game_type: 'ludo', state: ludo(3, ['u1', 'u2', 'u1', 'u2']) })
    const after = leaveRoom(board, 'u1', false)
    expect(after.status).toBe('active')
    expect(after.state.seats).toEqual([null, 'u2', null, 'u2'])
    const empty = leaveRoom(after, 'u2', false)
    expect(empty.status).toBe('finished')
    expect(empty.closed_reason).toBe('left')
    expect(empty.state.phase).toBe('finished')
  })

  test('leaving a started chess game resigns it to the other player, without points', () => {
    const board = room({ game_type: 'chess', state: { players: { w: 'u1', b: 'u2' }, history: ['e4'] } })
    const after = leaveRoom(board, 'u1', false)
    expect(after.closed_reason).toBe('resigned')
    expect(after.winner_user_id).toBe('u2')
    expect(after.points_awarded).toBe(false)
    const fresh = leaveRoom({ ...board, state: { players: { w: 'u1', b: 'u2' }, history: [] } }, 'u1', false)
    expect(fresh.closed_reason).toBe('left')
    expect(fresh.winner_user_id).toBeNull()
  })

  test('cricket resign names the other seat', () => {
    const board = room({ game_type: 'hand_cricket', state: { seats: ['u1', 'u2'], innings: [{ balls: 3 }, { balls: 0 }], phase: 'playing' } })
    const after = leaveRoom(board, 'u2', false)
    expect(after.winner_user_id).toBe('u1')
    expect(after.state.winner).toBe(0)
  })

  test('who may close what', () => {
    const thief = room({ game_type: 'thief', created_by: 'host', state: { players: ['host', 'u1', 'u2', 'u3', 'u4'] } })
    expect(() => leaveRoom(thief, 'u1', false)).toThrow()
    expect(leaveRoom(thief, 'host', false).closed_reason).toBe('left')
    const chess = room({ game_type: 'chess', created_by: 'u9', state: { players: { w: 'u2', b: 'u3' }, history: [] } })
    expect(() => leaveRoom(chess, 'u1', false)).toThrow()
    expect(leaveRoom(chess, 'u1', true).closed_reason).toBe('closed')
    expect(leaveRoom(chess, 'u9', false).closed_reason).toBe('closed')
  })
})
