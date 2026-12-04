import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { Button, Modal, Pill, SectionHeading } from '../ui'
import { useI18n, type MessageKey } from '../../lib/i18n'
import { dhakaDate, localDigits, shortDate, timeAgo } from '../../lib/format'
import { SUSPEND_CHOICES } from '../../lib/platform'
import { auditLine } from '../../lib/admin'
import type { AdminInsights, AppSettings, PlatformSuspension } from '../../lib/types'

const NEEDS_021 = 'owner.needs021' satisfies MessageKey

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-xl border border-ink-100 p-3 dark:border-ink-700">
      <p className="text-xs font-semibold text-ink-500">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-ink-900">{localDigits(value)}</p>
      {hint ? <p className="text-xs text-ink-500">{hint}</p> : null}
    </div>
  )
}

/** Headline numbers, active suspensions and grouped crash reports. */
export function InsightsPanel({ insights, onLift }: { insights: AdminInsights | null; onLift: (entry: PlatformSuspension) => void }) {
  const { t } = useI18n()
  if (!insights) return <p className="card p-4 text-sm text-ink-500">{t(NEEDS_021)}</p>
  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t('owner.users')} value={insights.users_total} hint={t('owner.newWeek', { count: insights.users_new_week })} />
        <Stat label={t('owner.messes')} value={insights.messes_total} hint={t('owner.newWeek', { count: insights.messes_new_week })} />
        <Stat label={t('owner.activeMesses')} value={insights.messes_active_week} hint={t('owner.last7')} />
        <Stat label={t('owner.messages')} value={insights.messages_week} hint={t('owner.last7')} />
        <Stat label={t('owner.games')} value={insights.games_week} hint={t('owner.last7')} />
        <Stat label={t('owner.openReports')} value={insights.open_reports} />
        <Stat label={t('owner.errors')} value={insights.errors_day} hint={t('owner.last24')} />
        <Stat label={t('owner.pushDevices')} value={insights.push_devices} />
      </div>

      <div className="card divide-y divide-ink-100 dark:divide-ink-700">
        <div className="p-4">
          <SectionHeading title={t('owner.suspensions')} hint={t('owner.suspensionsHint')} />
        </div>
        {insights.suspensions.length === 0 ? <p className="p-4 text-sm text-ink-500">{t('owner.noSuspensions')}</p> : null}
        {insights.suspensions.map((entry) => (
          <div key={entry.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900">
                {entry.target_name ?? entry.target_id}
                <Pill tone="danger">{t(entry.target_type === 'user' ? 'owner.kindUser' : 'owner.kindMess')}</Pill>
              </p>
              <p className="text-sm text-ink-600">{entry.reason}</p>
              <p className="text-xs text-ink-500">
                {entry.until ? t('platform.until', { date: shortDate(dhakaDate(new Date(entry.until))) }) : t('platform.untilLifted')}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onLift(entry)}>
              {t('owner.lift')}
            </Button>
          </div>
        ))}
      </div>

      <div className="card divide-y divide-ink-100 dark:divide-ink-700">
        <div className="p-4">
          <SectionHeading title={t('owner.crashes')} hint={t('owner.crashesHint')} />
        </div>
        {insights.errors.length === 0 ? <p className="p-4 text-sm text-ink-500">{t('owner.noCrashes')}</p> : null}
        {insights.errors.map((entry) => (
          <div key={entry.message} className="p-4">
            <p className="break-words font-mono text-sm text-ink-900">{entry.message}</p>
            <p className="mt-1 text-xs text-ink-500">
              {t('owner.crashMeta', { count: entry.count, users: entry.users })} · {entry.route || '/'} · {entry.app_version || '?'} · {timeAgo(entry.last_at)}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The last 100 owner actions, newest first. */
export function AuditPanel({ insights }: { insights: AdminInsights | null }) {
  const { t } = useI18n()
  if (!insights) return <p className="card p-4 text-sm text-ink-500">{t(NEEDS_021)}</p>
  return (
    <section className="card divide-y divide-ink-100 dark:divide-ink-700">
      <div className="p-4">
        <SectionHeading title={t('owner.audit')} hint={t('owner.auditHint')} />
      </div>
      {insights.audit.length === 0 ? <p className="p-4 text-sm text-ink-500">{t('owner.noAudit')}</p> : null}
      {insights.audit.map((entry) => (
        <div key={entry.id} className="p-4">
          <p className="text-sm text-ink-900">
            <span className="font-bold">{entry.actor_name ?? t('owner.someone')}</span> · {t(auditLine(entry.action))}
          </p>
          <p className="mt-0.5 break-words text-xs text-ink-500">{summarise(entry.summary)}</p>
          <p className="text-xs text-ink-400">{timeAgo(entry.created_at)}</p>
        </div>
      ))}
    </section>
  )
}

function summarise(summary: Record<string, unknown>): string {
  return Object.entries(summary)
    .filter(([key]) => !['id', 'created_by', 'updated_by', 'lifted_by'].includes(key))
    .slice(0, 6)
    .map(([key, value]) => {
      if (value && typeof value === 'object' && 'to' in (value as Record<string, unknown>)) {
        const change = value as { from: unknown; to: unknown }
        return `${key}: ${String(change.from ?? '—')} → ${String(change.to ?? '—')}`
      }
      return `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
    })
    .join(' · ')
}

/** Switches and the notice everyone sees, without a release. */
export function SettingsPanel() {
  const { backend, run, busy } = useApp()
  const { t } = useI18n()
  const [settings, setSettings] = useState<AppSettings | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void backend
      .loadAppSettings()
      .then((next) => {
        if (!cancelled) setSettings(next)
      })
      .catch(() => {
        if (!cancelled) setSettings(null)
      })
    return () => {
      cancelled = true
    }
  }, [backend])

  if (settings === undefined) return <p className="card p-4 text-sm text-ink-500">{t('app.loading')}</p>
  if (settings === null) return <p className="card p-4 text-sm text-ink-500">{t(NEEDS_021)}</p>

  const toggle = (key: 'chat_enabled' | 'games_enabled' | 'challenges_enabled', label: MessageKey) => (
    <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-ink-100 px-3 py-2 dark:border-ink-700">
      <span className="text-sm font-semibold text-ink-900">{t(label)}</span>
      <input
        type="checkbox"
        className="h-5 w-5 accent-brand-600"
        aria-label={t(label)}
        checked={settings[key]}
        onChange={(event) => setSettings({ ...settings, [key]: event.target.checked })}
      />
    </label>
  )

  return (
    <section className="card space-y-4 p-4">
      <SectionHeading title={t('owner.settings')} hint={t('owner.settingsHint')} />
      <div className="grid gap-2 sm:grid-cols-3">
        {toggle('chat_enabled', 'owner.chatOn')}
        {toggle('games_enabled', 'owner.gamesOn')}
        {toggle('challenges_enabled', 'owner.challengesOn')}
      </div>
      <div>
        <label htmlFor="owner-notice" className="label">
          {t('owner.notice')}
        </label>
        <textarea
          id="owner-notice"
          className="field min-h-24"
          maxLength={280}
          value={settings.notice}
          placeholder={t('owner.noticePlaceholder')}
          onChange={(event) => setSettings({ ...settings, notice: event.target.value })}
        />
        <p className="mt-1 text-xs text-ink-500">{t('owner.noticeHint', { count: 280 - settings.notice.length })}</p>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('owner.noticeTone')}>
        {(['info', 'warn'] as const).map((tone) => (
          <button
            key={tone}
            type="button"
            role="radio"
            aria-checked={settings.notice_tone === tone}
            onClick={() => setSettings({ ...settings, notice_tone: tone })}
            className={`chip min-h-11 px-4 ${settings.notice_tone === tone ? 'bg-brand-600 text-white' : ''}`}
          >
            {t(tone === 'info' ? 'owner.toneInfo' : 'owner.toneWarn')}
          </button>
        ))}
      </div>
      <Button loading={busy} onClick={() => run(() => backend.adminSaveSettings(settings), t('owner.saved'))}>
        {t('owner.saveSettings')}
      </Button>
    </section>
  )
}

/** Suspend an account or a mess: a reason the member sees, and how long. */
export function SuspendDialog({
  target,
  onClose,
  onDone,
}: {
  target: { type: 'user' | 'mess'; id: string; name: string } | null
  onClose: () => void
  onDone: () => void
}) {
  const { backend, run, busy } = useApp()
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [days, setDays] = useState<number | null>(7)

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? t('owner.suspendTitle', { name: target.name }) : ''}
      subtitle={t(target?.type === 'mess' ? 'owner.suspendMessSub' : 'owner.suspendUserSub')}
    >
      {target ? (
        <div className="space-y-3">
          <div>
            <label htmlFor="suspend-reason" className="label">
              {t('owner.reason')}
            </label>
            <input
              id="suspend-reason"
              className="field"
              maxLength={300}
              value={reason}
              placeholder={t('owner.reasonPlaceholder')}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <div>
            <p className="label">{t('owner.howLong')}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('owner.howLong')}>
              {SUSPEND_CHOICES.map((choice) => (
                <button
                  key={String(choice)}
                  type="button"
                  role="radio"
                  aria-checked={days === choice}
                  onClick={() => setDays(choice)}
                  className={`chip min-h-11 px-4 ${days === choice ? 'bg-brand-600 text-white' : ''}`}
                >
                  {choice === 1 ? t('owner.oneDay') : choice ? t('owner.days', { count: choice }) : t('owner.untilLiftedShort')}
                </button>
              ))}
            </div>
          </div>
          <Button
            variant="danger"
            className="w-full"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              const ok = await run(() => backend.adminSuspend({ type: target.type, id: target.id, reason, days }), t('owner.suspended'))
              if (ok) {
                setReason('')
                onDone()
              }
            }}
          >
            {t('owner.suspend')}
          </Button>
        </div>
      ) : null}
    </Modal>
  )
}
