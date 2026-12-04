import type { ClientErrorInput } from './backend'

/**
 * Vendor-free error reporting.
 *
 * Crashes go to the `client_errors` table in the same Supabase project the app
 * already uses (007_governance.sql), so there is no third-party account, DSN or
 * cookie to manage. Reporting is best-effort: a failure to report must never
 * become a second error, so every call swallows its own problems.
 *
 * The row is written through the app's own authenticated session: migration 013
 * only accepts a row whose user_id is the caller, and a second client created
 * with `persistSession: false` has no session at all. AppProvider therefore
 * hands the signed-in reporter in, and a signed-out crash is not stored.
 *
 * What is stored: message, stack, route, user agent and app version. No form
 * values, no tokens, no local storage dumps. Five reports per session, and the
 * same message is only sent once, so a render loop cannot flood the table.
 */

type Reporter = (row: ClientErrorInput) => Promise<void>

const MAX_PER_SESSION = 5
const seen = new Set<string>()
let sent = 0
let reporter: Reporter | null = null

/** AppProvider calls this per signed-in session, and with null on sign-out. */
export function setErrorReporter(next: Reporter | null): void {
  reporter = next
  if (!next) {
    // Another account on the same device gets its own budget and dedupe.
    seen.clear()
    sent = 0
  }
}

function trim(value: string, max: number): string {
  // The ellipsis counts toward max: the database rejects anything longer.
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

export interface ErrorReport {
  message: string
  stack?: string
  route?: string
  /** React's component stack, folded into `stack`. */
  componentStack?: string
}

export function reportClientError(input: ErrorReport): void {
  try {
    const send = reporter
    if (!send) return

    const message = trim(String(input.message || 'Unknown error'), 500)
    const route = trim(typeof window === 'undefined' ? '' : window.location.hash.slice(0, 120), 200)
    const fingerprint = `${message}@${route}`
    if (seen.has(fingerprint) || sent >= MAX_PER_SESSION) return
    seen.add(fingerprint)
    sent += 1

    const stack = [input.stack ?? '', input.componentStack ?? ''].filter(Boolean).join('\n\n')

    void send({
      message,
      stack: trim(stack, 4000),
      route,
      userAgent: trim(typeof navigator === 'undefined' ? '' : navigator.userAgent, 300),
      appVersion: trim(import.meta.env.VITE_APP_VERSION ?? '1.0.0', 40),
    }).catch(() => undefined)
  } catch {
    // Nothing here may throw.
  }
}

/** Catches the two failures a React error boundary never sees. */
export function installErrorReporting(): () => void {
  if (typeof window === 'undefined') return () => undefined

  const onError = (event: ErrorEvent) => {
    reportClientError({
      message: event.message || 'Unhandled error',
      stack: event.error instanceof Error ? event.error.stack : undefined,
    })
  }

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason
    reportClientError({
      message: reason instanceof Error ? reason.message : String(reason ?? 'Unhandled rejection'),
      stack: reason instanceof Error ? reason.stack : undefined,
    })
  }

  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
