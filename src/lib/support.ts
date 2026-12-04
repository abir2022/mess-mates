/**
 * Public contact details shown in the legal pages and the Play Console listing.
 * Set VITE_SUPPORT_EMAIL at build time to the inbox the team actually monitors;
 * reviewers and users use it for privacy and deletion requests. The fallback
 * keeps the legal pages usable in local builds and must be replaced in
 * production.
 */
const configuredEmail = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim()
export const SUPPORT_EMAIL = configuredEmail || 'support@messguild.app'

/** Support only. This number must never be used to sell Pro inside the app. */
const configuredWhatsApp = (import.meta.env.VITE_SUPPORT_WHATSAPP ?? '').replace(/\D/g, '')
export const SUPPORT_WHATSAPP = configuredWhatsApp || '8801797989412'
export const SUPPORT_WHATSAPP_DISPLAY = SUPPORT_WHATSAPP.startsWith('880')
  ? `0${SUPPORT_WHATSAPP.slice(3)}`
  : SUPPORT_WHATSAPP

export function supportMailto(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`
}
