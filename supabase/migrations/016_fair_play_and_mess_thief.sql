-- 016_fair_play_and_mess_thief.sql — fair game points, two-phone Hand Cricket,
-- player-locked chess, and Mess Thief (চোর-পুলিশ), a 5–7 player hidden-role game.
--
-- Before this, guild points could be farmed alone: one member could play both
-- sides of a chess board, or tap for both cricket players, and claim +25 each
-- time. Now:
--   * A game pays only when at least two different people played it, and a mess
--     is paid for at most five wins per Dhaka day (game_payouts is the ledger).
--   * Chess boards name a White and a Black player. Only they can move, only on
--     their own turn, and only the side that gave mate can claim, after at
--     least ten half-moves ending in '#'. A board with no players still works
--     as a practice board but never pays.
--   * Hand Cricket can run on the server (`mode: 'server'`): each player picks
--     on their own phone, the pick stays hidden in game_secrets until both are
--     in, then the server plays the ball and pays the winner.
--   * Dice Duel is retired: award_game_win no longer pays it.
--   * Mess Thief rooms are created, played and paid only through the thief_*
--     functions. Roles live in thief_roles, which no client can read.
--
-- Older clients keep working: legacy chess and one-phone cricket rooms still
-- open and play, they just stop paying points. Idempotent.

-- ---------------------------------------------------------------------------
-- 0. Game types
alter table public.game_rooms drop constraint if exists game_rooms_game_type_check;
alter table public.game_rooms drop constraint if exists game_rooms_game_type_allowed;
alter table public.game_rooms
  add constraint game_rooms_game_type_allowed
  check (game_type in ('chess', 'dice', 'challenge', 'hand_cricket', 'ludo', 'thief'));

-- ---------------------------------------------------------------------------
-- 1. The payout ledger and the daily cap
create table if not exists public.game_payouts (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes (id) on delete cascade,
  room_id uuid references public.game_rooms (id) on delete set null,
  paid_at timestamptz not null default now()
);
create index if not exists idx_game_payouts_mess on public.game_payouts (mess_id, paid_at desc);
alter table public.game_payouts enable row level security;
-- No policies: only the security-definer functions below read or write it.
revoke all on public.game_payouts from anon, authenticated;

-- Distinct human players named in a room's state.
create or replace function public.game_humans(p_state jsonb, p_type text)
returns integer
language sql
immutable
as $$
  select count(distinct value)::integer
    from jsonb_array_elements_text(
           case
             when p_type = 'chess' then jsonb_build_array(p_state -> 'players' ->> 'w', p_state -> 'players' ->> 'b')
             when p_type = 'thief' then coalesce(p_state -> 'players', '[]'::jsonb)
             else coalesce(p_state -> 'seats', '[]'::jsonb)
           end
         ) as value
   where value is not null and value <> '';
$$;

-- Pays +25 guild points to a mess unless it already had five paid wins today.
create or replace function public.game_pay_mess(p_room uuid, p_mess uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('game_pay:' || p_mess::text));
  select count(*) into v_count
    from public.game_payouts
   where mess_id = p_mess
     and (paid_at at time zone 'Asia/Dhaka')::date = v_today;
  if v_count >= 5 then
    return false;
  end if;
  insert into public.game_payouts (mess_id, room_id) values (p_mess, p_room);
  update public.messes set guild_points = guild_points + 25 where id = p_mess;
  return true;
end;
$$;

revoke all on function public.game_pay_mess(uuid, uuid) from public, anon, authenticated;

