import { describe, expect, test } from 'bun:test'
import { challengeMsLeft, challengeStatus, cleanChallengeCode, freshlyAccepted, splitCountdown } from '../src/lib/games/challenge'
import type { MessChallenge } from '../src/lib/types'

const base: MessChallenge = {
  id: 'c1',
  code: 'ABC234',
  game_type: 'ludo',
  status: 'open',
  challenger_mess_id: 'm1',
  challenger_mess_name: 'Alpha',
  challenger_team: [],
  opponent_mess_id: null,
  opponent_mess_name: null,
  opponent_team: [],
  room: null,
  created_by: 'u1',
  created_at: '2026-12-04T00:00:00.000Z',
  expires_at: '2026-12-05T00:00:00.000Z',
}
const at = (iso: string) => Date.parse(iso)

describe('challenge codes', () => {
  test('cleans what people paste or type', () => {
    expect(cleanChallengeCode(' abc-234 ')).toBe('ABC234')
    expect(cleanChallengeCode('abcdefgh')).toBe('ABCDEF')
  })

  test('time left counts down to zero and never below', () => {
    expect(challengeMsLeft(base, at('2026-12-04T23:00:00.000Z'))).toBe(3_600_000)
    expect(challengeMsLeft(base, at('2026-12-06T00:00:00.000Z'))).toBe(0)
    expect(challengeMsLeft({ expires_at: null }, 0)).toBeNull()
  })

  test('an open code expires on screen at its deadline', () => {
    expect(challengeStatus(base, at('2026-12-04T12:00:00.000Z'))).toBe('open')
    expect(challengeStatus(base, at('2026-12-05T00:00:00.000Z'))).toBe('expired')
    expect(challengeStatus({ ...base, status: 'active' }, at('2026-12-06T00:00:00.000Z'))).toBe('active')
    expect(challengeStatus({ ...base, expires_at: null }, at('2030-01-01T00:00:00.000Z'))).toBe('open')
  })

  test('countdown splits into hours and minutes, rounding up', () => {
    expect(splitCountdown(23 * 3_600_000 + 59 * 60_000 + 1)).toEqual({ hours: 24, minutes: 0 })
    expect(splitCountdown(90 * 60_000)).toEqual({ hours: 1, minutes: 30 })
    expect(splitCountdown(1)).toEqual({ hours: 0, minutes: 1 })
    expect(splitCountdown(0)).toEqual({ hours: 0, minutes: 0 })
  })

  test('only newly active challenges are announced', () => {
    const list = [
      { ...base, id: 'a', status: 'active' as const },
      { ...base, id: 'b', status: 'active' as const },
      { ...base, id: 'c' },
    ]
    expect(freshlyAccepted(list, new Set(['a'])).map((entry) => entry.id)).toEqual(['b'])
  })
})
