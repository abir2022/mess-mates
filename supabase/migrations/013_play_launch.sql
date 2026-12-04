-- ============================================================================
-- MessGuild — 013 Play launch, moderation and account deletion
-- Run once in the Supabase SQL editor after 012. Idempotent.
--
-- This migration removes the Play Store blockers that live in the database:
--
--   1. Closes the three live security holes found in the 29 Nov audit
--      (anonymous guild leaderboard reads, the join_mess approval bypass and
--      anonymous client_errors writes).
--   2. Records terms acceptance, required before anyone can post.
--   3. Adds Pro "early access" requests. Nothing is sold in the app: a member
--      asks, the team grants Pro for free in the SQL editor while there is no
--      payment gateway and no trade licence.
--   4. Adds content reports, user blocks and the admin moderation queue for
--      chat and polls (Google Play UGC policy).
--   5. Makes account deletion self-service: it leaves every mess (promoting a
--      replacement admin when needed), anonymises the profile immediately and
--      revokes the sign-in identity (sessions, refresh tokens, OAuth links,
--      email/metadata and a ban), instead of waiting for a mess admin or for
--      support to run a service-role call.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Audit fixes
-- ----------------------------------------------------------------------------
-- The view is security_invoker = false and Supabase grants views to anon by
-- default, which exposed every mess name and score to the public key.
revoke all on public.guild_leaderboard from anon;
grant select on public.guild_leaderboard to authenticated;

-- The pre-009 direct join skipped approval, the rate limit and the one-mess
-- rule. Joining goes through request_join_mess only.
revoke all on function public.join_mess(text) from public;
revoke all on function public.join_mess(text) from anon;
revoke all on function public.join_mess(text) from authenticated;

-- Signed-out crashes no longer write rows, and a signed-in row can only name
-- its own author and a mess the author belongs to.
drop policy if exists client_errors_insert on public.client_errors;
create policy client_errors_insert on public.client_errors for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (mess_id is null or public.is_mess_member(mess_id))
  );

do $$
begin
  begin
    alter table public.client_errors
      add constraint client_errors_message_len check (char_length(message) <= 500);
  exception when duplicate_object then null;
  end;
  begin
    alter table public.client_errors
      add constraint client_errors_stack_len check (char_length(stack) <= 4000);
  exception when duplicate_object then null;
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Terms acceptance
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists terms_accepted_at timestamptz;

create or replace function public.accept_terms()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  update public.profiles
     set terms_accepted_at = coalesce(terms_accepted_at, now())
   where id = auth.uid();
end;
$$;

revoke all on function public.accept_terms() from public;
grant execute on function public.accept_terms() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Pro early access (free while there is no gateway)
-- ----------------------------------------------------------------------------
create table if not exists public.pro_requests (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  note text not null default '',
  status text not null default 'new' check (status in ('new', 'granted', 'declined')),
  created_at timestamptz not null default now()
);

create unique index if not exists pro_requests_one_open
  on public.pro_requests (mess_id, user_id) where status = 'new';
create index if not exists idx_pro_requests_status
  on public.pro_requests (status, created_at desc);

alter table public.pro_requests enable row level security;

drop policy if exists pro_requests_select on public.pro_requests;
create policy pro_requests_select on public.pro_requests for select
  to authenticated
  using (user_id = auth.uid() or public.role_in_mess(mess_id) = 'admin');

create or replace function public.request_pro_access(p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_mess uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  select mess_id into v_mess
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;

  if v_mess is null then
    raise exception 'You are not in a mess.';
  end if;

  insert into public.pro_requests (mess_id, user_id, note)
  values (v_mess, auth.uid(), left(coalesce(p_note, ''), 500))
  on conflict do nothing;
end;
$$;

revoke all on function public.request_pro_access(text) from public;
grant execute on function public.request_pro_access(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Content reports and blocks (Play UGC policy)
-- ----------------------------------------------------------------------------
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('message', 'poll', 'member')),
  target_id uuid not null,
  target_user_id uuid references public.profiles (id) on delete set null,
  reason text not null default 'other'
    check (reason in ('spam', 'abuse', 'harassment', 'other')),
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz
);

create unique index if not exists content_reports_one_open
  on public.content_reports (reporter_id, target_type, target_id) where status = 'open';
create index if not exists idx_content_reports_mess
  on public.content_reports (mess_id, status, created_at desc);

alter table public.content_reports enable row level security;

drop policy if exists content_reports_select on public.content_reports;
create policy content_reports_select on public.content_reports for select
  to authenticated
  using (reporter_id = auth.uid() or public.role_in_mess(mess_id) = 'admin');

