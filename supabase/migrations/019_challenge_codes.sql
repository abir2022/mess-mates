-- 019: mess-vs-mess challenge codes.
--
-- Before this, a challenger typed the rival mess's own join code, which handed
-- that join code around outside the mess. Now the challenger opens a challenge
-- and gets a code of its own:
--   * six characters, no look-alikes (0/O, 1/I), shared as a code or a link;
--   * good for 24 hours and for one accept, then it is spent;
--   * the rival picks a team of two from their own mess and accepts, which
--     opens the shared Ludo board for both messes at once;
--   * the challenger (or a manager of that mess) can cancel it while it waits.
-- Expiry needs no cron job: a code past `expires_at` cannot be accepted, and
-- `my_challenges()` reports it as expired.
--
-- Idempotent. The client keeps the old invite-code flow until this has run.

alter table public.mess_challenges alter column opponent_mess_id drop not null;

alter table public.mess_challenges
  add column if not exists expires_at timestamptz not null default (now() + interval '24 hours');

alter table public.mess_challenges drop constraint if exists mess_challenges_status_check;
alter table public.mess_challenges
  add constraint mess_challenges_status_check
  check (status in ('open', 'active', 'declined', 'finished', 'expired', 'cancelled'));

create index if not exists idx_mess_challenges_open_code
  on public.mess_challenges (code) where status = 'open';

-- Both messes hear about an accept at once.
do $$
begin
  begin
    alter publication supabase_realtime add table public.mess_challenges;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
  alter table public.mess_challenges replica identity full;
end $$;

-- ---------------------------------------------------------------------------
-- Shared shape for every function below.
-- ---------------------------------------------------------------------------
create or replace function public.challenge_json(p_challenge public.mess_challenges)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_challenge.id,
    'code', p_challenge.code,
    'game_type', p_challenge.game_type,
    'status', case
                when p_challenge.status = 'open' and p_challenge.expires_at <= now() then 'expired'
                else p_challenge.status
              end,
    'challenger_mess_id', p_challenge.challenger_mess_id,
    'challenger_mess_name', (select name from public.messes where id = p_challenge.challenger_mess_id),
    'challenger_team', p_challenge.challenger_team,
    'opponent_mess_id', p_challenge.opponent_mess_id,
    'opponent_mess_name', (select name from public.messes where id = p_challenge.opponent_mess_id),
    'opponent_team', p_challenge.opponent_team,
    'created_by', p_challenge.created_by,
    'created_at', p_challenge.created_at,
    'expires_at', p_challenge.expires_at
  );
$$;

revoke all on function public.challenge_json(public.mess_challenges) from public;

-- ---------------------------------------------------------------------------
-- Open a challenge: no rival yet, just a code to hand over.
-- ---------------------------------------------------------------------------
create or replace function public.challenge_open(p_mess uuid, p_team uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_try int := 0;
  v_team jsonb;
  v_challenge public.mess_challenges%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  if not exists (
    select 1 from public.mess_members
     where mess_id = p_mess and user_id = auth.uid() and status = 'active'
  ) then
    raise exception 'Only an active member can challenge for this mess.';
  end if;

  if coalesce(array_length(p_team, 1), 0) <> 2
     or (select count(distinct entry) from unnest(p_team) entry) <> 2
  then
    raise exception 'Pick exactly two different mates for your team.';
  end if;
  if exists (
    select 1 from unnest(p_team) entry
     where not exists (
       select 1 from public.mess_members mate
        where mate.mess_id = p_mess and mate.user_id = entry and mate.status = 'active'
     )
  ) then
    raise exception 'Every player on your team must be an active member of your own mess.';
  end if;

  -- A few waiting codes per mess at most keeps the list honest.
  if (
    select count(*) from public.mess_challenges
     where challenger_mess_id = p_mess and status = 'open' and expires_at > now()
  ) >= 3 then
    raise exception 'Your mess already has three challenges waiting. Cancel one first.';
  end if;

  v_team := public.challenge_team(p_team, p_mess);

  loop
    v_try := v_try + 1;
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.mess_challenges where code = v_code);
    if v_try > 20 then
      raise exception 'Could not make a fresh code. Try again.';
    end if;
  end loop;

  insert into public.mess_challenges (
    code, game_type, challenger_mess_id, challenger_team, opponent_mess_id,
    created_by, expires_at
  ) values (
    v_code, 'ludo', p_mess, v_team, null, auth.uid(), now() + interval '24 hours'
  )
  returning * into v_challenge;

  return public.challenge_json(v_challenge);
end;
$$;

