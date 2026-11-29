-- 011_games.sql
-- The Arena grows up:
--
--   * Widen the `game_type` check for Hand Cricket and Ludo.
--   * `game_roll` — the only way a Ludo die is ever produced. The server rolls,
--     enforces whose turn it is, and appends to an append-only roll ledger on
--     the room, so a browser cannot pick its own six.
--   * `game_move` / `game_pass` — the only way a Ludo board ever changes. The
--     server checks the turn, the waiting die and the token, applies the capture,
--     advances the turn and records the win, all in one locked row.
--   * `game_rooms_guard_ludo` — a trigger that refuses a direct PATCH of a Ludo
--     room's `state_json`, `status`, `winner_user_id` or `points_awarded` from a
--     browser. Only the RPCs above (and the service role) may touch them.
--   * `game_finish` — pays the guild points in one locked statement, and only
--     for the member whose team the server actually recorded as home.
--   * `award_game_win` — hardened. Before this it paid +25 guild points for any
--     room a member could see, including an empty room they just created.
--
-- Run after 010_scale_and_support.sql. Every client path degrades safely until
-- this is applied: `rollGame` falls back to a local die and says so, and
-- `moveGame` / `game_pass` fall back to `updateGame` on an unguarded table.
--
-- Known limit, stated plainly: Hand Cricket still reports its own innings, so
-- its finishing state is client-written. Ludo is the game the points hinge on
-- and it is now server-ruled end to end; the same treatment for cricket's ball
-- ledger is the next step, and nothing here pretends otherwise.

-- ----------------------------------------------------------------------------
-- 1. New game types
-- ----------------------------------------------------------------------------
alter table public.game_rooms drop constraint if exists game_rooms_game_type_check;
alter table public.game_rooms drop constraint if exists game_rooms_game_type_allowed;
alter table public.game_rooms
  add constraint game_rooms_game_type_allowed
  check (game_type in ('chess', 'dice', 'challenge', 'hand_cricket', 'ludo'));

create index if not exists idx_games_code on public.game_rooms (code);

-- ----------------------------------------------------------------------------
-- 2. Server-rolled dice
--    `state_json` carries { seats: [userId|null, …], turn: 0–3, dice: 1–6,
--    tokens: […], rolls: [...] }. A null seat is a bot, and any member may roll
--    for a bot. Each RPC marks the transaction as trusted so the guard trigger
--    below knows the write came from a function and not from PostgREST.
-- ----------------------------------------------------------------------------
create or replace function public.game_roll(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_state jsonb;
  v_seats jsonb;
  v_seat int;
  v_owner text;
  v_dice int;
  v_seq int;
  v_roll jsonb;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'That game room does not exist.';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;
  if v_room.status = 'finished' then
    raise exception 'This game has already finished.';
  end if;
  if v_room.game_type <> 'ludo' then
    raise exception 'This game does not use dice.';
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);
  if coalesce(v_state ->> 'phase', 'playing') = 'finished' then
    raise exception 'This game has already finished.';
  end if;

  v_seats := coalesce(v_state -> 'seats', '[]'::jsonb);
  v_seat := coalesce((v_state ->> 'turn')::int, 0);
  if v_seat < 0 or v_seat > 3 then
    raise exception 'That turn is not on this board.';
  end if;
  v_owner := coalesce(v_seats ->> v_seat, '');

  -- An unowned seat is a bot: whoever has the room open may roll for it.
  if v_owner <> '' and v_owner <> auth.uid()::text then
    raise exception 'It is not your turn.';
  end if;

  if v_state ->> 'dice' is not null and (v_state ->> 'dice') <> 'null' then
    raise exception 'Play the die you already rolled.';
  end if;

  v_dice := 1 + floor(random() * 6)::int;
  v_seq := coalesce((v_state ->> 'seq')::int, 0);

  v_roll := jsonb_build_object(
    'seq', v_seq,
    'seat', v_seat,
    'dice', v_dice,
    'by', auth.uid(),
    'at', now()
  );

  v_state := jsonb_set(v_state, '{dice}', to_jsonb(v_dice), true);
  v_state := jsonb_set(v_state, '{seq}', to_jsonb(v_seq + 1), true);
  v_state := jsonb_set(
    v_state,
    '{rolls}',
    coalesce(v_state -> 'rolls', '[]'::jsonb) || jsonb_build_array(v_roll),
    true
  );

  update public.game_rooms
     set state_json = v_state,
         status = 'active',
         updated_at = now()
   where id = p_room;

  return v_state;
end;
$$;

