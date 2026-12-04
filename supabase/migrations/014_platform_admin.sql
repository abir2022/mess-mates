-- ============================================================================
-- MessGuild — 014 platform owner console
-- Run once in the Supabase SQL editor after 013. Idempotent.
--
-- Adds the owner surface the product needs without giving it the power to
-- rewrite a mess's books:
--
--   1. Platform announcements (everyone, mess admins, or one mess) with an
--      in-app feed for members.
--   2. Platform events with a future start date, optional target mess and a
--      published flag.
--   3. Owner reads/actions: users, messes, open reports, Pro early-access
--      requests, platform-admin grants.
--   4. Moderation: a platform admin can resolve a report even when they are
--      not a member of that mess.
--
-- Financial rows (meals, bazar, utilities, deposits, settlements) are never
-- returned by these functions. The owner operates the platform, not the books.
--
-- Make the first owner after running this file (replace the email):
--
--   insert into public.platform_admins (user_id, note)
--   select id, 'owner' from public.profiles where email = 'nexabir@gmail.com'
--   on conflict (user_id) do nothing;
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Announcements
-- ----------------------------------------------------------------------------
create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience text not null default 'everyone'
    check (audience in ('everyone', 'admins', 'mess')),
  mess_id uuid references public.messes (id) on delete cascade,
  pinned boolean not null default false,
  published boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((audience = 'mess') = (mess_id is not null))
);

create index if not exists idx_platform_announcements_feed
  on public.platform_announcements (published, pinned desc, created_at desc);
create index if not exists idx_platform_announcements_mess
  on public.platform_announcements (mess_id, created_at desc);

alter table public.platform_announcements enable row level security;

drop policy if exists platform_announcements_read on public.platform_announcements;
create policy platform_announcements_read on public.platform_announcements for select
  to authenticated
  using (
    public.is_platform_admin()
    or (
      published
      and (
        audience = 'everyone'
        or (audience = 'mess' and public.is_mess_member(mess_id))
        or (
          audience = 'admins'
          and exists (
            select 1 from public.mess_members
             where user_id = auth.uid()
               and status = 'active'
               and role in ('admin', 'manager')
          )
        )
      )
    )
  );

grant select on public.platform_announcements to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Events
-- ----------------------------------------------------------------------------
create table if not exists public.platform_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz,
  location text not null default '',
  mess_id uuid references public.messes (id) on delete cascade,
  published boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

create index if not exists idx_platform_events_upcoming
  on public.platform_events (published, starts_at);
create index if not exists idx_platform_events_mess
  on public.platform_events (mess_id, starts_at);

alter table public.platform_events enable row level security;

drop policy if exists platform_events_read on public.platform_events;
create policy platform_events_read on public.platform_events for select
  to authenticated
  using (
    public.is_platform_admin()
    or (published and (mess_id is null or public.is_mess_member(mess_id)))
  );

grant select on public.platform_events to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Owner reads
-- ----------------------------------------------------------------------------
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_users jsonb;
  v_messes jsonb;
  v_reports jsonb;
  v_requests jsonb;
  v_announcements jsonb;
  v_events jsonb;
begin
  if not public.is_platform_admin() then
    return jsonb_build_object('allowed', false);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'email', p.email,
    'created_at', p.created_at,
    'terms_accepted_at', p.terms_accepted_at,
    'deleted_at', p.deleted_at,
    'mess_count', (
      select count(*) from public.mess_members m
       where m.user_id = p.id and m.status = 'active'
    ),
    'is_platform_admin', exists (
      select 1 from public.platform_admins a where a.user_id = p.id
    )
  ) order by p.created_at desc), '[]'::jsonb)
  into v_users
  from (
    select * from public.profiles order by created_at desc limit 500
  ) p;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'name', m.name,
    'invite_code', m.invite_code,
    'member_count', (
      select count(*) from public.mess_members mm
       where mm.mess_id = m.id and mm.status = 'active'
    ),
    'is_pro_mess', m.is_pro_mess,
    'pro_until', m.pro_until,
    'cycle_label', (
      select c.month_label from public.monthly_cycles c
       where c.mess_id = m.id order by c.month_label desc limit 1
    ),
    'cycle_status', (
      select c.status from public.monthly_cycles c
       where c.mess_id = m.id order by c.month_label desc limit 1
    ),
    'open_reports', (
      select count(*) from public.content_reports r
       where r.mess_id = m.id and r.status = 'open'
    ),
    'created_at', m.created_at
  ) order by m.created_at desc), '[]'::jsonb)
  into v_messes
  from public.messes m;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'mess_id', r.mess_id,
    'mess_name', (select m.name from public.messes m where m.id = r.mess_id),
    'reporter_id', r.reporter_id,
    'reporter_name', (select p.full_name from public.profiles p where p.id = r.reporter_id),
    'target_type', r.target_type,
    'target_id', r.target_id,
    'target_user_id', r.target_user_id,
    'target_name', (select p.full_name from public.profiles p where p.id = r.target_user_id),
    'reason', r.reason,
    'details', r.details,
    'status', r.status,
    'created_at', r.created_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_reports
  from (
    select * from public.content_reports
     where status = 'open' order by created_at desc limit 200
  ) r;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'mess_id', q.mess_id,
    'mess_name', (select m.name from public.messes m where m.id = q.mess_id),
    'user_id', q.user_id,
    'user_name', (select p.full_name from public.profiles p where p.id = q.user_id),
    'user_email', (select p.email from public.profiles p where p.id = q.user_id),
    'note', q.note,
    'status', q.status,
    'created_at', q.created_at
  ) order by q.created_at desc), '[]'::jsonb)
  into v_requests
  from public.pro_requests q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'body', a.body,
    'audience', a.audience,
    'mess_id', a.mess_id,
    'mess_name', (select m.name from public.messes m where m.id = a.mess_id),
    'pinned', a.pinned,
    'published', a.published,
    'created_at', a.created_at
  ) order by a.pinned desc, a.created_at desc), '[]'::jsonb)
  into v_announcements
  from public.platform_announcements a;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'title', e.title,
    'description', e.description,
    'starts_at', e.starts_at,
    'ends_at', e.ends_at,
    'location', e.location,
    'mess_id', e.mess_id,
    'mess_name', (select m.name from public.messes m where m.id = e.mess_id),
    'published', e.published,
    'created_at', e.created_at
  ) order by e.starts_at asc), '[]'::jsonb)
  into v_events
  from public.platform_events e;

  return jsonb_build_object(
    'allowed', true,
    'users', v_users,
    'messes', v_messes,
    'reports', v_reports,
    'pro_requests', v_requests,
    'announcements', v_announcements,
    'events', v_events
  );
