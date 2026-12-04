import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Bell, BellRing } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Avatar, Button, Modal } from './ui'
import { LOBBY_TITLE, usePendingInvites } from '../lib/games/lobby'
import { useI18n } from '../lib/i18n'
import { localDigits, timeAgo } from '../lib/format'
import { memberAvatar, memberName } from '../lib/ledger'
import { showDeviceNotification } from '../lib/notify'

const SEEN_KEY = 'mm_invites_seen_v1'

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/**
 * The bell: game invites from mates. A new invite also shows as a device
 * notification when the member allowed them (only while the app is open;
 * see `notify.ts`).
 */
export function InviteBell({ variant }: { variant: 'phone' | 'rail' }) {
  const { ws, backend, run, busy } = useApp()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const pending = usePendingInvites()
  const count = pending.length
  const ids = pending.map((entry) => entry.invite.id).join('|')

  useEffect(() => {
    if (!ids || !ws) return
    const seen = readSeen()
    const fresh = pending.filter((entry) => !seen.has(entry.invite.id))
    if (!fresh.length) return
    for (const { invite, lobby } of fresh) {
      seen.add(invite.id)
      const from = memberName(ws.members.find((member) => member.user_id === invite.from_user))
      void showDeviceNotification(t('invite.notifyTitle'), t('invite.line', { name: from, game: t(LOBBY_TITLE[lobby.game_type]) }), `invite-${invite.id}`)
    }
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-100)))
    } catch {
      // Storage full or blocked: the bell still shows the count.
    }
    // `ids` names the pending set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])

  if (!ws || !ws.lobbies) return null
  if (variant === 'phone' && count === 0) return null

  const label = count ? t('invite.bellCount', { count: localDigits(count) }) : t('invite.bell')
  const Icon = count ? BellRing : Bell

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className={
          variant === 'phone'
            ? 'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border active:scale-95'
            : 'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition hover:bg-white/15'
        }
      >
        <Icon className={`h-5 w-5 ${count ? 'animate-pulse' : ''}`} aria-hidden="true" />
        {count ? (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-flame-500 px-1 text-xs font-bold text-white ring-2 ring-ink-900">
            {localDigits(count)}
          </span>
        ) : null}
      </button>

      {/* Rendered at the page root: the header styles every button inside it. */}
      {createPortal(
      <Modal open={open} onClose={() => setOpen(false)} title={t('invite.title')} subtitle={t('invite.subtitle')}>
        {count === 0 ? (
          <p className="text-sm text-ink-500">{t('invite.none')}</p>
        ) : (
          <ul className="space-y-2">
            {pending.map(({ invite, lobby }) => {
              const from = ws.members.find((member) => member.user_id === invite.from_user)
              const name = memberName(from)
              return (
                <li key={invite.id} className="rounded-xl border border-ink-100 p-3 dark:border-ink-700">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={name} url={from ? memberAvatar(from) : null} frame={from?.profile.avatar_frame} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-ink-900">{t('invite.line', { name, game: t(LOBBY_TITLE[lobby.game_type]) })}</span>
                      <span className="block text-xs text-ink-500">
                        {t('lobby.seats', { taken: localDigits(lobby.players.length), total: localDigits(lobby.max_players) })} · {timeAgo(invite.created_at)}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      disabled={busy}
                      onClick={() => run(() => backend.declineInvite(invite.id))}
                    >
                      {t('invite.decline')}
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await run(() => backend.joinLobby({ id: lobby.id }))
                        if (ok) {
                          setOpen(false)
                          navigate(`/arena?lobby=${lobby.id}`)
                        }
                      }}
                    >
                      {t('lobby.join')}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Modal>,
        document.body,
      )}
    </>
  )
}