revoke all on function public.game_roll(uuid) from public;
grant execute on function public.game_roll(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Server-validated moves
--    The board is only ever changed here. The rules mirror src/lib/games/ludo.ts:
--      -1 in the yard (a six is needed to leave), 0–50 on the shared track,
--      51–55 in the home column, 56 home. An unsafe shared square is captured,
--      a six earns another roll, and four tokens home finishes the game.
-- ----------------------------------------------------------------------------
create or replace function public.game_move(p_room uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_start int[] := array[0, 13, 26, 39];
  c_safe int[] := array[0, 8, 13, 21, 26, 34, 39, 47];
  v_room public.game_rooms%rowtype;
  v_state jsonb;
  v_seats jsonb;
  v_seat int;
  v_owner text;
  v_dice int;
  v_token jsonb;
  v_step int;
  v_next int;
  v_index int;
  v_capture boolean := false;
  v_tokens jsonb;
  v_home boolean := false;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'That game room does not exist.';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;
  if v_room.game_type <> 'ludo' then
    raise exception 'This game does not use a Ludo board.';
  end if;
  if v_room.status = 'finished' then
    raise exception 'This game has already finished.';
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);
  if coalesce(v_state ->> 'phase', 'playing') = 'finished' then
    raise exception 'This game has already finished.';
  end if;

  v_seats := coalesce(v_state -> 'seats', '[]'::jsonb);
  v_seat := coalesce((v_state ->> 'turn')::int, 0);
  if v_seat < 0 or v_seat > 3 then
    raise exception 'That turn is not on this board.';
  end if;
  v_owner := coalesce(v_seats ->> v_seat, '');
  if v_owner <> '' and v_owner <> auth.uid()::text then
    raise exception 'It is not your turn.';
  end if;

  if v_state ->> 'dice' is null or (v_state ->> 'dice') = 'null' then
    raise exception 'Roll the die first.';
  end if;
  v_dice := (v_state ->> 'dice')::int;
  if v_dice < 1 or v_dice > 6 then
    raise exception 'That die is not a real die.';
  end if;

  select element into v_token
    from jsonb_array_elements(coalesce(v_state -> 'tokens', '[]'::jsonb)) element
   where element ->> 'id' = p_token;
  if v_token is null then
    raise exception 'That token is not on this board.';
  end if;
  if coalesce((v_token ->> 'seat')::int, -1) <> v_seat then
    raise exception 'That token belongs to another seat.';
  end if;

  v_step := coalesce((v_token ->> 'step')::int, -1);
  if v_step < 0 then
    if v_dice <> 6 then
      raise exception 'A six is needed to leave the yard.';
    end if;
    v_next := 0;
  else
    v_next := v_step + v_dice;
  end if;
  if v_next > 56 then
    raise exception 'That token cannot move that far.';
  end if;

  if v_next <= 50 then
    v_index := (c_start[v_seat + 1] + v_next) % 52;
    v_capture := not (v_index = any (c_safe));
  end if;

  select jsonb_agg(
           case
             when element ->> 'id' = p_token
               then jsonb_set(element, '{step}', to_jsonb(v_next), true)
             when v_capture
               and coalesce((element ->> 'seat')::int, -1) <> v_seat
               and (coalesce((element ->> 'seat')::int, -1) % 2) <> (v_seat % 2)
               and coalesce((element ->> 'step')::int, -1) between 0 and 50
               and (
                 c_start[coalesce((element ->> 'seat')::int, 0) + 1]
                 + coalesce((element ->> 'step')::int, 0)
               ) % 52 = v_index
               then jsonb_set(element, '{step}', '-1'::jsonb, true)
             else element
           end
           order by position
         )
    into v_tokens
    from jsonb_array_elements(coalesce(v_state -> 'tokens', '[]'::jsonb)) with ordinality as rows(element, position);

  select bool_and(coalesce((element ->> 'step')::int, -1) = 56)
    into v_home
    from jsonb_array_elements(v_tokens) element
   where coalesce((element ->> 'seat')::int, -1) = v_seat;

  v_state := jsonb_set(v_state, '{tokens}', v_tokens, true);
  v_state := jsonb_set(v_state, '{dice}', 'null'::jsonb, true);
  v_state := jsonb_set(v_state, '{seq}', to_jsonb(coalesce((v_state ->> 'seq')::int, 0) + 1), true);

  if coalesce(v_home, false) then
    v_state := jsonb_set(v_state, '{phase}', '"finished"'::jsonb, true);
    v_state := jsonb_set(v_state, '{winnerSeat}', to_jsonb(v_seat), true);
    v_state := jsonb_set(
      v_state,
      '{winnerTeam}',
      to_jsonb(case when v_seat % 2 = 0 then 'a' else 'b' end),
      true
    );
  else
    v_state := jsonb_set(
      v_state,
      '{turn}',
      to_jsonb(case when v_dice = 6 then v_seat else (v_seat + 1) % 4 end),
      true
    );
  end if;

  update public.game_rooms
     set state_json = v_state,
         status = 'active',
         updated_at = now()
   where id = p_room;

  return v_state;
end;
$$;

revoke all on function public.game_move(uuid, text) from public;
grant execute on function public.game_move(uuid, text) to authenticated;

-- A pass is only legal when the waiting die really has no move; otherwise a
-- player could skip a bad turn by passing instead of moving.
create or replace function public.game_pass(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_state jsonb;
  v_seats jsonb;
  v_seat int;
  v_owner text;
  v_dice int;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'That game room does not exist.';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;
  if v_room.game_type <> 'ludo' then
    raise exception 'This game does not use a Ludo board.';
  end if;
  if v_room.status = 'finished' then
    raise exception 'This game has already finished.';
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);
  if coalesce(v_state ->> 'phase', 'playing') = 'finished' then
    raise exception 'This game has already finished.';
  end if;

  v_seats := coalesce(v_state -> 'seats', '[]'::jsonb);
  v_seat := coalesce((v_state ->> 'turn')::int, 0);
  if v_seat < 0 or v_seat > 3 then
    raise exception 'That turn is not on this board.';
  end if;
  v_owner := coalesce(v_seats ->> v_seat, '');
  if v_owner <> '' and v_owner <> auth.uid()::text then
    raise exception 'It is not your turn.';
  end if;

  if v_state ->> 'dice' is null or (v_state ->> 'dice') = 'null' then
    raise exception 'Roll the die first.';
  end if;
  v_dice := (v_state ->> 'dice')::int;
  if v_dice < 1 or v_dice > 6 then
    raise exception 'That die is not a real die.';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(coalesce(v_state -> 'tokens', '[]'::jsonb)) element
     where coalesce((element ->> 'seat')::int, -1) = v_seat
       and (
         (coalesce((element ->> 'step')::int, -1) < 0 and v_dice = 6)
         or (
           coalesce((element ->> 'step')::int, -1) >= 0
           and coalesce((element ->> 'step')::int, -1) + v_dice <= 56
         )
       )
  ) then
    raise exception 'You still have a move to play.';
  end if;

  v_state := jsonb_set(v_state, '{dice}', 'null'::jsonb, true);
  v_state := jsonb_set(v_state, '{turn}', to_jsonb((v_seat + 1) % 4), true);
  v_state := jsonb_set(v_state, '{seq}', to_jsonb(coalesce((v_state ->> 'seq')::int, 0) + 1), true);

  update public.game_rooms
     set state_json = v_state,
         status = 'active',
         updated_at = now()
   where id = p_room;

  return v_state;
