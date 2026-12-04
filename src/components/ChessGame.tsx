import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { FlipVertical2, RefreshCw, RotateCcw } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button, Pill } from './ui'
import type { GameRoom } from '../lib/types'
import { timeAgo } from '../lib/format'
import { START_FEN } from '../lib/chess'
import { memberName } from '../lib/ledger'
import { useI18n } from '../lib/i18n'
import { buzz } from '../lib/haptics'
import { WinBurst } from './game/WinBurst'

export { START_FEN }

/**
 * Both sides use the solid glyphs and get their colour from CSS, so a white
 * piece is an ivory piece with a dark outline instead of a hollow outline that
 * vanishes on a light square. U+FE0E keeps the pawn from turning into emoji.
 */
const glyphs: Record<string, string> = {
  p: '\u265F\uFE0E',
  r: '\u265C\uFE0E',
  n: '\u265E\uFE0E',
  b: '\u265D\uFE0E',
  q: '\u265B\uFE0E',
  k: '\u265A\uFE0E',
}

const START_COUNT: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p']

/** Pieces of `color` no longer on the board, most valuable first. */
function capturedOf(chess: Chess, color: 'w' | 'b'): string[] {
  const left: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 }
  for (const row of chess.board()) {
    for (const piece of row) if (piece && piece.color === color && piece.type in left) left[piece.type] += 1
  }
  return CAPTURE_ORDER.flatMap((type) => Array.from({ length: Math.max(0, START_COUNT[type] - left[type]) }, () => type))
}

