/**
 * Short vibrations for game moments: a tap for a move, a thump for a capture or
 * an OUT, a little drum roll for a win. Phones without the Vibration API (iOS
 * Safari) simply stay silent, and people who ask for reduced motion get none.
 */
export type Buzz = 'tap' | 'strong' | 'win' | 'turn'

const PATTERNS: Record<Buzz, number | number[]> = {
  tap: 12,
  strong: [30, 40, 30],
  win: [40, 60, 40, 60, 120],
  turn: [18, 50, 18],
}

export function buzz(kind: Buzz): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  try {
    navigator.vibrate(PATTERNS[kind])
  } catch {
    // Some browsers throw outside a user gesture; a missed buzz is harmless.
  }
}