end;
$$;

revoke all on function public.game_pass(uuid) from public;
grant execute on function public.game_pass(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. The Ludo guard
--    The update policy lets any mess member PATCH a room, which was enough to
--    fake a finished game. From here a browser can only change a Ludo room
--    through the functions above; the functions mark their transaction and this
--    trigger lets exactly those writes through. `auth.uid()` is null for the
--    service role and the SQL editor, so an operator can still repair a room.
-- ----------------------------------------------------------------------------
create or replace function public.game_rooms_guard_ludo()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_trusted boolean := coalesce(current_setting('mm.game_rpc', true), '') = 'on' or auth.uid() is null;
begin
  if tg_op = 'INSERT' then
    -- A new board has to start empty, otherwise a member could insert one with
    -- every token already home and claim it.
    if new.game_type <> 'ludo' or v_trusted then
      return new;
    end if;
    if new.points_awarded
       or new.winner_user_id is not null
       or new.status = 'finished'
       or coalesce(new.state_json ->> 'phase', 'playing') <> 'playing'
       or coalesce(new.state_json ->> 'dice', 'null') <> 'null'
    then
      raise exception 'A new Ludo board has to start unfinished.' using errcode = '42501';
    end if;
    if jsonb_typeof(new.state_json -> 'tokens') is distinct from 'array'
       or jsonb_typeof(new.state_json -> 'seats') is distinct from 'array'
    then
      raise exception 'A Ludo board needs four seats and sixteen tokens.' using errcode = '42501';
    end if;
    if jsonb_array_length(new.state_json -> 'tokens') <> 16
       or jsonb_array_length(new.state_json -> 'seats') <> 4
    then
      raise exception 'A Ludo board needs four seats and sixteen tokens.' using errcode = '42501';
    end if;
    if jsonb_typeof(new.state_json -> 'rolls') = 'array'
       and jsonb_array_length(new.state_json -> 'rolls') > 0
    then
      raise exception 'A new Ludo board cannot come with a roll log.' using errcode = '42501';
    end if;
    if exists (
      select 1
        from jsonb_array_elements(new.state_json -> 'tokens') element
       where coalesce((element ->> 'step')::int, 0) <> -1
    ) then
      raise exception 'A new Ludo board starts with every token in its yard.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.game_type <> 'ludo' and new.game_type <> 'ludo' then
    return new;
  end if;
  if v_trusted then
    return new;
  end if;
  if new.game_type is distinct from old.game_type then
    raise exception 'A game room cannot change its game.' using errcode = '42501';
  end if;
  if new.state_json is distinct from old.state_json
     or new.status is distinct from old.status
     or new.winner_user_id is distinct from old.winner_user_id
     or new.points_awarded is distinct from old.points_awarded
  then
    raise exception 'Ludo moves are checked by the server, so the board cannot be edited directly.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists game_rooms_ludo_guard on public.game_rooms;
create trigger game_rooms_ludo_guard
  before insert or update on public.game_rooms
  for each row execute function public.game_rooms_guard_ludo();

-- ----------------------------------------------------------------------------
-- 5. Finish and pay, once
--    For Ludo the winner is read from the board the server itself finished: the
--    claimed winner must own the winning seat and all four of that seat's tokens
--    must be home. A draw still closes a Hand Cricket room and pays nobody.
-- ----------------------------------------------------------------------------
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
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_room from public.game_rooms where id = p_room for update;
  if v_room.id is null then
    raise exception 'That game room does not exist.';
  end if;
  if not public.is_mess_member(v_room.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;
  if v_room.points_awarded then
    return;
  end if;

  v_state := coalesce(v_room.state_json, '{}'::jsonb);
  v_phase := coalesce(v_state ->> 'phase', '');

  if p_winner is null then
    -- A drawn Hand Cricket closes without paying. Ludo has no draw.
    if v_room.game_type = 'ludo' then
      raise exception 'A Ludo room needs its winning team.';
    end if;
    if v_phase <> 'finished' then
      raise exception 'The game state is not finished yet.';
    end if;
    update public.game_rooms
       set status = 'finished', winner_user_id = null, updated_at = now()
     where id = p_room;
    return;
  end if;

  if not exists (
    select 1 from public.mess_members
     where mess_id = v_room.mess_id and user_id = p_winner and status = 'active'
  ) then
    raise exception 'That player is not in this mess.';
  end if;

  if p_winner <> auth.uid() then
    raise exception 'Only the winner can claim this game.';
  end if;

  if v_phase <> 'finished' then
    raise exception 'The game state is not finished yet.';
  end if;

  if v_room.game_type = 'ludo' then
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
  end if;

  update public.game_rooms
     set status = 'finished',
         winner_user_id = p_winner,
         points_awarded = true,
         updated_at = now()
   where id = p_room;

  update public.messes set guild_points = guild_points + 25 where id = v_room.mess_id;
  update public.profiles set xp_points = xp_points + 10 where id = p_winner;
end;
$$;

revoke all on function public.game_finish(uuid, uuid) from public;
grant execute on function public.game_finish(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Harden the old award path
--    Chess and Dice Duel keep calling it; it now refuses a room with no winner
--    and refuses a claim by anybody except the winner. It writes no Ludo room:
--    the guard trigger has no trusted mark here, so a fake Ludo win cannot be
--    paid through the legacy door.
-- ----------------------------------------------------------------------------
create or replace function public.award_game_win(p_room uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
begin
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
  if v_room.winner_user_id is null then
    raise exception 'This room has no winner to score.';
  end if;
  if v_room.winner_user_id <> auth.uid() then
    raise exception 'Only the winner can claim this game.';
  end if;
  if v_room.game_type = 'ludo' then
    raise exception 'Ludo wins are paid by game_finish.';
  end if;

  update public.game_rooms
     set status = 'finished', points_awarded = true, updated_at = now()
   where id = p_room;

  update public.messes set guild_points = guild_points + 25 where id = v_room.mess_id;
  update public.profiles set xp_points = xp_points + 10 where id = auth.uid();
end;
$$;

revoke all on function public.award_game_win(uuid) from public;
grant execute on function public.award_game_win(uuid) to authenticated;