end;
$$;

revoke all on function public.admin_overview() from public;
grant execute on function public.admin_overview() to authenticated;

-- The owner needs the global report queue even when they are not in the mess.
drop policy if exists content_reports_platform_admin on public.content_reports;
create policy content_reports_platform_admin on public.content_reports for select
  to authenticated
  using (public.is_platform_admin());

drop policy if exists pro_requests_platform_admin on public.pro_requests;
create policy pro_requests_platform_admin on public.pro_requests for select
  to authenticated
  using (public.is_platform_admin());

-- ----------------------------------------------------------------------------
-- 4. Announcement and event writes (owner only)
-- ----------------------------------------------------------------------------
create or replace function public.admin_save_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_audience text default 'everyone',
  p_mess uuid default null,
  p_pinned boolean default false,
  p_published boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_audience text := coalesce(p_audience, 'everyone');
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can post announcements.';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 then
    raise exception 'Give the announcement a title.';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) < 3 then
    raise exception 'Write the announcement body.';
  end if;
  if v_audience not in ('everyone', 'admins', 'mess') then
    raise exception 'Unknown announcement audience.';
  end if;
  if v_audience = 'mess' then
    if p_mess is null or not exists (select 1 from public.messes where id = p_mess) then
      raise exception 'Pick the mess that should see this.';
    end if;
  else
    p_mess := null;
  end if;

  if p_id is null then
    insert into public.platform_announcements (
      title, body, audience, mess_id, pinned, published, created_by
    )
    values (
      left(btrim(p_title), 120), left(btrim(p_body), 2000), v_audience,
      p_mess, coalesce(p_pinned, false), coalesce(p_published, true), auth.uid()
    )
    returning id into v_id;
  else
    update public.platform_announcements
       set title = left(btrim(p_title), 120),
           body = left(btrim(p_body), 2000),
           audience = v_audience,
           mess_id = p_mess,
           pinned = coalesce(p_pinned, false),
           published = coalesce(p_published, true),
           updated_at = now()
     where id = p_id
     returning id into v_id;
    if v_id is null then
      raise exception 'That announcement no longer exists.';
    end if;
  end if;

  return v_id;
end;
$$;

revoke all on function public.admin_save_announcement(uuid, text, text, text, uuid, boolean, boolean) from public;
grant execute on function public.admin_save_announcement(uuid, text, text, text, uuid, boolean, boolean) to authenticated;

create or replace function public.admin_delete_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can delete announcements.';
  end if;
  delete from public.platform_announcements where id = p_id;
  if not found then
    raise exception 'That announcement no longer exists.';
  end if;
end;
$$;

revoke all on function public.admin_delete_announcement(uuid) from public;
grant execute on function public.admin_delete_announcement(uuid) to authenticated;

