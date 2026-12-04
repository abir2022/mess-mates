-- 017_game_room_cleanup.sql — boards that end on their own, and a way out.
--
-- Before this a game room only ended when somebody won, so the Arena filled up
-- with boards nobody would ever finish. Now:
--   * `game_rooms.closed_reason` says why a board ended without a normal win:
--     'expired' (never started), 'abandoned' (nobody moved for too long),
--     'resigned' (a player gave up), 'left' (the last human left, or the host
--     ended it) or 'closed' (its opener or a manager took it down).
--   * `game_tidy()` closes the caller's mess boards that went quiet. There is no
--     cron job: the app calls it when the Arena opens, so it works as soon as
--     this file has run. The thresholds match `src/lib/games/rooms.ts`.
--   * `game_leave(room)` lets a player leave. In Ludo their seats become bots;
--     in chess and cricket leaving a started game resigns it. A Mess Thief game
--     can only be ended by its host. The opener or a manager may close any
--     board they are not playing on.
-- A closed board never pays: nothing here touches points. Idempotent.

alter table public.game_rooms add column if not exists closed_reason text;
alter table public.game_rooms drop constraint if exists game_rooms_closed_reason_allowed;
alter table public.game_rooms
  add constraint game_rooms_closed_reason_allowed
  check (closed_reason is null or closed_reason in ('expired', 'abandoned', 'resigned', 'left', 'closed'));

create index if not exists idx_games_mess_status on public.game_rooms (mess_id, status, updated_at desc);

-- ---------------------------------------------------------------------------
-- Has anyone made a move yet?
create or replace function public.game_started(p_type text, p_state jsonb)
returns boolean
language sql
immutable
as $$
  select case
    when p_type = 'ludo' then coalesce(jsonb_array_length(p_state -> 'rolls'), 0) > 0
    when p_type in ('chess', 'challenge') then coalesce(jsonb_array_length(p_state -> 'history'), 0) > 0
    when p_type = 'hand_cricket' then coalesce((p_state -> 'innings' -> 0 ->> 'balls')::int, 0) > 0
    -- Mess Thief deals roles and starts the night the moment it opens.
    else true
  end;
$$;

-- The state a closed board is left in, so no game function will take a move.
create or replace function public.game_closed_state(p_type text, p_state jsonb, p_winner_seat integer)
returns jsonb
language sql
immutable
as $$
  select case
    when p_type in ('ludo', 'hand_cricket', 'thief') then
      p_state
      || jsonb_build_object('phase', 'finished', 'dice', null)
      || case
           when p_type = 'hand_cricket' then jsonb_build_object('winner', p_winner_seat)
           else '{}'::jsonb
         end
    else p_state
  end;
$$;

-- ---------------------------------------------------------------------------
-- Close the caller's boards that went quiet. Returns how many it closed.
create or replace function public.game_tidy()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_reason text;
  v_idle interval;
  v_count integer := 0;
begin
  if auth.uid() is null then
    return 0;
  end if;
  perform set_config('mm.game_rpc', 'on', true);

  for v_room in
    select * from public.game_rooms room
     where room.status <> 'finished'
       and public.is_mess_member(room.mess_id)
       and room.game_type <> 'dice'
       for update skip locked
  loop
    v_reason := null;
    -- (A CASE inside an IF condition would end the condition at its first THEN.)
    v_idle := case
      when v_room.game_type in ('chess', 'challenge') then interval '72 hours'
      when v_room.game_type = 'thief' then interval '6 hours'
      else interval '24 hours'
    end;
    if not public.game_started(v_room.game_type, v_room.state_json) then
      if v_room.updated_at < now() - interval '2 hours' then
        v_reason := 'expired';
      end if;
    elsif v_room.updated_at < now() - v_idle then
      v_reason := 'abandoned';
    end if;

    if v_reason is not null then
      update public.game_rooms
         set status = 'finished',
             closed_reason = v_reason,
             state_json = public.game_closed_state(v_room.game_type, v_room.state_json, null),
             updated_at = now()
       where id = v_room.id;
      update public.mess_challenges
         set status = 'finished'
       where room_id = v_room.id and status = 'active';
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.game_tidy() from public, anon;
grant execute on function public.game_tidy() to authenticated;

