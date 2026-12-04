import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dices, Play, ShieldCheck, Star, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button } from './ui'
import { Die } from './game/Die'
import { WinBurst } from './game/WinBurst'
import { useFitSquare } from './game/useFitSquare'
import { useLudoAnimation } from './ludo/useLudoAnimation'
import { buzz } from '../lib/haptics'
import {
  LUDO_HOME_STEP,
  LUDO_START_INDEX,
  LUDO_YARD,
  applyMove,
  boardMap,
  createLudo,
  movesFor,
  pickBotMove,
  setDice,
  skipTurn,
  tokenCell,
  type LudoState,
} from '../lib/games/ludo'
import { useI18n } from '../lib/i18n'
import { localDigits } from '../lib/format'
import { memberName } from '../lib/ledger'
import type { GameRoom } from '../lib/types'

/** Seat colours: the pawn (via currentColor), the yard, the home lane and its socket. */
const SEAT_TONE = [
  { pawn: 'text-rose-500', solid: 'bg-rose-500', soft: 'bg-rose-200 dark:bg-rose-900/60', fill: 'fill-rose-500', ring: 'ring-rose-400' },
  { pawn: 'text-emerald-500', solid: 'bg-emerald-500', soft: 'bg-emerald-200 dark:bg-emerald-900/60', fill: 'fill-emerald-500', ring: 'ring-emerald-400' },
  { pawn: 'text-amber-400', solid: 'bg-amber-400', soft: 'bg-amber-200 dark:bg-amber-900/60', fill: 'fill-amber-400', ring: 'ring-amber-300' },
  { pawn: 'text-sky-500', solid: 'bg-sky-500', soft: 'bg-sky-200 dark:bg-sky-900/60', fill: 'fill-sky-500', ring: 'ring-sky-400' },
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

/** Pacing for turns this device plays for a bot, in ms. */
const BOT_THINK = 650
const BOT_AFTER_ROLL = 750
/** A bot turn nobody has played for this long may be picked up by any phone. */
const BOT_TAKEOVER = 6_000

function readState(room: GameRoom): LudoState {
  const raw = room.state as unknown as Partial<LudoState> | null
  if (raw && raw.version === 1 && Array.isArray(raw.tokens) && raw.tokens.length === 16 && Array.isArray(raw.seats) && raw.seats.length === 4) {
    return { ...(raw as LudoState), rolls: Array.isArray(raw.rolls) ? raw.rolls : [], seq: typeof raw.seq === 'number' ? raw.seq : 0 }
  }
  return createLudo([])
}

interface LogLine {
  id: number
  seat: number
  text: string
}

/**
 * Mess Ludo. The server rolls the die and checks every move (migration 011);
 * this screen shows the result of each action the moment the server answers,
 * replays pawn moves square by square, and plays the bot seats at a pace a
 * person can follow.
 */
export function LudoGame({ room }: { room: GameRoom }) {
  const { ws, user, backend, refresh } = useApp()
  const { t } = useI18n()
  const [live, setLive] = useState<LudoState | null>(null)
  const [localDie, setLocalDie] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<'roll' | 'move' | 'pass' | null>(null)
  const [botFailures, setBotFailures] = useState(0)
  const [log, setLog] = useState<LogLine[]>([])
  const inFlight = useRef(false)
  const [boxRef, size] = useFitSquare<HTMLDivElement>(300, 260, 760)

  // The newest of what the room says and what the server last answered us.
  // `seq` goes up on every roll, move and pass, on the server and in the demo.
  const fromRoom = readState(room)
  const ludo = live && live.seq >= fromRoom.seq ? live : fromRoom
  const { display, animating } = useLudoAnimation(ludo)

  const nameOf = useCallback(
    (seat: number) => {
      const owner = ludo.seats[seat]
      if (!owner) return `${t('arena.bot')} ${localDigits(seat + 1)}`
      // A cross-mess board carries the rival names in the room itself.
      if (ludo.rosters?.[owner]) return ludo.rosters[owner]
      return memberName(ws?.members.find((entry) => entry.user_id === owner))
    },
    [ludo.seats, ludo.rosters, ws, t],
  )

  // ---- The story so far: what the last few actions did ----------------------
  const previous = useRef<LudoState>(ludo)
  useEffect(() => {
    const before = previous.current
    previous.current = ludo
    if (ludo.seq <= before.seq) return
    const lines: Omit<LogLine, 'id'>[] = []
    if (ludo.rolls.length > before.rolls.length || (ludo.dice !== null && before.dice === null)) {
      const roll = ludo.rolls.at(-1)
      const seat = roll?.seat ?? ludo.turn
      const value = ludo.dice ?? roll?.dice
      if (value) lines.push({ seat, text: t('ludo.rolled', { name: nameOf(seat), value: localDigits(value) }) })
      if (value === 6 && ludo.seats[seat] === user?.id) buzz('strong')
    }
    const moved = ludo.tokens.find((token) => {
      const old = before.tokens.find((entry) => entry.id === token.id)
      return old && token.step > old.step
    })
    if (moved) {
      const victims = ludo.tokens.filter((token) => {
        const old = before.tokens.find((entry) => entry.id === token.id)
        return old && old.step >= 0 && token.step === -1
      })
      if (victims.length) {
        lines.push({ seat: moved.seat, text: t('ludo.captured', { name: nameOf(moved.seat), victim: nameOf(victims[0].seat) }) })
        if (victims.some((victim) => ludo.seats[victim.seat] === user?.id)) buzz('strong')
      } else if (moved.step === LUDO_HOME_STEP) {
        lines.push({ seat: moved.seat, text: t('ludo.home', { name: nameOf(moved.seat) }) })
      } else {
        lines.push({ seat: moved.seat, text: t('ludo.moved', { name: nameOf(moved.seat) }) })
      }
    } else if (before.dice !== null && ludo.dice === null && ludo.turn !== before.turn) {
      lines.push({ seat: before.turn, text: t('ludo.passed', { name: nameOf(before.turn), value: localDigits(before.dice) }) })
    }
    if (lines.length) {
      setLog((current) => [...current, ...lines.map((line, index) => ({ ...line, id: ludo.seq * 10 + index }))].slice(-6))
    }
  }, [ludo, nameOf, t, user?.id])

  // ---- Actions ---------------------------------------------------------------
  const claimIfWon = useCallback(
    async (next: LudoState) => {
      if (next.phase !== 'finished') return
      const winner = next.winnerSeat === null ? null : next.seats[next.winnerSeat]
      // The database pays only the winner's own account; bots never pay.
      if (winner && winner === user?.id) await backend.finishGame(room.id, winner)
    },
    [backend, room.id, user?.id],
  )

  /** Only before migration 011, where the board is still written by hand. */
  const persistLocal = useCallback(
    async (next: LudoState) => {
      const over = next.phase === 'finished'
      const winner = next.winnerSeat === null ? null : next.seats[next.winnerSeat]
      await backend.updateGame(room.id, {
        state: next as unknown as Record<string, unknown>,
        status: over ? 'finished' : 'active',
        winnerUserId: over ? winner : null,
      })
      setLive(next)
      if (over) await claimIfWon(next)
    },
    [backend, claimIfWon, room.id],
  )

  /** Runs one action; returns false when it failed. Never two at once. */
  const act = useCallback(
    async (kind: 'roll' | 'move' | 'pass', tokenId?: string): Promise<boolean> => {
      if (inFlight.current) return false
      inFlight.current = true
      setPending(kind)
      setError(null)
      try {
        if (kind === 'roll') {
          if (ludo.phase === 'finished' || ludo.dice !== null) return false
          const result = await backend.rollGame(room.id)
          if (result) {
            setLocalDie(!result.authoritative)
            const next = readState({ ...room, state: result.state })
            if (next.seq >= ludo.seq) setLive(next)
          } else {
            // A database before migration 011: play on, but say so.
            setLocalDie(true)
            const dice = 1 + Math.floor(Math.random() * 6)
            await persistLocal({ ...setDice(ludo, dice, { seq: ludo.seq, seat: ludo.turn, dice, by: null }), seq: ludo.seq + 1 })
          }
        } else if (kind === 'move' && tokenId) {
          if (ludo.phase === 'finished') return false
          const next = await backend.moveGame(room.id, tokenId)
          if (next) {
            setLive(next)
            await claimIfWon(next)
          } else {
            const local = applyMove(ludo, tokenId)
            if (local !== ludo) await persistLocal(local)
          }
        } else if (kind === 'pass') {
          if (ludo.phase === 'finished' || ludo.dice === null) return false
          const next = await backend.passGame(room.id)
          if (next) setLive(next)
          else {
            const local = skipTurn(ludo)
            if (local !== ludo) await persistLocal(local)
          }
        }
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : t('arena.syncFailed'))
        return false
      } finally {
        inFlight.current = false
        setPending(null)
      }
    },
    [backend, claimIfWon, ludo, persistLocal, room, t],
  )

  // ---- Whose turn, and what can be moved --------------------------------------
  // A board closed by the server (left, expired, abandoned) is over too.
  const finished = ludo.phase === 'finished' || room.status === 'finished'
  const ownerSeat = ludo.seats[ludo.turn]
  const isBotTurn = ownerSeat === null && !finished
  const isMyTurn = Boolean(user && ownerSeat === user.id) && !finished
  const movable = useMemo(
    () => (ludo.dice === null || finished ? [] : movesFor(ludo, ludo.turn, ludo.dice)),
    [finished, ludo],
  )
  const movableIds = new Set(isMyTurn && !animating ? movable.map((token) => token.id) : [])
  const seated = ludo.seats.includes(user?.id ?? '')
  // One phone plays the bots: whoever opened the room straight away, anyone
  // else at the table only if a bot turn sits untouched for a few seconds.
  // Any change to the board restarts this effect, so the wait starts over.
  const iOpened = room.created_by === user?.id

  // ---- Bot turns: think, roll, let the die land, move -------------------------
  useEffect(() => {
    if (!isBotTurn || !seated || animating || pending || botFailures >= 4) return
    const delay = (ludo.dice === null ? BOT_THINK : BOT_AFTER_ROLL) + (iOpened ? 0 : BOT_TAKEOVER)
    const timer = window.setTimeout(async () => {
      let ok: boolean
      if (ludo.dice === null) ok = await act('roll')
      else {
        const tokenId = pickBotMove(ludo)
        ok = tokenId ? await act('move', tokenId) : await act('pass')
      }
      if (ok) setBotFailures(0)
      else {
        // Usually another phone played this turn first: catch up and go on.
        setBotFailures((value) => value + 1)
        await refresh()
      }
    }, delay)
    return () => window.clearTimeout(timer)
  }, [act, animating, botFailures, iOpened, isBotTurn, ludo, pending, refresh, seated])

  // ---- Your turn: no legal move passes on its own; a single choice moves itself
  useEffect(() => {
    if (!isMyTurn || ludo.dice === null || animating || pending) return
    if (movable.length > 1) return
    const timer = window.setTimeout(() => {
      if (movable.length === 0) void act('pass')
      else void act('move', movable[0].id)
    }, movable.length === 0 ? 1_300 : 900)
    return () => window.clearTimeout(timer)
  }, [act, animating, isMyTurn, ludo.dice, movable, pending])

  const myTurnNow = isMyTurn && ludo.dice === null
  useEffect(() => {
    if (myTurnNow) buzz('turn')
  }, [myTurnNow, ludo.seq])

  const cellMap = useMemo(() => boardMap(), [])

  if (!ws || !user) return null

  const winnerSeat = ludo.winnerSeat
  const winnerId = winnerSeat === null ? null : ludo.seats[winnerSeat]
  const humans = new Set(ludo.seats.filter(Boolean)).size
  const homeCount = (seat: number) => ludo.tokens.filter((token) => token.seat === seat && token.step === LUDO_HOME_STEP).length

  // Where each pawn is drawn right now (the animation may lag the rules).
  const placed = ludo.tokens.map((token) => {
    const step = display[token.id] ?? token.step
    const cell = step < 0 ? LUDO_YARD[token.seat][Number(token.id.slice(3))] : tokenCell({ ...token, step })
    return { token, cell: cell ?? LUDO_YARD[token.seat][0], step }
  })
  const stacks = new Map<string, string[]>()
  for (const entry of placed) {
    if (entry.step < 0) continue
    const key = entry.cell.join(',')
    stacks.set(key, [...(stacks.get(key) ?? []), entry.token.id])
  }

  const turnLine = finished
    ? winnerSeat === null
      ? t('arena.cricketDraw')
      : t('arena.cricketWon', { name: nameOf(winnerSeat) })
    : isMyTurn
      ? ludo.dice === null
        ? t('ludo.yourRoll')
        : movable.length === 0
          ? t('ludo.autoPass', { value: localDigits(ludo.dice) })
          : movable.length === 1
            ? t('ludo.autoMove')
            : t('ludo.tapPawn', { value: localDigits(ludo.dice) })
      : isBotTurn
        ? ludo.dice === null
          ? t('ludo.botThinking', { name: nameOf(ludo.turn) })
          : t('ludo.botMoving', { name: nameOf(ludo.turn), value: localDigits(ludo.dice) })
        : t('arena.waitingTurn', { name: nameOf(ludo.turn) })

  return (
    <div className="flex flex-col gap-4 lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:gap-6">
      {/* The board takes every pixel the window can spare. */}
      <div ref={boxRef} className="flex min-h-0 w-full items-center justify-center">
        <div className="ludo-board relative aspect-square overflow-hidden rounded-xl" style={{ width: size || '100%', maxWidth: '100%' }}>
          {YARD_ORIGIN.map(([row, col], seat) => (
            <div
              key={`yard-${seat}`}
              className={`absolute ${SEAT_TONE[seat].solid} ${!finished && ludo.turn === seat ? 'ludo-yard-active' : ''}`}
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

          {[...cellMap.entries()].map(([key, cell]) => {
            if (cell.kind === 'home') return null
            const [row, col] = key.split(',').map(Number)
            const startSeat = cell.index !== undefined ? START_SEAT.get(cell.index) : undefined
            const tone =
              cell.kind === 'homeColumn' ? SEAT_TONE[cell.seat ?? 0].solid : startSeat !== undefined ? SEAT_TONE[startSeat].solid : 'bg-white dark:bg-ink-800'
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

          <svg viewBox="0 0 3 3" className="absolute" style={{ top: pct(6), left: pct(6), width: pct(3), height: pct(3) }} aria-hidden="true">
            <polygon points="0,0 0,3 1.5,1.5" className={SEAT_TONE[0].fill} />
            <polygon points="0,0 3,0 1.5,1.5" className={SEAT_TONE[1].fill} />
            <polygon points="3,0 3,3 1.5,1.5" className={SEAT_TONE[2].fill} />
            <polygon points="0,3 3,3 1.5,1.5" className={SEAT_TONE[3].fill} />
          </svg>

          {/* Pawns hop square by square; the ones you can move bob and take taps. */}
          {placed.map(({ token, cell, step }) => {
            const [row, col] = cell
            const here = step >= 0 ? (stacks.get(cell.join(',')) ?? [token.id]) : [token.id]
            const stack = here.indexOf(token.id)
            const offset = here.length > 1 ? (stack - (here.length - 1) / 2) * 0.28 : 0
            const canPick = movableIds.has(token.id) && !pending
            const style = {
              top: pct(row + 0.5 + offset * 0.4),
              left: pct(col + 0.5 + offset),
              width: pct(here.length > 1 ? 0.7 : 0.8),
              height: pct(here.length > 1 ? 0.7 : 0.8),
              transform: 'translate(-50%, -50%)',
              zIndex: canPick ? 30 : 10 + stack,
            }
            const className = `ludo-pawn absolute ${SEAT_TONE[token.seat].pawn} ${canPick ? 'ludo-pawn-ready' : ''}`
            return canPick ? (
              <button
                key={token.id}
                type="button"
                onClick={() => {
                  buzz('tap')
                  void act('move', token.id)
                }}
                className={`${className} before:absolute before:-inset-2.5 before:content-[''] focus-visible:outline-offset-4`}
                style={style}
                aria-label={t('arena.moveToken', { n: Number(token.id.slice(3)) + 1 })}
              />
            ) : (
              <span key={token.id} className={className} style={style} aria-hidden="true" />
            )
          })}
        </div>
      </div>

      {/* Side panel: players, the die, the story. */}
      <div className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
        <div className="grid grid-cols-2 gap-1.5">
          {/* Same corners as the board: red, green over blue, yellow. */}
          {[0, 1, 3, 2].map((seat) => {
            const active = !finished && ludo.turn === seat
            const isMe = ludo.seats[seat] === user.id
            return (
              <div
                key={seat}
                className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 transition ${
                  active ? `bg-ink-900 text-white shadow-lift ring-2 dark:bg-white dark:text-ink-900 ${SEAT_TONE[seat].ring}` : 'bg-ink-50 text-ink-700 dark:bg-ink-800/60 dark:text-ink-200'
                }`}
              >
                <span className={`ludo-pawn relative h-5 w-5 shrink-0 ${SEAT_TONE[seat].pawn}`} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">
                    {nameOf(seat)}
                    {isMe ? ` · ${t('chess.you')}` : ''}
                  </span>
                  <span className="flex items-center gap-1 text-xs font-semibold opacity-75">
                    {active && ludo.seats[seat] === null && !ludo.dice ? (
                      <span className="game-thinking" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                    ) : null}
                    {t('ludo.homeCount', { count: localDigits(homeCount(seat)) })}
                  </span>
                </span>
              </div>
            )
          })}
        </div>

        {finished ? (
          <>
            <WinBurst show={winnerId === user.id && humans > 1} title={t('arena.youWin')} />
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-800/40 dark:text-amber-300">
                <Trophy className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="text-base font-extrabold text-ink-900 dark:text-ink-100">{turnLine}</p>
              <p className="mt-1 text-sm text-ink-500 dark:text-ink-300">
                {winnerId === user.id ? t('arena.youWin') : winnerId ? t('arena.mateWins', { name: nameOf(winnerSeat ?? 0) }) : t('ludo.botsWon')}
              </p>
            </div>
          </>
        ) : (
          <div className="game-felt flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div className="flex min-w-0 items-center gap-4">
              <span className={`rounded-xl p-1 ring-2 ${SEAT_TONE[ludo.turn].ring}`}>
                <Die
                  value={ludo.dice}
                  rollKey={ludo.rolls.length}
                  rolling={pending === 'roll'}
                  size={52}
                  label={ludo.dice ? t('arena.dieValue', { value: ludo.dice }) : t('arena.roll')}
                />
              </span>
              <div className="min-w-0">
                <p className="text-base font-extrabold leading-snug" aria-live="polite">
                  {turnLine}
                </p>
                {ludo.dice ? <p className="text-xs text-white/70">{localDie ? t('arena.localRoll') : t('arena.serverRoll')}</p> : null}
              </div>
            </div>
            {isMyTurn && ludo.dice === null ? (
              <Button
                variant="gold"
                onClick={() => {
                  buzz('tap')
                  void act('roll')
                }}
                loading={pending === 'roll'}
                disabled={animating || Boolean(pending)}
                className="shrink-0 whitespace-nowrap"
              >
                <Dices className="h-4 w-4" aria-hidden="true" /> {t('arena.roll')}
              </Button>
            ) : null}
          </div>
        )}

        {botFailures >= 4 && isBotTurn ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 dark:bg-amber-900/20">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">{t('ludo.botsPaused')}</p>
            <Button size="sm" variant="secondary" onClick={() => setBotFailures(0)}>
              <Play className="h-4 w-4" aria-hidden="true" /> {t('ludo.resume')}
            </Button>
          </div>
        ) : null}

        {log.length ? (
          <div className="rounded-xl border border-ink-100 p-3 dark:border-ink-700">
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-500 dark:text-ink-300">{t('ludo.story')}</p>
            <ol className="space-y-1">
              {[...log].reverse().map((line, index) => (
                <li key={line.id} className={`flex items-center gap-2 text-sm ${index === 0 ? 'font-semibold text-ink-900 dark:text-ink-100' : 'text-ink-500 dark:text-ink-300'}`}>
                  <span className={`ludo-pawn relative h-3 w-3 shrink-0 ${SEAT_TONE[line.seat].pawn}`} aria-hidden="true" />
                  {line.text}
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <p className="text-sm text-ink-500 dark:text-ink-300">{t('arena.ludoHint')}</p>
        <p className="flex items-start gap-1.5 text-xs text-ink-500 dark:text-ink-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{localDie ? t('ludo.demoDie') : `${t('arena.serverDieHint')} ${t('arena.serverMoveHint')}`}</span>
        </p>

        {room.points_awarded ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('arena.pointsClaimed')}</p>
        ) : null}
        {error ? (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">{error}</p>
        ) : null}
        <p className="text-xs text-ink-500 dark:text-ink-400">{room.code}</p>
      </div>
    </div>
  )
}
