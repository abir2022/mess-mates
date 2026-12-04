import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Bot, FlipVertical2, RotateCcw, Undo2 } from 'lucide-react'
import { Button } from '../ui'
import { ChessTable } from './ChessTable'
import { WinBurst } from '../game/WinBurst'
import { useApp } from '../../context/AppContext'
import { useI18n, type MessageKey } from '../../lib/i18n'
import { buzz } from '../../lib/haptics'
import { chooseBotMove, type BotLevel, type BotMove } from '../../lib/games/chessBot'

type Color = 'w' | 'b'

interface BotGame {
  fen: string
  history: string[]
  lastMove: { from: string; to: string } | null
  level: BotLevel
  me: Color
}

const LEVELS: BotLevel[] = ['easy', 'medium', 'hard']
const LEVEL_KEY: Record<BotLevel, MessageKey> = { easy: 'chessBot.easy', medium: 'chessBot.medium', hard: 'chessBot.hard' }
const START = new Chess().fen()

const storageKey = (userId: string) => `mm_chess_bot_v1:${userId}`

function load(userId: string): BotGame | null {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return null
    const game = JSON.parse(raw) as BotGame
    new Chess(game.fen)
    return LEVELS.includes(game.level) && (game.me === 'w' || game.me === 'b') ? game : null
  } catch {
    return null
  }
}

/** Replays SAN moves from the start; null if any of them no longer parses. */
function replay(history: string[]): Chess | null {
  const game = new Chess()
  try {
    for (const san of history) game.move(san)
    return game
  } catch {
    return null
  }
}

/**
 * Thinks in a Web Worker so the board keeps animating; falls back to the
 * main thread where workers are unavailable.
 */
