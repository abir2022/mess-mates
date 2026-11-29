import { RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { timeAgo } from '../lib/format'
import type { GameRoom } from '../lib/types'
import { useI18n } from '../lib/i18n'

/**
 * The little strip both new games share: room code, a status slot and a manual
 * sync. Chess and Dice Duel keep their own headers; this exists so Hand
 * Cricket and Ludo do not grow two copies of the same row.
 */
export function GameRoomBar({
  room,
  status,
  onSync,
  busy,
}: {
  room: GameRoom
  status?: ReactNode
  onSync: () => void
  busy?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-500">
          {room.code}
        </span>
        {status}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-ink-400">{timeAgo(room.updated_at)}</span>
        <button
          onClick={onSync}
          disabled={busy}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold text-ink-500 transition hover:bg-ink-100 disabled:opacity-50 max-sm:min-h-11"
        >
          <RefreshCw className="h-3 w-3" /> {t('common.syncNow')}
        </button>
      </div>
    </div>
  )
}