revoke all on function public.challenge_open(uuid, uuid[]) from public;
grant execute on function public.challenge_open(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Look before accepting: who is asking, and how long is left. The code is the
-- secret, so anyone signed in who holds it may read this much.
-- ---------------------------------------------------------------------------
create or replace function public.challenge_peek(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_challenge public.mess_challenges%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  select * into v_challenge
    from public.mess_challenges
   where code = upper(btrim(coalesce(p_code, '')));
  if v_challenge.id is null then
    raise exception 'No challenge uses that code.';
  end if;
  return public.challenge_json(v_challenge) - 'opponent_team' - 'created_by';
end;
$$;

revoke all on function public.challenge_peek(text) from public;
grant execute on function public.challenge_peek(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Accept by code. Single use: the row leaves 'open' in the same call.
-- ---------------------------------------------------------------------------
create or replace function public.challenge_accept_code(p_code text, p_mess uuid, p_team uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_challenge public.mess_challenges%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;

  select * into v_challenge
    from public.mess_challenges
   where code = upper(btrim(coalesce(p_code, '')))
   for update;
  if v_challenge.id is null then
    raise exception 'No challenge uses that code.';
  end if;
  if v_challenge.status = 'cancelled' then
    raise exception 'The other mess cancelled this challenge.';
  end if;
  if v_challenge.status <> 'open' then
    raise exception 'This challenge code was already used.';
  end if;
  if v_challenge.expires_at <= now() then
    raise exception 'This challenge code has expired. Ask for a new one.';
  end if;
  if v_challenge.opponent_mess_id is not null and v_challenge.opponent_mess_id <> p_mess then
    raise exception 'This challenge was sent to a different mess.';
  end if;
  if p_mess = v_challenge.challenger_mess_id then
    raise exception 'You cannot accept your own mess''s challenge. Send the code to the rival mess.';
  end if;
  if not exists (
    select 1 from public.mess_members
     where mess_id = p_mess and user_id = auth.uid() and status = 'active'
  ) then
    raise exception 'Only an active member can accept for this mess.';
  end if;

  update public.mess_challenges
     set opponent_mess_id = p_mess, updated_at = now()
   where id = v_challenge.id;

  -- The 012 accept checks both rosters, builds the 2v2 board and marks the
  -- challenge active. Any error there rolls the opponent back out as well.
  return public.accept_mess_challenge(v_challenge.id, p_team);
end;
$$;

revoke all on function public.challenge_accept_code(text, uuid, uuid[]) from public;
grant execute on function public.challenge_accept_code(text, uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Cancel a waiting challenge: whoever opened it, or a manager of that mess.
-- ---------------------------------------------------------------------------
create or replace function public.challenge_cancel(p_challenge uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_challenge public.mess_challenges%rowtype;
begin
  select * into v_challenge from public.mess_challenges where id = p_challenge for update;
  if v_challenge.id is null then
    raise exception 'That challenge does not exist.';
  end if;
  if v_challenge.created_by is distinct from auth.uid()
     and not public.can_manage_mess(v_challenge.challenger_mess_id)
  then
    raise exception 'Only whoever opened the challenge, or a manager, can cancel it.';
  end if;
  if v_challenge.status <> 'open' then
    raise exception 'That challenge is no longer waiting.';
  end if;
  update public.mess_challenges
     set status = 'cancelled', updated_at = now()
   where id = p_challenge;
end;
$$;

revoke all on function public.challenge_cancel(uuid) from public;
grant execute on function public.challenge_cancel(uuid) to authenticated;

-- An old targeted challenge cannot be accepted after its 24 hours either.
create or replace function public.challenge_guard_expiry()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'open' and new.status = 'active' and old.expires_at <= now() then
    raise exception 'This challenge has expired. Ask for a new one.';
  end if;
  return new;
end;
$$;

drop trigger if exists mess_challenges_guard_expiry on public.mess_challenges;
create trigger mess_challenges_guard_expiry
  before update on public.mess_challenges
  for each row execute function public.challenge_guard_expiry();

-- ---------------------------------------------------------------------------
-- The list both sides see: now with expiry, and without cancelled rows or
-- codes that ran out more than a day ago.
-- ---------------------------------------------------------------------------
create or replace function public.my_challenges()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(entry order by entry ->> 'created_at' desc), '[]'::jsonb)
    into v_result
    from (
      select public.challenge_json(challenge) || jsonb_build_object(
               'room', case when room.id is null then null else jsonb_build_object(
                 'id', room.id,
                 'mess_id', room.mess_id,
                 'game_type', room.game_type,
                 'code', room.code,
                 'state', room.state_json,
                 'status', room.status,
                 'winner_user_id', room.winner_user_id,
                 'points_awarded', room.points_awarded,
                 'created_by', room.created_by,
                 'created_at', room.created_at,
                 'updated_at', room.updated_at
               ) end
             ) as entry
        from public.mess_challenges challenge
        left join public.game_rooms room on room.id = challenge.room_id
       where (public.is_mess_member(challenge.challenger_mess_id)
              or (challenge.opponent_mess_id is not null
                  and public.is_mess_member(challenge.opponent_mess_id)))
         and challenge.status not in ('declined', 'cancelled')
         and not (challenge.status in ('open', 'expired')
                  and challenge.expires_at < now() - interval '1 day')
       order by challenge.created_at desc
       limit 30
    ) rows;

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

revoke all on function public.my_challenges() from public;
grant execute on function public.my_challenges() to authenticated;
