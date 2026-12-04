// send-push — Supabase Edge Function (Deno)
//
// Modes:
//   { "mode": "message", "title": "...", "body": "...", "messId": "...", "userIds": [...] }
//   { "mode": "reminders" }
//   { "mode": "announcement", "announcementId": "..." }      (owner's JWT)
//   { "mode": "event", "event": "invite" | "challenge" | "report", "id": "..." }
//                                                            (any member's JWT)
//
// "event" is called by the app right after an invite, a challenge accept or a
// report. The caller's JWT is checked and the rows are re-read here with the
// service role, so a member can only notify the people their own action
// involves: the mates they invited, both messes of a challenge they are in,
// or the owners and mess managers for a report they just filed. Each person
// gets one push per event (push_deliveries), so repeated calls are harmless.
//
// "reminders" looks at open cycles and sends at most one of each reminder per
// person per Dhaka day: unlogged meals, tomorrow's bazar duty, and pending
// bazar approvals for managers. The push_deliveries table makes retries safe.
//
// Required secrets (Dashboard → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
//   PUSH_TRIGGER_SECRET              (the caller's bearer token)
//   SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy: supabase functions deploy send-push
// Call:   POST /functions/v1/send-push
//         Authorization: Bearer <PUSH_TRIGGER_SECRET>
//
// The GitHub workflow .github/workflows/push-reminders.yml calls this twice a
// day when the repository has SUPABASE_URL and PUSH_TRIGGER_SECRET secrets.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type Subscription = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string }
type Reminder = { userId: string; kind: string; title: string; body: string; url: string }