function useBotWorker() {
  const workerRef = useRef<Worker | null>(null)
  const pending = useRef(new Map<number, (move: BotMove | null) => void>())
  const nextId = useRef(1)

  useEffect(() => {
    let worker: Worker | null = null
    try {
      worker = new Worker(new URL('../../lib/games/chessBot.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<{ id: number; move: BotMove | null }>) => {
        const resolve = pending.current.get(event.data.id)
        pending.current.delete(event.data.id)
        resolve?.(event.data.move)
      }
      workerRef.current = worker
    } catch {
      workerRef.current = null
    }
    const waiting = pending.current
    return () => {
      worker?.terminate()
      workerRef.current = null
      waiting.clear()
    }
  }, [])

  return useCallback((fen: string, level: BotLevel) => {
    const worker = workerRef.current
    if (!worker) return new Promise<BotMove | null>((resolve) => setTimeout(() => resolve(chooseBotMove(fen, level)), 30))
    const id = nextId.current++
    return new Promise<BotMove | null>((resolve) => {
      pending.current.set(id, resolve)
      worker.postMessage({ id, fen, level })
    })
  }, [])
}

/** Chess against the computer: local practice, saved on this device, no points. */
export function ChessBotGame() {
  const { user } = useApp()
  const { t } = useI18n()
  const userId = user?.id ?? 'guest'
  const [game, setGame] = useState<BotGame | null>(() => load(userId))
  const [setupLevel, setSetupLevel] = useState<BotLevel>(game?.level ?? 'easy')
  const [setupColor, setSetupColor] = useState<Color | 'random'>('w')
  const [thinking, setThinking] = useState(false)
  const [orientation, setOrientation] = useState<Color>(game?.me ?? 'w')
  const think = useBotWorker()

  useEffect(() => {
    try {
      if (game) localStorage.setItem(storageKey(userId), JSON.stringify(game))
      else localStorage.removeItem(storageKey(userId))
    } catch {
      // Storage can be full or blocked; the game still plays.
    }
  }, [game, userId])

  const chess = useMemo(() => {
    try {
      return new Chess(game?.fen ?? START)
    } catch {
      return new Chess()
    }
  }, [game?.fen])

  const over = chess.isGameOver()
  const botTurn = Boolean(game && !over && chess.turn() !== game.me)

  // The bot answers after a short pause, so its move reads as a move rather
  // than a flicker.
  useEffect(() => {
    if (!game || !botTurn) return
    let cancelled = false
    setThinking(true)
    const startedFen = game.fen
    const timer = window.setTimeout(async () => {
      const move = await think(startedFen, game.level)
      if (cancelled) return
      setThinking(false)
      if (!move) return
      setGame((current) => {
        if (!current || current.fen !== startedFen) return current
        const next = new Chess(current.fen)
        const played = next.move({ from: move.from, to: move.to, promotion: move.promotion })
        buzz(next.isCheckmate() ? 'strong' : played.captured || next.inCheck() ? 'strong' : 'turn')
        return { ...current, fen: next.fen(), history: [...current.history, played.san], lastMove: { from: played.from, to: played.to } }
      })
    }, 450)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      setThinking(false)
    }
  }, [botTurn, game, think])

  const start = () => {
    const me: Color = setupColor === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : setupColor
    setOrientation(me)
    setGame({ fen: START, history: [], lastMove: null, level: setupLevel, me })
  }

  if (!game) {
    return (
      <div className="mx-auto max-w-lg space-y-5 py-2">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ink-900 text-white dark:bg-ink-700">
            <Bot className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg font-extrabold text-ink-900 dark:text-ink-100">{t('chessBot.title')}</p>
            <p className="text-sm text-ink-500 dark:text-ink-300">{t('chessBot.body')}</p>
          </div>
        </div>
        <fieldset>
          <legend className="label">{t('chessBot.level')}</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={setupLevel === level}
                onClick={() => setSetupLevel(level)}
                className={`min-h-12 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                  setupLevel === level
                    ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-300 dark:border-brand-400 dark:bg-brand-900/30 dark:text-brand-100'
                    : 'border-ink-200 text-ink-700 hover:border-brand-300 dark:border-ink-700 dark:text-ink-200'
                }`}
              >
                {t(LEVEL_KEY[level])}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">{t('chessBot.playAs')}</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {(['w', 'random', 'b'] as const).map((color) => (
              <button
                key={color}
                type="button"
                aria-pressed={setupColor === color}
                onClick={() => setSetupColor(color)}
                className={`min-h-12 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                  setupColor === color
                    ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-300 dark:border-brand-400 dark:bg-brand-900/30 dark:text-brand-100'
                    : 'border-ink-200 text-ink-700 hover:border-brand-300 dark:border-ink-700 dark:text-ink-200'
                }`}
              >
                {color === 'w' ? t('chess.white') : color === 'b' ? t('chess.black') : t('chessBot.random')}
              </button>
            ))}
          </div>
        </fieldset>
        <Button className="w-full" size="lg" onClick={start}>
          {t('chessBot.start')}
        </Button>
        <p className="text-sm text-ink-500 dark:text-ink-300">{t('chessBot.noPoints')}</p>
      </div>
    )
  }

  const onMove = (from: Square, to: Square, promotion?: string) => {
    if (botTurn || over) return false
    const next = new Chess(game.fen)
    let played
    try {
      played = next.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      return false
    }
    buzz(next.isCheckmate() ? 'win' : played.captured || next.inCheck() ? 'strong' : 'tap')
    setGame({ ...game, fen: next.fen(), history: [...game.history, played.san], lastMove: { from: played.from, to: played.to } })
    return true
  }

  // Take back your last move and the bot's reply.
  const undo = () => {
    const keep = game.history.slice(0, Math.max(0, game.history.length - (chess.turn() === game.me ? 2 : 1)))
    const replayed = replay(keep)
    if (!replayed) return
    const last = replayed.history({ verbose: true }).at(-1)
    setGame({ ...game, fen: replayed.fen(), history: keep, lastMove: last ? { from: last.from, to: last.to } : null })
  }

  const botName = `${t('chessBot.bot')} · ${t(LEVEL_KEY[game.level])}`
  const meSide = { name: t('chess.you'), detail: game.me === 'w' ? t('chess.white') : t('chess.black') }
  const botSide = { name: botName, thinking, detail: game.me === 'w' ? t('chess.black') : t('chess.white') }
  const iWon = chess.isCheckmate() && chess.turn() !== game.me
  const status = chess.isCheckmate()
    ? iWon
      ? t('chessBot.youWon')
      : t('chessBot.botWon')
    : chess.isDraw()
      ? t('chess.draw')
      : thinking
        ? t('chessBot.botThinking')
        : chess.inCheck()
          ? t('chess.yourMoveCheck')
          : t('chess.yourMove')

  return (
    <ChessTable
      fen={game.fen}
      history={game.history}
      lastMove={game.lastMove}
      orientation={orientation}
      canMove={(color) => !over && !thinking && color === game.me}
      onMove={onMove}
      top={orientation === game.me ? botSide : meSide}
      bottom={orientation === game.me ? meSide : botSide}
      status={status}
      statusTone={chess.isCheckmate() && !iWon ? 'alert' : thinking ? 'neutral' : 'good'}
      controls={
        <>
          <Button size="sm" variant="secondary" onClick={undo} disabled={thinking || game.history.length === 0}>
            <Undo2 className="h-4 w-4" aria-hidden="true" /> {t('chessBot.undo')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setOrientation((value) => (value === 'w' ? 'b' : 'w'))}>
            <FlipVertical2 className="h-4 w-4" aria-hidden="true" /> {t('chess.flip')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setGame(null)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> {t('chessBot.newGame')}
          </Button>
        </>
      }
    >
      <WinBurst show={iWon} title={t('chessBot.youWon')} detail={t('chessBot.noPoints')} />
    </ChessTable>
  )
}
