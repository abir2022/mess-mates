import type { MessChallenge } from '../types'

/** Fired on `window` when a mess-vs-mess challenge row changes (realtime or demo). */
export const CHALLENGES_CHANGED = 'mm:challenges-changed'

/** The link a rival mess opens to accept a challenge code. */
export function challengeLink(code: string): string {
  if (typeof window === 'undefined') return code
  return `${window.location.origin}${window.location.pathname}#/arena?challenge=${code}`
}

/** Six characters from the server's alphabet (no 0/O or 1/I look-alikes). */
export function cleanChallengeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
}

/** Milliseconds a waiting code has left; 0 once it ran out, null when it has no expiry. */
export function challengeMsLeft(challenge: Pick<MessChallenge, 'expires_at'>, now: number): number | null {
  if (!challenge.expires_at) return null
  const end = Date.parse(challenge.expires_at)
  if (Number.isNaN(end)) return null
  return Math.max(0, end - now)
}

/** Status with expiry applied on the client too, so a code dies on screen on time. */
export function challengeStatus(challenge: Pick<MessChallenge, 'status' | 'expires_at'>, now: number): MessChallenge['status'] {
  if (challenge.status !== 'open') return challenge.status
  return challengeMsLeft(challenge, now) === 0 ? 'expired' : 'open'
}

/** Whole hours and minutes, rounding minutes up so "0 min" never shows on a live code. */
export function splitCountdown(ms: number): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.ceil(ms / 60_000))
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

/**
 * Challenges that just turned active and involve this mess, which a watcher has
 * not announced yet. `seen` holds ids already announced.
 */
export function freshlyAccepted(challenges: MessChallenge[], seen: Set<string>): MessChallenge[] {
  return challenges.filter((challenge) => challenge.status === 'active' && !seen.has(challenge.id))
}
