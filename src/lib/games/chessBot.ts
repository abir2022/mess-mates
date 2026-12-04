/**
 * A small chess bot for practice games, built on chess.js (BSD-2).
 *
 * Negamax with alpha-beta pruning, a capture-only quiescence search so it does
 * not blunder into simple exchanges, and Tomasz Michniewski's "simplified
 * evaluation function" piece-square tables (public domain). Three levels:
 *
 *   easy    looks one move ahead and often picks a slightly worse move
 *   medium  two moves ahead plus captures
 *   hard    three moves ahead plus captures, within a node budget
 *
 * It runs in a Web Worker (`chessBot.worker.ts`) so the board never freezes.
 * Stockfish and Lichess's board are GPL, which would force the whole app open;
 * this file keeps the bot MIT-compatible.
 */
import { Chess, type Move, type PieceSymbol } from 'chess.js'

export type BotLevel = 'easy' | 'medium' | 'hard'

export interface BotMove {
  from: string
  to: string
  promotion?: string
  san: string
}

const VALUE: Record<PieceSymbol, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }

// Tables are from White's point of view, rank 8 first (index 0 = a8).
const PST: Record<PieceSymbol, number[]> = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0,
    0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20,
    15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30,
    -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5,
    -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10,
    -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0,
    0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0,
    5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30,
    -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0,
    0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20,
  ],
}

const MATE = 100_000

/** Material plus position, from the side to move's point of view. */
export function evaluate(game: Chess): number {
  let score = 0
  const board = game.board()
  for (let rank = 0; rank < 8; rank += 1) {
    const row = board[rank]
    for (let file = 0; file < 8; file += 1) {
      const piece = row[file]
      if (!piece) continue
      // White reads the table as is; Black reads it mirrored top to bottom.
      const index = piece.color === 'w' ? rank * 8 + file : (7 - rank) * 8 + file
      const value = VALUE[piece.type] + PST[piece.type][index]
      score += piece.color === 'w' ? value : -value
    }
  }
  return game.turn() === 'w' ? score : -score
}

/** Captures and promotions first, biggest victim by smallest attacker. */
function ordered(moves: Move[]): Move[] {
  const weight = (move: Move) =>
    (move.captured ? 10 * VALUE[move.captured] - VALUE[move.piece] : 0) + (move.promotion ? VALUE[move.promotion] : 0)
  return [...moves].sort((a, b) => weight(b) - weight(a))
}

interface Search {
  deadline: number
  nodes: number
  stopped: boolean
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function outOfTime(search: Search): boolean {
  // Checking the clock every node is itself slow; every 256 nodes is plenty.
  search.nodes += 1
  if ((search.nodes & 255) === 0 && now() > search.deadline) search.stopped = true
  return search.stopped
}

function quiesce(game: Chess, alpha: number, beta: number, search: Search, depth: number): number {
  const stand = evaluate(game)
  if (stand >= beta) return beta
  if (stand > alpha) alpha = stand
  if (depth <= 0 || outOfTime(search)) return alpha
  for (const move of ordered(game.moves({ verbose: true }).filter((entry) => entry.captured || entry.promotion))) {
    game.move(move)
    const score = -quiesce(game, -beta, -alpha, search, depth - 1)
    game.undo()
    if (score >= beta) return beta
    if (score > alpha) alpha = score
  }
  return alpha
}

function negamax(game: Chess, depth: number, alpha: number, beta: number, ply: number, search: Search): number {
  if (outOfTime(search)) return 0
  // One move generation answers mate, stalemate and the move list together.
  const moves = game.moves({ verbose: true })
  if (!moves.length) return game.inCheck() ? -MATE + ply : 0
  if (depth <= 0) return quiesce(game, alpha, beta, search, 3)
  let best = -Infinity
  for (const move of ordered(moves)) {
    game.move(move)
    const score = -negamax(game, depth - 1, -beta, -alpha, ply + 1, search)
    game.undo()
    if (search.stopped) return best === -Infinity ? 0 : best
    if (score > best) best = score
    if (score > alpha) alpha = score
    if (alpha >= beta) break
  }
  return best
}

/** Deepest search per level and how long the bot may think (ms). */
const SETTINGS: Record<BotLevel, { depth: number; time: number; slack: number }> = {
  easy: { depth: 1, time: 250, slack: 120 },
  medium: { depth: 2, time: 700, slack: 25 },
  hard: { depth: 4, time: 1_500, slack: 0 },
}

/**
 * The bot's move for the side to move in `fen`, or null when the game is over.
 * Iterative deepening: each finished depth replaces the last answer, and the
 * search stops at the time limit. `random` is injectable for tests.
 */
export function chooseBotMove(fen: string, level: BotLevel, random: () => number = Math.random): BotMove | null {
  const game = new Chess(fen)
  const moves = game.moves({ verbose: true })
  if (!moves.length) return null
  const { depth: maxDepth, time, slack } = SETTINGS[level]
  const search: Search = { deadline: now() + time, nodes: 0, stopped: false }
  // A little noise keeps the openings from repeating game after game.
  const noise = new Map(moves.map((move) => [move.san, random() * 8]))
  let scored: { move: Move; score: number }[] = ordered(moves).map((move) => ({ move, score: 0 }))

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const round: { move: Move; score: number }[] = []
    let alpha = -Infinity
    for (const { move } of scored) {
      game.move(move)
      const score = -negamax(game, depth - 1, -Infinity, -alpha + slack + 8, 1, search) + (noise.get(move.san) ?? 0)
      game.undo()
      if (search.stopped) break
      round.push({ move, score })
      if (score > alpha) alpha = score
    }
    // Only a finished depth counts; the first depth always finishes.
    if (search.stopped && depth > 1) break
    if (round.length) scored = round.sort((a, b) => b.score - a.score)
    if (search.stopped || scored[0].score > MATE / 2) break
  }

  const bestScore = scored[0].score
  // Easier levels pick at random among moves close to the best one, but never
  // pass up a mate.
  const pool = bestScore > MATE / 2 ? [scored[0]] : scored.filter((entry) => entry.score >= bestScore - slack)
  const pick = pool[Math.floor(random() * pool.length)] ?? scored[0]
  return { from: pick.move.from, to: pick.move.to, promotion: pick.move.promotion, san: pick.move.san }
}
