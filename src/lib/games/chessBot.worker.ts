/// <reference lib="webworker" />
import { chooseBotMove, type BotLevel } from './chessBot'

// Thinking happens here so the board keeps animating while the bot searches.
self.onmessage = (event: MessageEvent<{ id: number; fen: string; level: BotLevel }>) => {
  const { id, fen, level } = event.data
  let move: ReturnType<typeof chooseBotMove>
  try {
    move = chooseBotMove(fen, level)
  } catch {
    move = null
  }
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, move })
}
