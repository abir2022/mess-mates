import { useEffect, useMemo, useState } from 'react'
import { Check, Eye, EyeOff, FastForward, Moon, Search, ShieldCheck, Sun, UserX, Users, VenetianMask } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { GameRoomBar } from './GameRoomBar'
import { Button, Pill } from './ui'
import { WinBurst } from './game/WinBurst'
import { buzz } from '../lib/haptics'
import { useI18n, type MessageKey } from '../lib/i18n'
import { localDigits } from '../lib/format'
import {
  readThiefState,
  thiefWon,
  THIEF_HURRY_AFTER,
  type ThiefLogEntry,
  type ThiefRole,
  type ThiefSecret,
} from '../lib/games/thief'
import type { GameRoom } from '../lib/types'

const ROLE_KEY: Record<ThiefRole, MessageKey> = {
  thief: 'thief.role.thief',
  police: 'thief.role.police',
  mate: 'thief.role.mate',
}

const ROLE_TONE: Record<ThiefRole, string> = {
  thief: 'bg-flame-500 text-white',
  police: 'bg-sky-500 text-white',
  mate: 'bg-brand-500 text-white',
}

function RoleIcon({ role, className }: { role: ThiefRole; className?: string }) {
  if (role === 'thief') return <VenetianMask className={className} aria-hidden="true" />
  if (role === 'police') return <ShieldCheck className={className} aria-hidden="true" />
  return <Users className={className} aria-hidden="true" />
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || '?'
  )
}

/**
 * Mess Thief (চোর-পুলিশ): every player sees this on their own phone. The room
 * state says who is in and who has picked; the player's own role and pick come
 * from `thiefMe`, which only ever answers about the caller.
 */