create or replace function public.admin_save_event(
  p_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_description text default '',
  p_ends_at timestamptz default null,
  p_location text default '',
  p_mess uuid default null,
  p_published boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can create events.';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 then
    raise exception 'Give the event a title.';
  end if;
  if p_starts_at is null then
    raise exception 'Pick the event date and time.';
  end if;
  if p_ends_at is not null and p_ends_at < p_starts_at then
    raise exception 'The event cannot end before it starts.';
  end if;
  if p_mess is not null and not exists (select 1 from public.messes where id = p_mess) then
    raise exception 'That mess does not exist.';
  end if;

  if p_id is null then
    insert into public.platform_events (
      title, description, starts_at, ends_at, location, mess_id, published, created_by
    )
    values (
      left(btrim(p_title), 120), left(coalesce(p_description, ''), 2000),
      p_starts_at, p_ends_at, left(coalesce(p_location, ''), 200),
      p_mess, coalesce(p_published, true), auth.uid()
    )
    returning id into v_id;
  else
    update public.platform_events
       set title = left(btrim(p_title), 120),
           description = left(coalesce(p_description, ''), 2000),
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           location = left(coalesce(p_location, ''), 200),
           mess_id = p_mess,
           published = coalesce(p_published, true),
           updated_at = now()
     where id = p_id
     returning id into v_id;
    if v_id is null then
      raise exception 'That event no longer exists.';
    end if;
  end if;

  return v_id;
end;
$$;

revoke all on function public.admin_save_event(uuid, text, timestamptz, text, timestamptz, text, uuid, boolean) from public;
grant execute on function public.admin_save_event(uuid, text, timestamptz, text, timestamptz, text, uuid, boolean) to authenticated;

create or replace function public.admin_delete_event(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can delete events.';
  end if;
  delete from public.platform_events where id = p_id;
  if not found then
    raise exception 'That event no longer exists.';
  end if;
end;
$$;

revoke all on function public.admin_delete_event(uuid) from public;
grant execute on function public.admin_delete_event(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Pro requests, owners and moderation
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_pro_request(
  p_request uuid,
  p_action text,
  p_days integer default 30
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mess uuid;
  v_status text;
  v_until timestamptz;
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can decide Pro requests.';
  end if;
  if p_action not in ('grant', 'decline') then
    raise exception 'Unknown Pro request action.';
  end if;

  select mess_id, status into v_mess, v_status
    from public.pro_requests where id = p_request;
  if v_mess is null then
    raise exception 'That request no longer exists.';
  end if;
  if v_status <> 'new' then
    raise exception 'That request was already handled.';
  end if;

  if p_action = 'decline' then
    update public.pro_requests set status = 'declined' where id = p_request;
    return;
  end if;

  if p_days is null or p_days < 1 or p_days > 3650 then
    raise exception 'Grant between 1 and 3650 days.';
  end if;

  select greatest(coalesce(pro_until, now()), now()) + make_interval(days => p_days)
    into v_until
    from public.messes where id = v_mess;

  update public.messes
     set pro_until = v_until,
         is_pro_mess = true,
         pro_plan = 'early-access',
         pro_reference = 'admin-grant'
   where id = v_mess;

  update public.pro_requests set status = 'granted' where id = p_request;
end;
$$;

revoke all on function public.admin_set_pro_request(uuid, text, integer) from public;
grant execute on function public.admin_set_pro_request(uuid, text, integer) to authenticated;

create or replace function public.admin_set_platform_admin(p_user uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can change owners.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'That account no longer exists.';
  end if;

  if p_enabled then
    insert into public.platform_admins (user_id, note)
    values (p_user, 'granted from owner console')
    on conflict (user_id) do nothing;
  else
    if p_user = auth.uid() then
      raise exception 'You cannot remove your own owner access.';
    end if;
    if (select count(*) from public.platform_admins) <= 1 then
      raise exception 'Keep at least one platform admin.';
    end if;
    delete from public.platform_admins where user_id = p_user;
  end if;
end;
$$;

revoke all on function public.admin_set_platform_admin(uuid, boolean) from public;
grant execute on function public.admin_set_platform_admin(uuid, boolean) to authenticated;

create or replace function public.admin_resolve_report(p_report uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.content_reports%rowtype;
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can moderate from here.';
  end if;
  if p_action not in ('remove', 'dismiss') then
    raise exception 'Unknown moderation action.';
  end if;

  select * into v_report from public.content_reports where id = p_report;
  if v_report.id is null then
    raise exception 'Report not found';
  end if;
  if v_report.status <> 'open' then
    raise exception 'That report was already handled.';
  end if;

  if p_action = 'remove' and v_report.target_type = 'message' then
    delete from public.mess_messages
     where id = v_report.target_id and mess_id = v_report.mess_id;
  end if;

  update public.content_reports
     set status = case when p_action = 'remove' then 'actioned' else 'dismissed' end,
         resolved_by = auth.uid(),
         resolved_at = now()
   where id = p_report;
end;
$$;

revoke all on function public.admin_resolve_report(uuid, text) from public;
grant execute on function public.admin_resolve_report(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Live feed and first owner
-- ----------------------------------------------------------------------------
do $$
begin
  begin
    alter publication supabase_realtime add table public.platform_announcements;
  exception when duplicate_object then null; when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.platform_events;
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;

insert into public.platform_admins (user_id, note)
select id, 'owner'
  from public.profiles
 where lower(email) = lower('nexabir@gmail.com')
on conflict (user_id) do nothing;
