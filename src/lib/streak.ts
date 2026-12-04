import type { Workspace } from './types'
import { addDays, dhakaDate } from './format'

/**
 * The guild streak: consecutive days on which every member of the mess logged
 * their meals. It belongs to the whole mess, not to one person, so a mate who
 * forgets puts everyone's streak at risk — the nudge comes from friends, not
 * from the app. A row with zero meals still counts: "I ate out" is a log.
 */
export interface MessStreak {
  /** Complete days in a row, ending today if today is complete, else yesterday. */
  days: number
  todayComplete: boolean
  todayLogged: number
  todayExpected: number
  /** Members who have not logged today, in member order. */
  missingToday: string[]
}

/** The Dhaka calendar date (YYYY-MM-DD) a member joined, or '' when unknown. */
function joinedOn(timestamp: string): string {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? '' : dhakaDate(date)
}

export function messStreak(workspace: Workspace, today: string, lookback = 120): MessStreak {
  const members = workspace.members
    .filter((member) => member.status === 'active')
    .map((member) => ({ id: member.user_id, joined: joinedOn(member.joined_at) }))

  const loggedOn = new Map<string, Set<string>>()
  for (const meal of workspace.meals) {
    let users = loggedOn.get(meal.date)
    if (!users) {
      users = new Set()
      loggedOn.set(meal.date, users)
    }
    users.add(meal.user_id)
  }

  const expectedOn = (date: string) => members.filter((member) => !member.joined || member.joined <= date)
  const isComplete = (date: string) => {
    const expected = expectedOn(date)
    if (!expected.length) return false
    const users = loggedOn.get(date)
    return expected.every((member) => users?.has(member.id))
  }

  const expectedToday = expectedOn(today)
  const usersToday = loggedOn.get(today)
  const missingToday = expectedToday.filter((member) => !usersToday?.has(member.id)).map((member) => member.id)
  const todayComplete = expectedToday.length > 0 && missingToday.length === 0

  // Nobody can be expected before the mess's first member joined.
  const firstJoin = members.reduce((min, member) => (member.joined && member.joined < min ? member.joined : min), today)

  let days = 0
  let date = addDays(today, -1)
  for (let step = 0; step < lookback && date >= firstJoin && isComplete(date); step += 1) {
    days += 1
    date = addDays(date, -1)
  }
  if (todayComplete) days += 1

  return {
    days,
    todayComplete,
    todayLogged: expectedToday.length - missingToday.length,
    todayExpected: expectedToday.length,
    missingToday,
  }
}

export interface LockCountdown {
  /** Minutes until today's meal lock in Dhaka; 0 once it has passed. */
  minutesLeft: number
  locked: boolean
}

/** Minutes left before the mess's daily meal lock (an hour of the Dhaka day). */
export function lockCountdown(lockHour: number, now: Date = new Date()): LockCountdown {
  let hour = now.getUTCHours()
  let minute = now.getUTCMinutes()
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    hour = Number(parts.find((part) => part.type === 'hour')?.value ?? hour)
    minute = Number(parts.find((part) => part.type === 'minute')?.value ?? minute)
  } catch {
    // Without time-zone data, Dhaka is UTC+6 all year (no daylight saving).
    const shifted = new Date(now.getTime() + 6 * 3600_000)
    hour = shifted.getUTCHours()
    minute = shifted.getUTCMinutes()
  }
  const minutesLeft = Math.max(0, lockHour * 60 - (hour * 60 + minute))
  return { minutesLeft, locked: minutesLeft === 0 }
}
