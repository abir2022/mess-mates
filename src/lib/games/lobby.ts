import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import type { MessageKey } from '../i18n'
import type { GameInvite, GameLobby } from '../types'

export type LobbyGame = GameLobby['game_type']

export const LOBBY_TITLE: Record<LobbyGame, MessageKey> = {
  ludo: 'arena.ludoTitle',
  hand_cricket: 'arena.handCricketTitle',
  chess: 'arena.chessTitle',
  thief: 'thief.title',
}

/** Ludo and cricket fill empty seats with bots; chess and Mess Thief need people. */
export const lobbyUsesBots = (game: LobbyGame) => game === 'ludo' || game === 'hand_cricket'

/** The link that opens the Arena and takes a seat with this code. */
export function lobbyLink(code: string): string {
  if (typeof window === 'undefined') return code
  return `${window.location.origin}${window.location.pathname}#/arena?join=${code}`
}

/** Invites to you whose lobby is still open, newest first. */
export function usePendingInvites(): { invite: GameInvite; lobby: GameLobby }[] {
  const { ws, user } = useApp()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!ws || !user || !ws.lobbies) return []
  return ws.invites
    .filter((invite) => invite.to_user === user.id && invite.status === 'pending')
    .map((invite) => ({ invite, lobby: ws.lobbies?.find((lobby) => lobby.id === invite.lobby_id) }))
    .filter(
      (entry): entry is { invite: GameInvite; lobby: GameLobby } =>
        Boolean(entry.lobby && entry.lobby.status === 'open' && new Date(entry.lobby.expires_at).getTime() > now),
    )
    .sort((a, b) => b.invite.created_at.localeCompare(a.invite.created_at))
}

