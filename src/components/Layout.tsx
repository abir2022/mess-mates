import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  AlarmClockCheck,
  CalendarDays,
  ChevronDown,
  CloudOff,
  Compass,
  Crown,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Sparkles,
  Trophy,
  Users,
  UtensilsCrossed,
  Wallet,
  Swords,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useMonetization } from './Monetization'
import { AccountSheet, type AccountTab } from './AccountSheet'
import { Avatar, Button, CopyButton, Modal, Pill } from './ui'
import { bannerClass } from '../lib/backend'
import { localDigits, monthTitle } from '../lib/format'
import { useI18n, type MessageKey } from '../lib/i18n'
import { usePwaUpdate } from '../lib/pwa'
import { LanguageToggle } from './LanguageToggle'
import { ThemeToggle } from './ThemeToggle'
import { StandingPlanAutoApply } from './StandingPlan'
import { LogoMark } from './LogoMark'
import { InviteBell } from './InviteBell'
import { ChallengeWatcher } from './ChallengeWatcher'
import { PlatformNotices } from './PlatformNotices'
import { usePendingInvites } from '../lib/games/lobby'
import { Tutorial } from './Tutorial'
import { CAST_IMG, tourForPath, type TourId } from '../lib/tour'

// The rail has room for the full names; the phone dock gets the short ones so
// nothing is cut off in a five-tab bar at 360 px.
const navItems: {
  to: string
  label: MessageKey
  short: MessageKey
  icon: typeof LayoutDashboard
  end: boolean
}[] = [
  { to: '/', label: 'nav.dashboard', short: 'nav.short.dashboard', icon: LayoutDashboard, end: true },
  { to: '/meals', label: 'nav.meals', short: 'nav.short.meals', icon: UtensilsCrossed, end: false },
  { to: '/arena', label: 'nav.arena', short: 'nav.short.arena', icon: Swords, end: false },
  { to: '/hub', label: 'nav.hub', short: 'nav.short.hub', icon: Users, end: false },
  { to: '/settlement', label: 'dash.settlement', short: 'nav.short.settle', icon: Wallet, end: false },
]

/**
 * The guide is part of the shell, not a page: Mim's face sits in the rail and in
 * the phone header, opens the tour for the screen you are on, and remembers the
 * first-run walkthrough per mess on the device.
 */
function useGuide(messId: string) {
  const location = useLocation()
  const [tour, setTour] = useState<TourId | null>(null)
  const screen = tourForPath(location.pathname)

  useEffect(() => {
    if (!messId || location.pathname !== '/') return
    if (window.localStorage.getItem(`mm.tour.${messId}.dashboard`)) return
    const timer = window.setTimeout(() => setTour('dashboard'), 900)
    return () => window.clearTimeout(timer)
  }, [messId, location.pathname])

  const close = () => {
    if (tour && messId) window.localStorage.setItem(`mm.tour.${messId}.${tour}`, 'done')
    setTour(null)
  }

  return { tour, screen, open: () => setTour(screen), close }
}

