-- ============================================================================
-- MessGuild — 021 owner controls
-- Run once in the Supabase SQL editor after 020. Idempotent.
--
--   1. Audit log: every change a platform owner makes to platform tables,
--      Pro, reports, deleted chat messages, suspensions and app switches is
--      written to `platform_audit` by triggers, so nothing depends on each
--      function remembering to log.
--   2. Suspensions: an owner can suspend an account or a whole mess, with a
--      reason and an optional end date. A suspended account or mess cannot
--      post in chat, open games or take part in mess-vs-mess challenges. The
--      books stay open: meals, bazar, deposits and settlement keep working,
--      so nobody's money is held hostage by a moderation decision.
--   3. App switches: one row of settings the owner can change without a
--      release — turn chat, games or challenges off for everyone, and show a
--      notice at the top of the app.
--   4. Owner reads: headline numbers, grouped crash reports, the audit log,
--      active suspensions and an open-report count for alerts.
--
-- Nothing here reads a mess's financial rows.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------
create table if not exists public.platform_audit (
  id uuid primary key default gen_random_uuid(),
  actor uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_audit_created on public.platform_audit (created_at desc);

alter table public.platform_audit enable row level security;
drop policy if exists platform_audit_owner_read on public.platform_audit;
create policy platform_audit_owner_read on public.platform_audit for select
  to authenticated
  using (public.is_platform_admin());
grant select on public.platform_audit to authenticated;

create table if not exists public.platform_suspensions (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('user', 'mess')),
  target_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  until timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by uuid references public.profiles (id) on delete set null
);

create unique index if not exists idx_platform_suspensions_active
  on public.platform_suspensions (target_type, target_id) where lifted_at is null;

alter table public.platform_suspensions enable row level security;
drop policy if exists platform_suspensions_owner_read on public.platform_suspensions;
create policy platform_suspensions_owner_read on public.platform_suspensions for select
  to authenticated
  using (public.is_platform_admin());
grant select on public.platform_suspensions to authenticated;

create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  chat_enabled boolean not null default true,
  games_enabled boolean not null default true,
  challenges_enabled boolean not null default true,
  notice text not null default '' check (char_length(notice) <= 280),
  notice_tone text not null default 'info' check (notice_tone in ('info', 'warn')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id) values (true) on conflict (id) do nothing;

alter table public.app_settings enable row level security;
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select
  to anon, authenticated
  using (true);
grant select on public.app_settings to anon, authenticated;

do $$
begin
  begin
    alter publication supabase_realtime add table public.app_settings;
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Helpers (internal)
-- ----------------------------------------------------------------------------
create or replace function public.platform_suspension_of(p_type text, p_target uuid)
returns public.platform_suspensions
language sql
stable
security definer
set search_path = public
as $$
  select *
    from public.platform_suspensions
   where target_type = p_type
     and target_id = p_target
     and lifted_at is null
     and (until is null or until > now())
   limit 1;
$$;

revoke all on function public.platform_suspension_of(text, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Audit trigger
-- ----------------------------------------------------------------------------
create or replace function public.platform_audit_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_summary jsonb;
  v_key text;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    v_summary := '{}'::jsonb;
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at') and (v_new -> v_key) is distinct from (v_old -> v_key) then
        v_summary := v_summary || jsonb_build_object(v_key, jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key));
      end if;
    end loop;
    if v_summary = '{}'::jsonb then
      return new;
    end if;
  else
    v_summary := v_row - 'updated_at' - 'created_at';
  end if;

  -- Keep long text readable but bounded.
  foreach v_key in array array['body', 'content', 'description', 'details'] loop
    if v_summary ? v_key and jsonb_typeof(v_summary -> v_key) = 'string' then
      v_summary := jsonb_set(v_summary, array[v_key], to_jsonb(left(v_summary ->> v_key, 300)));
    end if;
  end loop;

  insert into public.platform_audit (actor, action, target_type, target_id, summary)
  values (
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    v_summary
  );
  return coalesce(new, old);
