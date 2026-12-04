import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Check,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useI18n, type MessageKey } from '../lib/i18n'
import { Button, Pill, SectionHeading } from '../components/ui'
import { LogoLoader } from '../components/LogoMark'
import { AuditPanel, InsightsPanel, SettingsPanel, SuspendDialog } from '../components/admin/OwnerPanels'
import { activeSuspension } from '../lib/admin'
import { shortDate, dhakaDate } from '../lib/format'
import type {
  AdminInsights,
  AdminMess,
  AdminOverview,
  AdminProRequest,
  AdminUser,
  AnnouncementAudience,
  ContentReport,
  PlatformAnnouncement,
  PlatformEvent,
} from '../lib/types'

type Tab = 'insights' | 'announcements' | 'events' | 'messes' | 'reports' | 'pro' | 'users' | 'audit' | 'settings'

const TABS: { id: Tab; labelKey: MessageKey }[] = [
  { id: 'insights', labelKey: 'owner.tab.insights' },
  { id: 'announcements', labelKey: 'admin.tab.announcements' },
  { id: 'events', labelKey: 'admin.tab.events' },
  { id: 'messes', labelKey: 'admin.tab.messes' },
  { id: 'reports', labelKey: 'admin.tab.reports' },
  { id: 'pro', labelKey: 'admin.tab.pro' },
  { id: 'users', labelKey: 'admin.tab.users' },
  { id: 'audit', labelKey: 'owner.tab.audit' },
  { id: 'settings', labelKey: 'owner.tab.settings' },
]

