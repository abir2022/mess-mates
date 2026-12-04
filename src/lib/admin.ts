import type { MessageKey } from './i18n'

const AUDIT_LINES: Record<string, MessageKey> = {
  'platform_suspensions.insert': 'owner.action.suspend',
  'platform_suspensions.update': 'owner.action.lift',
  'app_settings.update': 'owner.action.settings',
  'platform_announcements.insert': 'owner.action.announce',
  'platform_announcements.update': 'owner.action.announceEdit',
  'platform_announcements.delete': 'owner.action.announceDelete',
  'platform_events.insert': 'owner.action.event',
  'platform_events.update': 'owner.action.eventEdit',
  'platform_events.delete': 'owner.action.eventDelete',
  'platform_admins.insert': 'owner.action.ownerAdd',
  'platform_admins.delete': 'owner.action.ownerRemove',
  'pro_requests.update': 'owner.action.proRequest',
  'messes.update': 'owner.action.pro',
  'content_reports.update': 'owner.action.report',
  'mess_messages.delete': 'owner.action.messageDelete',
}

/** A plain sentence for an audit row's `table.operation` action. */
export function auditLine(action: string): MessageKey {
  return AUDIT_LINES[action] ?? 'owner.action.other'
}

/** Whether an account or mess has a live suspension in the owner's list. */
export function activeSuspension<T extends { target_type: string; target_id: string; until: string | null }>(
  list: T[] | undefined,
  type: 'user' | 'mess',
  id: string,
  now: number,
): T | null {
  return (
    (list ?? []).find(
      (entry) => entry.target_type === type && entry.target_id === id && (!entry.until || Date.parse(entry.until) > now),
    ) ?? null
  )
}