export function AppLayout({ children }: { children: ReactNode }) {
  const { ws, user, cycle, setCycleId, signOut, notice, error, clearError, busy, online, pending, syncNow } =
    useApp()
  const { t } = useI18n()
  const { updateReady, reload, dismiss } = usePwaUpdate()
  const { isPro, openUpgrade } = useMonetization()
  const [sheet, setSheet] = useState<AccountTab | null>(null)
  const [periodOpen, setPeriodOpen] = useState(false)
  const guide = useGuide(ws?.mess.id ?? '')
  const invitesWaiting = usePendingInvites().length > 0
  const { pathname } = useLocation()
  // A new tab starts at its top; otherwise the dock keeps the last page's scroll.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [pathname])
  if (!ws || !user) return null

  const role = ws.members.find((member) => member.user_id === user.id)?.role ?? 'member'
  const roleLabel = t(`role.${role}` as MessageKey)
  const activeMemberList = ws.members.filter((member) => member.status === 'active')
  const activeMembers = activeMemberList.length
  const sortedCycles = [...ws.cycles].sort((a, b) => b.month_label.localeCompare(a.month_label))

  return (
    <div className="app-shell flex min-h-dvh flex-col md:flex-row">
      <StandingPlanAutoApply />
      <aside className="app-rail no-print no-scrollbar sticky top-0 hidden h-dvh w-72 shrink-0 flex-col overflow-y-auto border-r border-white/10 px-4 py-5 text-white md:flex">
        <div className="flex items-center gap-3 px-2">
          <LogoMark className="h-11 w-11 shrink-0 rounded-[22%] ring-1 ring-white/15" title="" />
          <div>
            <p className="text-base font-extrabold tracking-tight text-white">MessGuild</p>
            <p className="text-xs font-semibold text-brand-200/70">{t('app.tagline')}</p>
          </div>
        </div>

        <div
          className={`mt-5 overflow-hidden rounded-2xl bg-gradient-to-br ${bannerClass(ws.mess.guild_banner)} text-white shadow-[0_18px_36px_-26px_rgba(0,0,0,0.9)]`}
        >
          <button
            type="button"
            onClick={() => setSheet('guild')}
            aria-label={t('layout.viewGuild')}
            className="w-full p-3.5 text-left transition hover:brightness-110 active:scale-[0.99]"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-2xl leading-none">{ws.mess.guild_emblem}</span>
              <span className="shrink-0 rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white/85">
                {ws.mess.is_pro_mess ? t('layout.proGuild') : t('layout.guild')}
              </span>
            </div>
            <p className="mt-2 truncate text-sm font-extrabold">{ws.mess.name}</p>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-white/80">
              <Trophy className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {t('layout.points', { points: localDigits(ws.mess.guild_points.toLocaleString()) })}
              </span>
            </p>
          </button>
          <div className="flex items-center justify-between gap-2 border-t border-white/15 px-3.5 py-1.5 [&_button]:text-white/70 [&_button]:hover:bg-white/10">
            <span className="truncate font-mono text-[10px] tracking-widest text-white/60">{ws.mess.invite_code}</span>
            <CopyButton value={ws.mess.invite_code} label={t('common.copy')} />
          </div>
        </div>

        <nav className="mt-5 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `rail-link ${isActive ? 'rail-link-active' : ''}`}
            >
              <span className="rail-icon">
                <item.icon className="h-[18px] w-[18px] shrink-0" />
              </span>
              <span className="truncate">{t(item.label)}</span>
            </NavLink>
          ))}
        </nav>

        <button
          type="button"
          onClick={guide.open}
          className="rail-link mt-2 w-full ring-1 ring-brand-400/25"
        >
          <span className="rail-icon overflow-hidden p-0">
            <img src={CAST_IMG.mim} alt="" className="h-full w-full object-cover" />
          </span>
          <span className="min-w-0 flex-1 truncate text-left">{t('tour.help')}</span>
          <Compass className="h-3.5 w-3.5 shrink-0 text-brand-300" />
        </button>

        <div className="mt-auto space-y-3 pt-5">
          <div className="flex justify-end gap-2 [&_button]:border-white/15 [&_button]:bg-white/10 [&_button]:text-white/80">
            <InviteBell variant="rail" />
            <ThemeToggle />
            <LanguageToggle />
          </div>
          <button
            type="button"
            onClick={() => setPeriodOpen(true)}
            aria-label={t('layout.periodTitle')}
            className="w-full min-h-11 rounded-xl border border-white/10 bg-white/5 p-3 text-left transition hover:bg-white/10 active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white/60">
              <span className="inline-flex min-w-0 items-center gap-1">
                <AlarmClockCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{cycle ? monthTitle(cycle.month_label) : t('layout.noCycle')}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-200">
                  {cycle?.status ?? '—'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-white/45" />
              </span>
            </div>
            <p className="mt-1 flex items-center justify-between gap-2 text-xs text-white/40">
              <span className="truncate">{t('layout.members', { count: activeMembers, role: roleLabel })}</span>
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-white/30" />
            </p>
          </button>

          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1.5">
            <button
              type="button"
              onClick={() => setSheet('you')}
              aria-label={t('layout.viewAccount')}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition hover:bg-white/5"
            >
              <Avatar name={user.full_name} url={user.avatar_url} frame={user.avatar_frame} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-white">{user.full_name}</span>
                <span className="flex items-center gap-1 text-[11px] font-semibold text-brand-300">
                  <Sparkles className="h-3 w-3" /> {user.xp_points} XP
                </span>
              </span>
            </button>
            <button
              onClick={signOut}
              disabled={busy}
              title={t('common.signOut')}
              aria-label={t('common.signOut')}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-white/45 transition hover:bg-white/10 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          {!ws.mess.is_pro_mess ? (
            <div className="rounded-xl border border-amber-300/30 bg-amber-400/10 p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                <Crown className="h-3.5 w-3.5" /> {t('layout.goPro')}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-white/55">{t('layout.goProBody')}</p>
              <Button variant="gold" size="sm" className="mt-2 w-full" onClick={openUpgrade}>
                <Crown className="h-3.5 w-3.5" /> {t('layout.goPro')}
              </Button>
            </div>
          ) : isPro ? (
            <div className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-300/20 bg-amber-400/10 px-3 py-2 text-[11px] font-bold text-amber-200">
              <Crown className="h-3.5 w-3.5" /> {t('layout.proGuild')}
            </div>
          ) : null}
        </div>
      </aside>

      <div className="flex min-h-dvh w-full min-w-0 flex-col">
        <header className="app-rail no-print sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5 text-white md:hidden">
          <button
            type="button"
            onClick={() => setSheet('guild')}
            aria-label={t('layout.viewGuild')}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg text-left transition active:scale-[0.99]"
          >
            <LogoMark className="h-9 w-9 shrink-0 rounded-[22%] ring-1 ring-white/15" title="" />
            <span className="min-w-0 leading-tight">
              <span className="line-clamp-2 break-words text-sm font-extrabold text-white">{ws.mess.name}</span>
              <span className="block truncate text-xs font-semibold text-white/60">
                {ws.mess.guild_emblem}{' '}
                {t('layout.points', { points: localDigits(ws.mess.guild_points.toLocaleString()) })}
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-1 [&_button]:border-white/15 [&_button]:bg-white/10 [&_button]:text-white/80">
            <InviteBell variant="phone" />
            {/* A waiting invite takes the theme button's place on a narrow phone. */}
            {invitesWaiting ? null : <ThemeToggle />}
            <LanguageToggle compactOnMobile />
            <button
              type="button"
              onClick={guide.open}
              title={t('tour.help')}
              aria-label={t('tour.help')}
              className="guide-orb relative h-11 w-11 shrink-0 rounded-full active:scale-95"
            >
              <img src={CAST_IMG.mim} alt="" className="guide-face h-full w-full object-cover" />
              <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand-500 text-white ring-2 ring-[#071923]">
                <Compass className="h-2.5 w-2.5" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSheet('you')}
              aria-label={t('layout.viewAccount')}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95"
            >
              <Avatar name={user.full_name} url={user.avatar_url} frame={user.avatar_frame} size="sm" />
            </button>
          </div>
        </header>

        <main className="app-main mx-auto w-full min-w-0 max-w-6xl flex-1 px-3.5 pt-4 sm:px-5 md:px-8 md:pt-8 lg:px-10">
          <PlatformNotices />
          <ChallengeWatcher />
          {updateReady ? (
            <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white">
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> {t('pwa.ready')}
              </span>
              <span className="flex items-center gap-1">
                <button
                  onClick={reload}
                  className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-brand-700 transition hover:bg-brand-50"
                >
                  {t('pwa.reload')}
                </button>
                <button
                  onClick={dismiss}
                  className="rounded-lg px-2 py-1.5 text-[11px] font-bold text-white/80 transition hover:text-white"
                >
                  {t('pwa.later')}
                </button>
              </span>
            </div>
          ) : null}
          {!online || pending > 0 ? (
            <div
              className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold ${
                online ? 'bg-amber-50 text-amber-800' : 'bg-ink-900 text-white'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {online ? <RefreshCw className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
                {online
                  ? t(pending === 1 ? 'layout.waitingOne' : 'layout.waitingSync', { count: pending })
                  : pending
                    ? t('layout.offlineQueued', { count: pending })
                    : t('layout.offline')}
              </span>
              {online && pending > 0 ? (
                <button
                  onClick={() => void syncNow()}
                  disabled={busy}
                  className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                >
                  {t('common.syncNow')}
                </button>
              ) : null}
            </div>
          ) : null}
          {children}
        </main>

        <nav className="app-dock app-nav no-print fixed inset-x-0 bottom-0 z-30 border-t border-white/10 md:hidden">
          <div className="mx-auto flex max-w-md items-stretch justify-around px-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-w-0 flex-1 flex-col items-center gap-1 px-1 py-2 text-[11px] font-bold transition ${
                    isActive ? 'text-brand-300' : 'text-white/50'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`flex h-8 w-full max-w-[52px] items-center justify-center rounded-xl transition ${
                        isActive
                          ? 'bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-[0_8px_16px_-8px_rgba(31,208,182,0.9)]'
                          : ''
                      }`}
                    >
                      <item.icon className="h-5 w-5" />
                    </span>
                    <span className="w-full truncate text-center leading-tight">{t(item.short)}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>

      <div className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-h)+var(--safe-b)+0.75rem)] z-40 flex flex-col items-center gap-2 px-4 md:bottom-6">
        {error ? (
          <button
            onClick={clearError}
            className="pointer-events-auto max-w-md rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lift"
          >
            {error} · tap to dismiss
          </button>
        ) : null}
        {notice ? (
          <div className="pointer-events-auto max-w-md rounded-xl bg-ink-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lift">
            {notice}
          </div>
        ) : null}
      </div>

      <Modal
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        title={t('layout.periodTitle')}
        subtitle={t('layout.periodSub')}
      >
        <div className="space-y-4">
          <div>
            <p className="label">{t('layout.chooseMonth')}</p>
            <div className="space-y-1.5">
              {sortedCycles.length === 0 ? (
                <p className="rounded-lg bg-ink-50 px-3 py-2.5 text-xs text-ink-500">{t('layout.noMonths')}</p>
              ) : null}
              {sortedCycles.map((entry) => {
                const selected = entry.id === cycle?.id
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setCycleId(entry.id)}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                      selected
                        ? 'border-brand-500 bg-brand-50'
                        : 'border-ink-100 bg-white hover:border-brand-200'
                    }`}
                  >
                    <span className="min-w-0 truncate text-sm font-bold text-ink-800">
                      {monthTitle(entry.month_label)}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Pill tone={entry.status === 'open' ? 'success' : 'neutral'}>{entry.status}</Pill>
                      {selected ? <Pill tone="brand">{t('layout.viewing')}</Pill> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <p className="label">{t('hub.members', { count: activeMemberList.length })}</p>
            <div className="divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-100">
              {activeMemberList.map((member) => {
                const name = member.display_name || member.profile.full_name
                return (
                  <div key={member.id} className="flex items-center gap-2.5 bg-white px-3 py-2.5">
                    <Avatar name={name} url={member.avatar_url ?? member.profile.avatar_url} frame={member.profile.avatar_frame} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink-800">{name}</p>
                      <p className="text-[11px] font-semibold text-ink-400">
                        {t(`role.${member.role}` as MessageKey)}
                      </p>
                    </div>
                    {member.user_id === user.id ? <Pill tone="brand">{t('layout.you')}</Pill> : null}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </Modal>
      <Tutorial id={guide.tour ?? guide.screen} open={Boolean(guide.tour)} onClose={guide.close} />
      <AccountSheet open={sheet !== null} tab={sheet ?? 'you'} onClose={() => setSheet(null)} />
    </div>
  )
}
