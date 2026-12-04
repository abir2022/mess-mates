-- 018_game_lobbies.sql — game lobbies, invites and join codes.
--
-- Before this the host picked every player and the board started at once,
-- whether or not those mates wanted to play. Now a game starts as a lobby:
--   * `game_lobbies` holds the game, who is seated (host first), how many may
--     sit, who can join ('mess' = anyone in the mess, 'invite' = only people
--     invited or holding the code), a six-character code and a 30-minute life.
--   * `game_invites` tells a mate they were asked. The app shows them in the
--     bell; nobody is seated without saying yes.
--   * `lobby_create`, `lobby_join` (by id or code), `lobby_invite`,
--     `lobby_decline`, `lobby_leave` (the host leaving cancels it) and
--     `lobby_start` (host only) are the only way to write either table.
--     Starting builds the real room through the same rules as before: Ludo and
--     chess are inserted here, cricket and Mess Thief go through
--     `cricket_create` / `thief_create` (016). Empty Ludo and cricket seats
--     become bots; chess needs two players and Mess Thief five.
-- Points are untouched: fair play (016) still decides what pays. Idempotent.

create table if not exists public.game_lobbies (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes (id) on delete cascade,
  game_type text not null check (game_type in ('ludo', 'hand_cricket', 'chess', 'thief')),
  mode text not null default 'squad' check (mode in ('duo', 'squad')),
  visibility text not null default 'mess' check (visibility in ('mess', 'invite')),
  host_id uuid not null references public.profiles (id) on delete cascade,
  players uuid[] not null default '{}',
  max_players integer not null,
  min_players integer not null,
  code text not null,
  status text not null default 'open' check (status in ('open', 'started', 'cancelled', 'expired')),
  room_id uuid references public.game_rooms (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes'
);
create index if not exists idx_game_lobbies_mess on public.game_lobbies (mess_id, status, updated_at desc);
create unique index if not exists idx_game_lobbies_open_code on public.game_lobbies (code) where status = 'open';

create table if not exists public.game_invites (
  id uuid primary key default gen_random_uuid(),
  lobby_id uuid not null references public.game_lobbies (id) on delete cascade,
  mess_id uuid not null references public.messes (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (lobby_id, to_user)
);
create index if not exists idx_game_invites_to on public.game_invites (to_user, status);

alter table public.game_lobbies enable row level security;
alter table public.game_invites enable row level security;

-- Read only. Every write goes through the functions below.
drop policy if exists game_lobbies_select on public.game_lobbies;
create policy game_lobbies_select on public.game_lobbies for select
  using (public.is_mess_member(mess_id));

drop policy if exists game_invites_select on public.game_invites;
create policy game_invites_select on public.game_invites for select
  using (to_user = auth.uid() or from_user = auth.uid());

-- Live updates, so a seat filling or an invite arriving shows at once.
do $$
declare
  t text;
begin
  foreach t in array array['game_lobbies', 'game_invites'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Helpers

create or replace function public.lobby_is_active_member(p_mess uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.mess_members
     where mess_id = p_mess and user_id = p_user and status = 'active'
  );
$$;

-- Marks this mess's lobbies that ran out of time, and their invites.
create or replace function public.lobby_expire(p_mess uuid)
returns void
language sql
security definer
set search_path = public
as $$
  with gone as (
    update public.game_lobbies
       set status = 'expired', updated_at = now()
     where mess_id = p_mess and status = 'open' and expires_at < now()
    returning id
  )
  update public.game_invites
     set status = 'expired', responded_at = now()
   where status = 'pending' and lobby_id in (select id from gone);
$$;

create or replace function public.lobby_seats(p_game text, p_mode text)
returns integer[]
language sql
immutable
as $$
  -- {max, min}
  select case
    when p_game = 'ludo' and p_mode = 'duo' then array[2, 1]
    when p_game = 'ludo' then array[4, 1]
    when p_game = 'hand_cricket' then array[2, 1]
    when p_game = 'chess' then array[2, 2]
    when p_game = 'thief' then array[7, 5]
  end;
$$;

-- Adds invites for active members of the lobby's mess who are not seated yet.
create or replace function public.lobby_add_invites(p_lobby public.game_lobbies, p_users uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_user uuid;
begin
  if p_users is null then
    return 0;
  end if;
  if coalesce(array_length(p_users, 1), 0) > 12 then
    raise exception 'Invite at most twelve mates at a time.';
  end if;
  foreach v_user in array p_users loop
    continue when v_user is null or v_user = any (p_lobby.players);
    if not public.lobby_is_active_member(p_lobby.mess_id, v_user) then
      raise exception 'You can only invite active members of your mess.';
    end if;
    insert into public.game_invites (lobby_id, mess_id, from_user, to_user)
    values (p_lobby.id, p_lobby.mess_id, auth.uid(), v_user)
    on conflict (lobby_id, to_user) do update
      set status = 'pending', from_user = excluded.from_user, created_at = now(), responded_at = null
      where public.game_invites.status <> 'accepted';
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.lobby_add_invites(public.game_lobbies, uuid[]) from public, anon, authenticated;
revoke all on function public.lobby_expire(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Open a lobby. The host sits first.
create or replace function public.lobby_create(
  p_mess uuid,
  p_game text,
  p_mode text,
  p_visibility text,
  p_invite uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_size integer[];
  v_code text;
  v_lobby public.game_lobbies%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  if not public.lobby_is_active_member(p_mess, auth.uid()) then
    raise exception 'Join this mess before opening a game.';
  end if;
  v_size := public.lobby_seats(p_game, coalesce(p_mode, 'squad'));
  if v_size is null then
    raise exception 'That game cannot open a lobby.';
  end if;
  if coalesce(p_visibility, 'mess') not in ('mess', 'invite') then
    raise exception 'Choose who can join.';
  end if;

  perform public.lobby_expire(p_mess);
  if exists (
    select 1 from public.game_lobbies
     where mess_id = p_mess and host_id = auth.uid() and game_type = p_game and status = 'open'
  ) then
    raise exception 'You already have an open lobby for this game. Start it or cancel it first.';
  end if;

  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from public.game_lobbies where code = v_code and status = 'open');
  end loop;

  insert into public.game_lobbies (mess_id, game_type, mode, visibility, host_id, players, max_players, min_players, code)
  values (
    p_mess, p_game, case when p_game = 'ludo' then coalesce(p_mode, 'squad') else 'squad' end,
    coalesce(p_visibility, 'mess'), auth.uid(), array[auth.uid()], v_size[1], v_size[2], v_code
  )
  returning * into v_lobby;

  perform public.lobby_add_invites(v_lobby, p_invite);
  return to_jsonb(v_lobby);
end;
$$;

-- ---------------------------------------------------------------------------
-- Take a seat, by lobby id (from the list or an invite) or by code.
create or replace function public.lobby_join(p_lobby uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lobby public.game_lobbies%rowtype;
  v_invited boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;

  if p_lobby is not null then
    select * into v_lobby from public.game_lobbies where id = p_lobby for update;
  else
    select * into v_lobby from public.game_lobbies
     where code = upper(trim(coalesce(p_code, ''))) and status = 'open'
     order by created_at desc limit 1
     for update;
  end if;
  if v_lobby.id is null then
    raise exception 'No open game with that code.';
  end if;
  if not public.lobby_is_active_member(v_lobby.mess_id, auth.uid()) then
    raise exception 'This game belongs to another mess.';
  end if;
  if v_lobby.status = 'open' and v_lobby.expires_at < now() then
    perform public.lobby_expire(v_lobby.mess_id);
    raise exception 'This lobby has closed.';
  end if;
  if v_lobby.status <> 'open' then
    raise exception 'This lobby has closed.';
  end if;
  if auth.uid() = any (v_lobby.players) then
    return to_jsonb(v_lobby);
  end if;

  v_invited := exists (
    select 1 from public.game_invites
     where lobby_id = v_lobby.id and to_user = auth.uid() and status = 'pending'
  );
  -- The code is an invitation in itself.
  if v_lobby.visibility = 'invite' and not v_invited and p_code is null then
    raise exception 'This game is invite-only. Ask the host for the code.';
  end if;
  if coalesce(array_length(v_lobby.players, 1), 0) >= v_lobby.max_players then
    raise exception 'This lobby is full.';
  end if;

  update public.game_lobbies
     set players = players || auth.uid(), updated_at = now()
   where id = v_lobby.id
   returning * into v_lobby;
  update public.game_invites
     set status = 'accepted', responded_at = now()
   where lobby_id = v_lobby.id and to_user = auth.uid();
  return to_jsonb(v_lobby);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.lobby_invite(p_lobby uuid, p_users uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lobby public.game_lobbies%rowtype;
begin
  select * into v_lobby from public.game_lobbies where id = p_lobby for update;
  if v_lobby.id is null or v_lobby.status <> 'open' or v_lobby.expires_at < now() then
    raise exception 'This lobby has closed.';
  end if;
  if not (auth.uid() = any (v_lobby.players)) then
    raise exception 'Only players in the lobby can invite.';
  end if;
  return public.lobby_add_invites(v_lobby, p_users);
end;
$$;

create or replace function public.lobby_decline(p_invite uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.game_invites
     set status = 'declined', responded_at = now()
   where id = p_invite and to_user = auth.uid() and status = 'pending';
$$;

-- A player gets up; the host leaving cancels the lobby for everyone.
create or replace function public.lobby_leave(p_lobby uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lobby public.game_lobbies%rowtype;
begin
  select * into v_lobby from public.game_lobbies where id = p_lobby for update;
  if v_lobby.id is null then
    raise exception 'Lobby not found.';
  end if;
  if v_lobby.status <> 'open' then
    return to_jsonb(v_lobby);
  end if;
  if v_lobby.host_id = auth.uid() then
    update public.game_lobbies set status = 'cancelled', updated_at = now()
     where id = p_lobby returning * into v_lobby;
    update public.game_invites set status = 'expired', responded_at = now()
     where lobby_id = p_lobby and status = 'pending';
  elsif auth.uid() = any (v_lobby.players) then
    update public.game_lobbies set players = array_remove(players, auth.uid()), updated_at = now()
     where id = p_lobby returning * into v_lobby;
  else
    raise exception 'You are not in this lobby.';
  end if;
  return to_jsonb(v_lobby);
end;
$$;

-- ---------------------------------------------------------------------------
-- The host starts the game. Returns the new game room.
create or replace function public.lobby_start(p_lobby uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lobby public.game_lobbies%rowtype;
  v_room public.game_rooms%rowtype;
  v_p uuid[];
  v_n integer;
  v_seats jsonb;
  v_made jsonb;
begin
  select * into v_lobby from public.game_lobbies where id = p_lobby for update;
  if v_lobby.id is null then
    raise exception 'Lobby not found.';
  end if;
  if v_lobby.host_id is distinct from auth.uid() then
    raise exception 'Only the host can start the game.';
  end if;
  if v_lobby.status <> 'open' or v_lobby.expires_at < now() then
    raise exception 'This lobby has closed.';
  end if;

  -- Anyone who has since left the mess loses their seat.
  select coalesce(array_agg(player order by ord), '{}') into v_p
    from unnest(v_lobby.players) with ordinality as seat(player, ord)
   where public.lobby_is_active_member(v_lobby.mess_id, player);
  v_n := coalesce(array_length(v_p, 1), 0);
  if v_n < v_lobby.min_players then
    raise exception 'Not enough players yet.';
  end if;

  perform set_config('mm.game_rpc', 'on', true);

  if v_lobby.game_type = 'ludo' then
    v_seats := case
      when v_lobby.mode = 'duo' then jsonb_build_array(v_p[1], v_p[2], v_p[1], v_p[2])
      else jsonb_build_array(v_p[1], v_p[2], v_p[3], v_p[4])
    end;
    insert into public.game_rooms (mess_id, game_type, code, title, state_json, status, created_by)
    values (
      v_lobby.mess_id, 'ludo', v_lobby.code, 'Mess Ludo',
      jsonb_build_object(
        'version', 1,
        'seats', v_seats,
        'tokens', (
          select jsonb_agg(jsonb_build_object('id', format('s%st%s', seat, idx), 'seat', seat, 'step', -1) order by seat, idx)
            from generate_series(0, 3) seat, generate_series(0, 3) idx
        ),
        'turn', 0, 'dice', null, 'seq', 0, 'rolls', '[]'::jsonb,
        'phase', 'playing', 'winnerSeat', null, 'winnerTeam', null
      ),
      'active', auth.uid()
    )
    returning * into v_room;

  elsif v_lobby.game_type = 'chess' then
    insert into public.game_rooms (mess_id, game_type, code, title, state_json, status, created_by)
    values (
      v_lobby.mess_id, 'chess', v_lobby.code, 'Mess Chess',
      jsonb_build_object(
        'fen', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        'history', '[]'::jsonb,
        'lastMove', null,
        'players', jsonb_build_object('w', v_p[1], 'b', v_p[2])
      ),
      'active', auth.uid()
    )
    returning * into v_room;

  elsif v_lobby.game_type = 'hand_cricket' then
    v_made := public.cricket_create(array[v_p[1], v_p[2]]);
    select * into v_room from public.game_rooms where id = (v_made ->> 'id')::uuid;

  else
    v_made := public.thief_create(v_p);
    select * into v_room from public.game_rooms where id = (v_made ->> 'id')::uuid;
  end if;

  update public.game_lobbies
     set status = 'started', room_id = v_room.id, players = v_p, updated_at = now()
   where id = p_lobby;
  update public.game_invites set status = 'expired', responded_at = now()
   where lobby_id = p_lobby and status = 'pending';

  return to_jsonb(v_room);
end;
$$;

revoke all on function public.lobby_create(uuid, text, text, text, uuid[]) from public, anon;
revoke all on function public.lobby_join(uuid, text) from public, anon;
revoke all on function public.lobby_invite(uuid, uuid[]) from public, anon;
revoke all on function public.lobby_decline(uuid) from public, anon;
revoke all on function public.lobby_leave(uuid) from public, anon;
revoke all on function public.lobby_start(uuid) from public, anon;
grant execute on function public.lobby_create(uuid, text, text, text, uuid[]) to authenticated;
grant execute on function public.lobby_join(uuid, text) to authenticated;
grant execute on function public.lobby_invite(uuid, uuid[]) to authenticated;
grant execute on function public.lobby_decline(uuid) to authenticated;
grant execute on function public.lobby_leave(uuid) to authenticated;
grant execute on function public.lobby_start(uuid) to authenticated;
