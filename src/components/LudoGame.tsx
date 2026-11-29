import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dices, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { GameRoomBar } from './GameRoomBar'
import { Button, Pill } from './ui'
import {
  applyMove,
  boardMap,
  createLudo,
  LUDO_YARD,
  movesFor,
  pickBotMove,
  setDice,
  skipTurn,
  tokenCell,
  type LudoState,
  type LudoToken,
} from '../lib/games/ludo'
import { useI18n } from '../lib/i18n'
import { memberName } from '../lib/ledger'
import type { GameRoom } from '../lib/types'

const diceFaces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅']

const SEAT_TONE = [
  {
    soft: 'bg-rose-100 dark:bg-rose-900/40',
    solid: 'bg-rose-500',
    token: 'bg-rose-600 dark:bg-rose-400',
  },
  {
    soft: 'bg-emerald-100 dark:bg-emerald-900/40',
    solid: 'bg-emerald-500',
    token: 'bg-emerald-600 dark:bg-emerald-400',
  },
  {
    soft: 'bg-amber-100 dark:bg-amber-900/40',
    solid: 'bg-amber-500',
    token: 'bg-amber-500 dark:bg-amber-300',
  },
  {
    soft: 'bg-sky-100 dark:bg-sky-900/40',
    solid: 'bg-sky-500',
    token: 'bg-sky-600 dark:bg-sky-400',
  },
]

function readState(room: GameRoom): LudoState {
  const raw = room.state as unknown as Partial<LudoState> | null
  if (
    raw &&
    raw.version === 1 &&
    Array.isArray(raw.tokens) &&
    raw.tokens.length === 16 &&
    Array.isArray(raw.seats) &&
    raw.seats.length === 4
  ) {
    return raw as LudoState
  }
  return createLudo([])
}

/** Which 6×6 corner block a cell belongs to, or -1 outside the yards. */
function yardSeat(row: number, col: number): number {
  if (row <= 5 && col <= 5) return 0
  if (row <= 5 && col >= 9) return 1
  if (row >= 9 && col >= 9) return 2
  if (row >= 9 && col <= 5) return 3
  return -1
}

