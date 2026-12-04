import { describe, expect, test } from 'bun:test'
import { lockCountdown, messStreak } from '../src/lib/streak'
import type { DailyMeal, MessMember, Workspace } from '../src/lib/types'

const member = (id: string, joined = '2026-01-01T00:00:00.000Z', status: MessMember['status'] = 'active') =>
  ({ id: `mm-${id}`, mess_id: 'mess', user_id: id, role: 'member', status, joined_at: joined }) as MessMember

const meal = (user: string, date: string, value = 1): DailyMeal => ({
  id: `${user}-${date}`,
  cycle_id: 'dec',
  user_id: user,
  date,
  breakfast: value,
  lunch: value,
  dinner: value,
  guest_meals: 0,
})

const ws = (members: MessMember[], meals: DailyMeal[]) => ({ members, meals }) as unknown as Workspace

const both = (date: string) => [meal('abir', date), meal('rakib', date)]

describe('messStreak', () => {
  test('counts complete days back from yesterday and adds today once everyone logs', () => {
    const members = [member('abir'), member('rakib')]
    const meals = [...both('2026-12-01'), ...both('2026-12-02'), ...both('2026-12-03'), meal('abir', '2026-12-04')]
    const s = messStreak(ws(members, meals), '2026-12-04')
    expect(s.days).toBe(3)
    expect(s.todayComplete).toBe(false)
    expect(s.missingToday).toEqual(['rakib'])
    expect(s.todayLogged).toBe(1)
    expect(s.todayExpected).toBe(2)

    const done = messStreak(ws(members, [...meals, meal('rakib', '2026-12-04')]), '2026-12-04')
    expect(done.days).toBe(4)
    expect(done.todayComplete).toBe(true)
  })

  test('one missing mate breaks the streak', () => {
    const members = [member('abir'), member('rakib')]
    const meals = [...both('2026-12-01'), meal('abir', '2026-12-02'), ...both('2026-12-03')]
    expect(messStreak(ws(members, meals), '2026-12-04').days).toBe(1)
  })

  test('a zero-meal row still counts as logged', () => {
    const members = [member('abir'), member('rakib')]
    const meals = [meal('abir', '2026-12-03'), meal('rakib', '2026-12-03', 0)]
    expect(messStreak(ws(members, meals), '2026-12-04').days).toBe(1)
  })

  test('a newcomer is not expected before they joined', () => {
    const members = [member('abir'), member('mim', '2026-12-03T04:00:00.000Z')]
    const meals = [meal('abir', '2026-12-01'), meal('abir', '2026-12-02'), meal('abir', '2026-12-03'), meal('mim', '2026-12-03')]
    expect(messStreak(ws(members, meals), '2026-12-04').days).toBe(3)
  })

  test('members who left are not expected', () => {
    const members = [member('abir'), member('rakib', undefined, 'left')]
    const s = messStreak(ws(members, [meal('abir', '2026-12-03')]), '2026-12-04')
    expect(s.days).toBe(1)
    expect(s.todayExpected).toBe(1)
  })

  test('no members and no logs means no streak', () => {
    expect(messStreak(ws([], []), '2026-12-04').days).toBe(0)
    expect(messStreak(ws([member('abir')], []), '2026-12-04').days).toBe(0)
  })
})

describe('lockCountdown', () => {
  test('counts minutes to the lock hour in Dhaka time', () => {
    // 12:30 UTC is 18:30 in Dhaka; a 22:00 lock is 3 h 30 m away.
    expect(lockCountdown(22, new Date('2026-12-04T12:30:00.000Z'))).toEqual({ minutesLeft: 210, locked: false })
  })

  test('is locked at and after the lock hour', () => {
    expect(lockCountdown(22, new Date('2026-12-04T16:00:00.000Z')).locked).toBe(true)
    expect(lockCountdown(22, new Date('2026-12-04T17:45:00.000Z')).minutesLeft).toBe(0)
  })
})
