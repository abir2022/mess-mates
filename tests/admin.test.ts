import { describe, expect, test } from 'bun:test'
import { activeSuspension, auditLine } from '../src/lib/admin'

describe('owner console helpers', () => {
  test('audit actions read as sentences, unknown ones fall back', () => {
    expect(auditLine('platform_suspensions.insert')).toBe('owner.action.suspend')
    expect(auditLine('mess_messages.delete')).toBe('owner.action.messageDelete')
    expect(auditLine('something.else')).toBe('owner.action.other')
  })

  test('finds a live suspension and ignores ended ones', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    const list = [
      { target_type: 'user', target_id: 'u1', until: '2026-12-05T00:00:00Z' },
      { target_type: 'user', target_id: 'u2', until: '2026-12-01T00:00:00Z' },
      { target_type: 'mess', target_id: 'm1', until: null },
    ]
    expect(activeSuspension(list, 'user', 'u1', now)?.target_id).toBe('u1')
    expect(activeSuspension(list, 'user', 'u2', now)).toBeNull()
    expect(activeSuspension(list, 'mess', 'm1', now)?.until).toBeNull()
    expect(activeSuspension(list, 'mess', 'u1', now)).toBeNull()
    expect(activeSuspension(undefined, 'user', 'u1', now)).toBeNull()
  })
})
