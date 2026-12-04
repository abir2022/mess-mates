import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Chessboard } from 'react-chessboard'
import { Chess, type Square } from 'chess.js'
import { useFitSquare } from '../game/useFitSquare'
import { useI18n } from '../../lib/i18n'
import { localDigits } from '../../lib/format'

type Color = 'w' | 'b'

export interface ChessSide {
  name: string
  /** Small line under the name: "you", "bot · hard", a timer… */
  detail?: string
  thinking?: boolean
}

const GLYPH: Record<string, string> = { p: '♟︎', n: '♞︎', b: '♝︎', r: '♜︎', q: '♛︎' }
const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }

/** Pieces of `color` already taken, most valuable first. */
function taken(chess: Chess, color: Color): string[] {
  const left: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 }
  for (const row of chess.board()) for (const piece of row) if (piece && piece.color === color && piece.type in left) left[piece.type] += 1
  return ['q', 'r', 'b', 'n', 'p'].flatMap((type) => Array.from({ length: Math.max(0, START[type] - left[type]) }, () => type))
}

/**
 * The chess table both modes share: a real drag-and-drop board
 * (react-chessboard, MIT) on the left, and on a computer a side panel with the
 * status, the controls and the move list. On a phone the panel follows the
 * board. The parent owns the game; this only draws it and reports moves.
 */
