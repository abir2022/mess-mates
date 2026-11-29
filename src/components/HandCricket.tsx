import { useState } from 'react'
import { RotateCcw, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { GameRoomBar } from './GameRoomBar'
import { Button, Pill } from './ui'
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

export function HandCricket({ room }: { room: GameRoom }) {
  const { ws, user, backend, run, busy, refresh } = useApp()
  const { t } = useI18n()
  const [pendingBatter, setPendingBatter] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!ws || !user) return null

  const state = readState(room, [user.id, null])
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

  const tap = (value: number) => {
    if (state.phase === 'finished') return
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

  const restart = () =>
    run(
      () =>
        backend.updateGame(room.id, {
          state: createHandCricket(state.seats) as unknown as Record<string, unknown>,
          status: 'active',
          winnerUserId: null,
        }),
      t('arena.newCricket'),
    )

  const prompt = battingBot
    ? t('arena.pickBowler')
    : pendingBatter === null
      ? t('arena.pickBatter')
      : t('arena.pickBowler')

  const winnerId = state.winner === null ? null : state.seats[state.winner]
  const finished = state.phase === 'finished'

  return (
    <div className="space-y-3">
      <GameRoomBar
        room={room}
        busy={busy}
        onSync={() => refresh()}
        status={
          <Pill tone={finished ? 'gold' : 'brand'}>
            {finished
              ? state.winner === null
                ? t('arena.cricketDraw')
                : t('arena.cricketWon', { name: nameOf(state.winner) })
              : t('arena.target', { runs: state.target ?? 0 })}
          </Pill>
        }
      />

      <div className="grid gap-2 sm:grid-cols-2">
        {[0, 1].map((seat) => {
          const card = state.innings[seat]
          const isBatting = !finished && seat === batting
          return (
            <div
              key={seat}
              className={`rounded-xl border p-3 transition ${
                isBatting ? 'border-brand-300 bg-brand-50/60 dark:bg-brand-900/20' : 'border-ink-100 dark:border-ink-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-extrabold text-ink-900 dark:text-ink-100">{nameOf(seat)}</p>
                {isBatting ? <Pill tone="brand">{t('arena.batting')}</Pill> : null}
              </div>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink-900 dark:text-white">
                {localDigits(String(card.runs))}
                <span className="ml-1 text-[11px] font-bold text-ink-400">
                  {t('arena.balls', { balls: card.balls })}
                </span>
              </p>
              <p className="mt-0.5 text-[10px] font-semibold text-ink-400">{card.out ? t('arena.out') : '—'}</p>
            </div>
          )
        })}
      </div>

      {state.last && !finished ? (
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-[11px] font-semibold text-ink-600 dark:bg-ink-800/60 dark:text-ink-200">
          {state.last.batter} vs {state.last.bowler} ·{' '}
          {state.last.out ? t('arena.out') : t('arena.runs', { runs: state.last.runs })}
        </p>
      ) : null}

      {finished ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-800/40 dark:text-amber-300">
            <Trophy className="h-6 w-6" />
          </div>
          <p className="text-sm font-extrabold text-ink-900 dark:text-ink-100">
            {state.winner === null ? t('arena.cricketDraw') : t('arena.cricketWon', { name: nameOf(state.winner) })}
          </p>
          <p className="mt-1 text-[11px] text-ink-500 dark:text-ink-300">
            {winnerId === user.id
              ? t('arena.youWin')
              : winnerId
                ? t('arena.mateWins', { name: nameOf(state.winner ?? 0) })
                : t('arena.cricketDraw')}
          </p>
          <Button variant="secondary" className="mt-3 w-full" onClick={restart} disabled={busy}>
            <RotateCcw className="h-4 w-4" /> {t('arena.newCricket')}
          </Button>
        </div>
      ) : (
        <>
          <div>
            <p className="text-xs font-extrabold text-ink-800 dark:text-ink-100">{prompt}</p>
            <p className="mt-0.5 text-[11px] text-ink-500 dark:text-ink-300">{t('arena.ballHint')}</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3, 4, 5, 6].map((value) => (
              <button
                key={value}
                onClick={() => tap(value)}
                disabled={busy}
                className={`min-h-14 rounded-xl border text-lg font-extrabold transition active:scale-[0.98] disabled:opacity-50 ${
                  pendingBatter === value
                    ? 'border-brand-500 bg-brand-600 text-white'
                    : 'border-ink-200 bg-white text-ink-800 hover:border-brand-300 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100'
                }`}
              >
                {value}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-ink-400">{t('arena.cricketHint')}</p>
        </>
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