create or replace function public.report_content(
  p_type text,
  p_target uuid,
  p_target_user uuid default null,
  p_reason text default 'other',
  p_details text default ''
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_mess uuid;
  v_target_user uuid := p_target_user;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if p_type not in ('message', 'poll', 'member') then
    raise exception 'Unknown report type';
  end if;

  select mess_id into v_mess
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;
  if v_mess is null then
    raise exception 'You are not in a mess.';
  end if;

  if p_type = 'message' then
    select user_id into v_target_user
      from public.mess_messages
     where id = p_target and mess_id = v_mess;
    if v_target_user is null and not exists (
      select 1 from public.mess_messages where id = p_target and mess_id = v_mess
    ) then
      raise exception 'That message is no longer in this mess.';
    end if;
  elsif p_type = 'poll' then
    if not exists (select 1 from public.polls where id = p_target and mess_id = v_mess) then
      raise exception 'That poll is no longer in this mess.';
    end if;
  else
    if v_target_user is null or p_target <> v_target_user then
      raise exception 'Pick a member of this mess.';
    end if;
    if not exists (
      select 1 from public.mess_members
       where mess_id = v_mess and user_id = v_target_user and status = 'active'
    ) then
      raise exception 'That member is no longer active.';
    end if;
  end if;

  if v_target_user = auth.uid() then
    raise exception 'You cannot report yourself.';
  end if;

  insert into public.content_reports (
    mess_id, reporter_id, target_type, target_id, target_user_id, reason, details
  )
  values (
    v_mess, auth.uid(), p_type, p_target, v_target_user,
    case when p_reason in ('spam', 'abuse', 'harassment', 'other') then p_reason else 'other' end,
    left(coalesce(p_details, ''), 1000)
  )
  on conflict do nothing;
end;
$$;

revoke all on function public.report_content(text, uuid, uuid, text, text) from public;
grant execute on function public.report_content(text, uuid, uuid, text, text) to authenticated;

create or replace function public.resolve_report(p_report uuid, p_action text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_report public.content_reports%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if p_action not in ('remove', 'dismiss') then
    raise exception 'Unknown moderation action';
  end if;

  select * into v_report from public.content_reports where id = p_report;
  if v_report.id is null then
    raise exception 'Report not found';
  end if;
  if public.role_in_mess(v_report.mess_id) is distinct from 'admin' then
    raise exception 'Only a mess admin can moderate reports.';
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

revoke all on function public.resolve_report(uuid, text) from public;
grant execute on function public.resolve_report(uuid, text) to authenticated;

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  mess_id uuid not null references public.messes (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id, mess_id),
  check (blocker_id <> blocked_id)
);

alter table public.user_blocks enable row level security;

drop policy if exists user_blocks_select on public.user_blocks;
create policy user_blocks_select on public.user_blocks for select
  to authenticated
  using (blocker_id = auth.uid());

drop policy if exists user_blocks_delete on public.user_blocks;
create policy user_blocks_delete on public.user_blocks for delete
  to authenticated
  using (blocker_id = auth.uid());

create or replace function public.block_user(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_mess uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if p_user = auth.uid() then
    raise exception 'You cannot block yourself.';
  end if;

  select mess_id into v_mess
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;
  if v_mess is null then
    raise exception 'You are not in a mess.';
  end if;
  if not exists (
    select 1 from public.mess_members
     where mess_id = v_mess and user_id = p_user and status = 'active'
  ) then
    raise exception 'That member is not in this mess.';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id, mess_id)
  values (auth.uid(), p_user, v_mess)
  on conflict do nothing;
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  delete from public.user_blocks
   where blocker_id = auth.uid() and blocked_id = p_user;
end;
$$;

revoke all on function public.block_user(uuid) from public;
revoke all on function public.unblock_user(uuid) from public;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Self-service account deletion
-- ----------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_mess  uuid;
  v_next  uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  -- A sole admin must hand the mess to someone before they go, or the mess is
  -- left with nobody who can approve payments or close a month.
  for v_mess in
    select m.mess_id
      from public.mess_members m
     where m.user_id = auth.uid()
       and m.status = 'active'
       and m.role = 'admin'
       and (
         select count(*) from public.mess_members a
          where a.mess_id = m.mess_id and a.role = 'admin' and a.status = 'active'
       ) <= 1
  loop
    select user_id into v_next
      from public.mess_members
     where mess_id = v_mess and status = 'active' and user_id <> auth.uid()
     order by joined_at
     limit 1;

    if v_next is not null then
      update public.mess_members
         set role = 'admin'
       where mess_id = v_mess and user_id = v_next;
    end if;
  end loop;

  update public.mess_members
     set status = 'left'
   where user_id = auth.uid() and status = 'active';

  update public.member_requests
     set status = 'withdrawn', decided_at = now()
   where user_id = auth.uid() and status = 'pending';

  delete from public.user_blocks where blocker_id = auth.uid() or blocked_id = auth.uid();
  delete from public.pro_requests where user_id = auth.uid();

  if to_regclass('public.push_subscriptions') is not null then
    delete from public.push_subscriptions where user_id = auth.uid();
  end if;

  update public.profiles
     set full_name = 'Former member',
         email = '',
         avatar_url = null,
         avatar_frame = 'ring',
         frame_unlocked_until = null,
         is_pro = false,
         xp_points = 0,
         terms_accepted_at = null,
         deleted_at = now()
   where id = auth.uid();

  -- The anon key cannot delete auth.users, but this security-definer function
  -- runs as the database owner, so it can revoke the identity itself. The
  -- profile stays as a tombstone so the mess's ledger and moderation history
  -- keep pointing at a real row; everything that can sign in is destroyed.
  delete from auth.refresh_tokens where user_id::text = auth.uid()::text;
  delete from auth.sessions where user_id = auth.uid();
  delete from auth.identities where user_id = auth.uid();

  update auth.users
     set email = 'deleted+' || auth.uid() || '@deleted.invalid',
         phone = null,
         encrypted_password = null,
         raw_user_meta_data = '{}'::jsonb,
         raw_app_meta_data = '{}'::jsonb,
         email_confirmed_at = null,
         banned_until = 'infinity',
         updated_at = now()
   where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Keep moderator surfaces live
-- ----------------------------------------------------------------------------
do $$
begin
  begin
    alter publication supabase_realtime add table public.content_reports;
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;