export function ChessTable({
  fen,
  history,
  lastMove,
  orientation,
  canMove,
  onMove,
  top,
  bottom,
  status,
  statusTone = 'neutral',
  controls,
  children,
}: {
  fen: string
  history: string[]
  lastMove: { from: string; to: string } | null
  orientation: Color
  /** Whether this device may move `color` right now. */
  canMove: (color: Color) => boolean
  /** Try a move; return false to refuse it. */
  onMove: (from: Square, to: Square, promotion?: string) => boolean
  top: ChessSide
  bottom: ChessSide
  status: string
  statusTone?: 'neutral' | 'good' | 'alert'
  controls?: ReactNode
  /** Extra panel content: notices, the win banner, errors. */
  children?: ReactNode
}) {
  const { t } = useI18n()
  const [boxRef, size] = useFitSquare<HTMLDivElement>(250)
  const [selected, setSelected] = useState<Square | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null)
  const movesRef = useRef<HTMLOListElement | null>(null)

  const chess = useMemo(() => {
    try {
      return new Chess(fen)
    } catch {
      return new Chess()
    }
  }, [fen])
  const turn = chess.turn()

  // A new position from the other phone or the bot clears any half-made move.
  useEffect(() => {
    setSelected(null)
    setPromotion(null)
  }, [fen])

  useEffect(() => {
    const list = movesRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [history.length])

  const targets = useMemo(
    () => (selected ? chess.moves({ square: selected, verbose: true }) : []),
    [chess, selected],
  )

  const needsPromotion = (from: Square, to: Square) => {
    const piece = chess.get(from)
    return Boolean(piece && piece.type === 'p' && (to[1] === '8' || to[1] === '1'))
  }

  const tryMove = (from: Square, to: Square) => {
    if (!chess.moves({ square: from, verbose: true }).some((move) => move.to === to)) return false
    if (needsPromotion(from, to)) {
      setPromotion({ from, to })
      return false
    }
    const ok = onMove(from, to)
    if (ok) setSelected(null)
    return ok
  }

  const onSquareClick = (square: Square) => {
    if (promotion) return
    if (selected && square !== selected && targets.some((move) => move.to === square)) {
      tryMove(selected, square)
      return
    }
    const piece = chess.get(square)
    if (piece && piece.color === turn && canMove(piece.color) && square !== selected) setSelected(square)
    else setSelected(null)
  }

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {}
    if (lastMove) {
      styles[lastMove.from] = { background: 'var(--chess-last)' }
      styles[lastMove.to] = { background: 'var(--chess-last)' }
    }
    if (chess.inCheck()) {
      for (const row of chess.board()) {
        for (const piece of row) {
          if (piece && piece.type === 'k' && piece.color === turn) {
            styles[piece.square] = { background: 'radial-gradient(circle, var(--chess-check) 0%, var(--chess-check) 35%, transparent 75%)' }
          }
        }
      }
    }
    if (selected) styles[selected] = { background: 'var(--chess-pick)' }
    for (const move of targets) {
      styles[move.to] = {
        ...(styles[move.to] ?? {}),
        backgroundImage: move.captured
          ? 'radial-gradient(circle, transparent 58%, var(--chess-hint) 60%)'
          : 'radial-gradient(circle, var(--chess-hint) 20%, transparent 22%)',
        cursor: 'pointer',
      }
    }
    return styles
  }, [chess, lastMove, selected, targets, turn])

  const lostTop = taken(chess, orientation === 'w' ? 'b' : 'w')
  const lostBottom = taken(chess, orientation)
  const lead = (mine: string[], theirs: string[]) =>
    theirs.reduce((sum, type) => sum + WORTH[type], 0) - mine.reduce((sum, type) => sum + WORTH[type], 0)

  const bar = (side: ChessSide, color: Color, lost: string[], opponentLost: string[]) => {
    const active = !chess.isGameOver() && turn === color
    const plus = lead(lost, opponentLost)
    return (
      <div
        className={`flex min-h-12 items-center justify-between gap-2 rounded-xl px-3 py-1.5 transition-colors ${
          active ? 'bg-ink-900 text-white shadow-lift dark:bg-white dark:text-ink-900' : 'bg-ink-50 text-ink-700 dark:bg-ink-800/60 dark:text-ink-200'
        }`}
        style={{ width: size || undefined }}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`chess-piece flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-2xl chess-${color === 'w' ? 'light' : 'dark'} chess-piece-${color}`}
          >
            {'♚︎'}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-extrabold">{side.name}</span>
            <span className="flex items-center gap-1.5 text-xs font-semibold opacity-75">
              {side.thinking ? (
                <>
                  <span className="game-thinking" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  {t('chess.thinking')}
                </>
              ) : (
                (side.detail ?? (color === 'w' ? t('chess.white') : t('chess.black')))
              )}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 text-sm" aria-label={t('chess.capturedCount', { count: localDigits(opponentLost.length) })}>
          {opponentLost.slice(0, 8).map((type, index) => (
            <span key={`${type}-${index}`} className={`chess-piece chess-piece-${color === 'w' ? 'b' : 'w'} -ml-1 text-base first:ml-0`} aria-hidden="true">
              {GLYPH[type]}
            </span>
          ))}
          {plus > 0 ? <span className="ml-1 text-xs font-bold opacity-80">+{localDigits(plus)}</span> : null}
        </span>
      </div>
    )
  }

  const topColor: Color = orientation === 'w' ? 'b' : 'w'
  const pairs = Array.from({ length: Math.ceil(history.length / 2) }, (_, index) => [history[index * 2], history[index * 2 + 1]])

  const toneClass =
    statusTone === 'good'
      ? 'bg-brand-50 text-brand-800 dark:bg-brand-900/30 dark:text-brand-100'
      : statusTone === 'alert'
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-100'
        : 'bg-ink-50 text-ink-700 dark:bg-ink-800/60 dark:text-ink-100'

  return (
    <div className="flex flex-col gap-4 lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:gap-6">
      {/* Board column: the board takes every pixel the window can spare. */}
      <div className="flex min-h-0 flex-col items-center gap-2">
        {bar(top, topColor, lostTop, lostBottom)}
        <div ref={boxRef} className="flex w-full min-h-0 flex-1 items-center justify-center">
          {size ? (
            <div className="chess-frame rounded-2xl p-1.5 sm:p-2" style={{ width: size }}>
              <Chessboard
                id="mess-chess"
                position={fen}
                boardWidth={size - (size >= 640 ? 16 : 12)}
                boardOrientation={orientation === 'w' ? 'white' : 'black'}
                animationDuration={220}
                arePiecesDraggable
                isDraggablePiece={({ piece }) => piece[0] === turn && canMove(piece[0] as Color)}
                onPieceDragBegin={(_, square) => setSelected(square as Square)}
                onPieceDrop={(from, to) => tryMove(from as Square, to as Square)}
                onSquareClick={(square) => onSquareClick(square as Square)}
                onPromotionCheck={() => false}
                showPromotionDialog={Boolean(promotion)}
                promotionToSquare={promotion?.to ?? null}
                onPromotionPieceSelect={(piece) => {
                  const pending = promotion
                  setPromotion(null)
                  if (!piece || !pending) return false
                  const ok = onMove(pending.from, pending.to, piece[1].toLowerCase())
                  if (ok) setSelected(null)
                  return ok
                }}
                customSquareStyles={squareStyles}
                customLightSquareStyle={{ backgroundColor: 'var(--chess-light)' }}
                customDarkSquareStyle={{ backgroundColor: 'var(--chess-dark)' }}
                customBoardStyle={{ borderRadius: '0.5rem', overflow: 'hidden' }}
                customNotationStyle={{ fontSize: size >= 520 ? '13px' : '11px', fontWeight: '700' }}
              />
            </div>
          ) : (
            <div className="aspect-square w-full max-w-md animate-pulse rounded-2xl bg-ink-100 dark:bg-ink-800" />
          )}
        </div>
        {bar(bottom, orientation, lostBottom, lostTop)}
      </div>

      {/* Side panel: status, controls, the score sheet. */}
      <div className="flex min-h-0 flex-col gap-3">
        <p className={`rounded-xl px-3.5 py-3 text-sm font-bold ${toneClass}`} aria-live="polite">
          {status}
        </p>
        {controls ? <div className="flex flex-wrap gap-2">{controls}</div> : null}
        {children}
        <div className="flex min-h-0 flex-col rounded-xl border border-ink-100 dark:border-ink-700 lg:flex-1">
          <p className="border-b border-ink-100 px-3 py-2 text-xs font-bold uppercase tracking-wide text-ink-500 dark:border-ink-700 dark:text-ink-300">
            {t('chess.moves', { count: localDigits(history.length) })}
          </p>
          {pairs.length ? (
            <ol ref={movesRef} className="max-h-44 overflow-y-auto px-1 py-1 font-mono text-sm lg:max-h-none lg:flex-1">
              {pairs.map(([white, black], index) => (
                <li key={index} className="grid grid-cols-[2.5rem_1fr_1fr] items-center rounded-md px-2 py-0.5 even:bg-ink-50 dark:even:bg-ink-800/40">
                  <span className="text-xs text-ink-400">{localDigits(index + 1)}.</span>
                  <span className={index * 2 === history.length - 1 ? 'font-bold text-brand-700 dark:text-brand-300' : 'text-ink-700 dark:text-ink-200'}>{white}</span>
                  <span className={index * 2 + 1 === history.length - 1 ? 'font-bold text-brand-700 dark:text-brand-300' : 'text-ink-700 dark:text-ink-200'}>{black ?? ''}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-3 py-3 text-sm text-ink-500 dark:text-ink-300">{t('chess.noMoves')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
