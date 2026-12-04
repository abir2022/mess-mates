import { useEffect, useRef, useState } from 'react'
import { Lock, RotateCcw, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { GameRoomBar } from './GameRoomBar'
import { Button, Pill } from './ui'
import { WinBurst } from './game/WinBurst'
import { buzz } from '../lib/haptics'
import {
  botNumber,
  createHandCricket,
  playBall,
  type HandCricketState,
} from '../lib/games/handCricket'
import { useI18n } from '../lib/i18n'
import { localDigits } from '../lib/format'
import { memberName } from '../lib/ledger'
import type { GameRoom } from '../lib/types'

/** The room stores the whole match in `state_json`; anything older is rebuilt. */
function readState(room: GameRoom, fallback: [string | null, string | null]): HandCricketState {
  const raw = room.state as unknown as Partial<HandCricketState> | null
  if (raw && raw.version === 1 && Array.isArray(raw.innings) && raw.innings.length === 2 && Array.isArray(raw.seats)) {
    return raw as HandCricketState
  }
  return createHandCricket(fallback)
}

type CricketRoomState = HandCricketState & { mode?: 'server'; picked?: boolean[] }

export function HandCricket({ room, onOpenRoom }: { room: GameRoom; onOpenRoom?: (id: string) => void }) {
  const { ws, user, backend, run, busy, refresh } = useApp()
  const { t } = useI18n()
  const [pendingBatter, setPendingBatter] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const raw = room.state as unknown as CricketRoomState | null
  const lastKey = raw?.last ? `${raw.turn}:${raw.innings?.[raw.turn]?.balls}:${raw.phase}` : ''
  const seenKey = useRef(lastKey)

  // A thump for an OUT, a tap for a six, the moment either phone's ball lands.
  useEffect(() => {
    if (!lastKey || seenKey.current === lastKey) return
    seenKey.current = lastKey
    if (raw?.last?.out) buzz('strong')
    else if (raw?.last?.runs === 6) buzz('tap')
  }, [lastKey, raw])

  if (!ws || !user) return null

  const state = readState(room, [user.id, null]) as CricketRoomState
  const server = state.mode === 'server'
  const mySeat = state.seats.indexOf(user.id)
  const picked = Array.isArray(state.picked) ? state.picked : [false, false]
  const iPicked = server && mySeat >= 0 && Boolean(picked[mySeat])
  const batting = state.turn
  const bowling = 1 - batting
  const battingBot = state.seats[batting] === null
  const bowlingBot = state.seats[bowling] === null

  const nameOf = (seat: number) => {
    const owner = state.seats[seat]
    const member = owner ? ws.members.find((entry) => entry.user_id === owner) : undefined
    return owner ? memberName(member) : t('arena.bot')
  }

  const commit = async (next: HandCricketState) => {
    const finished = next.phase === 'finished'
    const winnerId = next.winner === null ? null : next.seats[next.winner]
    setPendingBatter(null)
    setError(null)
    const ok = await run(async () => {
      await backend.updateGame(room.id, {
        state: next as unknown as Record<string, unknown>,
        status: finished ? 'finished' : 'active',
        winnerUserId: finished ? winnerId : null,
      })
      // Points are paid by the database, and only to the winner's own device.
      if (finished && (winnerId === null || winnerId === user.id)) {
        await backend.finishGame(room.id, winnerId)
      }
    })
    if (!ok) setError(t('arena.syncFailed'))
  }

  const pickOnServer = async (value: number) => {
    setError(null)
    buzz('tap')
    const ok = await run(() => backend.pickCricket(room.id, value))
    if (!ok) setError(t('arena.syncFailed'))
  }

  const tap = (value: number) => {
    if (state.phase === 'finished') return
    if (server) {
      pickOnServer(value)
      return
    }
    if (battingBot) {
      // The bot bats, so this tap is the human bowler's number.
      commit(playBall(state, botNumber(), value))
      return
    }
    if (pendingBatter === null) {
      if (bowlingBot) commit(playBall(state, value, botNumber()))
      else setPendingBatter(value)
      return
    }
    commit(playBall(state, pendingBatter, value))
  }

  const restart = async () => {
    if (server) {
      let next: GameRoom | null = null
      const ok = await run(async () => {
        next = await backend.createCricket(state.seats)
      }, t('arena.newCricket'))
      if (ok && next) onOpenRoom?.((next as GameRoom).id)
      return
    }
    await run(
      () =>
        backend.updateGame(room.id, {
          state: createHandCricket(state.seats) as unknown as Record<string, unknown>,
          status: 'active',
          winnerUserId: null,
        }),
      t('arena.newCricket'),
    )
  }

  const iBat = mySeat === batting
  const prompt = server
    ? mySeat < 0
      ? t('cricket.watching')
      : iPicked
        ? t('cricket.waitingPick', { name: nameOf(1 - mySeat) })
        : iBat
          ? t('cricket.youBat')
          : t('cricket.youBowl')
    : battingBot
    ? t('arena.pickBowler')
    : pendingBatter === null
      ? t('arena.pickBatter')
      : t('arena.pickBowler')

  const winnerId = state.winner === null ? null : state.seats[state.winner]
  const finished = state.phase === 'finished'
  const overs = (balls: number) => `${localDigits(Math.floor(balls / 6))}.${localDigits(balls % 6)}`
  const chasing = state.turn === 1 && state.target !== null && !finished
  const chase = state.innings[1]
  const need = chasing ? Math.max(0, (state.target ?? 0) - chase.runs) : 0
  const ballsLeft = chasing ? Math.max(0, state.ballsLimit - chase.balls) : 0
  const live = state.innings[batting]
  const thisOver = live.balls === 0 ? 0 : live.balls % 6 === 0 ? 6 : live.balls % 6

  const last = state.last
  const callout = !last
    ? null
    : last.out
      ? { text: t('cricket.outCall'), tone: 'text-flame-400' }
      : last.runs === 6
        ? { text: t('cricket.six'), tone: 'text-amber-300' }
        : last.runs === 4
          ? { text: t('cricket.four'), tone: 'text-brand-300' }
          : { text: t('cricket.runsCall', { runs: localDigits(last.runs) }), tone: 'text-white' }

  return (
    <div className="space-y-3">
      <GameRoomBar
        room={room}
        busy={busy}
        onSync={() => refresh()}
        status={
          finished || state.target !== null ? (
            <Pill tone={finished ? 'gold' : 'brand'}>
              {finished
                ? state.winner === null
                  ? t('arena.cricketDraw')
                  : t('arena.cricketWon', { name: nameOf(state.winner) })
                : t('arena.target', { runs: localDigits(state.target ?? 0) })}
            </Pill>
          ) : null
        }
      />

      {/* Scoreboard, broadcast style: both sides, overs, and the chase. */}
      <div className="game-felt overflow-hidden rounded-2xl">
        {[0, 1].map((seat) => {
          const card = state.innings[seat]
          const isBatting = !finished && seat === batting
          return (
            <div
              key={seat}
              className={`flex min-h-12 items-center justify-between gap-3 px-4 py-2 ${seat === 1 ? 'border-t border-white/10' : ''} ${
                isBatting ? 'bg-white/10' : ''
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-3 w-3 shrink-0 rounded-full ${isBatting ? 'cricket-ball relative' : 'bg-white/20'}`}
                />
                <span className="truncate text-sm font-extrabold">{nameOf(seat)}</span>
                {isBatting ? <span className="sr-only">{t('arena.batting')}</span> : null}
              </span>
              <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-extrabold">
                  {localDigits(card.runs)}
                  {card.out ? <span className="text-flame-400">/{localDigits(1)}</span> : null}
                </span>
                <span className="text-xs font-semibold text-white/70">
                  {t('cricket.overs', { overs: overs(card.balls), limit: localDigits(state.ballsLimit / 6) })}
                </span>
              </span>
            </div>
          )
        })}
        {!finished ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/25 px-4 py-2 text-sm">
            <span className="font-semibold text-white/85">
              {chasing
                ? t('cricket.need', { runs: localDigits(need), balls: localDigits(ballsLeft) })
                : t('cricket.firstInnings')}
            </span>
            <span className="flex items-center gap-1.5" aria-label={t('cricket.thisOver')}>
              {Array.from({ length: 6 }, (_, index) => (
                <span
                  key={index}
                  className={`h-2.5 w-2.5 rounded-full ${index < thisOver ? 'bg-amber-300' : 'bg-white/20'}`}
                />
              ))}
            </span>
          </div>
        ) : null}
      </div>

      {last && callout && !finished ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-white dark:bg-ink-800" aria-live="polite">
          <span key={`${batting}-${live.balls}`} className={`game-callout text-2xl font-black tracking-tight ${callout.tone}`}>
            {callout.text}
          </span>
          <span className="flex items-center gap-2 text-xs font-semibold text-white/75">
            <span className="flex flex-col items-center gap-0.5">
              <span className="cricket-ball relative flex h-8 w-8 items-center justify-center text-sm font-extrabold">{localDigits(last.batter)}</span>
              {t('cricket.bat')}
            </span>
            <span className="flex flex-col items-center gap-0.5">
              <span className="cricket-ball cricket-ball-picked relative flex h-8 w-8 items-center justify-center text-sm font-extrabold">
                {localDigits(last.bowler)}
              </span>
              {t('cricket.bowl')}
            </span>
          </span>
        </div>
      ) : null}

      {finished && winnerId === user.id && state.seats.filter(Boolean).length > 1 ? (
        <WinBurst show title={t('arena.youWin')} />
      ) : null}

      {finished ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-800/40 dark:text-amber-300">
            <Trophy className="h-6 w-6" />
          </div>
          <p className="text-lg font-extrabold text-ink-900 dark:text-ink-100">
            {state.winner === null ? t('arena.cricketDraw') : t('arena.cricketWon', { name: nameOf(state.winner) })}
          </p>
          <p className="mt-1 text-xs text-ink-500 dark:text-ink-300">
            {winnerId === user.id
              ? t('arena.youWin')
              : winnerId
                ? t('arena.mateWins', { name: nameOf(state.winner ?? 0) })
                : t('arena.cricketDraw')}
          </p>
          <Button variant="secondary" className="mt-3 w-full" onClick={restart} disabled={busy || (server && mySeat < 0)}>
            <RotateCcw className="h-4 w-4" /> {t('arena.newCricket')}
          </Button>
        </div>
      ) : (
        <>
          <div>
            <p className="text-base font-extrabold text-ink-900 dark:text-ink-100">{prompt}</p>
            {server ? (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-500 dark:text-ink-300">
                {[0, 1].map((seat) => (
                  <span
                    key={seat}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                      picked[seat] ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200' : 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-200'
                    }`}
                  >
                    {picked[seat] ? <Lock className="h-3 w-3" aria-hidden="true" /> : null}
                    {nameOf(seat)} · {picked[seat] ? t('cricket.pickedIn') : t('cricket.thinking')}
                  </span>
                ))}
              </p>
            ) : pendingBatter !== null ? (
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 dark:text-brand-300">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {t('cricket.lockedIn')}
              </p>
            ) : (
              <p className="mt-0.5 text-sm text-ink-500 dark:text-ink-300">{t('arena.ballHint')}</p>
            )}
          </div>
          <div className="mx-auto grid max-w-sm grid-cols-3 gap-3 sm:gap-4">
            {[1, 2, 3, 4, 5, 6].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => tap(value)}
                disabled={busy || (server && (mySeat < 0 || iPicked))}
                aria-label={t('cricket.pick', { n: value })}
                // The batter's pick stays hidden: the bowler is looking at the same screen.
                className={`cricket-ball relative mx-auto flex aspect-square w-full max-w-[5.5rem] items-center justify-center text-3xl font-black transition active:scale-95 disabled:opacity-50 ${
                  pendingBatter !== null || iPicked ? 'cricket-ball-picked' : ''
                }`}
              >
                {localDigits(value)}
              </button>
            ))}
          </div>
          <p className="text-sm text-ink-500 dark:text-ink-300">{server ? t('cricket.serverHint') : t('arena.cricketHint')}</p>
        </>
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