end;
$$;

revoke all on function public.platform_audit_write() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'platform_announcements', 'platform_events', 'platform_admins', 'pro_requests',
    'content_reports', 'platform_suspensions', 'app_settings'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.platform_audit_write()',
      t || '_audit', t
    );
  end loop;
end $$;

-- Pro changes on a mess (not every mess edit).
drop trigger if exists messes_pro_audit on public.messes;
create trigger messes_pro_audit
  after update on public.messes
  for each row
  when (old.is_pro_mess is distinct from new.is_pro_mess or old.pro_until is distinct from new.pro_until)
  execute function public.platform_audit_write();

-- A chat message an owner removes keeps a copy of its text in the log.
drop trigger if exists mess_messages_owner_delete_audit on public.mess_messages;
create trigger mess_messages_owner_delete_audit
  after delete on public.mess_messages
  for each row execute function public.platform_audit_write();

-- ----------------------------------------------------------------------------
-- 4. Enforcement: suspensions and app switches
-- ----------------------------------------------------------------------------
create or replace function public.platform_guard_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.app_settings%rowtype;
  v_hold public.platform_suspensions%rowtype;
  v_owner boolean;
  v_messes uuid[];
  v_mess uuid;
  -- Read fields through jsonb: one function guards tables with different columns.
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
begin
  -- Service role, cron jobs and SQL-editor work are not member actions.
  if auth.uid() is null then
    return new;
  end if;

  -- An accept only matters when it changes who plays.
  if tg_op = 'UPDATE'
     and not (v_new ->> 'status' = 'active' and v_old ->> 'status' = 'open') then
    return new;
  end if;

  v_hold := public.platform_suspension_of('user', auth.uid());
  if v_hold.id is not null then
    raise exception 'Your account is suspended%: %',
      case when v_hold.until is null then '' else ' until ' || to_char(v_hold.until at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI') end,
      v_hold.reason;
  end if;

  v_messes := array_remove(array[
    (v_new ->> 'mess_id')::uuid,
    (v_new ->> 'challenger_mess_id')::uuid,
    (v_new ->> 'opponent_mess_id')::uuid
  ], null);
  foreach v_mess in array v_messes loop
    v_hold := public.platform_suspension_of('mess', v_mess);
    if v_hold.id is not null then
      raise exception 'This mess is suspended: %', v_hold.reason;
    end if;
  end loop;

  v_owner := public.is_platform_admin();
  if v_owner then
    return new;
  end if;

  select * into v_settings from public.app_settings where id;
  if v_settings.id is null then
    return new;
  end if;
  if tg_table_name = 'mess_messages' and not v_settings.chat_enabled then
    raise exception 'Chat is paused for maintenance. Try again later.';
  end if;
  if tg_table_name in ('game_rooms', 'game_lobbies', 'mess_challenges') and not v_settings.games_enabled then
    raise exception 'Games are paused for maintenance. Try again later.';
  end if;
  if tg_table_name = 'mess_challenges' and not v_settings.challenges_enabled then
    raise exception 'Mess-vs-mess challenges are paused. Try again later.';
  end if;
  return new;
end;
$$;

revoke all on function public.platform_guard_write() from public, anon, authenticated;

drop trigger if exists mess_messages_platform_guard on public.mess_messages;
create trigger mess_messages_platform_guard
  before insert on public.mess_messages
  for each row execute function public.platform_guard_write();

drop trigger if exists game_rooms_platform_guard on public.game_rooms;
create trigger game_rooms_platform_guard
  before insert on public.game_rooms
  for each row execute function public.platform_guard_write();

drop trigger if exists mess_challenges_platform_guard on public.mess_challenges;
create trigger mess_challenges_platform_guard
  before insert or update on public.mess_challenges
  for each row execute function public.platform_guard_write();

-- 018 is optional on older projects.
do $$
begin
  if to_regclass('public.game_lobbies') is not null then
    drop trigger if exists game_lobbies_platform_guard on public.game_lobbies;
    create trigger game_lobbies_platform_guard
      before insert on public.game_lobbies
      for each row execute function public.platform_guard_write();
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. Member read: what is restricted for me right now
-- ----------------------------------------------------------------------------
create or replace function public.my_restrictions(p_mess uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user public.platform_suspensions%rowtype;
  v_mess public.platform_suspensions%rowtype;
begin
  if auth.uid() is null then
    return '{}'::jsonb;
  end if;
  v_user := public.platform_suspension_of('user', auth.uid());
  if p_mess is not null and public.is_mess_member(p_mess) then
    v_mess := public.platform_suspension_of('mess', p_mess);
  end if;
  return jsonb_build_object(
    'user', case when v_user.id is null then null
                 else jsonb_build_object('reason', v_user.reason, 'until', v_user.until) end,
    'mess', case when v_mess.id is null then null
                 else jsonb_build_object('reason', v_mess.reason, 'until', v_mess.until) end
  );
end;
$$;

revoke all on function public.my_restrictions(uuid) from public, anon;
grant execute on function public.my_restrictions(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Owner actions
-- ----------------------------------------------------------------------------
create or replace function public.admin_suspend(
  p_type text,
  p_target uuid,
  p_reason text,
  p_days integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can suspend.';
  end if;
  if p_type not in ('user', 'mess') then
    raise exception 'Suspend a user or a mess.';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason the member will see (at least 3 characters).';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then
    raise exception 'Suspend for 1 to 3650 days, or leave the end open.';
  end if;
  if p_type = 'user' then
    if p_target = auth.uid() then
      raise exception 'You cannot suspend yourself.';
    end if;
    if exists (select 1 from public.platform_admins where user_id = p_target) then
      raise exception 'Remove their owner access before suspending them.';
    end if;
    if not exists (select 1 from public.profiles where id = p_target) then
      raise exception 'That account no longer exists.';
    end if;
  elsif not exists (select 1 from public.messes where id = p_target) then
    raise exception 'That mess no longer exists.';
  end if;

  update public.platform_suspensions
     set lifted_at = now(), lifted_by = auth.uid()
   where target_type = p_type and target_id = p_target and lifted_at is null;

  insert into public.platform_suspensions (target_type, target_id, reason, until, created_by)
  values (
    p_type,
    p_target,
    btrim(p_reason),
    case when p_days is null then null else now() + make_interval(days => p_days) end,
    auth.uid()
  );
end;
$$;

revoke all on function public.admin_suspend(text, uuid, text, integer) from public, anon;
grant execute on function public.admin_suspend(text, uuid, text, integer) to authenticated;

create or replace function public.admin_lift_suspension(p_type text, p_target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can lift a suspension.';
  end if;
  update public.platform_suspensions
     set lifted_at = now(), lifted_by = auth.uid()
   where target_type = p_type and target_id = p_target and lifted_at is null;
  if not found then
    raise exception 'There is no active suspension to lift.';
  end if;
end;
$$;

revoke all on function public.admin_lift_suspension(text, uuid) from public, anon;
grant execute on function public.admin_lift_suspension(text, uuid) to authenticated;

create or replace function public.admin_save_settings(
  p_chat boolean,
  p_games boolean,
  p_challenges boolean,
  p_notice text,
  p_notice_tone text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can change app settings.';
  end if;
  if coalesce(p_notice_tone, 'info') not in ('info', 'warn') then
    raise exception 'Unknown notice style.';
  end if;
  if char_length(coalesce(p_notice, '')) > 280 then
    raise exception 'Keep the notice under 280 characters.';
  end if;
  insert into public.app_settings (id) values (true) on conflict (id) do nothing;
  update public.app_settings
     set chat_enabled = coalesce(p_chat, chat_enabled),
         games_enabled = coalesce(p_games, games_enabled),
         challenges_enabled = coalesce(p_challenges, challenges_enabled),
         notice = btrim(coalesce(p_notice, '')),
         notice_tone = coalesce(p_notice_tone, 'info'),
         updated_by = auth.uid(),
         updated_at = now()
   where id;
end;
$$;

revoke all on function public.admin_save_settings(boolean, boolean, boolean, text, text) from public, anon;
grant execute on function public.admin_save_settings(boolean, boolean, boolean, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Owner reads
-- ----------------------------------------------------------------------------
create or replace function public.admin_insights()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_week timestamptz := now() - interval '7 days';
  v_active uuid[];
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can read this.';
  end if;

  select coalesce(array_agg(distinct mess_id), '{}') into v_active from (
    select mess_id from public.mess_messages where created_at >= v_week
    union all
    select c.mess_id from public.bazar_expenses b join public.monthly_cycles c on c.id = b.cycle_id where b.created_at >= v_week
    union all
    select mess_id from public.game_rooms where updated_at >= v_week
  ) recent;

  return jsonb_build_object(
    'users_total', (select count(*) from public.profiles where deleted_at is null),
    'users_new_week', (select count(*) from public.profiles where deleted_at is null and created_at >= v_week),
    'messes_total', (select count(*) from public.messes),
    'messes_new_week', (select count(*) from public.messes where created_at >= v_week),
    'messes_active_week', coalesce(array_length(v_active, 1), 0),
    'messages_week', (select count(*) from public.mess_messages where created_at >= v_week),
    'games_week', (select count(*) from public.game_rooms where created_at >= v_week),
    'open_reports', (select count(*) from public.content_reports where status = 'open'),
    'errors_day', (select count(*) from public.client_errors where created_at >= now() - interval '1 day'),
    'push_devices', (select count(*) from public.push_subscriptions),
    'suspended_users', (
      select count(*) from public.platform_suspensions
       where target_type = 'user' and lifted_at is null and (until is null or until > now())
    ),
    'suspended_messes', (
      select count(*) from public.platform_suspensions
       where target_type = 'mess' and lifted_at is null and (until is null or until > now())
    ),
    'suspensions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', s.id,
               'target_type', s.target_type,
               'target_id', s.target_id,
               'target_name', case when s.target_type = 'user'
                                   then (select coalesce(p.full_name, p.email) from public.profiles p where p.id = s.target_id)
                                   else (select m.name from public.messes m where m.id = s.target_id) end,
               'reason', s.reason,
               'until', s.until,
               'created_at', s.created_at
             ) order by s.created_at desc), '[]'::jsonb)
        from public.platform_suspensions s
       where s.lifted_at is null and (s.until is null or s.until > now())
    ),
    'errors', (
      select coalesce(jsonb_agg(entry order by (entry ->> 'last_at') desc), '[]'::jsonb)
        from (
          select jsonb_build_object(
                   'message', left(e.message, 240),
                   'count', count(*),
                   'users', count(distinct e.user_id),
                   'last_at', max(e.created_at),
                   'route', (array_agg(e.route order by e.created_at desc))[1],
                   'app_version', (array_agg(e.app_version order by e.created_at desc))[1]
                 ) as entry
            from public.client_errors e
           where e.created_at >= v_week
           group by left(e.message, 240)
           order by max(e.created_at) desc
           limit 40
        ) grouped
    ),
    'audit', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', a.id,
               'actor_name', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = a.actor),
               'action', a.action,
               'target_type', a.target_type,
               'target_id', a.target_id,
               'summary', a.summary,
               'created_at', a.created_at
             ) order by a.created_at desc), '[]'::jsonb)
        from (select * from public.platform_audit order by created_at desc limit 100) a
    )
  );
end;
$$;

revoke all on function public.admin_insights() from public, anon;
grant execute on function public.admin_insights() to authenticated;

-- A cheap count for the owner's alert, polled by the app.
create or replace function public.admin_open_report_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_platform_admin()
              then (select count(*)::int from public.content_reports where status = 'open')
              else 0 end;
$$;

revoke all on function public.admin_open_report_count() from public, anon;
grant execute on function public.admin_open_report_count() to authenticated;
