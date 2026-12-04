/**
 * The app's public web address, used in share texts and links that leave the
 * app (WhatsApp invites, challenge links copied to other phones).
 *
 * Set VITE_PUBLIC_ORIGIN at build time (e.g. https://messguild.pages.dev). When
 * it is missing we use the address the page was opened from, which is right for
 * a browser but not inside a store-wrapped app, so production builds set it.
 */
const configured = (import.meta.env.VITE_PUBLIC_ORIGIN ?? '').trim().replace(/\/+$/, '')

export function publicOrigin(): string {
  if (/^https?:\/\/[^/\s]+$/i.test(configured)) return configured
  return typeof window === 'undefined' ? '' : window.location.origin
}

/** The address without `https://`, for printed footers (e.g. "messguild.pages.dev"). */
export function publicHost(): string {
  return publicOrigin().replace(/^https?:\/\//i, '') || 'MessGuild'
}