function dhakaDay(offset = 0): string {
  const date = new Date(Date.now() + offset * 86_400_000)
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })

  try {
    const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
    const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
    const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hello@messguild.app'

    const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const mode = (payload.mode as string | undefined) ?? 'message'

    if (!publicKey || !privateKey) return json({ error: 'VAPID keys are not set' }, 503)

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )
    webpush.setVapidDetails(subject, publicKey, privateKey)

    // Owner console announcements: authenticated by the caller's admin JWT,
    // not the static trigger secret used by the reminder cron.
    if (mode === 'announcement') {
      const authHeader = request.headers.get('Authorization') ?? ''
      const token = authHeader.replace(/^Bearer\s+/i, '').trim()
      if (!token) return json({ error: 'Unauthorized' }, 401)
      const { data: userData, error: userError } = await supabase.auth.getUser(token)
      if (userError || !userData?.user) return json({ error: 'Unauthorized' }, 401)
      const { data: adminRow } = await supabase
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', userData.user.id)
        .maybeSingle()
      if (!adminRow) return json({ error: 'Forbidden' }, 403)

      const announcementId = payload.announcementId as string | undefined
      if (!announcementId) return json({ error: 'announcementId is required' }, 400)
      const { data: annRow, error: annError } = await supabase
        .from('platform_announcements')
        .select('*')
        .eq('id', announcementId)
        .maybeSingle()
      if (annError) throw annError
      if (!annRow) return json({ error: 'Announcement not found' }, 404)
      const announcement = annRow as {
        id: string
        title: string
        body: string
        audience: string
        mess_id: string | null
        published: boolean
      }
      if (!announcement.published) return json({ error: 'Announcement is not published' }, 400)

      let subQuery = supabase
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .limit(5000)
      if (announcement.audience === 'mess' && announcement.mess_id) {
        subQuery = subQuery.eq('mess_id', announcement.mess_id)
      }
      const { data: subRows, error: subError } = await subQuery
      if (subError) throw subError
      let subscriptions = (subRows ?? []) as Subscription[]

      if (announcement.audience === 'admins') {
        const { data: adminRows } = await supabase.from('platform_admins').select('user_id')
        const adminIds = new Set((adminRows ?? []).map((row) => (row as { user_id: string }).user_id))
        subscriptions = subscriptions.filter((row) => adminIds.has(row.user_id))
      }

      const result = await deliver(supabase, subscriptions, {
        title: announcement.title,
        body: announcement.body,
        url: '/#/',
      })
      return json(result)
    }

    if (mode === 'event') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
      if (!token) return json({ error: 'Unauthorized' }, 401)
      const { data: userData, error: userError } = await supabase.auth.getUser(token)
      if (userError || !userData?.user) return json({ error: 'Unauthorized' }, 401)
      const caller = userData.user.id
      const event = payload.event as string | undefined
      const id = payload.id as string | undefined
      if (!id || !['invite', 'challenge', 'report'].includes(event ?? '')) {
        return json({ error: 'event and id are required' }, 400)
      }
      const recent = new Date(Date.now() - 10 * 60_000).toISOString()
      const nameOf = async (userId: string) => {
        const { data } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle()
        return ((data as { full_name?: string } | null)?.full_name ?? '').split(' ')[0] || 'A mate'
      }
      const messName = async (messId: string | null) => {
        if (!messId) return 'A mess'
        const { data } = await supabase.from('messes').select('name').eq('id', messId).maybeSingle()
        return (data as { name?: string } | null)?.name ?? 'A mess'
      }
      const sends: { users: string[]; title: string; body: string; url: string }[] = []

      if (event === 'invite') {
        const { data: lobby } = await supabase.from('game_lobbies').select('id, game_type, status').eq('id', id).maybeSingle()
        if (!lobby || (lobby as { status: string }).status !== 'open') return json({ sent: 0, skipped: 'lobby closed' })
        const { data: invites } = await supabase
          .from('game_invites')
          .select('to_user')
          .eq('lobby_id', id)
          .eq('from_user', caller)
          .eq('status', 'pending')
          .gte('created_at', recent)
        const users = (invites ?? []).map((row) => (row as { to_user: string }).to_user)
        const games: Record<string, string> = { ludo: 'Ludo', hand_cricket: 'Hand Cricket', chess: 'Chess', thief: 'Mess Thief' }
        sends.push({
          users,
          title: 'Game invite 🎲',
          body: `${await nameOf(caller)} invited you to ${games[(lobby as { game_type: string }).game_type] ?? 'a game'}.`,
          url: `/#/arena?lobby=${id}`,
        })
      } else if (event === 'challenge') {
        const { data: row } = await supabase
          .from('mess_challenges')
          .select('id, status, challenger_mess_id, opponent_mess_id, updated_at')
          .eq('id', id)
          .maybeSingle()
        const challenge = row as { status: string; challenger_mess_id: string; opponent_mess_id: string | null; updated_at: string } | null
        if (!challenge || challenge.status !== 'active' || !challenge.opponent_mess_id || challenge.updated_at < recent) {
          return json({ sent: 0, skipped: 'not a fresh accept' })
        }
        const messes = [challenge.challenger_mess_id, challenge.opponent_mess_id]
        const { data: members } = await supabase
          .from('mess_members')
          .select('user_id, mess_id')
          .eq('status', 'active')
          .in('mess_id', messes)
        const all = (members ?? []) as { user_id: string; mess_id: string }[]
        if (!all.some((member) => member.user_id === caller)) return json({ error: 'Forbidden' }, 403)
        sends.push({
          users: [...new Set(all.map((member) => member.user_id))].filter((userId) => userId !== caller),
          title: 'Mess battle on ⚔️',
          body: `${await messName(challenge.challenger_mess_id)} vs ${await messName(challenge.opponent_mess_id)}: the board is open.`,
          url: `/#/arena?battle=${id}`,
        })
      } else {
        const { data: row } = await supabase
          .from('content_reports')
          .select('id, mess_id, reason')
          .eq('reporter_id', caller)
          .eq('target_id', id)
          .eq('status', 'open')
          .gte('created_at', recent)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        const report = row as { id: string; mess_id: string; reason: string } | null
        if (!report) return json({ sent: 0, skipped: 'no fresh report' })
        const { data: owners } = await supabase.from('platform_admins').select('user_id')
        const ownerIds = (owners ?? []).map((entry) => (entry as { user_id: string }).user_id).filter((userId) => userId !== caller)
        const { data: managers } = await supabase
          .from('mess_members')
          .select('user_id')
          .eq('mess_id', report.mess_id)
          .eq('status', 'active')
          .in('role', ['admin', 'manager'])
        const managerIds = (managers ?? [])
          .map((entry) => (entry as { user_id: string }).user_id)
          .filter((userId) => userId !== caller && !ownerIds.includes(userId))
        const body = `${await messName(report.mess_id)}: a ${report.reason} report is waiting.`
        sends.push({ users: ownerIds, title: 'New report 🚩', body, url: '/#/admin' })
        sends.push({ users: managerIds, title: 'New report 🚩', body, url: '/#/hub' })
        payload.id = report.id
      }

      const kind = `${event}:${payload.id as string}`
      const today = dhakaDay(0)
      const totals = { sent: 0, failed: 0, removed: 0 }
      for (const send of sends) {
        if (!send.users.length) continue
        const { data: already } = await supabase
          .from('push_deliveries')
          .select('user_id')
          .eq('kind', kind)
          .eq('sent_on', today)
          .in('user_id', send.users)
        const done = new Set((already ?? []).map((entry) => (entry as { user_id: string }).user_id))
        const fresh = send.users.filter((userId) => !done.has(userId))
        if (!fresh.length) continue
        await supabase
          .from('push_deliveries')
          .upsert(fresh.map((userId) => ({ user_id: userId, kind, sent_on: today })), {
            onConflict: 'user_id,kind,sent_on',
            ignoreDuplicates: true,
          })
        const { data: subs, error: subError } = await supabase
          .from('push_subscriptions')
          .select('id, user_id, endpoint, p256dh, auth')
          .in('user_id', fresh)
          .limit(2000)
        if (subError) throw subError
        const result = await deliver(supabase, (subs ?? []) as Subscription[], {
          title: send.title,
          body: send.body,
          url: send.url,
          tag: kind,
        })
        totals.sent += result.sent
        totals.failed += result.failed
        totals.removed += result.removed
      }
      return json(totals)
    }

    const triggerSecret = Deno.env.get('PUSH_TRIGGER_SECRET') ?? ''
    if (!triggerSecret) return json({ error: 'PUSH_TRIGGER_SECRET is not set' }, 503)
    if ((request.headers.get('Authorization') ?? '') !== `Bearer ${triggerSecret}`) {
      return json({ error: 'Unauthorized' }, 401)
    }

    const reminders: Reminder[] = []

    if (mode === 'reminders') {
      const today = dhakaDay(0)
      const tomorrow = dhakaDay(1)

      const { data: cycles, error: cycleError } = await supabase
        .from('monthly_cycles')
        .select('id, mess_id, month_label, messes (name, meal_lock_hour)')
        .eq('status', 'open')
      if (cycleError) throw cycleError

      const messIds = (cycles ?? []).map((cycle) => cycle.mess_id as string)
      const { data: members, error: memberError } = messIds.length
        ? await supabase
            .from('mess_members')
            .select('mess_id, user_id, role')
            .eq('status', 'active')
            .in('mess_id', messIds)
        : { data: [], error: null }
      if (memberError) throw memberError

      const membersByMess = new Map<string, { user_id: string; role: string }[]>()
      for (const member of members ?? []) {
        const list = membersByMess.get(member.mess_id) ?? []
        list.push({ user_id: member.user_id, role: member.role })
        membersByMess.set(member.mess_id, list)
      }

      for (const cycle of cycles ?? []) {
        const mess = (cycle.messes ?? {}) as { name?: string; meal_lock_hour?: number }
        const messName = mess.name ?? 'Your mess'
        const lockHour = mess.meal_lock_hour ?? 22
        const active = membersByMess.get(cycle.mess_id as string) ?? []

        const { data: meals, error: mealError } = await supabase
          .from('daily_meals')
          .select('user_id, breakfast, lunch, dinner, guest_meals')
          .eq('cycle_id', cycle.id)
          .eq('date', today)
        if (mealError) throw mealError

        const logged = new Set(
          (meals ?? [])
            .filter(
              (row) =>
                Number(row.breakfast) + Number(row.lunch) + Number(row.dinner) + Number(row.guest_meals) > 0,
            )
            .map((row) => row.user_id as string),
        )

        for (const member of active) {
          if (logged.has(member.user_id)) continue
          reminders.push({
            userId: member.user_id,
            kind: 'meals',
            title: 'Log today’s meals 🍚',
            body: `${messName}: today is not logged yet. The cut-off is ${String(lockHour).padStart(2, '0')}:00.`,
            url: '/#/meals',
          })
        }

        const { data: pendingBazar, error: bazarError } = await supabase
          .from('bazar_expenses')
          .select('id')
          .eq('cycle_id', cycle.id)
          .eq('status', 'pending')
          .is('voided_at', null)
        if (bazarError) throw bazarError

        if ((pendingBazar ?? []).length) {
          for (const member of active) {
            if (member.role !== 'admin' && member.role !== 'manager') continue
            reminders.push({
              userId: member.user_id,
              kind: 'approvals',
              title: 'Bazar waiting for approval 🧾',
              body: `${messName}: ${pendingBazar?.length ?? 0} entr${(pendingBazar?.length ?? 0) === 1 ? 'y' : 'ies'} not in the meal rate yet.`,
              url: '/#/meals',
            })
          }
        }
      }

      const { data: duties, error: dutyError } = await supabase
        .from('bazar_schedule')
        .select('mess_id, assigned_user_id, shopping_list_json, messes (name)')
        .eq('scheduled_date', tomorrow)
        .eq('status', 'upcoming')
        .not('assigned_user_id', 'is', null)
      if (dutyError) throw dutyError

      for (const duty of duties ?? []) {
        if (!duty.assigned_user_id) continue
        const mess = (duty.messes ?? {}) as { name?: string }
        const items = (duty.shopping_list_json as string[] | null)?.length ?? 0
        reminders.push({
          userId: duty.assigned_user_id,
          kind: 'duty',
          title: 'Bazar duty tomorrow 🛒',
          body: `${mess.name ?? 'Your mess'}${items ? `: ${items} item${items === 1 ? '' : 's'} on the list.` : '. Check the roster.'}`,
          url: '/#/hub',
        })
      }
    } else {
      const users = Array.isArray(payload.userIds) ? (payload.userIds as string[]) : []
      const messId = payload.messId as string | undefined
      let query = supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').limit(5000)
      if (messId) query = query.eq('mess_id', messId)
      if (users.length) query = query.in('user_id', users)
      const { data, error } = await query
      if (error) throw error

      const title = (payload.title as string | undefined) ?? 'MessGuild'
      const body = (payload.body as string | undefined) ?? 'Open the app to see today’s mess.'
      const url = (payload.url as string | undefined) ?? '/'
      const result = await deliver(supabase, (data ?? []) as Subscription[], { title, body, url })
      return json(result)
    }

    // De-duplicate: one reminder of each kind per person per Dhaka day.
    const candidates = [...new Map(reminders.map((item) => [`${item.userId}:${item.kind}`, item])).values()]
    const today = dhakaDay(0)
    const kinds = [...new Set(candidates.map((item) => item.kind))]
    const userIds = [...new Set(candidates.map((item) => item.userId))]

    const { data: alreadySent } = userIds.length
      ? await supabase
          .from('push_deliveries')
          .select('user_id, kind')
          .eq('sent_on', today)
          .in('kind', kinds)
          .in('user_id', userIds)
      : { data: [] as { user_id: string; kind: string }[] }
    const seen = new Set((alreadySent ?? []).map((row) => `${row.user_id}:${row.kind}`))
    const fresh = candidates.filter((item) => !seen.has(`${item.userId}:${item.kind}`))

    if (!fresh.length) return json({ sent: 0, failed: 0, removed: 0, skipped: candidates.length })

    await supabase
      .from('push_deliveries')
      .upsert(
        fresh.map((item) => ({ user_id: item.userId, kind: item.kind, sent_on: today })),
        { onConflict: 'user_id,kind,sent_on', ignoreDuplicates: true },
      )

    const freshIds = [...new Set(fresh.map((item) => item.userId))]
    const { data: subscriptions, error: subError } = await supabase
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', freshIds)
      .limit(5000)
    if (subError) throw subError

    const byUser = new Map<string, Subscription[]>()
    for (const row of (subscriptions ?? []) as Subscription[]) {
      const list = byUser.get(row.user_id) ?? []
      list.push(row)
      byUser.set(row.user_id, list)
    }

    const totals = { sent: 0, failed: 0, removed: 0 }
    for (const item of fresh) {
      const rows = byUser.get(item.userId) ?? []
      if (!rows.length) continue
      const result = await deliver(supabase, rows, item)
      totals.sent += result.sent
      totals.failed += result.failed
      totals.removed += result.removed
    }

    return json({ ...totals, skipped: candidates.length - fresh.length })
  } catch (error) {
    return json({ error: (error as Error).message }, 500)
  }
})

async function deliver(
  supabase: ReturnType<typeof createClient>,
  subscriptions: Subscription[],
  payload: { title: string; body: string; url: string; tag?: string },
) {
  let sent = 0
  let failed = 0
  const gone: string[] = []

  await Promise.allSettled(
    subscriptions.map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          JSON.stringify({ ...payload, tag: payload.tag ?? 'messguild-daily' }),
          { TTL: 60 * 60 * 12 },
        )
        sent += 1
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode
        // 404/410 means the browser dropped the subscription for good.
        if (status === 404 || status === 410) gone.push(row.id)
        else failed += 1
      }
    }),
  )

  if (gone.length) await supabase.from('push_subscriptions').delete().in('id', gone)
  return { sent, failed, removed: gone.length }
}
