import { useEffect, useState } from 'react'
import { Bot, Check, Crown, Globe2, Lock, Play, Send, UserPlus } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { Avatar, Button, CopyButton, Pill, ShareButton } from '../ui'
import { useI18n } from '../../lib/i18n'
import { localDigits } from '../../lib/format'
import { memberAvatar, memberName } from '../../lib/ledger'
import type { GameLobby, MessMember } from '../../lib/types'
import { LOBBY_TITLE, lobbyLink, lobbyUsesBots, type LobbyGame } from '../../lib/games/lobby'

export function MemberPicker({
  members,
  picked,
  onToggle,
  exclude,
}: {
  members: MessMember[]
  picked: string[]
  onToggle: (id: string) => void
  exclude: string[]
}) {
  const { t } = useI18n()
  const choices = members.filter((member) => member.status === 'active' && !exclude.includes(member.user_id))
  if (!choices.length) return <p className="text-sm text-ink-500">{t('lobby.nobodyToInvite')}</p>
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {choices.map((member) => {
        const on = picked.includes(member.user_id)
        return (
          <button
            key={member.user_id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(member.user_id)}
            className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
              on ? 'border-brand-400 bg-brand-50 dark:bg-brand-900/30' : 'border-ink-200 hover:border-brand-300 dark:border-ink-700'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
              <span className="truncate text-sm font-bold text-ink-800">{memberName(member)}</span>
            </span>
            {on ? <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Opening a game: who may join (anyone in the mess, or only the mates you
 * invite), who to invite, and for Ludo the duo/squad table. Ludo and cricket
 * can also start straight away against bots.
 */
export function LobbySetup({ game, onOpened, onRoom }: { game: LobbyGame; onOpened: (lobby: GameLobby) => void; onRoom: (roomId: string) => void }) {
  const { ws, user, backend, run, busy } = useApp()
  const { t } = useI18n()
  const [visibility, setVisibility] = useState<GameLobby['visibility']>('mess')
  const [mode, setMode] = useState<GameLobby['mode']>('duo')
  const [invite, setInvite] = useState<string[]>([])
  if (!ws || !user) return null

  const open = () =>
    run(async () => {
      const lobby = await backend.createLobby({ game, mode, visibility, invite })
      if (!lobby) throw new Error(t('lobby.needsUpdate'))
      onOpened(lobby)
    })

  const practice = () =>
    run(async () => {
      const lobby = await backend.createLobby({ game, mode, visibility: 'invite', invite: [] })
      if (!lobby) throw new Error(t('lobby.needsUpdate'))
      const room = await backend.startLobby(lobby.id)
      onRoom(room.id)
    })

  const need = game === 'thief' ? 5 : game === 'chess' ? 2 : 1

  return (
    <div className="space-y-4">
      {game === 'ludo' ? (
        <fieldset>
          <legend className="label">{t('lobby.table')}</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(['duo', 'squad'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`min-h-12 rounded-xl border px-3 py-2 text-left text-sm font-bold transition ${
                  mode === value ? 'border-brand-400 bg-brand-50 text-brand-800 dark:bg-brand-900/30 dark:text-brand-100' : 'border-ink-200 text-ink-600 dark:border-ink-700'
                }`}
              >
                {value === 'duo' ? t('arena.duoHint') : t('arena.squadHint')}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      <fieldset>
        <legend className="label">{t('lobby.whoCanJoin')}</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(['mess', 'invite'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={visibility === value}
              onClick={() => setVisibility(value)}
              className={`flex min-h-14 items-start gap-2 rounded-xl border px-3 py-2 text-left transition ${
                visibility === value ? 'border-brand-400 bg-brand-50 dark:bg-brand-900/30' : 'border-ink-200 dark:border-ink-700'
              }`}
            >
              {value === 'mess' ? (
                <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              ) : (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              )}
              <span>
                <span className="block text-sm font-bold text-ink-900">{value === 'mess' ? t('lobby.openToMess') : t('lobby.inviteOnly')}</span>
                <span className="block text-xs text-ink-500">{value === 'mess' ? t('lobby.openToMessHint') : t('lobby.inviteOnlyHint')}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">{t('lobby.inviteMates')}</legend>
        <p className="mb-2 text-xs text-ink-500">{t('lobby.inviteMatesHint')}</p>
        <MemberPicker
          members={ws.members}
          picked={invite}
          exclude={[user.id]}
          onToggle={(id) => setInvite((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]))}
        />
      </fieldset>

      <p className="text-sm text-ink-500">{lobbyUsesBots(game) ? t('lobby.botsFill') : t('lobby.needPlayers', { count: localDigits(need) })}</p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button className="flex-1" onClick={open} loading={busy}>
          <UserPlus className="h-4 w-4" aria-hidden="true" /> {t('lobby.open')}
        </Button>
        {lobbyUsesBots(game) ? (
          <Button className="flex-1" variant="secondary" onClick={practice} disabled={busy}>
            <Bot className="h-4 w-4" aria-hidden="true" /> {t('lobby.playBotsNow')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** A lobby: the seats filling up, the code to share, and the host's start button. */
export function LobbyPanel({ lobby, onRoom, onClosed }: { lobby: GameLobby; onRoom: (roomId: string) => void; onClosed: () => void }) {
  const { ws, user, backend, run, busy } = useApp()
  const { t } = useI18n()
  const [inviting, setInviting] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  // The host pressed Start: everyone at the table goes straight to the board.
  useEffect(() => {
    if (lobby.status === 'started' && lobby.room_id) onRoom(lobby.room_id)
  }, [lobby.status, lobby.room_id, onRoom])

  if (!ws || !user) return null

  const isHost = lobby.host_id === user.id
  const seated = lobby.players.includes(user.id)
  const nameOf = (id: string) => memberName(ws.members.find((member) => member.user_id === id))
  const memberOf = (id: string) => ws.members.find((member) => member.user_id === id)
  const pending = ws.invites.filter((invite) => invite.lobby_id === lobby.id && invite.status === 'pending')
  const minutesLeft = Math.max(0, Math.ceil((new Date(lobby.expires_at).getTime() - now) / 60_000))
  const closed = lobby.status !== 'open' || minutesLeft <= 0
  const canStart = isHost && !closed && lobby.players.length >= lobby.min_players
  const title = t(LOBBY_TITLE[lobby.game_type])

  if (closed && lobby.status !== 'started') {
    return (
      <div className="space-y-3">
        <p className="rounded-xl bg-ink-50 px-3 py-3 text-sm font-semibold text-ink-700 dark:bg-ink-800/60 dark:text-ink-200">
          {lobby.status === 'cancelled' ? t('lobby.cancelled') : t('lobby.expired')}
        </p>
        <Button variant="secondary" className="w-full" onClick={onClosed}>
          {t('common.close')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="brand">{lobby.visibility === 'mess' ? t('lobby.openToMess') : t('lobby.inviteOnly')}</Pill>
        {lobby.game_type === 'ludo' ? <Pill tone="neutral">{lobby.mode === 'duo' ? t('lobby.duo') : t('lobby.squad')}</Pill> : null}
        <span className="text-xs text-ink-500">{t('lobby.closesIn', { minutes: localDigits(minutesLeft) })}</span>
      </div>

      <div>
        <p className="label">{t('lobby.seats', { taken: localDigits(lobby.players.length), total: localDigits(lobby.max_players) })}</p>
        <ul className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {Array.from({ length: lobby.max_players }, (_, index) => {
            const id = lobby.players[index]
            const member = id ? memberOf(id) : undefined
            return (
              <li
                key={index}
                className={`flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2 ${
                  id ? 'border-brand-200 bg-brand-50/60 dark:border-brand-700/50 dark:bg-brand-900/20' : 'border-dashed border-ink-200 dark:border-ink-700'
                }`}
              >
                {id ? (
                  <>
                    <Avatar name={nameOf(id)} url={member ? memberAvatar(member) : null} frame={member?.profile.avatar_frame} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink-900">
                        {nameOf(id)}
                        {id === user.id ? ` · ${t('chess.you')}` : ''}
                      </span>
                      {id === lobby.host_id ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                          <Crown className="h-3 w-3" aria-hidden="true" /> {t('lobby.host')}
                        </span>
                      ) : null}
                    </span>
                  </>
                ) : (
                  <span className="flex items-center gap-2 text-sm text-ink-500">
                    {lobbyUsesBots(lobby.game_type) ? <Bot className="h-4 w-4" aria-hidden="true" /> : <span className="game-thinking" aria-hidden="true"><span /><span /><span /></span>}
                    {lobbyUsesBots(lobby.game_type) ? t('lobby.emptyBot') : t('lobby.emptyWaiting')}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {pending.length ? (
          <p className="mt-2 text-sm text-ink-500">{t('lobby.waitingFor', { names: pending.map((invite) => nameOf(invite.to_user)).join(', ') })}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-100 px-3 py-2 dark:border-ink-700">
        <span>
          <span className="block text-xs font-semibold text-ink-500">{t('lobby.code')}</span>
          <span className="font-mono text-lg font-extrabold tracking-widest text-ink-900">{lobby.code}</span>
        </span>
        <span className="flex items-center gap-1">
          <CopyButton value={lobby.code} label={t('lobby.copyCode')} />
          <ShareButton
            title={title}
            text={t('lobby.shareText', { game: title, code: lobby.code, link: lobbyLink(lobby.code) })}
            label={t('lobby.share')}
          />
        </span>
      </div>

      {seated ? (
        inviting ? (
          <div className="space-y-2">
            <MemberPicker
              members={ws.members}
              picked={picked}
              exclude={[...lobby.players, ...pending.map((invite) => invite.to_user)]}
              onToggle={(id) => setPicked((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]))}
            />
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setInviting(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                className="flex-1"
                disabled={!picked.length || busy}
                onClick={async () => {
                  const ok = await run(() => backend.inviteToLobby(lobby.id, picked), t('lobby.invitesSent'))
                  if (ok) {
                    setPicked([])
                    setInviting(false)
                  }
                }}
              >
                <Send className="h-4 w-4" aria-hidden="true" /> {t('lobby.sendInvites')}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setInviting(true)}>
            <UserPlus className="h-4 w-4" aria-hidden="true" /> {t('lobby.inviteMore')}
          </Button>
        )
      ) : null}

      <div className="flex flex-col gap-2 border-t border-ink-100 pt-3 sm:flex-row sm:items-center dark:border-ink-700">
        {isHost ? (
          <>
            <Button
              className="flex-1"
              disabled={!canStart || busy}
              onClick={() =>
                run(async () => {
                  const room = await backend.startLobby(lobby.id)
                  onRoom(room.id)
                })
              }
            >
              <Play className="h-4 w-4" aria-hidden="true" /> {lobby.players.length < lobby.max_players && lobbyUsesBots(lobby.game_type) ? t('lobby.startWithBots') : t('lobby.start')}
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                const ok = await run(() => backend.leaveLobby(lobby.id))
                if (ok) onClosed()
              }}
              disabled={busy}
            >
              {t('lobby.cancel')}
            </Button>
          </>
        ) : seated ? (
          <>
            <p className="flex-1 text-sm text-ink-600 dark:text-ink-300">{t('lobby.waitingHost', { name: nameOf(lobby.host_id) })}</p>
            <Button
              variant="secondary"
              onClick={async () => {
                const ok = await run(() => backend.leaveLobby(lobby.id))
                if (ok) onClosed()
              }}
              disabled={busy}
            >
              {t('arena.leave')}
            </Button>
          </>
        ) : (
          <Button
            className="flex-1"
            disabled={busy || lobby.players.length >= lobby.max_players}
            onClick={() => run(() => backend.joinLobby({ id: lobby.id }))}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" /> {lobby.players.length >= lobby.max_players ? t('lobby.full') : t('lobby.join')}
          </Button>
        )}
      </div>
      {isHost && !canStart ? (
        <p className="text-sm text-ink-500">{t('lobby.needPlayers', { count: localDigits(lobby.min_players) })}</p>
      ) : null}
    </div>
  )
}
