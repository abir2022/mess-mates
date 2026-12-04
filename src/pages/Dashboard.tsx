import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  BellRing,
  ChevronDown,
  CalendarDays,
  CalendarPlus,
  Crown,
  Megaphone,
  MessageCircle,
  ShoppingBasket,
  Sparkles,
  Trophy,
  UtensilsCrossed,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useMonetization } from '../components/Monetization'
import { QuestBoard } from '../components/QuestBoard'
import { TodayCard } from '../components/TodayCard'
import { ReminderCenter } from '../components/ReminderCenter'
import { Avatar, Button, Pill, SectionHeading } from '../components/ui'
import { addDays, formatMeals, localDigits, money, monthTitle, relativeDay, shortDate, todayISO } from '../lib/format'
import { round2 } from '../lib/calc'
import { memberAvatar, memberName } from '../lib/ledger'
import { useI18n, type MessageKey } from '../lib/i18n'
import { questProgress, questStatus } from '../lib/quests'
import type { BazarDuty, PlatformAnnouncement, PlatformEvent } from '../lib/types'

export function Dashboard() {
  const { ws, user, settlement, totals, cycle, cycleId, setCycleId, busy } = useApp()
  const { isPro, openUpgrade } = useMonetization()
  const { t } = useI18n()
  const [questsOpen, setQuestsOpen] = useState(false)

  if (!ws || !user || !settlement || !cycle) return null

  const symbol = ws.mess.currency_symbol
  const me = settlement.members.find((member) => member.userId === user.id)
  const myRole = ws.members.find((member) => member.user_id === user.id)?.role ?? 'member'
  const canManage = myRole === 'admin' || myRole === 'manager'
  const firstName = user.full_name.split(' ')[0]
  const today = todayISO()

  // The board is onboarding, not furniture: once every quest is cleared it
  // leaves the top of the page and only a quiet chip brings it back.
  const questsCleared = questProgress(
    questStatus(ws, cycle, today, {
      deposits: me?.deposits ?? 0,
      voted: ws.votes.some((vote) => vote.user_id === user.id),
    }),
  ).allClear

  // Every month this member can see belongs to them: an accounting app that
  // hides last quarter's ledger is asking to be distrusted.
  const sortedCycles = [...ws.cycles].sort((a, b) => b.month_label.localeCompare(a.month_label))
  // A new calendar month with no book of its own yet (month labels are YYYY-MM, Dhaka time).
  const latestMonth = sortedCycles[0]?.month_label ?? ''
  const thisMonth = today.slice(0, 7)
  const newMonth = latestMonth && latestMonth < thisMonth ? thisMonth : null

  const dutyToday = ws.duty
    .filter((entry) => entry.status === 'upcoming' && entry.assigned_user_id === user.id)
    .filter((entry) => entry.scheduled_date === today || entry.scheduled_date === addDays(today, 1))
    .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))

  const announcements = [...ws.messages]
    .filter((message) => message.is_announcement)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 2)

  const platformAnnouncements = [...(ws.announcements ?? [])]
    .filter((entry) => entry.published)
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.created_at.localeCompare(a.created_at))
    .slice(0, 3)

  const upcomingEvents = [...(ws.events ?? [])]
    .filter((entry) => entry.published && entry.starts_at.slice(0, 10) >= addDays(todayISO(), -1))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 3)

  const nameOf = (id: string) => memberName(ws.members.find((member) => member.user_id === id))
  const avatarOf = (id: string) => memberAvatar(ws.members.find((member) => member.user_id === id))

  const nudge = (duty: BazarDuty) => {
    const text = [
      `🛒 Bazar duty reminder — ${ws.mess.name}`,
      `${relativeDay(duty.scheduled_date)} (${duty.scheduled_date})`,
      `Assigned to: ${nameOf(duty.assigned_user_id)}`,
      duty.shopping_list.length ? `Items: ${duty.shopping_list.join(', ')}` : '',
      duty.market_route_notes ? `Route: ${duty.market_route_notes}` : '',
      '',
      'Sent from MessGuild',
    ]
      .filter(Boolean)
      .join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  const remindMember = async (userId: string, amount: number) => {
    const text = `Hey ${nameOf(userId)}, your ${ws.mess.name} dues are ${money(amount, symbol)} for ${monthTitle(
      cycle.month_label,
    )}. Please deposit when you can. 🙏`
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  // Server totals when 010 is present; the client settlement is the fallback.
  const statMeals = totals?.total_meals ?? settlement.totalMeals
  const statBazar = totals?.total_bazar ?? settlement.totalBazar
  const statPending = totals?.pending_bazar ?? settlement.pendingBazar
  const statDeposits = totals?.total_deposits ?? settlement.totalDeposits
  const statRate = totals?.meal_rate ?? settlement.mealRate
  const statMembers = totals?.active_members ?? settlement.memberCount
  const statUtilities = totals?.total_utilities ?? settlement.totalUtilities
  const statUtilityShare = statMembers > 0 ? round2(statUtilities / statMembers) : settlement.utilityShare
  const progressPct = statBazar > 0 ? (statDeposits / statBazar) * 100 : 0

  const balance = me?.balance ?? 0
  const owes = balance < -0.5
  const owed = balance > 0.5
  const balanceText = owes
    ? t('today.youOwe', { amount: money(Math.abs(balance), symbol) })
    : owed
      ? t('today.owedToYou', { amount: money(balance, symbol) })
      : t('today.allSquare')

  // The breakdown behind the one number: shown beside it on wide screens and
  // behind a tap on phones, so the answer stays above the fold.
  const breakdown = (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="text-white/70">{t('dash.myDeposits')}</dt>
        <dd className="font-bold tabular-nums">{money(me?.deposits ?? 0, symbol)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-white/70">{t('dash.mealCost', { meals: me ? formatMeals(me.meals) : localDigits(0) })}</dt>
        <dd className="font-bold tabular-nums">{money(me?.mealCost ?? 0, symbol)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-white/70">{t('dash.utilityShare')}</dt>
        <dd className="font-bold tabular-nums">{money(me?.utilityShare ?? 0, symbol)}</dd>
      </div>
      {me && Math.abs(me.carriedBalance) > 0.005 ? (
        <div className="flex justify-between gap-3">
          <dt className="text-white/70">{me.carriedBalance < 0 ? t('dash.carriedDues') : t('dash.carriedCredit')}</dt>
          <dd className="font-bold tabular-nums">{money(me.carriedBalance, symbol)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-3 border-t border-white/15 pt-2">
        <dt className="font-semibold text-white/85">{t('dash.totalPayable')}</dt>
        <dd className="font-extrabold tabular-nums">{money(me?.payable ?? 0, symbol)}</dd>
      </div>
    </dl>
  )

  const monthStats = [
    { label: t('dash.mealRate'), value: money(statRate, symbol) },
    { label: t('dash.meals'), value: formatMeals(statMeals) },
    { label: t('dash.bazar'), value: money(statBazar, symbol) },
    { label: t('dash.pending'), value: money(statPending, symbol) },
    { label: t('dash.deposits'), value: money(statDeposits, symbol) },
    { label: t('dash.utilityShareLabel'), value: money(statUtilityShare, symbol) },
    { label: t('dash.activeMembers'), value: localDigits(statMembers) },
    { label: t('dash.bazarPaidByMe'), value: money(me?.bazarPaid ?? 0, symbol) },
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* The mess name and invite code already live in the header and the
            guild sheet; Home opens on the person and the day, not on metadata. */}
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-ink-900 sm:text-2xl">
            {t('dash.greeting', { name: firstName })} <span aria-hidden="true">👋</span>
          </h1>
          {cycle.status !== 'open' ? (
            <p className="mt-1">
              <Pill tone="neutral">{t('dash.archivedCycle')}</Pill>
            </p>
          ) : null}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {/* A squeezed month switch reads as "নভে" with no year, which is
              worse than letting the row wrap on a 360 px phone. */}
          <div className="relative min-w-[8.5rem]" data-tour="month">
            <select
              value={cycleId ?? ''}
              onChange={(event) => setCycleId(event.target.value)}
              aria-label={t('dash.thisMonth')}
              className="field w-full appearance-none py-2 pr-8 text-sm font-bold sm:w-auto"
            >
              {sortedCycles.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {monthTitle(entry.month_label)}
                </option>
              ))}
            </select>
          </div>
          {questsCleared && !questsOpen ? (
            <button
              type="button"
              onClick={() => setQuestsOpen(true)}
              data-tour="quests"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-600 transition hover:border-brand-300 hover:text-brand-700"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" /> {t('quest.reopen')}
            </button>
          ) : null}
        </div>
      </div>

      {/* The answer people open the app for, first and alone: the page's one
          bold surface. Everything else on Home is quiet. */}
      <section
        aria-labelledby="balance-title"
        data-tour="balance"
        className="card overflow-hidden bg-guild-hero p-4 text-white sm:p-6"
      >
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-10">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-brand-100/85">
              {t('dash.myNetBalance')} · {monthTitle(cycle.month_label)}
            </p>
            <h2 id="balance-title" className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-tight tabular-nums sm:text-[40px]">
              {balanceText}
            </h2>
            <p className="mt-2">
              <span
                className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${
                  owes ? 'bg-rose-500/25 text-rose-50' : owed ? 'bg-emerald-400/20 text-emerald-50' : 'bg-white/15 text-white'
                }`}
              >
                {owes ? t('dash.dueDeposit') : owed ? t('dash.refundable') : t('dash.allSettled')}
              </span>
            </p>
            <p className="mt-3 text-sm text-white/75">
              {t('dash.rateLine', { rate: money(statRate, symbol) })}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                to="/settlement"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-ink-900 transition hover:bg-brand-50"
              >
                {t('today.seeWhy')} <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/meals"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/30 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                <UtensilsCrossed className="h-4 w-4" aria-hidden="true" /> {t('dash.logMeals')}
              </Link>
            </div>
          </div>
          <div className="hidden rounded-2xl bg-black/15 p-4 lg:block">{breakdown}</div>
          <details className="group rounded-2xl bg-black/15 lg:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-semibold text-white/90">
              {t('dash.howItAddsUp')}
              <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="px-4 pb-4">{breakdown}</div>
          </details>
        </div>
      </section>

      {newMonth ? (
        // The calendar moved on but the mess is still writing into last month's book.
        <div role="status" className="card flex flex-col gap-3 border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center dark:border-amber-700/40 dark:bg-amber-900/20">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-ink-900">
            <CalendarPlus className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-extrabold text-ink-900 dark:text-ink-100">
              {t('dash.newMonthTitle', { month: monthTitle(newMonth) })}
            </p>
            <p className="mt-0.5 text-sm text-ink-600 dark:text-ink-300">
              {canManage
                ? t('dash.newMonthManager', { month: monthTitle(newMonth), last: monthTitle(latestMonth) })
                : t('dash.newMonthMember', { month: monthTitle(newMonth) })}
            </p>
          </div>
          {canManage ? (
            <Link
              to="/hub?tab=settings&focus=months"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              {t('dash.newMonthAction', { month: monthTitle(newMonth) })}
            </Link>
          ) : null}
        </div>
      ) : null}

      <TodayCard />

      {questsCleared && !questsOpen ? null : (
        <QuestBoard onHide={questsCleared ? () => setQuestsOpen(false) : undefined} />
      )}

      {/* The mess's month as plain figures: no second hero, no icon tiles. */}
      <section aria-label={t('dash.thisMonth')}>
        <SectionHeading title={t('dash.thisMonth')} hint={monthTitle(cycle.month_label)} />
        <div className="card overflow-hidden">
          <dl className="grid grid-cols-2 gap-px bg-ink-100 sm:grid-cols-4">
            {monthStats.map((stat) => (
              <div key={stat.label} className="min-w-0 bg-white px-4 py-3">
                <dt className="truncate text-xs font-medium text-ink-500">{stat.label}</dt>
                <dd className="mt-0.5 truncate text-lg font-extrabold tabular-nums tracking-tight text-ink-900">{stat.value}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-ink-100 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-500">
              <span>{t('dash.depositsCollected', { amount: money(statDeposits, symbol) })}</span>
              <span>{t('dash.vsBazar', { amount: money(statBazar, symbol) })}</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ink-100">
              <div
                className={`h-full rounded-full ${progressPct >= 100 ? 'bg-brand-500' : 'bg-flame-400'}`}
                style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-ink-500">
              {progressPct >= 100 ? t('dash.fullyFunded') : t('dash.percentFunded', { percent: Math.round(progressPct) })}
            </p>
          </div>
        </div>
      </section>

      <ReminderCenter />

      {platformAnnouncements.length || upcomingEvents.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {platformAnnouncements.length ? (
            <div className="card p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <BellRing className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-ink-900">{t('dash.platformAnnouncements')}</p>
                  <p className="text-[11px] text-ink-400">{t('dash.fromTeam')}</p>
                </div>
              </div>
              <ul className="mt-3 space-y-2">
                {platformAnnouncements.map((entry: PlatformAnnouncement) => (
                  <li key={entry.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
                    <p className="text-xs font-bold text-ink-900">{entry.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-ink-700">{entry.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {upcomingEvents.length ? (
            <div className="card p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                  <CalendarDays className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-ink-900">{t('dash.upcomingEvents')}</p>
                  <p className="text-[11px] text-ink-400">{t('dash.fromTeam')}</p>
                </div>
              </div>
              <ul className="mt-3 space-y-2">
                {upcomingEvents.map((entry: PlatformEvent) => (
                  <li key={entry.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
                    <p className="text-xs font-bold text-ink-900">{entry.title}</p>
                    <p className="mt-0.5 text-[10px] font-semibold text-ink-400">
                      {shortDate(entry.starts_at.slice(0, 10))}
                      {entry.location ? ` · ${entry.location}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {dutyToday.length || announcements.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {dutyToday.length ? (
            <div className="card border-amber-200 bg-amber-50/60 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                    <ShoppingBasket className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-extrabold text-amber-900">
                      {t('dash.onDuty', { when: relativeDay(dutyToday[0].scheduled_date).toLowerCase() })}
                    </p>
                    <p className="text-[11px] font-semibold text-amber-700">
                      {t('dash.items', { count: dutyToday[0].shopping_list.length })} ·{' '}
                      {dutyToday[0].market_route_notes || t('dash.noRoute')}
                    </p>
                  </div>
                </div>
                <Pill tone="warn">{t('dash.duty')}</Pill>
              </div>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {dutyToday[0].shopping_list.map((item) => (
                  <li key={item} className="rounded-full bg-white/80 px-2 py-1 text-[10px] font-semibold text-amber-800">
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="gold" onClick={() => nudge(dutyToday[0])}>
                  <MessageCircle className="h-3.5 w-3.5" /> {t('dash.nudge')}
                </Button>
                <Link
                  to="/hub"
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-50"
                >
                  {t('dash.viewRoster')}
                </Link>
              </div>
            </div>
          ) : null}

          {announcements.length ? (
            <div className="card p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <Megaphone className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-ink-900">{t('dash.noticeboard')}</p>
                  <p className="text-[11px] text-ink-400">{t('dash.pinned')}</p>
                </div>
              </div>
              <ul className="mt-3 space-y-2">
                {announcements.map((message) => (
                  <li key={message.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
                    <p className="text-xs font-medium leading-relaxed text-ink-700">{message.content}</p>
                    <p className="mt-1 text-[10px] font-semibold text-ink-400">
                      {nameOf(message.user_id)} · {relativeDay(message.created_at.slice(0, 10))}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div data-tour="members">
        <SectionHeading
          title={t('dash.memberBreakdown')}
          hint={t('dash.rateHint', {
            month: monthTitle(cycle.month_label),
            rate: money(statRate, symbol),
          })}
          action={
            <Link to="/settlement" className="-my-2 inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-brand-700 hover:text-brand-800">
              <CalendarDays className="h-3.5 w-3.5" /> {t('dash.monthEnd')}
            </Link>
          }
        />
        <div className="card overflow-hidden">
          <div className="divide-y divide-ink-100 xl:hidden print:hidden">
            {settlement.members.map((member) => (
              <div
                key={member.userId}
                className={`p-3.5 ${member.userId === user.id ? 'bg-brand-50/40' : ''}`}
              >
                <div className="flex items-start gap-2.5">
                  <Avatar name={member.name} url={avatarOf(member.userId)} frame={member.frame} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold text-ink-900">
                      {member.name}{' '}
                      {member.userId === user.id ? <span className="text-brand-600">{t('dash.you')}</span> : null}
                    </p>
                    <p className="text-[11px] font-semibold text-ink-400">{t(`role.${member.role}` as MessageKey)}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-1 text-xs font-extrabold tabular-nums ${
                      member.balance < 0
                        ? 'bg-rose-50 text-rose-600'
                        : member.balance > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-ink-100 text-ink-500'
                    }`}
                  >
                    {money(member.balance, symbol)}
                  </span>
                </div>
                <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-ink-50/70 px-2.5 py-2 text-[11px]">
                  <div className="min-w-0">
                    <dt className="text-ink-400">{t('dash.meals')}</dt>
                    <dd className="truncate font-bold tabular-nums text-ink-800">{formatMeals(member.meals)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ink-400">{t('dash.deposits')}</dt>
                    <dd className="truncate font-bold tabular-nums text-ink-800">{money(member.deposits, symbol)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ink-400">{t('dash.payable')}</dt>
                    <dd className="truncate font-bold tabular-nums text-ink-800">{money(member.payable, symbol)}</dd>
                  </div>
                </dl>
                {canManage && member.balance < -0.5 ? (
                  <button
                    onClick={() => remindMember(member.userId, Math.abs(member.balance))}
                    disabled={busy}
                    className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-ink-200 py-2 text-[11px] font-bold text-ink-600 transition hover:border-brand-300 hover:text-brand-700"
                  >
                    <BellRing className="h-3.5 w-3.5" /> {t('dash.send')}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto xl:block print:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/60">
                  <th className="px-4 py-3 text-left table-head">{t('dash.member')}</th>
                  <th className="px-3 py-3 text-right table-head">{t('dash.meals')}</th>
                  <th className="px-3 py-3 text-right table-head">{t('dash.bazarPaid')}</th>
                  <th className="px-3 py-3 text-right table-head">{t('dash.deposits')}</th>
                  <th className="px-3 py-3 text-right table-head">{t('dash.payable')}</th>
                  <th className="px-3 py-3 text-right table-head">{t('dash.balance')}</th>
                  {canManage ? <th className="px-3 py-3 text-right table-head">{t('dash.remind')}</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {settlement.members.map((member) => (
                  <tr key={member.userId} className={member.userId === user.id ? 'bg-brand-50/40' : ''}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={member.name} url={avatarOf(member.userId)} frame={member.frame} size="sm" />
                        <div>
                          <p className="text-xs font-bold text-ink-900">
                            {member.name} {member.userId === user.id ? <span className="text-brand-600">{t('dash.you')}</span> : null}
                          </p>
                          <p className="text-xs font-semibold text-ink-400">
                            {t(`role.${member.role}` as MessageKey)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-700">{formatMeals(member.meals)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-700">{money(member.bazarPaid, symbol)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-700">{money(member.deposits, symbol)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-700">{money(member.payable, symbol)}</td>
                    <td className="px-3 py-3 text-right">
                      <span
                        className={`inline-flex rounded-md px-2 py-1 text-[11px] font-extrabold tabular-nums ${
                          member.balance < 0
                            ? 'bg-rose-50 text-rose-600'
                            : member.balance > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-ink-100 text-ink-500'
                        }`}
                      >
                        {money(member.balance, symbol)}
                      </span>
                    </td>
                    {canManage ? (
                      <td className="px-3 py-3 text-right">
                        {member.balance < -0.5 ? (
                          <button
                            onClick={() => remindMember(member.userId, Math.abs(member.balance))}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-lg border border-ink-200 px-2 py-1 text-[10px] font-bold text-ink-600 transition hover:border-brand-300 hover:text-brand-700"
                          >
                            <BellRing className="h-3 w-3" /> {t('dash.send')}
                          </button>
                        ) : (
                          <span className="text-[10px] font-semibold text-ink-300">—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-ink-100 bg-ink-50/60 text-xs font-extrabold text-ink-800">
                  <td className="px-4 py-3">{t('dash.total')}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatMeals(statMeals)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(statBazar, symbol)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(statDeposits, symbol)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(settlement.totalPayable, symbol)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(settlement.refundable - settlement.due, symbol)}</td>
                  {canManage ? <td /> : null}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {!isPro ? (
        <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Crown className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-ink-900">{t('dash.goProTitle')}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-500">{t('dash.goProBody')}</p>
            </div>
          </div>
          <Button variant="gold" className="sm:w-auto" onClick={openUpgrade}>
            <Crown className="h-4 w-4" /> {t('dash.goPro')}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-100 bg-white px-4 py-3">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">
          <Trophy className="h-3.5 w-3.5 text-amber-500" />{' '}
          {t('dash.guildRank', { points: localDigits(ws.mess.guild_points.toLocaleString()) })}
        </p>
        <Link to="/arena" className="inline-flex min-h-11 items-center px-1 text-[11px] font-bold text-brand-700 hover:text-brand-800">
          {t('dash.openArena')}
        </Link>
      </div>
    </div>
  )
}
