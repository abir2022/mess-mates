import { useEffect, useRef, useState } from 'react'
import type { LudoState } from '../../lib/games/ludo'

const HOP_MS = 150
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function stepsOf(state: LudoState): Record<string, number> {
  return Object.fromEntries(state.tokens.map((token) => [token.id, token.step]))
}

/**
 * Turns "the pawn is now on step 17" into a pawn that hops 14 → 15 → 16 → 17,
 * then sends any captured pawn home. The rules and the server only ever give
 * the final position; this replays the path so everyone at the table can see
 * what happened, bots included.
 */
export function useLudoAnimation(state: LudoState) {
  const [display, setDisplay] = useState<Record<string, number>>(() => stepsOf(state))
  const [animating, setAnimating] = useState(false)
  const shown = useRef(display)
  const timers = useRef<number[]>([])
  const target = stepsOf(state)
  const targetKey = state.tokens.map((token) => `${token.id}:${token.step}`).join('|')

  useEffect(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current = []
    const from = shown.current
    const goal = target

    const movers = Object.keys(goal).filter((id) => goal[id] > (from[id] ?? -1))
    const captured = Object.keys(goal).filter((id) => goal[id] === -1 && (from[id] ?? -1) >= 0)
    const odd = Object.keys(goal).some((id) => goal[id] < (from[id] ?? -1) && goal[id] !== -1)

    // A resync, a new game or reduced motion: just show where things are.
    if (movers.length !== 1 || odd || reducedMotion()) {
      shown.current = goal
      setDisplay(goal)
      setAnimating(false)
      return
    }

    const id = movers[0]
    const start = from[id] ?? -1
    const path = start < 0 ? [0] : Array.from({ length: goal[id] - start }, (_, index) => start + index + 1)
    const frames: Record<string, number>[] = path.map((step) => ({ ...shown.current, [id]: step }))
    if (captured.length) {
      const last = frames[frames.length - 1] ?? { ...from }
      frames.push({ ...last, ...Object.fromEntries(captured.map((victim) => [victim, -1])) })
    }
    frames.push(goal)

    setAnimating(true)
    frames.forEach((frame, index) => {
      const pause = captured.length && index === frames.length - 2 ? 220 : 0
      timers.current.push(
        window.setTimeout(() => {
          shown.current = frame
          setDisplay(frame)
          if (index === frames.length - 1) setAnimating(false)
        }, (index + 1) * HOP_MS + pause),
      )
    })
    // `target` is rebuilt every render; `targetKey` is its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey])

  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), [])

  return { display, animating }
}