export function Admin() {
  const { backend, run } = useApp()
  const { t } = useI18n()
  const [params] = useSearchParams()
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [insights, setInsights] = useState<AdminInsights | null>(null)
  const [suspending, setSuspending] = useState<{ type: 'user' | 'mess'; id: string; name: string } | null>(null)
  const [now] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>(() => {
    const wanted = params.get('tab')
    return TABS.some((item) => item.id === wanted) ? (wanted as Tab) : 'insights'
  })

  // Announcement form
  const [annTitle, setAnnTitle] = useState('')
  const [annBody, setAnnBody] = useState('')
  const [annAudience, setAnnAudience] = useState<AnnouncementAudience>('everyone')
  const [annPinned, setAnnPinned] = useState(false)
  const [annPublished, setAnnPublished] = useState(true)
  const [editingAnn, setEditingAnn] = useState<string | null>(null)

  // Event form
  const [evTitle, setEvTitle] = useState('')
  const [evDesc, setEvDesc] = useState('')
  const [evStart, setEvStart] = useState('')
  const [evEnd, setEvEnd] = useState('')
  const [evLocation, setEvLocation] = useState('')
  const [evPublished, setEvPublished] = useState(true)
  const [editingEv, setEditingEv] = useState<string | null>(null)


  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextOverview, nextInsights] = await Promise.all([
        backend.adminOverview(),
        backend.adminInsights().catch(() => null),
      ])
      setOverview(nextOverview)
      setInsights(nextInsights)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [backend, t])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) {
    return (
      <LogoLoader />
    )
  }

  if (!overview?.allowed) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-10">
        <div className="card p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-ink-300" />
          <h1 className="mt-3 text-lg font-extrabold text-ink-900">{t('admin.title')}</h1>
          <p className="mt-1 text-sm text-ink-500">{t('admin.deniedBody')}</p>
          <Link
            to="/hub"
            className="mt-4 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-brand-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {t('admin.backHub')}
          </Link>
        </div>
      </div>
    )
  }

  const saveAnnouncement = async () => {
    if (!annTitle.trim() || !annBody.trim()) return
    setBusy('ann-save')
    setError(null)
    try {
      await backend.adminSaveAnnouncement({
        id: editingAnn,
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
        pinned: annPinned,
        published: annPublished,
      })
      setAnnTitle('')
      setAnnBody('')
      setEditingAnn(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.ann.saveFailed'))
    } finally {
      setBusy(null)
    }
  }

  const editAnnouncement = (row: PlatformAnnouncement) => {
    setEditingAnn(row.id)
    setAnnTitle(row.title)
    setAnnBody(row.body)
    setAnnAudience(row.audience)
    setAnnPinned(row.pinned)
    setAnnPublished(row.published)
    setTab('announcements')
  }

  const deleteAnnouncement = async (id: string) => {
    setBusy(`ann-${id}`)
    setError(null)
    try {
      await backend.adminDeleteAnnouncement(id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.ann.deleteFailed'))
    } finally {
      setBusy(null)
    }
  }

  const pushAnnouncement = async (id: string) => {
    setBusy(`push-${id}`)
    setError(null)
    try {
      const result = await backend.sendAnnouncementPush(id)
      if (result === 'unconfigured') setError(t('admin.ann.pushUnconfigured'))
      else if (result === 'failed') setError(t('admin.ann.pushFailedLogs'))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.ann.pushFailed'))
    } finally {
      setBusy(null)
    }
  }

  const saveEvent = async () => {
    if (!evTitle.trim() || !evStart.trim()) return
    setBusy('ev-save')
    setError(null)
    try {
      await backend.adminSaveEvent({
        id: editingEv,
        title: evTitle.trim(),
        description: evDesc.trim(),
        startsAt: new Date(evStart).toISOString(),
        endsAt: evEnd ? new Date(evEnd).toISOString() : null,
        location: evLocation.trim(),
        published: evPublished,
      })
      setEvTitle('')
      setEvDesc('')
      setEvStart('')
      setEvEnd('')
      setEvLocation('')
      setEditingEv(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.ev.saveFailed'))
    } finally {
      setBusy(null)
    }
  }

  const editEvent = (row: PlatformEvent) => {
    setEditingEv(row.id)
    setEvTitle(row.title)
    setEvDesc(row.description)
    setEvStart(row.starts_at.slice(0, 16))
    setEvEnd(row.ends_at ? row.ends_at.slice(0, 16) : '')
    setEvLocation(row.location)
    setEvPublished(row.published)
    setTab('events')
  }

  const deleteEvent = async (id: string) => {
    setBusy(`ev-${id}`)
    setError(null)
    try {
      await backend.adminDeleteEvent(id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.ev.deleteFailed'))
    } finally {
      setBusy(null)
    }
  }

  const resolveReport = async (id: string, action: 'remove' | 'dismiss') => {
    setBusy(`rep-${id}`)
    setError(null)
    try {
      await backend.adminResolveReport(id, action)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.reports.resolveFailed'))
    } finally {
      setBusy(null)
    }
  }

  const setProRequest = async (id: string, action: 'grant' | 'decline') => {
    setBusy(`pro-${id}`)
    setError(null)
    try {
      await backend.adminSetProRequest(id, action)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.pro.resolveFailed'))
    } finally {
      setBusy(null)
    }
  }

  const toggleOwner = async (user: AdminUser, enabled: boolean) => {
    setBusy(`own-${user.id}`)
    setError(null)
    try {
      await backend.adminSetPlatformAdmin(user.id, enabled)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.users.toggleFailed'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            to="/hub"
            className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-ink-400 transition hover:text-brand-600"
          >
            <ArrowLeft className="h-3 w-3" /> {t('admin.backHub')}
          </Link>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900">{t('admin.title')}</h1>
          <p className="mt-1 text-sm text-ink-500">{t('admin.subtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" /> {t('admin.refresh')}
        </Button>
      </div>

      {error ? (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-9 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
              tab === item.id ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'
            }`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'insights' ? (
        <InsightsPanel
          insights={insights}
          onLift={(entry) => void run(() => backend.adminLiftSuspension(entry.target_type, entry.target_id), t('owner.lifted')).then(load)}
        />
      ) : null}
      {tab === 'audit' ? <AuditPanel insights={insights} /> : null}
      {tab === 'settings' ? <SettingsPanel /> : null}

      <SuspendDialog
        target={suspending}
        onClose={() => setSuspending(null)}
        onDone={() => {
          setSuspending(null)
          void load()
        }}
      />

      {tab === 'announcements' ? (
        <section className="space-y-4">
          <div className="card p-4">
            <SectionHeading title={t(editingAnn ? 'admin.ann.edit' : 'admin.ann.new')} />
            <div className="mt-3 space-y-2">
              <input
                className="field"
                placeholder={t('admin.ann.titlePlaceholder')}
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
              />
              <textarea
                className="field min-h-[80px] resize-none"
                placeholder={t('admin.ann.bodyPlaceholder')}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <select
                  className="field w-auto"
                  value={annAudience}
                  onChange={(e) => setAnnAudience(e.target.value as AnnouncementAudience)}
                >
                  <option value="everyone">{t('admin.ann.audienceEveryone')}</option>
                  <option value="admins">{t('admin.ann.audienceAdmins')}</option>
                  <option value="mess">{t('admin.ann.audienceMess')}</option>
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-600">
                  <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
                  {t('admin.ann.pinned')}
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-600">
                  <input
                    type="checkbox"
                    checked={annPublished}
                    onChange={(e) => setAnnPublished(e.target.checked)}
                  />
                  {t('admin.ann.published')}
                </label>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void saveAnnouncement()} loading={busy === 'ann-save'} disabled={busy === 'ann-save'}>
                  <Megaphone className="h-3.5 w-3.5" /> {t(editingAnn ? 'admin.ann.update' : 'admin.ann.publish')}
                </Button>
                {editingAnn ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditingAnn(null)
                      setAnnTitle('')
                      setAnnBody('')
                    }}
                  >
                    {t('admin.cancel')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="card divide-y divide-ink-100">
            {(overview.announcements ?? []).length === 0 ? (
              <p className="p-5 text-sm text-ink-400">{t('admin.ann.empty')}</p>
            ) : null}
            {(overview.announcements ?? []).map((row: PlatformAnnouncement) => (
              <div key={row.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-ink-900">
                      {row.title}{' '}
                      {row.pinned ? <Pill tone="warn">{t('admin.ann.pinned')}</Pill> : null}{' '}
                      {row.published ? <Pill tone="success">{t('admin.ann.live')}</Pill> : <Pill tone="neutral">{t('admin.ann.draft')}</Pill>}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-400">
                      {t(
                        row.audience === 'everyone'
                          ? 'admin.ann.audienceEveryone'
                          : row.audience === 'admins'
                            ? 'admin.ann.audienceAdmins'
                            : 'admin.ann.audienceMess',
                      )}{' '}
                      · {shortDate(dhakaDate(new Date(row.created_at)))}
                      {row.mess_name ? ` · ${row.mess_name}` : ''}
                    </p>
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-ink-700">{row.body}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => editAnnouncement(row)}>
                      {t('admin.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy === `push-${row.id}`}
                      onClick={() => void pushAnnouncement(row.id)}
                    >
                      <Bell className="h-3 w-3" /> {t('admin.push')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy === `ann-${row.id}`}
                      onClick={() => void deleteAnnouncement(row.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === 'events' ? (
        <section className="space-y-4">
          <div className="card p-4">
            <SectionHeading title={t(editingEv ? 'admin.ev.edit' : 'admin.ev.new')} />
            <div className="mt-3 space-y-2">
              <input
                className="field"
                placeholder={t('admin.ann.titlePlaceholder')}
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
              />
              <textarea
                className="field min-h-[60px] resize-none"
                placeholder={t('admin.ev.descPlaceholder')}
                value={evDesc}
                onChange={(e) => setEvDesc(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <input
                  type="datetime-local"
                  className="field w-auto"
                  value={evStart}
                  onChange={(e) => setEvStart(e.target.value)}
                />
                <input
                  type="datetime-local"
                  className="field w-auto"
                  value={evEnd}
                  onChange={(e) => setEvEnd(e.target.value)}
                />
                <input
                  className="field w-auto"
                  placeholder={t('admin.ev.locationPlaceholder')}
                  value={evLocation}
                  onChange={(e) => setEvLocation(e.target.value)}
                />
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-600">
                  <input
                    type="checkbox"
                    checked={evPublished}
                    onChange={(e) => setEvPublished(e.target.checked)}
                  />
                  {t('admin.ann.published')}
                </label>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void saveEvent()} loading={busy === 'ev-save'} disabled={busy === 'ev-save'}>
                  <CalendarDays className="h-3.5 w-3.5" /> {t(editingEv ? 'admin.ann.update' : 'admin.ev.create')}
                </Button>
                {editingEv ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditingEv(null)
                      setEvTitle('')
                      setEvDesc('')
                      setEvStart('')
                      setEvEnd('')
                      setEvLocation('')
                    }}
                  >
                    {t('admin.cancel')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="card divide-y divide-ink-100">
            {(overview.events ?? []).length === 0 ? (
              <p className="p-5 text-sm text-ink-400">{t('admin.ev.empty')}</p>
            ) : null}
            {(overview.events ?? []).map((row: PlatformEvent) => (
              <div key={row.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-ink-900">
                      {row.title}{' '}
                      {row.published ? <Pill tone="success">{t('admin.ann.live')}</Pill> : <Pill tone="neutral">{t('admin.ann.draft')}</Pill>}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-400">
                      {shortDate(dhakaDate(new Date(row.starts_at)))}
                      {row.location ? ` · ${row.location}` : ''}
                    </p>
                    {row.description ? (
                      <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-ink-700">{row.description}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => editEvent(row)}>
                      {t('admin.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy === `ev-${row.id}`}
                      onClick={() => void deleteEvent(row.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === 'messes' ? (
        <section className="card divide-y divide-ink-100">
          <div className="p-4">
            <SectionHeading title={t('admin.messes.title')} hint={t('admin.messes.hint')} />
          </div>
          {overview.messes.length === 0 ? (
            <p className="p-5 text-sm text-ink-400">{t('admin.messes.empty')}</p>
          ) : null}
          {overview.messes.map((mess: AdminMess) => (
            <div key={mess.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-ink-900">
                  {mess.name}
                  {mess.is_pro_mess ? (
                    <Pill tone="warn">{t('admin.messes.pro')}</Pill>
                  ) : (
                    <Pill tone="neutral">{t('admin.messes.free')}</Pill>
                  )}
                  {activeSuspension(insights?.suspensions, 'mess', mess.id, now) ? <Pill tone="danger">{t('owner.suspendedTag')}</Pill> : null}
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-ink-400">
                  {t('admin.messes.meta', {
                    code: mess.invite_code,
                    members: mess.member_count,
                    reports: mess.open_reports,
                  })}
                  {mess.cycle_label ? ` · ${mess.cycle_label}` : ''}
                </p>
                {mess.pro_until ? (
                  <p className="mt-1 text-[11px] text-ink-500">
                    {t('admin.messes.proUntil', { date: shortDate(dhakaDate(new Date(mess.pro_until))) })}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy === mess.id}
                  onClick={() => void backend.setMessPro({ messId: mess.id, until: new Date(Date.now() + 30 * 86400_000).toISOString(), plan: 'early-access', reference: 'admin-grant' }).then(load)}
                >
                  {t('admin.messes.extend')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === mess.id || !mess.is_pro_mess}
                  onClick={() => void backend.setMessPro({ messId: mess.id, until: null }).then(load)}
                >
                  {t('admin.revoke')}
                </Button>
                {insights ? (
                  activeSuspension(insights.suspensions, 'mess', mess.id, now) ? (
                    <Button size="sm" variant="secondary" onClick={() => void run(() => backend.adminLiftSuspension('mess', mess.id), t('owner.lifted')).then(load)}>
                      {t('owner.lift')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="danger" onClick={() => setSuspending({ type: 'mess', id: mess.id, name: mess.name })}>
                      {t('owner.suspend')}
                    </Button>
                  )
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {tab === 'reports' ? (
        <section className="card divide-y divide-ink-100">
          <div className="p-4">
            <SectionHeading title={t('admin.reports.title')} hint={t('admin.reports.hint')} />
          </div>
          {(overview.reports ?? []).length === 0 ? (
            <p className="p-5 text-sm text-ink-400">{t('admin.reports.empty')}</p>
          ) : null}
          {(overview.reports ?? []).map((report: ContentReport) => (
            <div key={report.id} className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">
                {t(
                  report.reason === 'spam'
                    ? 'mod.reasonSpam'
                    : report.reason === 'abuse'
                      ? 'mod.reasonAbuse'
                      : report.reason === 'harassment'
                        ? 'mod.reasonHarassment'
                        : 'mod.reasonOther',
                )}{' '}
                ·{' '}
                {t(
                  report.status === 'open'
                    ? 'admin.status.open'
                    : report.status === 'actioned'
                      ? 'admin.status.removed'
                      : 'admin.status.dismissed',
                )}{' '}
                · {shortDate(dhakaDate(new Date(report.created_at)))}
              </p>
              <p className="mt-1 text-xs text-ink-700">{report.details || report.target_type}</p>
              <p className="mt-1 text-[10px] text-ink-400">
                {t('admin.reports.meta', {
                  mess: report.mess_id,
                  type: report.target_type,
                  id: report.target_id,
                })}
              </p>
              {report.status === 'open' ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy === `rep-${report.id}`}
                    onClick={() => void resolveReport(report.id, 'remove')}
                  >
                    {t('admin.reports.remove')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy === `rep-${report.id}`}
                    onClick={() => void resolveReport(report.id, 'dismiss')}
                  >
                    {t('admin.reports.dismiss')}
                  </Button>
                  {insights && report.target_user_id && !activeSuspension(insights.suspensions, 'user', report.target_user_id, now) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setSuspending({
                          type: 'user',
                          id: report.target_user_id ?? '',
                          name: overview.users.find((entry) => entry.id === report.target_user_id)?.full_name ?? t('owner.kindUser'),
                        })
                      }
                    >
                      {t('owner.suspendAuthor')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {tab === 'pro' ? (
        <section className="card divide-y divide-ink-100">
          <div className="p-4">
            <SectionHeading title={t('admin.pro.title')} />
          </div>
          {(overview.pro_requests ?? []).length === 0 ? (
            <p className="p-5 text-sm text-ink-400">{t('admin.pro.empty')}</p>
          ) : null}
          {(overview.pro_requests ?? []).map((req: AdminProRequest) => (
            <div key={req.id} className="p-4">
              <p className="text-sm font-extrabold text-ink-900">
                {req.user_name ?? t('admin.pro.unknown')}{' '}
                <Pill tone={req.status === 'new' ? 'brand' : req.status === 'granted' ? 'success' : 'neutral'}>
                  {t(
                    req.status === 'new'
                      ? 'admin.status.new'
                      : req.status === 'granted'
                        ? 'admin.status.granted'
                        : 'admin.status.declined',
                  )}
                </Pill>
              </p>
              <p className="mt-0.5 text-[11px] text-ink-400">
                {req.user_email ?? ''} · {req.mess_name ?? req.mess_id} ·{' '}
                {shortDate(dhakaDate(new Date(req.created_at)))}
              </p>
              {req.note ? <p className="mt-1 text-[11px] text-ink-700">{req.note}</p> : null}
              {req.status === 'new' ? (
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy === `pro-${req.id}`}
                    onClick={() => void setProRequest(req.id, 'grant')}
                  >
                    <Check className="h-3 w-3" /> {t('admin.pro.grant')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy === `pro-${req.id}`}
                    onClick={() => void setProRequest(req.id, 'decline')}
                  >
                    <X className="h-3 w-3" /> {t('admin.pro.decline')}
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {tab === 'users' ? (
        <section className="card divide-y divide-ink-100">
          <div className="p-4">
            <SectionHeading title={t('admin.users.title')} hint={t('admin.users.hint')} />
          </div>
          {overview.users.length === 0 ? (
            <p className="p-5 text-sm text-ink-400">{t('admin.users.empty')}</p>
          ) : null}
          {overview.users.map((user: AdminUser) => (
            <div key={user.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-ink-900">
                  {user.full_name}
                  {user.is_platform_admin ? <Pill tone="warn">{t('admin.users.owner')}</Pill> : null}
                  {user.deleted_at ? <Pill tone="danger">{t('admin.users.deleted')}</Pill> : null}
                  {activeSuspension(insights?.suspensions, 'user', user.id, now) ? <Pill tone="danger">{t('owner.suspendedTag')}</Pill> : null}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-400">
                  {user.email} · {t('admin.users.messCount', { count: user.mess_count })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant={user.is_platform_admin ? 'secondary' : 'primary'}
                  disabled={busy === `own-${user.id}`}
                  onClick={() => void toggleOwner(user, !user.is_platform_admin)}
                >
                  {t(user.is_platform_admin ? 'admin.revoke' : 'admin.users.makeOwner')}
                </Button>
                {insights && !user.is_platform_admin && !user.deleted_at ? (
                  activeSuspension(insights.suspensions, 'user', user.id, now) ? (
                    <Button size="sm" variant="secondary" onClick={() => void run(() => backend.adminLiftSuspension('user', user.id), t('owner.lifted')).then(load)}>
                      {t('owner.lift')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="danger" onClick={() => setSuspending({ type: 'user', id: user.id, name: user.full_name })}>
                      {t('owner.suspend')}
                    </Button>
                  )
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}


    </div>
  )
}
