import { useEffect, useState } from 'react'
import { CheckCircle2, Flame, Lock, MessageCircle } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Avatar, Button, Stepper } from './ui'
import { isMealLocked } from '../lib/calc'
import { localDigits, shortDate, todayISO } from '../lib/format'
import { memberAvatar, memberName } from '../lib/ledger'
import { useI18n, type MessageKey } from '../lib/i18n'
import { lockCountdown, messStreak } from '../lib/streak'
import type { MealField } from '../lib/types'

const FIELDS: { field: MealField; label: MessageKey; step: number; max: number }[] = [
  // Same steps and limits as the Meals page grid.
  { field: 'breakfast', label: 'meals.breakfast', step: 0.5, max: 3 },
  { field: 'lunch', label: 'meals.lunch', step: 1, max: 4 },
  { field: 'dinner', label: 'meals.dinner', step: 1, max: 4 },
  { field: 'guest_meals', label: 'meals.guests', step: 1, max: 10 },
]

/** Re-render once a minute so the lock countdown stays honest. */
function useMinuteTick(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/**
 * The daily habit on Home: the guild streak everyone keeps together and your
 * own meals for today. What you owe sits above it, in the balance hero. Logging today's meals
 * should never need a second screen.
 */
export function TodayCard() {
  const { ws, user, settlement, cycle, backend, run, busy } = useApp()
  const { t } = useI18n()
  const now = useMinuteTick()

  if (!ws || !user || !settlement || !cycle) return null

  const today = todayISO()
  // Only the live month has a "today"; an archived month shows its own figures below.
  if (cycle.status !== 'open' || cycle.month_label !== today.slice(0, 7)) return null

  const role = ws.members.find((member) => member.user_id === user.id)?.role ?? 'member'
  const lockHour = ws.mess.meal_lock_hour
  const locked = isMealLocked(lockHour, today, role)
  const countdown = lockCountdown(lockHour, now)
  const streak = messStreak(ws, today)
  const myRow = ws.meals.find((meal) => meal.user_id === user.id && meal.date === today)

  const value = (field: MealField) => Number(myRow?.[field] ?? 0)
  const update = (field: MealField, next: number) => {
    if (locked) return
    void run(() => backend.setMeal({ userId: user.id, date: today, field, value: next }))
  }

  const othersMissing = streak.missingToday
    .filter((id) => id !== user.id)
    .map((id) => ws.members.find((member) => member.user_id === id))
    .filter((member): member is NonNullable<typeof member> => Boolean(member))

  const hours = Math.floor(countdown.minutesLeft / 60)
  const minutes = countdown.minutesLeft % 60
  const timeLeft =
    hours > 0
      ? t('today.hoursLeft', { hours: localDigits(hours), minutes: localDigits(minutes) })
      : t('today.minutesLeft', { minutes: localDigits(minutes) })

  const nudge = () => {
    const names = othersMissing.map((member) => memberName(member)).join(', ')
    const text = t('today.nudgeText', {
      names,
      mess: ws.mess.name,
      days: localDigits(streak.days),
      hour: localDigits(lockHour),
    })
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  const streakLine = streak.todayComplete
    ? t('today.streakSafe')
    : countdown.locked
      ? t('today.streakMissed')
      : t('today.loggedOf', { logged: localDigits(streak.todayLogged), total: localDigits(streak.todayExpected) })

  return (
    <section aria-labelledby="today-title" className="card overflow-hidden" data-tour="today">
      {/* The streak is a line, not a second hero: Home keeps one bold surface (the balance). */}
      <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3.5 sm:px-5">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            streak.days > 0 ? 'bg-flame-50 text-flame-600 dark:bg-flame-500/15 dark:text-flame-300' : 'bg-ink-100 text-ink-400'
          }`}
        >
          <Flame className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="today-title" className="text-base font-extrabold leading-tight text-ink-900">
            {streak.days > 0 ? t('today.streakDays', { days: localDigits(streak.days) }) : t('today.streakStart')}
          </h2>
          <p className="mt-0.5 text-sm text-ink-500">{streakLine}</p>
        </div>
        <span className="hidden shrink-0 text-xs font-semibold text-ink-400 xs:inline">{shortDate(today)}</span>
      </div>

      {othersMissing.length > 0 && !countdown.locked ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex -space-x-2">
              {othersMissing.slice(0, 4).map((member) => (
                <Avatar key={member.user_id} name={memberName(member)} url={memberAvatar(member)} size="xs" className="ring-2 ring-white" />
              ))}
            </div>
            <p className="min-w-0 truncate text-sm text-ink-600">
              {t('today.stillToLog', { names: othersMissing.map((member) => memberName(member).split(' ')[0]).join(', ') })}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={nudge}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t('today.nudge')}
          </Button>
        </div>
      ) : null}

      <div className="px-3 py-4 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-base font-extrabold text-ink-900">{t('today.yourMeals')}</h3>
          <p
            className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
              locked ? 'text-ink-500' : countdown.minutesLeft <= 60 ? 'text-flame-600' : 'text-ink-500'
            }`}
          >
            {locked ? (
              <>
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {t('today.locked')}
              </>
            ) : countdown.locked ? (
              t('today.managerOpen')
            ) : (
              t('today.locksIn', { time: timeLeft })
            )}
          </p>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {FIELDS.map(({ field, label, step, max }) => (
            <div key={field} className="flex flex-col gap-1.5 rounded-xl bg-ink-50 p-2">
              <span className="text-sm font-semibold text-ink-600">{t(label)}</span>
              <Stepper
                value={value(field)}
                onChange={(next) => update(field, next)}
                step={step}
                max={max}
                disabled={locked || busy}
              />
            </div>
          ))}
        </div>

        {!myRow && !locked ? (
          <button
            type="button"
            onClick={() => update('breakfast', 0)}
            disabled={busy}
            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-700 underline-offset-4 transition hover:underline disabled:opacity-50"
          >
            {t('today.notEating')}
          </button>
        ) : myRow ? (
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {t('today.logged')}
          </p>
        ) : null}
      </div>

    </section>
  )
}
