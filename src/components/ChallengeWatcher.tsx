import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Swords, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button, IconButton } from './ui'
import { CHALLENGES_CHANGED, freshlyAccepted } from '../lib/games/challenge'
import { useI18n } from '../lib/i18n'
import { showDeviceNotification } from '../lib/notify'
import type { MessChallenge } from '../lib/types'

const SEEN_KEY = 'mm_challenges_seen_v1'

function readSeen(): Set<string> | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY)
    return raw ? new Set(JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}

function writeSeen(seen: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-60)))
  } catch {
    // Storage blocked: at worst a battle is announced twice.
  }
}

/**
 * Tells both messes when a mess-vs-mess challenge is accepted: a banner in the
 * app and a device notification (when allowed). It listens for live changes to
 * challenges and re-checks every minute while the app is visible.
 */
export function ChallengeWatcher() {
  const { ws, backend } = useApp()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [banner, setBanner] = useState<MessChallenge | null>(null)
  const messId = ws?.mess.id ?? null

  const check = useCallback(async () => {
    if (!messId || document.hidden) return
    const list = await backend.listChallenges().catch(() => null)
    if (!list) return
    const stored = readSeen()
    if (!stored) {
      // First run on this device: remember what is already live, announce nothing.
      writeSeen(new Set(list.filter((entry) => entry.status === 'active').map((entry) => entry.id)))
      return
    }
    const fresh = freshlyAccepted(list, stored)
    if (!fresh.length) return
    for (const challenge of fresh) {
      stored.add(challenge.id)
      void showDeviceNotification(
        t('challenge.notifyTitle'),
        t('challenge.notifyBody', { a: challenge.challenger_mess_name, b: challenge.opponent_mess_name ?? '' }),
        `challenge-${challenge.id}`,
      )
    }
    writeSeen(stored)
    setBanner(fresh[0])
  }, [backend, messId, t])

  useEffect(() => {
    if (!messId) return
    void check()
    const onChange = () => void check()
    window.addEventListener(CHALLENGES_CHANGED, onChange)
    document.addEventListener('visibilitychange', onChange)
    const timer = window.setInterval(onChange, 60_000)
    return () => {
      window.removeEventListener(CHALLENGES_CHANGED, onChange)
      document.removeEventListener('visibilitychange', onChange)
      window.clearInterval(timer)
    }
  }, [check, messId])

  if (!banner) return null

  return (
    <div
      role="status"
      className="no-print mb-3 flex flex-col gap-2 rounded-xl border border-flame-200 bg-flame-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-flame-500/30 dark:bg-flame-500/15"
    >
      <p className="flex min-w-0 items-start gap-2 text-sm font-semibold text-ink-900">
        <Swords className="mt-0.5 h-4 w-4 shrink-0 text-flame-600" aria-hidden="true" />
        <span className="min-w-0">
          {t('challenge.bannerTitle')}{' '}
          <span className="font-normal text-ink-600">
            {t('challenge.notifyBody', { a: banner.challenger_mess_name, b: banner.opponent_mess_name ?? '' })}
          </span>
        </span>
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={() => {
            const id = banner.id
            setBanner(null)
            navigate(`/arena?battle=${id}`)
          }}
        >
          {t('challenge.openBoard')}
        </Button>
        <IconButton type="button" label={t('challenge.dismiss')} onClick={() => setBanner(null)}>
          <X className="h-4 w-4" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  )
}
