import type { GameRoom } from '../types'

/**
 * When a game room counts as over, and how the Arena groups rooms.
 * The thresholds mirror `game_tidy()` in migration 017. Before 017 runs, the
 * app uses these to hide quiet boards instead of closing them.
 */
export const ROOM_NOT_STARTED_MS = 2 * 60 * 60 * 1000
export const ROOM_IDLE_MS: Record<string, number> = {
  chess: 72 * 60 * 60 * 1000,
  challenge: 72 * 60 * 60 * 1000,
  thief: 6 * 60 * 60 * 1000,
  ludo: 24 * 60 * 60 * 1000,
  hand_cricket: 24 * 60 * 60 * 1000,
}
/** Finished boards stay listed this long, then move to Recent results. */
export const ROOM_FINISHED_SHOW_MS = 60 * 60 * 1000
export const RECENT_RESULTS_MS = 7 * 24 * 60 * 60 * 1000
export const RECENT_RESULTS_MAX = 5

export type ClosedReason = 'expired' | 'abandoned' | 'resigned' | 'left' | 'closed'

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Has anyone made a move yet? Mirrors `game_started()` in 017. */
export function roomStarted(room: Pick<GameRoom, 'game_type' | 'state'>): boolean {
  const state = room.state ?? {}
  switch (room.game_type) {
    case 'ludo':
      return list(state.rolls).length > 0
    case 'chess':
    case 'challenge':
      return list(state.history).length > 0
    case 'hand_cricket': {
      const first = list(state.innings)[0] as { balls?: number } | undefined
      return (first?.balls ?? 0) > 0
    }
    default:
      return true
  }
}

/** The people seated at a board (a duo Ludo player once), in seat order. */
export function roomPlayers(room: Pick<GameRoom, 'state'>): string[] {
  const state = (room.state ?? {}) as { seats?: unknown; players?: unknown }
  const raw = Array.isArray(state.players)
    ? state.players
    : state.players && typeof state.players === 'object'
      ? [(state.players as { w?: string | null }).w ?? null, (state.players as { b?: string | null }).b ?? null]
      : list(state.seats)
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
}

/**
 * Why a board that is not finished should count as over, or null while it is
 * still alive.
 */
export function roomStaleReason(room: GameRoom, now: number): 'expired' | 'abandoned' | null {
  if (room.status === 'finished') return null
  const quiet = now - new Date(room.updated_at).getTime()
  if (!Number.isFinite(quiet)) return null
  if (!roomStarted(room)) return quiet > ROOM_NOT_STARTED_MS ? 'expired' : null
  return quiet > (ROOM_IDLE_MS[room.game_type] ?? ROOM_IDLE_MS.ludo) ? 'abandoned' : null
}

export function roomClosedReason(room: GameRoom, now: number): ClosedReason | null {
  const stored = room.closed_reason
  if (stored === 'expired' || stored === 'abandoned' || stored === 'resigned' || stored === 'left' || stored === 'closed') {
    return stored
  }
  return roomStaleReason(room, now)
}

export interface RoomGroups {
  /** Live boards you are seated at, newest first. */
  mine: GameRoom[]
  /** Live boards in the mess you are not playing on. */
  others: GameRoom[]
  /** Boards that ended recently: won, resigned, expired or abandoned. */
  recent: GameRoom[]
}

/**
 * Splits rooms for the Games tab. A board that just ended stays in its live
 * group for an hour so the players see the result, then moves to Recent.
 */
export function groupRooms(rooms: GameRoom[], userId: string, now: number): RoomGroups {
  const groups: RoomGroups = { mine: [], others: [], recent: [] }
  const byNewest = [...rooms].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
  for (const room of byNewest) {
    if (room.game_type === 'dice') continue
    const age = now - new Date(room.updated_at).getTime()
    const over = room.status === 'finished' || roomStaleReason(room, now) !== null
    const justEnded = room.status === 'finished' && !room.closed_reason && age <= ROOM_FINISHED_SHOW_MS
    if (!over || justEnded) {
      if (roomPlayers(room).includes(userId)) groups.mine.push(room)
      else groups.others.push(room)
    } else if (age <= RECENT_RESULTS_MS && groups.recent.length < RECENT_RESULTS_MAX) {
      groups.recent.push(room)
    }
  }
  return groups
}

/** The board after it closes without a normal win. Mirrors `game_closed_state()` in 017. */
export function closeRoom(room: GameRoom, reason: ClosedReason, winnerUserId: string | null = null, winnerSeat: number | null = null): GameRoom {
  let state = room.state
  if (room.game_type === 'ludo' || room.game_type === 'hand_cricket' || room.game_type === 'thief') {
    state = { ...state, phase: 'finished', dice: null, ...(room.game_type === 'hand_cricket' ? { winner: winnerSeat } : {}) }
  }
  return { ...room, state, status: 'finished', closed_reason: reason, winner_user_id: winnerUserId, updated_at: new Date().toISOString() }
}

/**
 * One person leaves a board. Mirrors `game_leave()` in 017: a Ludo player's
 * seats become bots, leaving a started chess or cricket game resigns it, only a
 * Mess Thief host can end that game, and the opener or a manager may close a
 * board they are not playing on. Never pays points.
 */
export function leaveRoom(room: GameRoom, userId: string, canManage: boolean): GameRoom {
  if (room.status === 'finished') return room
  const seated = roomPlayers(room).includes(userId)
  if (!seated) {
    if (room.created_by !== userId && !canManage) throw new Error('Only the players, the opener or a manager can close this board.')
    return closeRoom(room, 'closed')
  }
  if (room.game_type === 'ludo') {
    const seats = list(room.state.seats).map((seat) => (seat === userId ? null : seat))
    const next: GameRoom = { ...room, state: { ...room.state, seats }, updated_at: new Date().toISOString() }
    return seats.some(Boolean) ? next : closeRoom(next, 'left')
  }
  if (room.game_type === 'thief') {
    if (room.created_by !== userId) throw new Error('Only the host can end a Mess Thief game. It closes by itself after six quiet hours.')
    return closeRoom(room, 'left')
  }
  const started = roomStarted(room)
  let other: string | null
  let otherSeat: number | null = null
  if (room.game_type === 'hand_cricket') {
    const seats = list(room.state.seats)
    otherSeat = seats[0] === userId ? 1 : 0
    other = typeof seats[otherSeat] === 'string' ? (seats[otherSeat] as string) : null
  } else {
    const players = (room.state.players ?? {}) as { w?: string | null; b?: string | null }
    other = (players.w === userId ? players.b : players.w) ?? null
  }
  return started ? closeRoom(room, 'resigned', other, otherSeat) : closeRoom(room, 'left')
}