-- Paid wins left today for the caller's mess (the Arena shows it).
create or replace function public.game_wins_left()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, 5 - count(*))::integer
    from public.game_payouts payout
   where payout.mess_id = (
           select member.mess_id from public.mess_members member
            where member.user_id = auth.uid() and member.status = 'active'
            order by member.joined_at limit 1
         )
     and (payout.paid_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date;
$$;

revoke all on function public.game_wins_left() from public, anon;
grant execute on function public.game_wins_left() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Claims: chess only, and only by the side that gave mate
create or replace function public.award_game_win(p_room uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_state jsonb;
  v_loser text;
  v_winner_color text;
  v_history jsonb;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'Game room not found';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'Not a member of this mess';
  end if;
  if v_room.points_awarded then
    return;
  end if;
  if v_room.game_type <> 'chess' then
    raise exception 'This game is scored by the server, not by a claim.';
  end if;
  if v_room.winner_user_id is null or v_room.winner_user_id <> auth.uid() then
    raise exception 'Only the winner can claim this game.';
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);

  -- A practice board (no named players, or one person on both sides) closes
  -- without paying.
  if public.game_humans(v_state, 'chess') < 2 then
    update public.game_rooms set status = 'finished', updated_at = now() where id = p_room;
    return;
  end if;

  v_loser := split_part(coalesce(v_state ->> 'fen', ''), ' ', 2);
  v_winner_color := case v_loser when 'w' then 'b' when 'b' then 'w' else '' end;
  if v_winner_color = '' or coalesce(v_state -> 'players' ->> v_winner_color, '') <> auth.uid()::text then
    raise exception 'Only the player who gave checkmate can claim this game.';
  end if;

  v_history := coalesce(v_state -> 'history', '[]'::jsonb);
  if jsonb_typeof(v_history) <> 'array'
     or jsonb_array_length(v_history) < 10
     or right(coalesce(v_history ->> -1, ''), 1) <> '#'
  then
    update public.game_rooms set status = 'finished', updated_at = now() where id = p_room;
    return;
  end if;

  if public.game_pay_mess(p_room, v_room.mess_id) then
    update public.profiles set xp_points = xp_points + 10 where id = auth.uid();
    update public.game_rooms
       set status = 'finished', points_awarded = true, updated_at = now()
     where id = p_room;
  else
    update public.game_rooms set status = 'finished', updated_at = now() where id = p_room;
  end if;
end;
$$;

revoke all on function public.award_game_win(uuid) from public;
grant execute on function public.award_game_win(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. game_finish: Ludo still pays here (the server finished the board); every
--    other game only closes, because its result was written by a browser.
create or replace function public.game_finish(p_room uuid, p_winner uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_state jsonb;
  v_phase text;
  v_seat int;
  v_owner text;
  v_rolls int;
  v_pay_mess uuid;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'That game room does not exist.';
  end if;
  if not public.game_room_player(p_room) then
    raise exception 'You are not part of this match.';
  end if;
  if v_room.points_awarded then
    return;
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);
  v_phase := coalesce(v_state ->> 'phase', '');

  -- Server-run games settle themselves; a browser cannot close them early.
  if v_room.game_type = 'thief'
     or (v_room.game_type = 'hand_cricket' and coalesce(v_state ->> 'mode', '') = 'server')
  then
    return;
  end if;

  if v_room.game_type <> 'ludo' then
    if v_phase <> 'finished' then
      raise exception 'The game state is not finished yet.';
    end if;
    update public.game_rooms
       set status = 'finished',
           winner_user_id = case when p_winner = auth.uid() then p_winner else null end,
           updated_at = now()
     where id = p_room;
    return;
  end if;

  if p_winner is null then
    raise exception 'A Ludo room needs its winning team.';
  end if;
  if p_winner <> auth.uid() then
    raise exception 'Only the winner can claim this game.';
  end if;
  if v_phase <> 'finished' then
    raise exception 'The game state is not finished yet.';
  end if;

  v_pay_mess := v_room.mess_id;
  select case
           when exists (
             select 1 from jsonb_array_elements(challenge.challenger_team) entry
              where entry ->> 'user_id' = p_winner::text
           ) then challenge.challenger_mess_id
           when exists (
             select 1 from jsonb_array_elements(challenge.opponent_team) entry
              where entry ->> 'user_id' = p_winner::text
           ) then challenge.opponent_mess_id
           else v_room.mess_id
         end
    into v_pay_mess
    from public.mess_challenges challenge
   where challenge.room_id = p_room
   limit 1;
  v_pay_mess := coalesce(v_pay_mess, v_room.mess_id);

  if not exists (
    select 1 from public.mess_members
     where mess_id = v_pay_mess and user_id = p_winner and status = 'active'
  ) then
    raise exception 'That player is not on this board.';
  end if;

  v_seat := (v_state ->> 'winnerSeat')::int;
  if v_seat is null or v_seat < 0 or v_seat > 3 then
    raise exception 'The server has not recorded a winning seat.';
  end if;
  v_owner := coalesce(v_state -> 'seats' ->> v_seat, '');
  if v_owner = '' or p_winner::text <> v_owner then
    raise exception 'Only the winning seat can claim this game.';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(coalesce(v_state -> 'tokens', '[]'::jsonb)) element
     where coalesce((element ->> 'seat')::int, -1) = v_seat
       and coalesce((element ->> 'step')::int, -1) <> 56
  ) then
    raise exception 'That team is not home yet.';
  end if;
  v_rolls := coalesce(jsonb_array_length(v_state -> 'rolls'), 0);
  if v_rolls < 8 then
    raise exception 'That game has too few server rolls to score.';
  end if;

  -- Against bots only, the board closes but pays nothing.
  if public.game_humans(v_state, 'ludo') >= 2 and public.game_pay_mess(p_room, v_pay_mess) then
    update public.profiles set xp_points = xp_points + 10 where id = p_winner;
    update public.game_rooms
       set status = 'finished', winner_user_id = p_winner, points_awarded = true, updated_at = now()
     where id = p_room;
  else
    update public.game_rooms
       set status = 'finished', winner_user_id = p_winner, updated_at = now()
     where id = p_room;
  end if;

  update public.mess_challenges
     set status = 'finished', updated_at = now()
   where room_id = p_room;
end;
$$;

revoke all on function public.game_finish(uuid, uuid) from public;
grant execute on function public.game_finish(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The fair-play guard for chess, server cricket and Mess Thief
create or replace function public.game_rooms_guard_fair()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_trusted boolean := coalesce(current_setting('mm.game_rpc', true), '') = 'on' or auth.uid() is null;
  v_players jsonb;
  v_side text;
begin
  if v_trusted then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.game_type = 'thief' then
      raise exception 'Mess Thief rooms are opened by the server.' using errcode = '42501';
    end if;
    if new.game_type = 'hand_cricket' and coalesce(new.state_json ->> 'mode', '') = 'server' then
      raise exception 'Open a two-phone cricket match through the server.' using errcode = '42501';
    end if;
    if new.game_type = 'chess' then
      if new.points_awarded or new.winner_user_id is not null or new.status = 'finished' then
        raise exception 'A new chess board has to start unfinished.' using errcode = '42501';
      end if;
      v_players := new.state_json -> 'players';
      if jsonb_typeof(v_players) = 'object' and exists (
        select 1
          from (values (v_players ->> 'w'), (v_players ->> 'b')) as player(id)
         where player.id is not null
           and not exists (
             select 1 from public.mess_members member
              where member.mess_id = new.mess_id
                and member.user_id::text = player.id
                and member.status = 'active'
           )
      ) then
        raise exception 'Both chess players must be active members of this mess.' using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.game_type is distinct from old.game_type then
    raise exception 'A game room cannot change its game.' using errcode = '42501';
  end if;

  if old.game_type = 'thief'
     or (old.game_type = 'hand_cricket' and coalesce(old.state_json ->> 'mode', '') = 'server')
  then
    if new.state_json is distinct from old.state_json
       or new.status is distinct from old.status
       or new.winner_user_id is distinct from old.winner_user_id
       or new.points_awarded is distinct from old.points_awarded
    then
      raise exception 'This game is run by the server, so the room cannot be edited directly.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if old.game_type = 'chess' then
    if new.points_awarded is distinct from old.points_awarded then
      raise exception 'Chess points are paid by the server.' using errcode = '42501';
    end if;
    v_players := old.state_json -> 'players';
    if jsonb_typeof(v_players) is distinct from 'object' then
      return new; -- a practice board from before players existed
    end if;
    if (new.state_json -> 'players') is distinct from v_players then
      raise exception 'The players on a chess board cannot change.' using errcode = '42501';
    end if;
    if auth.uid()::text not in (coalesce(v_players ->> 'w', ''), coalesce(v_players ->> 'b', '')) then
      raise exception 'Only the two players can play on this board.' using errcode = '42501';
    end if;
    if (new.state_json ->> 'fen') is distinct from (old.state_json ->> 'fen')
       and coalesce(jsonb_array_length(new.state_json -> 'history'), 0) > 0
    then
      v_side := split_part(coalesce(old.state_json ->> 'fen', ''), ' ', 2);
      if coalesce(v_players ->> v_side, '') <> auth.uid()::text then
        raise exception 'It is not your move.' using errcode = '42501';
      end if;
      if jsonb_array_length(new.state_json -> 'history')
         <> coalesce(jsonb_array_length(old.state_json -> 'history'), 0) + 1
      then
        raise exception 'Play one move at a time.' using errcode = '42501';
      end if;
    end if;
    if new.winner_user_id is distinct from old.winner_user_id
       and new.winner_user_id is not null
       and new.winner_user_id <> auth.uid()
    then
      raise exception 'You can only record yourself as the winner.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists game_rooms_fair_guard on public.game_rooms;
create trigger game_rooms_fair_guard
  before insert or update on public.game_rooms
  for each row execute function public.game_rooms_guard_fair();

-- ---------------------------------------------------------------------------
-- 5. Two-phone Hand Cricket
create table if not exists public.game_secrets (
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  slot text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  value integer not null check (value between 1 and 6),
  created_at timestamptz not null default now(),
  primary key (room_id, slot, user_id)
);
alter table public.game_secrets enable row level security;
revoke all on public.game_secrets from anon, authenticated;

-- The caller's active mess, or an error.
create or replace function public.game_my_mess()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mess uuid;
begin
  select mess_id into v_mess
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;
  if v_mess is null then
    raise exception 'Join a mess before opening a game.';
  end if;
  return v_mess;
end;
$$;

revoke all on function public.game_my_mess() from public, anon, authenticated;

create or replace function public.cricket_create(p_seats uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mess uuid;
  v_a uuid := p_seats[1];
  v_b uuid := p_seats[2];
  v_room public.game_rooms%rowtype;
begin
  perform set_config('mm.game_rpc', 'on', true);
  v_mess := public.game_my_mess();

  if v_a is null and v_b is null then
    raise exception 'Pick at least one player.';
  end if;
  if v_a = v_b then
    raise exception 'Pick two different players.';
  end if;
  if exists (
    select 1 from unnest(array[v_a, v_b]) as seat(id)
     where seat.id is not null
       and not exists (
         select 1 from public.mess_members member
          where member.mess_id = v_mess and member.user_id = seat.id and member.status = 'active'
       )
  ) then
    raise exception 'Both players must be active members of your mess.';
  end if;

  insert into public.game_rooms (mess_id, game_type, code, title, state_json, status, created_by)
  values (
    v_mess,
    'hand_cricket',
    upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)),
    'Hand Cricket',
    jsonb_build_object(
      'version', 1,
      'mode', 'server',
      'seats', jsonb_build_array(v_a, v_b),
      'innings', jsonb_build_array(
        jsonb_build_object('batter', 0, 'runs', 0, 'balls', 0, 'out', false),
        jsonb_build_object('batter', 1, 'runs', 0, 'balls', 0, 'out', false)
      ),
      'turn', 0,
      'target', null,
      'ballsLimit', 18,
      'phase', 'playing',
      'last', null,
      'winner', null,
      'picked', jsonb_build_array(false, false)
    ),
    'active',
    auth.uid()
  )
  returning * into v_room;

  return to_jsonb(v_room);
end;
$$;

revoke all on function public.cricket_create(uuid[]) from public, anon;
grant execute on function public.cricket_create(uuid[]) to authenticated;

create or replace function public.cricket_pick(p_room uuid, p_value integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  s jsonb;
  v_uid text := auth.uid()::text;
  v_turn int;
  v_limit int;
  v_bat text;
  v_bowl text;
  v_inn jsonb;
  v_slot text;
  v_bat_val int;
  v_bowl_val int;
  v_out boolean;
  v_runs int;
  v_balls int;
  v_target int;
  v_winner int;
  v_winner_id uuid;
  v_r0 int;
begin
  perform set_config('mm.game_rpc', 'on', true);

  if p_value is null or p_value < 1 or p_value > 6 then
    raise exception 'Pick a number from 1 to 6.';
  end if;

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null or v_room.game_type <> 'hand_cricket' then
    raise exception 'That match does not exist.';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'You are not part of this match.';
  end if;

  s := v_room.state_json;
  if coalesce(s ->> 'mode', '') <> 'server' then
    raise exception 'This match is played on one phone.';
  end if;
  if s ->> 'phase' = 'finished' then
    raise exception 'This match is over.';
  end if;

  v_turn := coalesce((s ->> 'turn')::int, 0);
  v_limit := coalesce((s ->> 'ballsLimit')::int, 18);
  v_bat := s -> 'seats' ->> v_turn;
  v_bowl := s -> 'seats' ->> (1 - v_turn);
  if v_uid is distinct from v_bat and v_uid is distinct from v_bowl then
    raise exception 'Only the two players can pick.';
  end if;

  v_inn := s -> 'innings' -> v_turn;
  v_slot := v_turn::text || ':' || (v_inn ->> 'balls');

  insert into public.game_secrets (room_id, slot, user_id, value)
  values (p_room, v_slot, auth.uid(), p_value)
  on conflict do nothing;
  if not found then
    raise exception 'You already picked for this ball.';
  end if;

  select value into v_bat_val from public.game_secrets
   where room_id = p_room and slot = v_slot and user_id::text = v_bat;
  select value into v_bowl_val from public.game_secrets
   where room_id = p_room and slot = v_slot and user_id::text = v_bowl;
  if v_bat is null then v_bat_val := 1 + floor(random() * 6)::int; end if;
  if v_bowl is null then v_bowl_val := 1 + floor(random() * 6)::int; end if;

  if v_bat_val is null or v_bowl_val is null then
    -- Say who has picked, never what.
    s := jsonb_set(
      s,
      '{picked}',
      jsonb_build_array(
        case when v_turn = 0 then v_bat_val is not null else v_bowl_val is not null end,
        case when v_turn = 1 then v_bat_val is not null else v_bowl_val is not null end
      )
    );
    update public.game_rooms set state_json = s, updated_at = now() where id = p_room;
    return s;
  end if;

  v_out := v_bat_val = v_bowl_val;
  v_runs := coalesce((v_inn ->> 'runs')::int, 0) + case when v_out then 0 else v_bat_val end;
  v_balls := coalesce((v_inn ->> 'balls')::int, 0) + 1;
  v_inn := v_inn || jsonb_build_object(
    'runs', v_runs,
    'balls', v_balls,
    'out', coalesce((v_inn ->> 'out')::boolean, false) or v_out
  );
  s := jsonb_set(s, array['innings', v_turn::text], v_inn);
  s := s || jsonb_build_object(
    'last', jsonb_build_object(
      'batter', v_bat_val,
      'bowler', v_bowl_val,
      'runs', case when v_out then 0 else v_bat_val end,
      'out', v_out
    ),
    'picked', jsonb_build_array(false, false)
  );

  if v_turn = 0 then
    if v_out or v_balls >= v_limit then
      s := s || jsonb_build_object('turn', 1, 'target', v_runs + 1);
    end if;
  else
    v_target := (s ->> 'target')::int;
    if v_out or v_balls >= v_limit or (v_target is not null and v_runs >= v_target) then
      v_r0 := coalesce((s -> 'innings' -> 0 ->> 'runs')::int, 0);
      v_winner := case when v_runs > v_r0 then 1 when v_runs < v_r0 then 0 else null end;
      s := s || jsonb_build_object('phase', 'finished', 'winner', v_winner);
    end if;
  end if;

  if s ->> 'phase' = 'finished' then
    v_winner_id := case when v_winner is null then null else (s -> 'seats' ->> v_winner)::uuid end;
    update public.game_rooms
       set state_json = s, status = 'finished', winner_user_id = v_winner_id, updated_at = now()
     where id = p_room;
    -- Pays only a human beating a different human.
    if v_winner_id is not null
       and public.game_humans(s, 'hand_cricket') >= 2
       and public.game_pay_mess(p_room, v_room.mess_id)
    then
      update public.profiles set xp_points = xp_points + 10 where id = v_winner_id;
      update public.game_rooms set points_awarded = true where id = p_room;
    end if;
  else
    update public.game_rooms set state_json = s, updated_at = now() where id = p_room;
  end if;

  return s;
end;
$$;

revoke all on function public.cricket_pick(uuid, integer) from public, anon;
grant execute on function public.cricket_pick(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Mess Thief (চোর-পুলিশ)
--    5–7 players. One Thief (two at seven), one Police, the rest Mates.
--    Night: everyone alive picks someone (so nobody can tell who acted); the
--    Thief's pick goes hungry and is out, the Police learns whether their pick
--    is a thief. Day: everyone votes, the single top vote is out (a tie spares
--    everyone). Mates win when every thief is out; thieves win when they are at
--    least as many as everyone else.
create table if not exists public.thief_roles (
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('thief', 'police', 'mate')),
  primary key (room_id, user_id)
);
alter table public.thief_roles enable row level security;
revoke all on public.thief_roles from anon, authenticated;

create table if not exists public.thief_actions (
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  round integer not null,
  phase text not null check (phase in ('night', 'day')),
  user_id uuid not null references public.profiles (id) on delete cascade,
  target uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (room_id, round, phase, user_id)
);
alter table public.thief_actions enable row level security;
revoke all on public.thief_actions from anon, authenticated;

create or replace function public.thief_create(p_players uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mess uuid;
  v_n integer := coalesce(array_length(p_players, 1), 0);
  v_thieves integer;
  v_room public.game_rooms%rowtype;
  v_names jsonb;
begin
  perform set_config('mm.game_rpc', 'on', true);
  v_mess := public.game_my_mess();

  if v_n < 5 or v_n > 7 then
    raise exception 'Mess Thief needs 5 to 7 players.';
  end if;
  if (select count(distinct player) from unnest(p_players) player) <> v_n then
    raise exception 'Pick each player once.';
  end if;
  if not (auth.uid() = any (p_players)) then
    raise exception 'Include yourself to host a game.';
  end if;
  if exists (
    select 1 from unnest(p_players) player
     where not exists (
       select 1 from public.mess_members member
        where member.mess_id = v_mess and member.user_id = player and member.status = 'active'
     )
  ) then
    raise exception 'Every player must be an active member of your mess.';
  end if;

  select jsonb_object_agg(member.user_id::text, coalesce(nullif(member.display_name, ''), profile.full_name, 'Mate'))
    into v_names
    from public.mess_members member
    left join public.profiles profile on profile.id = member.user_id
   where member.mess_id = v_mess and member.user_id = any (p_players);

  insert into public.game_rooms (mess_id, game_type, code, title, state_json, status, created_by)
  values (
    v_mess,
    'thief',
    upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)),
    'Mess Thief',
    jsonb_build_object(
      'version', 1,
      'mode', 'server',
      'players', to_jsonb(p_players),
      'names', coalesce(v_names, '{}'::jsonb),
      'alive', to_jsonb(p_players),
      'phase', 'night',
      'round', 1,
      'acted', '[]'::jsonb,
      'log', '[]'::jsonb,
      'winner', null,
      'roles', null,
      'host', auth.uid(),
      'phaseStartedAt', now()
    ),
    'active',
    auth.uid()
  )
  returning * into v_room;

  v_thieves := case when v_n >= 7 then 2 else 1 end;
  insert into public.thief_roles (room_id, user_id, role)
  select v_room.id,
         shuffled.player,
         case
           when shuffled.rn <= v_thieves then 'thief'
           when shuffled.rn = v_thieves + 1 then 'police'
           else 'mate'
         end
    from (
      select player, row_number() over (order by random()) as rn
        from unnest(p_players) player
    ) shuffled;

  return to_jsonb(v_room);
end;
$$;

revoke all on function public.thief_create(uuid[]) from public, anon;
grant execute on function public.thief_create(uuid[]) to authenticated;

-- What the caller alone may know: their role, fellow thieves, police results.
create or replace function public.thief_me(p_room uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_role text;
  v_round integer;
  v_phase text;
begin
  select * into v_room from public.game_rooms where id = p_room;
  if v_room.id is null or v_room.game_type <> 'thief' then
    raise exception 'That game does not exist.';
  end if;
  select role into v_role from public.thief_roles where room_id = p_room and user_id = auth.uid();
  if v_role is null then
    raise exception 'You are not in this game.';
  end if;
  v_round := coalesce((v_room.state_json ->> 'round')::int, 1);
  v_phase := coalesce(v_room.state_json ->> 'phase', 'night');

  return jsonb_build_object(
    'role', v_role,
    'partners', case when v_role = 'thief' then (
        select coalesce(jsonb_agg(user_id), '[]'::jsonb) from public.thief_roles
         where room_id = p_room and role = 'thief' and user_id <> auth.uid()
      ) else '[]'::jsonb end,
    'checks', case when v_role = 'police' then (
        select coalesce(jsonb_agg(jsonb_build_object('round', action.round, 'target', action.target, 'thief', target_role.role = 'thief') order by action.round), '[]'::jsonb)
          from public.thief_actions action
          join public.thief_roles target_role
            on target_role.room_id = action.room_id and target_role.user_id = action.target
         where action.room_id = p_room
           and action.phase = 'night'
           and action.user_id = auth.uid()
           and (action.round < v_round or v_phase <> 'night')
      ) else '[]'::jsonb end,
    'target', (
      select target from public.thief_actions
       where room_id = p_room and round = v_round and phase = v_phase and user_id = auth.uid()
    )
  );
end;
$$;

revoke all on function public.thief_me(uuid) from public, anon;
grant execute on function public.thief_me(uuid) to authenticated;

-- Settles the current phase. Internal: called by thief_act and thief_advance.
create or replace function public.thief_resolve(p_room uuid, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s jsonb := p_state;
  v_phase text := p_state ->> 'phase';
  v_round integer := coalesce((p_state ->> 'round')::int, 1);
  v_log jsonb := coalesce(p_state -> 'log', '[]'::jsonb);
  v_target uuid;
  v_top bigint;
  v_role text;
  v_thieves integer;
  v_others integer;
  v_winner text;
  v_mess uuid;
  v_paid boolean := false;
begin
  if v_phase = 'night' then
    select action.target into v_target
      from public.thief_actions action
      join public.thief_roles role_row on role_row.room_id = action.room_id and role_row.user_id = action.user_id
     where action.room_id = p_room
       and action.round = v_round
       and action.phase = 'night'
       and role_row.role = 'thief'
       and action.target is not null
       and (s -> 'alive') ? action.user_id::text
       and (s -> 'alive') ? action.target::text
     group by action.target
     order by count(*) desc, max(action.created_at) desc
     limit 1;

    if v_target is not null then
      select role into v_role from public.thief_roles where room_id = p_room and user_id = v_target;
      s := jsonb_set(s, '{alive}', (s -> 'alive') - v_target::text);
      v_log := v_log || jsonb_build_array(jsonb_build_object('round', v_round, 'kind', 'hungry', 'user', v_target, 'role', v_role));
    else
      v_log := v_log || jsonb_build_array(jsonb_build_object('round', v_round, 'kind', 'quiet'));
    end if;
    s := s || jsonb_build_object('phase', 'day');
  else
    select action.target, count(*) into v_target, v_top
      from public.thief_actions action
     where action.room_id = p_room
       and action.round = v_round
       and action.phase = 'day'
       and action.target is not null
       and (s -> 'alive') ? action.user_id::text
       and (s -> 'alive') ? action.target::text
     group by action.target
     order by count(*) desc
     limit 1;

    -- A tie at the top spares everyone.
    if v_target is not null and (
      select count(*) from (
        select action.target
          from public.thief_actions action
         where action.room_id = p_room and action.round = v_round and action.phase = 'day'
           and action.target is not null
           and (s -> 'alive') ? action.user_id::text
           and (s -> 'alive') ? action.target::text
         group by action.target
        having count(*) = v_top
      ) tied
    ) > 1 then
      v_target := null;
    end if;

    if v_target is not null then
      select role into v_role from public.thief_roles where room_id = p_room and user_id = v_target;
      s := jsonb_set(s, '{alive}', (s -> 'alive') - v_target::text);
      v_log := v_log || jsonb_build_array(jsonb_build_object('round', v_round, 'kind', 'voted', 'user', v_target, 'role', v_role, 'votes', v_top));
    else
      v_log := v_log || jsonb_build_array(jsonb_build_object('round', v_round, 'kind', 'novote'));
    end if;
    s := s || jsonb_build_object('phase', 'night', 'round', v_round + 1);
  end if;

  s := s || jsonb_build_object('log', v_log, 'acted', '[]'::jsonb, 'phaseStartedAt', now());

  select count(*) filter (where role = 'thief'), count(*) filter (where role <> 'thief')
    into v_thieves, v_others
    from public.thief_roles
   where room_id = p_room and (s -> 'alive') ? user_id::text;

  if v_thieves = 0 then
    v_winner := 'mates';
  elsif v_thieves >= v_others then
    v_winner := 'thieves';
  end if;

  if v_winner is not null then
    s := s || jsonb_build_object(
      'phase', 'finished',
      'winner', v_winner,
      'roles', (select jsonb_object_agg(user_id::text, role) from public.thief_roles where room_id = p_room)
    );
    select mess_id into v_mess from public.game_rooms where id = p_room;
    v_paid := public.game_pay_mess(p_room, v_mess);
    if v_paid then
      update public.profiles
         set xp_points = xp_points + 10
       where id in (
         select user_id from public.thief_roles
          where room_id = p_room
            and ((v_winner = 'thieves' and role = 'thief') or (v_winner = 'mates' and role <> 'thief'))
       );
    end if;
    s := s || jsonb_build_object('paid', v_paid);
  end if;

  return s;
end;
$$;

revoke all on function public.thief_resolve(uuid, jsonb) from public, anon, authenticated;

create or replace function public.thief_act(p_room uuid, p_target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  s jsonb;
  v_uid uuid := auth.uid();
  v_role text;
  v_phase text;
  v_round integer;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null or v_room.game_type <> 'thief' then
    raise exception 'That game does not exist.';
  end if;
  s := v_room.state_json;
  v_phase := s ->> 'phase';
  v_round := coalesce((s ->> 'round')::int, 1);
  if v_phase not in ('night', 'day') then
    raise exception 'This game is over.';
  end if;
  select role into v_role from public.thief_roles where room_id = p_room and user_id = v_uid;
  if v_role is null then
    raise exception 'You are not in this game.';
  end if;
  if not ((s -> 'alive') ? v_uid::text) then
    raise exception 'You are out of this round — watch the others.';
  end if;

  if p_target is not null then
    if not ((s -> 'alive') ? p_target::text) then
      raise exception 'Pick someone who is still in the game.';
    end if;
    if p_target = v_uid then
      raise exception 'Pick someone other than yourself.';
    end if;
    if v_phase = 'night' and v_role = 'thief' and exists (
      select 1 from public.thief_roles where room_id = p_room and user_id = p_target and role = 'thief'
    ) then
      raise exception 'That one is on your side.';
    end if;
  elsif v_phase = 'night' and v_role <> 'mate' then
    raise exception 'Pick a player.';
  end if;

  insert into public.thief_actions (room_id, round, phase, user_id, target)
  values (p_room, v_round, v_phase, v_uid, p_target)
  on conflict (room_id, round, phase, user_id)
  do update set target = excluded.target, created_at = now();

  if not ((s -> 'acted') ? v_uid::text) then
    s := jsonb_set(s, '{acted}', coalesce(s -> 'acted', '[]'::jsonb) || to_jsonb(v_uid::text));
  end if;

  if jsonb_array_length(s -> 'acted') >= jsonb_array_length(s -> 'alive') then
    s := public.thief_resolve(p_room, s);
  end if;

  update public.game_rooms
     set state_json = s,
         status = case when s ->> 'phase' = 'finished' then 'finished' else 'active' end,
         points_awarded = coalesce((s ->> 'paid')::boolean, false),
         updated_at = now()
   where id = p_room;
  return s;
end;
$$;

revoke all on function public.thief_act(uuid, uuid) from public, anon;
grant execute on function public.thief_act(uuid, uuid) to authenticated;

-- The host can move a stuck phase on after 90 seconds; whoever has not picked
-- simply misses the turn.
create or replace function public.thief_advance(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  s jsonb;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null or v_room.game_type <> 'thief' then
    raise exception 'That game does not exist.';
  end if;
  s := v_room.state_json;
  if s ->> 'phase' not in ('night', 'day') then
    raise exception 'This game is over.';
  end if;
  if coalesce(s ->> 'host', '') <> auth.uid()::text then
    raise exception 'Only the host can hurry the game along.';
  end if;
  if now() - coalesce((s ->> 'phaseStartedAt')::timestamptz, now()) < interval '90 seconds' then
    raise exception 'Give everyone a minute and a half first.';
  end if;

  s := public.thief_resolve(p_room, s);
  update public.game_rooms
     set state_json = s,
         status = case when s ->> 'phase' = 'finished' then 'finished' else 'active' end,
         points_awarded = coalesce((s ->> 'paid')::boolean, false),
         updated_at = now()
   where id = p_room;
  return s;
end;
$$;

revoke all on function public.thief_advance(uuid) from public, anon;
grant execute on function public.thief_advance(uuid) to authenticated;
