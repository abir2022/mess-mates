import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dices, ShieldCheck, Star, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { GameRoomBar } from './GameRoomBar'
import { Button, Pill } from './ui'
import { Die } from './game/Die'
import { WinBurst } from './game/WinBurst'
import { buzz } from '../lib/haptics'
import {
  applyMove,
  boardMap,
  createLudo,
  LUDO_START_INDEX,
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

/** Seat colours: the pawn (via currentColor), the yard, the home lane and its socket. */
const SEAT_TONE = [
  { pawn: 'text-rose-500', solid: 'bg-rose-500', soft: 'bg-rose-200 dark:bg-rose-900/60', fill: 'fill-rose-500', dot: 'bg-rose-500' },
  { pawn: 'text-emerald-500', solid: 'bg-emerald-500', soft: 'bg-emerald-200 dark:bg-emerald-900/60', fill: 'fill-emerald-500', dot: 'bg-emerald-500' },
  { pawn: 'text-amber-400', solid: 'bg-amber-400', soft: 'bg-amber-200 dark:bg-amber-900/60', fill: 'fill-amber-400', dot: 'bg-amber-400' },
  { pawn: 'text-sky-500', solid: 'bg-sky-500', soft: 'bg-sky-200 dark:bg-sky-900/60', fill: 'fill-sky-500', dot: 'bg-sky-500' },
]

/** Top-left cell of each seat's 6×6 yard. */
const YARD_ORIGIN: [number, number][] = [
  [0, 0],
  [0, 9],
  [9, 9],
  [9, 0],
]

/** Start squares, by track index, coloured for the seat that enters there. */
const START_SEAT = new Map(LUDO_START_INDEX.map((index, seat) => [index, seat]))

const CELL = 100 / 15
const pct = (cells: number) => `${cells * CELL}%`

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

  // Feel the die land, and get a nudge when the turn comes round to you.
  const rolled = ludo.dice === null ? '' : `${ludo.seq}:${ludo.dice}`
  useEffect(() => {
    if (rolled) buzz(ludo.dice === 6 ? 'strong' : 'tap')
  }, [rolled]) // eslint-disable-line react-hooks/exhaustive-deps
  const myTurnNow = !finished && Boolean(user && ownerSeat === user.id)
  useEffect(() => {
    if (myTurnNow) buzz('turn')
  }, [myTurnNow, ludo.turn])

  if (!ws || !user) return null

  const humans = new Set(ludo.seats.filter(Boolean)).size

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

      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1, 2, 3].map((seat) => (
          <span
            key={seat}
            className={`flex min-h-10 min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-bold transition ${
              ludo.turn === seat && !finished
                ? 'bg-ink-900 text-white shadow-lift dark:bg-white dark:text-ink-900'
                : 'bg-ink-50 text-ink-600 dark:bg-ink-800/60 dark:text-ink-200'
            }`}
          >
            <span className={`ludo-pawn relative h-4 w-4 shrink-0 ${SEAT_TONE[seat].pawn}`} aria-hidden="true" />
            <span className="truncate">
              {nameOf(seat)}
              {ludo.seats[seat] === user.id ? ` ${t('dash.you')}` : ''}
            </span>
          </span>
        ))}
      </div>

      <div className="ludo-board relative mx-auto aspect-square w-full max-w-[26rem] overflow-hidden rounded-xl">
        {/* Yards: a coloured corner with a white nest and four sockets. */}
        {YARD_ORIGIN.map(([row, col], seat) => (
          <div
            key={`yard-${seat}`}
            className={`absolute ${SEAT_TONE[seat].solid}`}
            style={{ top: pct(row), left: pct(col), width: pct(6), height: pct(6) }}
            aria-hidden="true"
          >
            <div className="absolute rounded-[18%] bg-white/95 shadow-inner dark:bg-ink-900/80" style={{ inset: '12%' }} />
          </div>
        ))}
        {[0, 1, 2, 3].flatMap((seat) =>
          LUDO_YARD[seat].map(([row, col], slot) => (
            <span
              key={`socket-${seat}-${slot}`}
              aria-hidden="true"
              className={`absolute rounded-full ${SEAT_TONE[seat].soft}`}
              style={{ top: pct(row - 0.2), left: pct(col - 0.2), width: pct(1.4), height: pct(1.4) }}
            />
          )),
        )}

        {/* Track, safe stars and home lanes. */}
        {[...cellMap.entries()].map(([key, cell]) => {
          if (cell.kind === 'home') return null
          const [row, col] = key.split(',').map(Number)
          const startSeat = cell.index !== undefined ? START_SEAT.get(cell.index) : undefined
          const tone =
            cell.kind === 'homeColumn'
              ? SEAT_TONE[cell.seat ?? 0].solid
              : startSeat !== undefined
                ? SEAT_TONE[startSeat].solid
                : 'bg-white dark:bg-ink-800'
          return (
            <span
              key={key}
              aria-hidden="true"
              className={`ludo-cell absolute flex items-center justify-center ${tone}`}
              style={{ top: pct(row), left: pct(col), width: pct(1), height: pct(1) }}
            >
              {cell.kind === 'safe' ? (
                <Star
                  className={`h-[62%] w-[62%] ${startSeat !== undefined ? 'fill-white/90 text-white' : 'fill-ink-200 text-ink-300 dark:fill-ink-600 dark:text-ink-500'}`}
                />
              ) : null}
            </span>
          )
        })}

        {/* Home: four triangles meeting in the middle, each facing its lane. */}
        <svg
          viewBox="0 0 3 3"
          className="absolute"
          style={{ top: pct(6), left: pct(6), width: pct(3), height: pct(3) }}
          aria-hidden="true"
        >
          <polygon points="0,0 0,3 1.5,1.5" className={SEAT_TONE[0].fill} />
          <polygon points="0,0 3,0 1.5,1.5" className={SEAT_TONE[1].fill} />
          <polygon points="3,0 3,3 1.5,1.5" className={SEAT_TONE[2].fill} />
          <polygon points="0,3 3,3 1.5,1.5" className={SEAT_TONE[3].fill} />
        </svg>

        {/* Pawns slide between squares; the ones you can move bob and take taps. */}
        {[...tokensAt.entries()].flatMap(([key, here]) => {
          const [row, col] = key.split(',').map(Number)
          return here.map((token, stack) => {
            const offset = here.length > 1 ? (stack - (here.length - 1) / 2) * 0.28 : 0
            const canMove = movableIds.has(token.id) && isMyTurn && !isBotTurn
            const style = {
              top: pct(row + 0.5 + offset * 0.4),
              left: pct(col + 0.5 + offset),
              width: pct(here.length > 1 ? 0.7 : 0.8),
              height: pct(here.length > 1 ? 0.7 : 0.8),
              transform: 'translate(-50%, -50%)',
              zIndex: canMove ? 20 : 10 + stack,
            }
            const className = `ludo-pawn absolute ${SEAT_TONE[token.seat].pawn} ${canMove ? 'ludo-pawn-ready' : ''}`
            return canMove ? (
              <button
                key={token.id}
                type="button"
                onClick={() => void play(token.id)}
                disabled={busy || sending}
                className={`${className} before:absolute before:-inset-2.5 before:content-[''] focus-visible:outline-offset-4`}
                style={style}
                aria-label={t('arena.moveToken', { n: Number(token.id.slice(3)) + 1 })}
              />
            ) : (
              <span key={token.id} className={className} style={style} aria-hidden="true" />
            )
          })
        })}
      </div>

      <WinBurst show={finished && winnerId === user.id && humans > 1} title={t('arena.youWin')} />

      {finished ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-800/40 dark:text-amber-300">
            <Trophy className="h-6 w-6" />
          </div>
          <p className="text-sm font-extrabold text-ink-900 dark:text-ink-100">
            {winnerSeat === null ? t('arena.cricketDraw') : t('arena.cricketWon', { name: nameOf(winnerSeat) })}
          </p>
          <p className="mt-1 text-xs text-ink-500 dark:text-ink-300">
            {winnerId === user.id
              ? t('arena.youWin')
              : winnerId
                ? t('arena.mateWins', { name: nameOf(winnerSeat ?? 0) })
                : t('arena.cricketDraw')}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="game-felt flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div className="flex min-w-0 items-center gap-4">
              <Die
                value={ludo.dice}
                rollKey={ludo.rolls.length}
                rolling={sending && ludo.dice === null}
                size={52}
                label={ludo.dice ? t('arena.dieValue', { value: ludo.dice }) : t('arena.roll')}
              />
              <div className="min-w-0">
                <p className="text-base font-extrabold">
                  {ludo.dice ? t('arena.dieValue', { value: ludo.dice }) : isMyTurn ? t('arena.yourTurn') : t('arena.waitingTurn', { name: nameOf(ludo.turn) })}
                </p>
                {ludo.dice ? (
                  <p className="text-xs text-white/70">{localDie ? t('arena.localRoll') : t('arena.serverRoll')}</p>
                ) : null}
              </div>
            </div>
            {isMyTurn && !isBotTurn && ludo.dice === null ? (
              <Button variant="gold" onClick={() => void roll()} loading={busy || sending}>
                <Dices className="h-4 w-4" aria-hidden="true" /> {t('arena.roll')}
              </Button>
            ) : null}
          </div>

          {isMyTurn && !isBotTurn && ludo.dice !== null ? (
            movable.length ? (
              <div className="grid grid-cols-2 gap-2">
                {movable.map((token) => (
                  <Button
                    key={token.id}
                    variant="secondary"
                    onClick={() => void play(token.id)}
                    disabled={busy || sending}
                  >
                    <span className={`ludo-pawn relative h-4 w-4 ${SEAT_TONE[token.seat].pawn}`} aria-hidden="true" />
                    {t('arena.moveToken', { n: Number(token.id.slice(3)) + 1 })}
                  </Button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-ink-500 dark:text-ink-300">
                  {t('arena.noMove', { value: ludo.dice })}
                </p>
                <Button variant="secondary" onClick={() => void pass()} disabled={busy || sending}>
                  {t('arena.skip')}
                </Button>
              </div>
            )
          ) : null}

          <p className="text-sm text-ink-500 dark:text-ink-300">{t('arena.ludoHint')}</p>
          <p className="flex items-start gap-1.5 text-xs text-ink-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('arena.serverDieHint')} {t('arena.serverMoveHint')}
            </span>
          </p>
        </div>
      )}

      {room.points_awarded ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {t('arena.pointsClaimed')}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
          {error}
        </p>
      ) : null}
    </div>
  )
}