export function MessThief({ room }: { room: GameRoom }) {
  const { user, backend, run, busy, refresh } = useApp()
  const { t } = useI18n()
  const state = readThiefState(room.state)
  const [secret, setSecret] = useState<ThiefSecret | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const phaseKey = state ? `${state.phase}:${state.round}:${state.acted.length}` : ''

  useEffect(() => {
    let live = true
    backend
      .thiefMe(room.id)
      .then((value) => {
        if (live) setSecret(value)
      })
      .catch(() => {
        if (live) setSecret(null)
      })
    return () => {
      live = false
    }
  }, [backend, room.id, phaseKey])

  // A new phase deserves a nudge on every phone.
  const phaseOnly = state ? `${state.phase}:${state.round}` : ''
  useEffect(() => {
    if (phaseOnly) buzz('turn')
  }, [phaseOnly])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5_000)
    return () => window.clearInterval(timer)
  }, [])

  const name = useMemo(() => (id: string) => state?.names[id] ?? t('thief.someone'), [state, t])

  if (!state || !user) {
    return <p className="text-sm text-ink-500 dark:text-ink-300">{t('thief.loading')}</p>
  }

  const me = user.id
  const inGame = state.players.includes(me)
  const alive = state.alive.includes(me)
  const finished = state.phase === 'finished'
  const night = state.phase === 'night'
  const role = secret?.role ?? null
  const myTarget = secret?.target ?? null
  const acted = state.acted.includes(me)
  const canAct = inGame && alive && !finished && !acted
  const isHost = state.host === me
  const waited = (now - new Date(state.phaseStartedAt).getTime()) / 1000
  const canHurry = isHost && !finished && waited >= THIEF_HURRY_AFTER

  const act = async (target: string | null) => {
    setError(null)
    buzz('tap')
    try {
      await backend.thiefAct(room.id, target)
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('arena.syncFailed'))
    }
  }

  const hurry = () =>
    run(async () => {
      await backend.thiefAdvance(room.id)
    }, t('thief.hurried'))

  const instruction = finished
    ? ''
    : !inGame
      ? t('thief.spectator')
      : !alive
        ? t('thief.youAreOut')
        : acted
          ? t('thief.waitingOthers')
          : night
            ? role === 'thief'
              ? t('thief.night.thief')
              : role === 'police'
                ? t('thief.night.police')
                : t('thief.night.mate')
            : t('thief.day.vote')

  const logLine = (entry: ThiefLogEntry) => {
    const who = entry.user ? name(entry.user) : ''
    const was = entry.role ? t(ROLE_KEY[entry.role]) : '?'
    if (entry.kind === 'hungry') return t('thief.log.hungry', { name: who, role: was })
    if (entry.kind === 'quiet') return t('thief.log.quiet')
    if (entry.kind === 'voted') return t('thief.log.voted', { name: who, votes: localDigits(entry.votes ?? 0), role: was })
    return t('thief.log.novote')
  }

  const won = finished && thiefWon(state, me)

  return (
    <div className="space-y-3">
      <GameRoomBar
        room={room}
        busy={busy}
        onSync={() => refresh()}
        status={
          <Pill tone={finished ? 'gold' : night ? 'brand' : 'warn'}>
            {finished
              ? t('thief.over')
              : t(night ? 'thief.nightN' : 'thief.dayN', { round: localDigits(state.round) })}
          </Pill>
        }
      />

      {/* Phase banner: night sky or daylight, with how many have picked. */}
      {!finished ? (
        <div
          key={phaseOnly}
          className={`thief-phase flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white ${night ? 'game-night' : 'game-day'}`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10">
              {night ? <Moon className="h-6 w-6 text-amber-200" aria-hidden="true" /> : <Sun className="h-6 w-6 text-amber-300" aria-hidden="true" />}
            </span>
            <span className="min-w-0">
              <span className="block text-lg font-extrabold leading-tight">{night ? t('thief.nightTitle') : t('thief.dayTitle')}</span>
              <span className="block text-sm text-white/75">{night ? t('thief.nightSub') : t('thief.daySub')}</span>
            </span>
          </span>
          <span className="shrink-0 text-right tabular-nums">
            <span className="block text-2xl font-black">
              {localDigits(state.acted.length)}/{localDigits(state.alive.length)}
            </span>
            <span className="block text-xs font-semibold text-white/70">{t('thief.picks')}</span>
          </span>
        </div>
      ) : null}

      {finished ? (
        <>
          <WinBurst show={won} title={t('thief.youWon')} detail={state.paid ? t('thief.paid') : undefined} />
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-700/40 dark:bg-amber-900/20">
            <p className="text-lg font-extrabold text-ink-900 dark:text-ink-100">
              {state.winner === 'thieves' ? t('thief.thievesWin') : t('thief.matesWin')}
            </p>
            <p className="mt-1 text-sm text-ink-600 dark:text-ink-300">
              {state.paid ? t('thief.paid') : t('thief.notPaid')}
            </p>
          </div>
        </>
      ) : null}

      {/* The player's own role card: hidden until tapped, so a neighbour cannot glance at it. */}
      {inGame && role ? (
        <button
          type="button"
          onClick={() => setRevealed((value) => !value)}
          aria-pressed={revealed}
          className="card flex min-h-14 w-full items-center gap-3 p-3 text-left transition active:scale-[0.99]"
        >
          {revealed ? (
            <>
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${ROLE_TONE[role]}`}>
                <RoleIcon role={role} className="h-6 w-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-300">{t('thief.youAre')}</span>
                <span className="block text-lg font-extrabold text-ink-900 dark:text-ink-100">{t(ROLE_KEY[role])}</span>
                <span className="block text-sm text-ink-500 dark:text-ink-300">{t(`thief.goal.${role}` as MessageKey)}</span>
                {secret?.partners.length ? (
                  <span className="mt-1 block text-sm font-semibold text-flame-600 dark:text-flame-300">
                    {t('thief.partner', { name: secret.partners.map(name).join(', ') })}
                  </span>
                ) : null}
              </span>
              <EyeOff className="h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
            </>
          ) : (
            <>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-ink-900 text-white dark:bg-ink-700">
                <Eye className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-extrabold text-ink-900 dark:text-ink-100">{t('thief.tapRole')}</span>
                <span className="block text-sm text-ink-500 dark:text-ink-300">{t('thief.tapRoleHint')}</span>
              </span>
            </>
          )}
        </button>
      ) : null}

      {/* Police notebook: only the police ever gets checks back. */}
      {role === 'police' && revealed && secret?.checks.length ? (
        <div className="card space-y-1.5 p-3">
          <p className="flex items-center gap-2 text-sm font-extrabold text-ink-900 dark:text-ink-100">
            <Search className="h-4 w-4 text-sky-500" aria-hidden="true" /> {t('thief.notebook')}
          </p>
          {secret.checks.map((check) => (
            <p key={`${check.round}-${check.target}`} className="text-sm text-ink-600 dark:text-ink-300">
              {t('thief.checkLine', {
                round: localDigits(check.round),
                name: name(check.target),
                verdict: check.thief ? t('thief.isThief') : t('thief.notThief'),
              })}
            </p>
          ))}
        </div>
      ) : null}

      {instruction ? <p className="text-base font-extrabold text-ink-900 dark:text-ink-100">{instruction}</p> : null}

      {/* Everyone in the game, as cards. Tapping one is your pick this phase. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {state.players.map((id) => {
          const isOut = !state.alive.includes(id)
          const isMe = id === me
          const picked = state.acted.includes(id)
          const isTarget = myTarget === id
          const revealedRole = finished ? state.roles?.[id] : undefined
          const partner = secret?.partners.includes(id)
          const disabled = busy || !canAct || isOut || isMe || (night && role === 'thief' && partner)
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => act(id)}
              aria-label={t('thief.pickName', { name: name(id) })}
              className={`relative flex min-h-[4.5rem] items-center gap-2.5 rounded-2xl border p-2.5 text-left transition active:scale-[0.98] disabled:cursor-default ${
                isTarget
                  ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-400 dark:border-brand-400 dark:bg-brand-900/30'
                  : isOut
                    ? 'border-ink-200 bg-ink-50 opacity-60 dark:border-ink-700 dark:bg-ink-900'
                    : 'border-ink-200 bg-white enabled:hover:border-brand-300 dark:border-ink-700 dark:bg-ink-800'
              }`}
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                  revealedRole ? ROLE_TONE[revealedRole] : isOut ? 'bg-ink-200 text-ink-500 dark:bg-ink-700 dark:text-ink-300' : 'bg-ink-900 text-white dark:bg-ink-600'
                }`}
              >
                {revealedRole ? <RoleIcon role={revealedRole} className="h-5 w-5" /> : isOut ? <UserX className="h-5 w-5" aria-hidden="true" /> : initials(name(id))}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-bold text-ink-900 dark:text-ink-100 ${isOut ? 'line-through' : ''}`}>
                  {name(id)}
                  {isMe ? ` · ${t('thief.you')}` : ''}
                </span>
                <span className="block truncate text-xs font-semibold text-ink-500 dark:text-ink-300">
                  {revealedRole
                    ? t(ROLE_KEY[revealedRole])
                    : isOut
                      ? t('thief.out')
                      : partner
                        ? t('thief.role.thief')
                        : picked
                          ? t('thief.hasPicked')
                          : t('thief.thinking')}
                </span>
              </span>
              {picked && !finished && !isOut ? (
                <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {canAct && (role === 'mate' || !night) ? (
        <Button variant="secondary" className="w-full" disabled={busy} onClick={() => act(null)}>
          {night ? t('thief.sleep') : t('thief.skipVote')}
        </Button>
      ) : null}

      {canHurry ? (
        <Button variant="ghost" className="w-full" disabled={busy} onClick={hurry}>
          <FastForward className="h-4 w-4" aria-hidden="true" /> {t('thief.hurry')}
        </Button>
      ) : null}

      {state.log.length ? (
        <div className="card p-3">
          <p className="mb-1.5 text-sm font-extrabold text-ink-900 dark:text-ink-100">{t('thief.story')}</p>
          <ol className="space-y-1">
            {[...state.log].reverse().map((entry, index) => (
              <li key={`${entry.round}-${entry.kind}-${index}`} className="flex gap-2 text-sm text-ink-600 dark:text-ink-300">
                <span className="shrink-0 font-semibold tabular-nums text-ink-400">{localDigits(entry.round)}.</span>
                <span>{logLine(entry)}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">{error}</p>
      ) : null}
    </div>
  )
}