-- ---------------------------------------------------------------------------
-- Leave a board, resign it, or close it. Returns the room as it now stands.
create or replace function public.game_leave(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_me text := auth.uid()::text;
  v_state jsonb;
  v_seats jsonb;
  v_players jsonb;
  v_seated boolean := false;
  v_started boolean;
  v_other text;
  v_other_seat integer;
  v_humans integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'Game room not found';
  end if;
  if not public.game_room_player(p_room) then
    raise exception 'Not a member of this mess';
  end if;
  if v_room.status = 'finished' then
    return to_jsonb(v_room);
  end if;

  v_state := v_room.state_json;
  v_started := public.game_started(v_room.game_type, v_state);

  if v_room.game_type in ('chess', 'challenge') then
    v_players := v_state -> 'players';
    v_seated := jsonb_typeof(v_players) = 'object'
                and v_me in (coalesce(v_players ->> 'w', ''), coalesce(v_players ->> 'b', ''));
  elsif v_room.game_type = 'thief' then
    v_seated := coalesce(v_state -> 'players', '[]'::jsonb) ? v_me;
  else
    v_seated := coalesce(v_state -> 'seats', '[]'::jsonb) ? v_me;
  end if;

  if not v_seated then
    if v_room.created_by is distinct from auth.uid() and not public.can_manage_mess(v_room.mess_id) then
      raise exception 'Only the players, the opener or a manager can close this board.';
    end if;
    update public.game_rooms
       set status = 'finished', closed_reason = 'closed',
           state_json = public.game_closed_state(v_room.game_type, v_state, null), updated_at = now()
     where id = p_room
     returning * into v_room;

  elsif v_room.game_type = 'ludo' then
    -- Every seat this player held becomes a bot; the game goes on without them.
    select jsonb_agg(case when seat.value #>> '{}' = v_me then 'null'::jsonb else seat.value end order by seat.ordinality)
      into v_seats
      from jsonb_array_elements(v_state -> 'seats') with ordinality as seat(value, ordinality);
    v_state := jsonb_set(v_state, '{seats}', v_seats);
    select count(*) into v_humans
      from jsonb_array_elements_text(v_seats) as seat(id)
     where seat.id is not null;
    if v_humans = 0 then
      update public.game_rooms
         set status = 'finished', closed_reason = 'left',
             state_json = public.game_closed_state('ludo', v_state, null), updated_at = now()
       where id = p_room
       returning * into v_room;
    else
      update public.game_rooms set state_json = v_state, updated_at = now()
       where id = p_room
       returning * into v_room;
    end if;

  elsif v_room.game_type = 'thief' then
    if v_room.created_by is distinct from auth.uid() then
      raise exception 'Only the host can end a Mess Thief game. It closes by itself after six quiet hours.';
    end if;
    update public.game_rooms
       set status = 'finished', closed_reason = 'left',
           state_json = public.game_closed_state('thief', v_state, null), updated_at = now()
     where id = p_room
     returning * into v_room;

  else
    -- Chess or cricket: leaving a started game hands it to the other player,
    -- without points (award_game_win only pays a real mate or a played-out match).
    if v_room.game_type = 'hand_cricket' then
      v_other_seat := case when (v_state -> 'seats' ->> 0) = v_me then 1 else 0 end;
      v_other := v_state -> 'seats' ->> v_other_seat;
    else
      v_other := case when (v_players ->> 'w') = v_me then v_players ->> 'b' else v_players ->> 'w' end;
    end if;
    update public.game_rooms
       set status = 'finished',
           closed_reason = case when v_started then 'resigned' else 'left' end,
           winner_user_id = case when v_started and v_other is not null then v_other::uuid else null end,
           state_json = public.game_closed_state(
             v_room.game_type, v_state, case when v_started then v_other_seat else null end
           ),
           updated_at = now()
     where id = p_room
     returning * into v_room;
  end if;

  update public.mess_challenges
     set status = 'finished'
   where room_id = p_room and status = 'active' and v_room.status = 'finished';

  return to_jsonb(v_room);
end;
$$;

revoke all on function public.game_leave(uuid) from public, anon;
grant execute on function public.game_leave(uuid) to authenticated;
