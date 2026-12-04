import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { chooseBotMove, evaluate } from '../src/lib/games/chessBot'

const fixed = () => 0.5

describe('chess bot', () => {
  test('plays a legal move from the start', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const move = chooseBotMove(new Chess().fen(), level, fixed)
      expect(move).not.toBeNull()
      expect(() => new Chess().move({ from: move!.from, to: move!.to, promotion: move!.promotion })).not.toThrow()
    }
  })

  test('finds a mate in one at every level', () => {
    // White to move: Qh5xf7 is mate (scholar's mate setup).
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'
    for (const level of ['easy', 'medium', 'hard'] as const) {
      expect(chooseBotMove(fen, level, fixed)?.san).toBe('Qxf7#')
    }
  })

  test('takes a free queen on medium and hard', () => {
    // The black queen on d4 hangs to the pawn on e3.
    const fen = 'rnb1kbnr/pppp1ppp/8/4p3/3q4/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 3'
    expect(chooseBotMove(fen, 'medium', fixed)?.san).toBe('exd4')
    expect(chooseBotMove(fen, 'hard', fixed)?.san).toBe('exd4')
  })

  test('returns null when the game is over', () => {
    const mated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
    expect(chooseBotMove(mated, 'hard', fixed)).toBeNull()
  })

  test('evaluation is symmetric at the start', () => {
    expect(evaluate(new Chess())).toBe(0)
  })
})
