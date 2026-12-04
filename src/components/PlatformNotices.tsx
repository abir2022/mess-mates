import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ban, Flag, Info, TriangleAlert, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button, IconButton } from './ui'
import { useI18n } from '../lib/i18n'
import { dhakaDate, shortDate } from '../lib/format'
import { showDeviceNotification } from '../lib/notify'
import { SETTINGS_CHANGED } from '../lib/platform'
import type { AppSettings, Restrictions } from '../lib/types'

const REPORTS_SEEN_KEY = 'mm_owner_reports_seen_v1'

/**
 * Top-of-page notices from the platform (migration 021):
 *  - the owner's notice, and which features are paused;
 *  - a suspension on your account or your mess, with the reason;
 *  - for owners, new open reports (also as a device notification).
 * Before 021 every read returns null and nothing shows.
 */
export function PlatformNotices() {
  const { ws, backend } = useApp()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [restrictions, setRestrictions] = useState<Restrictions | null>(null)
  const [owner, setOwner] = useState(false)
  const [reports, setReports] = useState(0)
  const [hiddenNotice, setHiddenNotice] = useState<string | null>(null)
  const messId = ws?.mess.id ?? null

  const load = useCallback(async () => {
    if (!messId) return
    const [nextSettings, nextRestrictions] = await Promise.all([
      backend.loadAppSettings().catch(() => null),
      backend.myRestrictions().catch(() => null),
    ])
    setSettings(nextSettings)
    setRestrictions(nextRestrictions)
  }, [backend, messId])

  const checkReports = useCallback(async () => {
    if (document.hidden) return
    const count = await backend.adminOpenReportCount().catch(() => 0)
    setReports(count)
    let seen = 0
    try {
      seen = Number(localStorage.getItem(REPORTS_SEEN_KEY) ?? '0')
      localStorage.setItem(REPORTS_SEEN_KEY, String(count))
    } catch {
      // Storage blocked: the banner still shows the count.
    }
    if (count > seen) {
      void showDeviceNotification(t('owner.reportsTitle'), t('owner.reportsBody', { count }), 'owner-reports')
    }
  }, [backend, t])

  useEffect(() => {
    if (!messId) return
    void load()
    const onChange = () => void load()
    window.addEventListener(SETTINGS_CHANGED, onChange)
    const timer = window.setInterval(onChange, 5 * 60_000)
    return () => {
      window.removeEventListener(SETTINGS_CHANGED, onChange)
      window.clearInterval(timer)
    }
  }, [load, messId])

  useEffect(() => {
    if (!messId) return
    let cancelled = false
    void backend
      .isPlatformAdmin()
      .then((yes) => {
        if (!cancelled) setOwner(yes)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [backend, messId])

  useEffect(() => {
    if (!owner) return
    void checkReports()
    const timer = window.setInterval(() => void checkReports(), 3 * 60_000)
    document.addEventListener('visibilitychange', checkReports)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', checkReports)
    }
  }, [owner, checkReports])

  const paused = settings
    ? [
        !settings.chat_enabled ? t('platform.pausedChat') : null,
        !settings.games_enabled ? t('platform.pausedGames') : null,
        settings.games_enabled && !settings.challenges_enabled ? t('platform.pausedChallenges') : null,
      ].filter((entry): entry is string => Boolean(entry))
    : []
  const noticeKey = settings ? `${settings.notice}|${paused.join(',')}` : ''
  const showNotice = settings && (settings.notice || paused.length) && hiddenNotice !== noticeKey
  const until = (iso: string | null) => (iso ? t('platform.until', { date: shortDate(dhakaDate(new Date(iso))) }) : t('platform.untilLifted'))

  return (
    <>
      {restrictions?.user ? (
        <div role="alert" className="no-print mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 dark:border-rose-500/30 dark:bg-rose-500/15">
          <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <p className="min-w-0 text-sm text-ink-900">
            <span className="font-bold">{t('platform.userSuspended')}</span> {restrictions.user.reason}.{' '}
            <span className="text-ink-600">{until(restrictions.user.until)} {t('platform.booksStillOpen')}</span>
          </p>
        </div>
      ) : null}

      {restrictions?.mess ? (
        <div role="alert" className="no-print mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 dark:border-rose-500/30 dark:bg-rose-500/15">
          <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <p className="min-w-0 text-sm text-ink-900">
            <span className="font-bold">{t('platform.messSuspended')}</span> {restrictions.mess.reason}.{' '}
            <span className="text-ink-600">{until(restrictions.mess.until)} {t('platform.booksStillOpen')}</span>
          </p>
        </div>
      ) : null}

      {showNotice && settings ? (
        <div
          role="status"
          className={`no-print mb-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 ${
            settings.notice_tone === 'warn' || paused.length
              ? 'border-flame-200 bg-flame-50 dark:border-flame-500/30 dark:bg-flame-500/15'
              : 'border-brand-200 bg-brand-50 dark:border-brand-500/30 dark:bg-brand-500/15'
          }`}
        >
          {settings.notice_tone === 'warn' || paused.length ? (
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-flame-600" aria-hidden="true" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          )}
          <p className="min-w-0 flex-1 text-sm text-ink-900">
            {settings.notice ? <span className="block">{settings.notice}</span> : null}
            {paused.length ? <span className="block font-semibold">{paused.join(' ')}</span> : null}
          </p>
          <IconButton type="button" label={t('challenge.dismiss')} onClick={() => setHiddenNotice(noticeKey)} className="-my-1">
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
      ) : null}

      {owner && reports > 0 ? (
        <div role="status" className="no-print mb-3 flex flex-col gap-2 card px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink-900">
            <Flag className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            {t('owner.reportsBody', { count: reports })}
          </p>
          <Button size="sm" variant="secondary" onClick={() => navigate('/admin?tab=reports')}>
            {t('owner.review')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