export function LudoGame({ room }: { room: GameRoom }) {
  const { ws, user, backend, busy, refresh } = useApp()
  const { t } = useI18n()
  const [localDie, setLocalDie] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const botTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Read on every render rather than memoised: demo mode mutates the room in
  // place, so a memo keyed on the room object would miss a server roll.
  const ludo = readState(room)
  const cellMap = useMemo(() => boardMap(), [])
  const movable = useMemo(() => {
    if (ludo.dice === null || ludo.phase === 'finished') return [] as LudoToken[]
    return movesFor(ludo, ludo.turn, ludo.dice)
  }, [ludo])

  const nameOf = useCallback(
    (seat: number) => {
      const owner = ludo.seats[seat]
      if (!owner) return t('arena.bot')
      // A cross-mess board carries the rival names in the room itself, because
      // the visiting mess's workspace has no rows for the other team.
      if (ludo.rosters?.[owner]) return ludo.rosters[owner]
      const member = ws?.members.find((entry) => entry.user_id === owner)
      return memberName(member)
    },
    [ludo.seats, ludo.rosters, ws, t],
  )

  const claimIfWon = useCallback(
    async (next: LudoState) => {
      if (next.phase !== 'finished') return
      const winner = next.winnerSeat === null ? null : next.seats[next.winnerSeat]
      // The database pays only on the winner's own device, so a mate's win waits
      // for them; a seat with no member behind it (bots) never pays.
      if (winner && winner === user?.id) await backend.finishGame(room.id, winner)
    },
    [backend, room.id, user?.id],
  )

  // Only reached before migration 011, where the table has no guard trigger and
  // the board is still written by hand. The footer says the board is local then.
  const persistLocal = useCallback(
    async (next: LudoState) => {
      const over = next.phase === 'finished'
      const winner = next.winnerSeat === null ? null : next.seats[next.winnerSeat]
      await backend.updateGame(room.id, {
        state: next as unknown as Record<string, unknown>,
        status: over ? 'finished' : 'active',
        winnerUserId: over ? winner : null,
      })
      if (over) await claimIfWon(next)
    },
    [backend, claimIfWon, room.id],
  )

  const send = useCallback(
    async (action: () => Promise<void>) => {
      if (busy || sending) return
      setSending(true)
      setError(null)
      try {
        await action()
        await refresh()
      } catch (err) {
        // The database explains a refused move better than a generic apology.
        setError(err instanceof Error ? err.message : t('arena.syncFailed'))
      } finally {
        setSending(false)
      }
    },
    [busy, refresh, sending, t],
  )

  const roll = useCallback(
    () =>
      send(async () => {
        if (ludo.phase === 'finished' || ludo.dice !== null) return
        // The die is rolled by the database and lands in the room's roll ledger.
        const result = await backend.rollGame(room.id)
        if (result) {
          setLocalDie(!result.authoritative)
          return
        }
        // A database before migration 011: play on, but say it was not verified.
        setLocalDie(true)
        const dice = 1 + Math.floor(Math.random() * 6)
        await persistLocal(setDice(ludo, dice, { seq: ludo.seq, seat: ludo.turn, dice, by: null }))
      }),
    [backend, ludo, persistLocal, room.id, send],
  )

  const play = useCallback(
    (tokenId: string) =>
      send(async () => {
        if (ludo.phase === 'finished') return
        // The server checks the turn, the die and the move, then records any win.
        const next = await backend.moveGame(room.id, tokenId)
        if (next) {
          await claimIfWon(next)
          return
        }
        const local = applyMove(ludo, tokenId)
        if (local !== ludo) await persistLocal(local)
      }),
    [backend, claimIfWon, ludo, persistLocal, room.id, send],
  )

  const pass = useCallback(
    () =>
      send(async () => {
        if (ludo.phase === 'finished' || ludo.dice === null) return
        const next = await backend.passGame(room.id)
        if (next) return
        const local = skipTurn(ludo)
        if (local !== ludo) await persistLocal(local)
      }),
    [backend, ludo, persistLocal, room.id, send],
  )

  const ownerSeat = ludo.seats[ludo.turn]
  const isBotTurn = ownerSeat === null
  const isMyTurn = Boolean(user && ownerSeat === user.id) || isBotTurn
  const finished = ludo.phase === 'finished'
  const winnerSeat = ludo.winnerSeat
  const winnerId = winnerSeat === null ? null : ludo.seats[winnerSeat]

  // A bot seat rolls and moves on its own. Any member's device may drive it; the
  // database still owns the die, and the turn is stamped in the room state.
  useEffect(() => {
    if (finished || !isBotTurn || error) return
    if (botTimer.current) clearTimeout(botTimer.current)
    botTimer.current = setTimeout(() => {
      if (ludo.dice === null) void roll()
      else {
        const tokenId = pickBotMove(ludo)
        if (tokenId) void play(tokenId)
        else void pass()
      }
    }, 800)
    return () => {
      if (botTimer.current) clearTimeout(botTimer.current)
    }
  }, [error, finished, isBotTurn, ludo, pass, play, roll])

  if (!ws || !user) return null

  const tokensAt = new Map<string, LudoToken[]>()
  for (const token of ludo.tokens) {
    const cell = token.step < 0 ? LUDO_YARD[token.seat][Number(token.id.slice(3))] : tokenCell(token)
    if (!cell) continue
    const key = `${cell[0]},${cell[1]}`
    tokensAt.set(key, [...(tokensAt.get(key) ?? []), token])
  }

  const movableIds = new Set(movable.map((token) => token.id))

  return (
    <div className="space-y-3">
      <GameRoomBar
        room={room}
        busy={busy}
        onSync={() => refresh()}
        status={
          <Pill tone={finished ? 'gold' : 'brand'}>
            {finished
              ? winnerSeat === null
                ? t('arena.cricketDraw')
                : t('arena.cricketWon', { name: nameOf(winnerSeat) })
              : isMyTurn
                ? t('arena.yourTurn')
                : t('arena.waitingTurn', { name: nameOf(ludo.turn) })}
          </Pill>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[0, 1, 2, 3].map((seat) => (
            <span
              key={seat}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${
                ludo.turn === seat && !finished
                  ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900'
                  : 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-200'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${SEAT_TONE[seat].solid}`} />
              {t('arena.seatN', { n: seat + 1 })} · {nameOf(seat)}
              {ludo.seats[seat] === user.id ? ` · ${t('dash.you')}` : ''}
            </span>
          ))}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[22rem]">
        <div
          className="grid gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-200 p-px dark:border-ink-700 dark:bg-ink-700"
          style={{ gridTemplateColumns: 'repeat(15, minmax(0, 1fr))' }}
          role="grid"
          aria-label={t('arena.ludoTitle')}
        >
          {Array.from({ length: 225 }, (_, index) => {
            const row = Math.floor(index / 15)
            const col = index % 15
            const key = `${row},${col}`
            const cell = cellMap.get(key)
            const yard = yardSeat(row, col)
            const here = tokensAt.get(key) ?? []

            let tone = 'bg-white dark:bg-ink-900'
            if (yard >= 0) tone = SEAT_TONE[yard].soft
            else if (cell?.kind === 'safe') tone = 'bg-brand-100 dark:bg-brand-900/50'
            else if (cell?.kind === 'track') tone = 'bg-white dark:bg-ink-800'
            else if (cell?.kind === 'homeColumn') tone = SEAT_TONE[cell.seat ?? 0].soft
            else if (cell?.kind === 'home') tone = SEAT_TONE[cell.seat ?? 0].solid
            else if (row >= 6 && row <= 8 && col >= 6 && col <= 8) tone = 'bg-brand-50 dark:bg-brand-900/30'

            const first = here.find((token) => movableIds.has(token.id))
            return (
              <button
                key={key}
                onClick={() => (first ? void play(first.id) : undefined)}
                aria-label={here.length ? `${row}-${col} · ${here.length}` : `${row}-${col}`}
                className={`relative flex aspect-square items-center justify-center ${tone}`}
              >
                {here.length ? (
                  <span className="flex flex-wrap items-center justify-center gap-px">
                    {here.slice(0, 2).map((token) => (
                      <span
                        key={token.id}
                        className={`block h-2 w-2 rounded-full ${SEAT_TONE[token.seat].token} ${
                          movableIds.has(token.id) ? 'ring-1 ring-ink-900 dark:ring-white' : ''
                        }`}
                      />
                    ))}
                    {here.length > 2 ? (
                      <span className="text-[7px] font-extrabold leading-none text-ink-600 dark:text-ink-200">
                        +{here.length - 2}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {finished ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-800/40 dark:text-amber-300">
            <Trophy className="h-6 w-6" />
          </div>
          <p className="text-sm font-extrabold text-ink-900 dark:text-ink-100">
            {winnerSeat === null ? t('arena.cricketDraw') : t('arena.cricketWon', { name: nameOf(winnerSeat) })}
          </p>
          <p className="mt-1 text-[11px] text-ink-500 dark:text-ink-300">
            {winnerId === user.id
              ? t('arena.youWin')
              : winnerId
                ? t('arena.mateWins', { name: nameOf(winnerSeat ?? 0) })
                : t('arena.cricketDraw')}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-ink-50 px-3 py-2 dark:bg-ink-800/60">
            <div className="flex items-center gap-2">
              <span className="text-2xl leading-none">{ludo.dice ? diceFaces[ludo.dice - 1] : '🎲'}</span>
              <div>
                <p className="text-[11px] font-extrabold text-ink-800 dark:text-ink-100">
                  {ludo.dice ? t('arena.dieValue', { value: ludo.dice }) : t('arena.roll')}
                </p>
                {ludo.dice ? (
                  <p className="text-[10px] text-ink-400">
                    {localDie ? t('arena.localRoll') : t('arena.serverRoll')}
                  </p>
                ) : null}
              </div>
            </div>
            {isMyTurn && ludo.dice === null ? (
              <Button size="sm" onClick={() => void roll()} loading={busy || sending}>
                <Dices className="h-3.5 w-3.5" /> {t('arena.roll')}
              </Button>
            ) : null}
          </div>

          {isMyTurn && ludo.dice !== null ? (
            movable.length ? (
              <div className="grid grid-cols-2 gap-2">
                {movable.map((token) => (
                  <Button
                    key={token.id}
                    size="sm"
                    variant="secondary"
                    onClick={() => void play(token.id)}
                    disabled={busy || sending}
                  >
                    {t('arena.seatN', { n: token.seat + 1 })} · {Number(token.id.slice(3)) + 1}
                  </Button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-ink-500 dark:text-ink-300">
                  {t('arena.noMove', { value: ludo.dice })}
                </p>
                <Button size="sm" variant="secondary" onClick={() => void pass()} disabled={busy || sending}>
                  {t('arena.skip')}
                </Button>
              </div>
            )
          ) : null}

          <p className="text-[10px] text-ink-400">{t('arena.ludoHint')}</p>
          <p className="text-[10px] text-ink-400">{t('arena.serverDieHint')}</p>
          <p className="text-[10px] text-ink-400">{t('arena.serverMoveHint')}</p>
        </div>
      )}

      {room.points_awarded ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {t('arena.pointsClaimed')}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
          {error}
        </p>
      ) : null}
    </div>
  )
}
