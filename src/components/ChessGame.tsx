import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { FlipVertical2, RefreshCw, RotateCcw } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button } from './ui'
import type { GameRoom } from '../lib/types'
import { timeAgo } from '../lib/format'
import { START_FEN } from '../lib/chess'
import { memberName } from '../lib/ledger'
import { useI18n } from '../lib/i18n'
import { buzz } from '../lib/haptics'
import { WinBurst } from './game/WinBurst'
import { ChessTable } from './chess/ChessTable'

export { START_FEN }

type Color = 'w' | 'b'
type LastMove = { from: string; to: string } | null

/**
 * A chess room shared by two mates on their own phones (or an older open
 * practice board). Every move writes `{players, fen, history, lastMove}`; the
 * database checks the turn and the seats, and pays a checkmate once.
 */
export function ChessGame({ room }: { room: GameRoom }) {
  const { ws, user, backend, run, busy, refresh } = useApp()
  const { t } = useI18n()
  const [fen, setFen] = useState<string>(String(room.state.fen ?? START_FEN))
  const [history, setHistory] = useState<string[]>(Array.isArray(room.state.history) ? (room.state.history as string[]) : [])
  const [lastMove, setLastMove] = useState<LastMove>((room.state.lastMove as LastMove) ?? null)
  const [error, setError] = useState<string | null>(null)

  // A board with named players locks each side to its owner. Older boards
  // have no players and stay open to anyone (practice, no points).
  const players = (room.state.players ?? null) as { w?: string | null; b?: string | null } | null
  const myColor: Color | null = players && user ? (players.w === user.id ? 'w' : players.b === user.id ? 'b' : null) : null
  // Every write keeps the seats: the database refuses a board whose players change.
  const seatState = players ? { players } : {}
  const [orientation, setOrientation] = useState<Color>(myColor === 'b' ? 'b' : 'w')

  // The other phone's move arrives as a new room state.
  useEffect(() => {
    setFen(String(room.state.fen ?? START_FEN))
    setHistory(Array.isArray(room.state.history) ? (room.state.history as string[]) : [])
    setLastMove((room.state.lastMove as LastMove) ?? null)
  }, [room.state.fen, room.state.history, room.state.lastMove])

  // A move that arrives from the other phone deserves a nudge.
  useEffect(() => {
    if (history.length && myColor && new Chess(fen).turn() === myColor) buzz('turn')
    // Only when the move count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.length])

  const chess = useMemo(() => {
    try {
      return new Chess(fen)
    } catch {
      return new Chess(START_FEN)
    }
  }, [fen])

  if (!ws || !user) return null

  const finished = chess.isGameOver() || room.status === 'finished'
  const turn = chess.turn()
  const nameOf = (id: string | null | undefined) => (id ? memberName(ws.members.find((member) => member.user_id === id)) : null)

  const canMove = (color: Color) => {
    if (finished || busy) return false
    if (!players) return color === turn
    return myColor === color && turn === color
  }

  const onMove = (from: Square, to: Square, promotion?: string) => {
    const game = new Chess(fen)
    let move
    try {
      move = game.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      return false
    }
    if (!move) return false
    buzz(game.isCheckmate() ? 'win' : move.captured || game.inCheck() ? 'strong' : 'tap')
    setError(null)
    const nextFen = game.fen()
    const nextHistory = [...history, move.san]
    const isOver = game.isGameOver()
    const isMate = game.isCheckmate()
    setFen(nextFen)
    setHistory(nextHistory)
    setLastMove({ from: move.from, to: move.to })

    void run(async () => {
      await backend.updateGame(room.id, {
        state: { ...seatState, fen: nextFen, history: nextHistory, lastMove: { from: move.from, to: move.to } },
        status: isOver ? 'finished' : 'active',
        ...(isMate ? { winnerUserId: user.id } : {}),
      })
      if (isMate) await backend.awardGame(room.id)
    }).then((ok) => {
      if (!ok) setError(t('chess.couldNotSync'))
    })
    return true
  }

  const reset = () =>
    run(async () => {
      await backend.updateGame(room.id, {
        state: { ...seatState, fen: START_FEN, history: [], lastMove: null },
        status: 'active',
        winnerUserId: null,
      })
      setFen(START_FEN)
      setHistory([])
      setLastMove(null)
    }, t('chess.newBoard'))

  const side = (color: Color) => {
    const id = players?.[color]
    const name = id ? (nameOf(id) ?? t('chess.someone')) : color === 'w' ? t('chess.white') : t('chess.black')
    const detail = id && id === user.id ? `${color === 'w' ? t('chess.white') : t('chess.black')} · ${t('chess.you')}` : undefined
    return { name, detail }
  }

  const sideName = turn === 'w' ? t('chess.white') : t('chess.black')
  const status = chess.isCheckmate()
    ? t('chess.checkmate', { name: nameOf(room.winner_user_id) ?? (turn === 'w' ? t('chess.black') : t('chess.white')) })
    : chess.isStalemate()
      ? t('chess.stalemate')
      : chess.isDraw()
        ? t('chess.draw')
        : finished
          ? t('chess.over')
          : !players
            ? `${t('chess.practice')} · ${chess.inCheck() ? t('chess.inCheck', { side: sideName }) : t('chess.toMove', { side: sideName })}`
            : !myColor
              ? `${t('chess.watching')} · ${t('chess.toMove', { side: sideName })}`
              : myColor === turn
                ? chess.inCheck()
                  ? t('chess.yourMoveCheck')
                  : t('chess.yourMove')
                : t('chess.waitingFor', { name: nameOf(players[turn]) ?? sideName })

  const iWon = Boolean(players && myColor && chess.isCheckmate() && turn !== myColor)
  const tone = chess.isCheckmate() || (myColor && myColor === turn && chess.inCheck()) ? 'alert' : myColor === turn ? 'good' : 'neutral'
  const top = orientation === 'w' ? 'b' : 'w'

  return (
    <ChessTable
      fen={fen}
      history={history}
      lastMove={lastMove}
      orientation={orientation}
      canMove={canMove}
      onMove={onMove}
      top={side(top)}
      bottom={side(orientation)}
      status={status}
      statusTone={tone}
      controls={
        <>
          <Button size="sm" variant="secondary" onClick={() => setOrientation((value) => (value === 'w' ? 'b' : 'w'))}>
            <FlipVertical2 className="h-4 w-4" aria-hidden="true" /> {t('chess.flip')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => refresh()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t('chess.sync')}
          </Button>
          <Button size="sm" variant="secondary" onClick={reset} disabled={busy || Boolean(players && !myColor)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> {t('chess.new')}
          </Button>
        </>
      }
    >
      <WinBurst show={iWon} title={t('arena.youWin')} />
      {room.points_awarded ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {t('chess.awarded')}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">{error}</p>
      ) : null}
      <p className="text-xs text-ink-500 dark:text-ink-300">
        {room.code} · {t('chess.lastSync', { time: timeAgo(room.updated_at) })}
      </p>
    </ChessTable>
  )
}