export function ChessGame({ room }: { room: GameRoom }) {
  const { ws, user, backend, run, busy, refresh } = useApp()
  const { t } = useI18n()
  const [fen, setFen] = useState<string>(String(room.state.fen ?? START_FEN))
  const [history, setHistory] = useState<string[]>(Array.isArray(room.state.history) ? (room.state.history as string[]) : [])
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    (room.state.lastMove as { from: string; to: string } | null) ?? null,
  )
  const [selected, setSelected] = useState<Square | null>(null)
  // A board with named players locks each side to its owner; Black sees the
  // board from their own side. Older boards have no players and stay open.
  const players = (room.state.players ?? null) as { w?: string | null; b?: string | null } | null
  const myColor: 'w' | 'b' | null = players && user ? (players.w === user.id ? 'w' : players.b === user.id ? 'b' : null) : null
  // Every write keeps the seats: the database refuses a board whose players change.
  const seatState = players ? { players } : {}
  const [flipped, setFlipped] = useState(myColor === 'b')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const incoming = String(room.state.fen ?? START_FEN)
    setFen(incoming)
    setHistory(Array.isArray(room.state.history) ? (room.state.history as string[]) : [])
    setLastMove((room.state.lastMove as { from: string; to: string } | null) ?? null)
    setSelected(null)
  }, [room.state.fen, room.state.history, room.state.lastMove])

  const chess = useMemo(() => {
    try {
      return new Chess(fen)
    } catch {
      return new Chess(START_FEN)
    }
  }, [fen])

  const finished = chess.isGameOver()
  const turn = chess.turn()
  const targets = useMemo(
    () => (selected ? chess.moves({ square: selected, verbose: true }).map((move) => move.to) : []),
    [chess, selected],
  )

  if (!ws || !user) return null

  const nameOf = (id: string | null) =>
    id ? memberName(ws.members.find((member) => member.user_id === id)) : null

  const makeMove = async (from: Square, to: Square) => {
    const game = new Chess(fen)
    const move = (() => {
      try {
        return game.move({ from, to, promotion: 'q' })
      } catch {
        return null
      }
    })()
    if (!move) return
    buzz(game.isCheckmate() ? 'win' : move.captured || game.inCheck() ? 'strong' : 'tap')
    setError(null)
    const nextFen = game.fen()
    const nextHistory = [...history, move.san]
    const isOver = game.isGameOver()
    const isMate = game.isCheckmate()

    setFen(nextFen)
    setHistory(nextHistory)
    setLastMove({ from: move.from, to: move.to })
    setSelected(null)

    const ok = await run(async () => {
      await backend.updateGame(room.id, {
        state: { ...seatState, fen: nextFen, history: nextHistory, lastMove: { from: move.from, to: move.to } },
        status: isOver ? 'finished' : 'active',
        ...(isMate ? { winnerUserId: user.id } : {}),
      })
      if (isMate) await backend.awardGame(room.id)
    })
    if (!ok) setError(t('chess.couldNotSync'))
  }

  const onSquare = (square: Square) => {
    if (finished || room.status === 'finished') return
    // On a two-player board only the side to move may touch the pieces.
    if (players && myColor !== turn) return
    if (selected) {
      if (square === selected) {
        setSelected(null)
        return
      }
      if (targets.includes(square)) {
        makeMove(selected, square)
        return
      }
    }
    const piece = chess.get(square)
    if (piece && piece.color === turn) setSelected(square)
    else setSelected(null)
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

  const boardRows = [0, 1, 2, 3, 4, 5, 6, 7].map((row) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map((col) => {
      const rowIndex = flipped ? 7 - row : row
      const colIndex = flipped ? 7 - col : col
      const square = `${'abcdefgh'[colIndex]}${8 - rowIndex}` as Square
      return {
        square,
        piece: chess.get(square),
        dark: (rowIndex + colIndex) % 2 === 1,
        // Coordinates sit on the left file and bottom rank as the player sees it.
        rank: col === 0 ? String(8 - rowIndex) : null,
        file: row === 7 ? 'abcdefgh'[colIndex] : null,
      }
    }),
  )

  const side = turn === 'w' ? t('chess.white') : t('chess.black')
  const statusText = chess.isCheckmate()
    ? t('chess.checkmate', { name: nameOf(room.winner_user_id) ?? t('chess.winner') })
    : chess.isStalemate()
      ? t('chess.stalemate')
      : finished
        ? t('chess.over')
        : chess.inCheck()
          ? t('chess.inCheck', { side })
          : t('chess.toMove', { side })

  const checkedKing = chess.inCheck()
    ? boardRows.flat().find((cell) => cell.piece?.type === 'k' && cell.piece.color === turn)?.square
    : undefined

  const lostWhite = capturedOf(chess, 'w')
  const lostBlack = capturedOf(chess, 'b')
  const material = (list: string[]) => list.reduce((sum, type) => sum + VALUE[type], 0)
  // A side's lead is what it has taken minus what it has lost.
  const whiteLead = material(lostBlack) - material(lostWhite)

  const playerBar = (color: 'w' | 'b') => {
    const taken = color === 'w' ? lostBlack : lostWhite
    const lead = color === 'w' ? whiteLead : -whiteLead
    const active = !finished && turn === color
    return (
      <div
        className={`flex min-h-12 items-center justify-between gap-2 rounded-xl px-3 py-1.5 transition ${
          active ? 'bg-ink-900 text-white shadow-lift dark:bg-white dark:text-ink-900' : 'bg-ink-50 text-ink-700 dark:bg-ink-800/60 dark:text-ink-200'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`chess-piece flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-2xl chess-${color === 'w' ? 'light' : 'dark'} chess-piece-${color}`}
          >
            {glyphs.k}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-extrabold">
              {players?.[color] ? (nameOf(players[color] ?? null) ?? '') : color === 'w' ? t('chess.white') : t('chess.black')}
              {players?.[color] === user.id ? ` ${t('dash.you')}` : ''}
            </span>
            {players?.[color] ? (
              <span className="block text-xs font-semibold opacity-70">{color === 'w' ? t('chess.white') : t('chess.black')}</span>
            ) : null}
          </span>
          {active ? <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-flame-500" aria-hidden="true" /> : null}
        </span>
        <span className="flex min-w-0 items-center gap-1">
          <span className={`chess-piece chess-piece-${color === 'w' ? 'b' : 'w'} truncate text-lg tracking-tighter`} aria-hidden="true">
            {taken.map((type) => glyphs[type]).join('')}
          </span>
          {lead > 0 ? <span className="text-xs font-bold tabular-nums opacity-80">+{lead}</span> : null}
        </span>
      </div>
    )
  }

  const iWon = Boolean(players && myColor && chess.isCheckmate() && turn !== myColor)

  return (
    <div className="space-y-3">
      <WinBurst show={iWon} title={t('arena.youWin')} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Pill tone={finished ? 'gold' : chess.inCheck() ? 'danger' : 'brand'}>{statusText}</Pill>
          <span className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-xs font-bold text-ink-500">{room.code}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setFlipped((value) => !value)}>
            <FlipVertical2 className="h-4 w-4" aria-hidden="true" /> {t('chess.flip')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => refresh()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t('chess.sync')}
          </Button>
          <Button size="sm" variant="ghost" onClick={reset} disabled={busy || Boolean(players && !myColor)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> {t('chess.new')}
          </Button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[30rem] space-y-2">
        {playerBar(flipped ? 'w' : 'b')}

        <div className="chess-frame rounded-2xl p-1.5 sm:p-2.5">
          <div className="grid grid-cols-8 overflow-hidden rounded-md" role="grid" aria-label={t('arena.chessTitle')}>
            {boardRows.map((row, rowIndex) =>
              row.map((cell) => {
                const isSelected = selected === cell.square
                const isTarget = targets.includes(cell.square)
                const isLast = lastMove?.from === cell.square || lastMove?.to === cell.square
                const pieceColor = cell.piece?.color
                return (
                  <button
                    key={`${rowIndex}-${cell.square}`}
                    onClick={() => onSquare(cell.square)}
                    className={`relative flex aspect-square items-center justify-center ${cell.dark ? 'chess-dark' : 'chess-light'}`}
                    aria-label={cell.piece ? `${cell.square} ${pieceColor === 'w' ? t('chess.white') : t('chess.black')} ${cell.piece.type.toUpperCase()}` : cell.square}
                    aria-pressed={isSelected}
                  >
                    {isLast ? <span className="absolute inset-0 bg-amber-300/50" aria-hidden="true" /> : null}
                    {isSelected ? <span className="absolute inset-0 bg-amber-300/80" aria-hidden="true" /> : null}
                    {checkedKing === cell.square ? <span className="chess-check absolute inset-0" aria-hidden="true" /> : null}
                    {cell.rank ? (
                      <span className="chess-coord absolute left-0.5 top-0 text-[0.625rem] font-bold leading-tight sm:text-xs" aria-hidden="true">
                        {cell.rank}
                      </span>
                    ) : null}
                    {cell.file ? (
                      <span className="chess-coord absolute bottom-0 right-1 text-[0.625rem] font-bold leading-tight sm:text-xs" aria-hidden="true">
                        {cell.file}
                      </span>
                    ) : null}
                    {cell.piece ? (
                      <span
                        className={`chess-piece chess-piece-${pieceColor} relative text-[clamp(2rem,10.4vw,3.5rem)] ${
                          lastMove?.to === cell.square ? 'animate-pop' : ''
                        } ${isSelected ? '-translate-y-0.5 scale-110' : ''} transition-transform`}
                        aria-hidden="true"
                      >
                        {glyphs[cell.piece.type]}
                      </span>
                    ) : null}
                    {isTarget ? (
                      <span
                        aria-hidden="true"
                        className={`absolute rounded-full ${
                          cell.piece ? 'inset-[4%] border-[0.3rem] border-ink-900/30' : 'h-[30%] w-[30%] bg-ink-900/30'
                        }`}
                      />
                    ) : null}
                  </button>
                )
              }),
            )}
          </div>
        </div>

        {playerBar(flipped ? 'b' : 'w')}
      </div>

      <p className="text-sm font-semibold text-ink-600 dark:text-ink-200" aria-live="polite">
        {!players
          ? t('chess.practice')
          : finished
            ? t('chess.over')
            : !myColor
              ? t('chess.watching')
              : myColor === turn
                ? t('chess.yourMove')
                : t('chess.waitingFor', { name: nameOf(players[turn] ?? null) ?? '' })}
      </p>

      {history.length ? (
        <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-lg bg-ink-50 p-2 font-mono text-xs text-ink-600 dark:bg-ink-800/60 dark:text-ink-200">
          <span className="shrink-0 px-1 py-0.5 font-sans font-semibold text-ink-400">{t('chess.moves', { count: history.length })}</span>
          {history.map((san, index) => (
            <span
              key={`${san}-${index}`}
              className={`shrink-0 rounded px-1.5 py-0.5 ${index === history.length - 1 ? 'bg-brand-100 font-bold text-brand-800 dark:bg-brand-900/50 dark:text-brand-100' : ''}`}
            >
              {index % 2 === 0 ? `${Math.floor(index / 2) + 1}.` : ''}
              {san}
            </span>
          ))}
        </div>
      ) : null}

      {room.points_awarded ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {t('chess.awarded')}
        </p>
      ) : null}
      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">{error}</p> : null}
      <p className="text-right text-xs text-ink-400">{t('chess.lastSync', { time: timeAgo(room.updated_at) })}</p>
    </div>
  )
}
