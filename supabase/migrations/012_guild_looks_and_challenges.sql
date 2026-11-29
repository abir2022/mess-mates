-- 012_guild_looks_and_challenges.sql
-- Two things the Arena was missing:
--
--   * Guild appearance is a member decision, not an admin switch. Any active
--     member can put 2–4 banner/emblem looks to a vote; every active member
--     votes once; when the vote closes and at least 60% of active members have
--     voted, any member can apply the winning look. Applying is a SECURITY
--     DEFINER function, so a plain member can carry out the mess's verdict
--     without being handed the whole `messes` update policy.
--   * A mess can challenge another mess by invite code, and each side picks its
--     own two players. The database refuses a team that contains anybody who is
--     not an active member of that team's own mess, so a "rival" roster cannot
--     be padded with borrowed players.
--
-- Cross-mess Ludo rooms need one more thing: the existing game functions only
-- recognise members of the room's own mess. 012 adds `game_room_player()` and
-- re-creates the four Ludo functions against it, so the visiting mess can roll
-- and move too. Everything else about those functions is unchanged from 011.
--
-- Run after 011_games.sql. The client degrades before this is applied: guild
-- voting shows the "migration 012 needed" note, and the challenge lobby stays
-- empty instead of throwing.

-- ============================================================================
-- 1. Guild look votes
-- ============================================================================
create table if not exists public.guild_look_polls (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes (id) on delete cascade,
  options jsonb not null default '[]'::jsonb,
  closes_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  applied boolean not null default false,
  result_index integer
);

create table if not exists public.guild_look_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.guild_look_polls (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_index integer not null,
  created_at timestamptz not null default now(),
  unique (poll_id, user_id)
);

create index if not exists idx_guild_look_polls_mess on public.guild_look_polls (mess_id, created_at desc);
create index if not exists idx_guild_look_votes_poll on public.guild_look_votes (poll_id);

alter table public.guild_look_polls enable row level security;
alter table public.guild_look_votes enable row level security;

drop policy if exists guild_look_polls_select on public.guild_look_polls;
create policy guild_look_polls_select on public.guild_look_polls for select
  using (public.is_mess_member(mess_id));

drop policy if exists guild_look_votes_select on public.guild_look_votes;
create policy guild_look_votes_select on public.guild_look_votes for select
  using (exists (
    select 1 from public.guild_look_polls poll
     where poll.id = guild_look_votes.poll_id and public.is_mess_member(poll.mess_id)
  ));

grant select on public.guild_look_polls to authenticated;
grant select on public.guild_look_votes to authenticated;

-- Any active member may open a vote. The options are stored as
-- [{ "banner": "midnight", "emblem": "🦅" }, …].
create or replace function public.guild_look_open(p_options jsonb, p_closes_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.mess_members%rowtype;
  v_poll uuid;
  v_option jsonb;
  v_banner text;
  v_emblem text;
  v_clock timestamptz;
begin
  select * into v_member
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;
  if v_member.id is null then
    raise exception 'Join a mess before changing its look.';
  end if;

  if jsonb_typeof(p_options) is distinct from 'array'
     or jsonb_array_length(p_options) < 2
     or jsonb_array_length(p_options) > 4
  then
    raise exception 'A look vote needs two to four options.';
  end if;

  for v_option in select * from jsonb_array_elements(p_options) loop
    v_banner := coalesce(v_option ->> 'banner', '');
    v_emblem := coalesce(v_option ->> 'emblem', '');
    if v_banner not in ('midnight', 'sunrise', 'stadium', 'hills', 'royal') then
      raise exception 'That banner is not one of the guild presets.';
    end if;
    if char_length(v_emblem) < 1 or char_length(v_emblem) > 8 then
      raise exception 'An emblem is one to eight characters.';
    end if;
  end loop;

  v_clock := coalesce(p_closes_at, now() + interval '2 days');
  if v_clock <= now() then
    raise exception 'That vote would already be closed.';
  end if;

  insert into public.guild_look_polls (mess_id, options, closes_at, created_by)
  values (v_member.mess_id, p_options, least(v_clock, now() + interval '30 days'), auth.uid())
  returning id into v_poll;

  return v_poll;
end;
$$;

revoke all on function public.guild_look_open(jsonb, timestamptz) from public;
grant execute on function public.guild_look_open(jsonb, timestamptz) to authenticated;

create or replace function public.guild_look_vote(p_poll uuid, p_option integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll public.guild_look_polls%rowtype;
begin
  select * into v_poll from public.guild_look_polls where id = p_poll for update;
  if v_poll.id is null then
    raise exception 'That look vote does not exist.';
  end if;
  if not public.is_mess_member(v_poll.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;
  if v_poll.applied then
    raise exception 'This look vote is already settled.';
  end if;
  if v_poll.closes_at <= now() then
    raise exception 'Voting on this look has closed.';
  end if;
  if p_option < 0 or p_option >= jsonb_array_length(v_poll.options) then
    raise exception 'That option is not on this ballot.';
  end if;

  insert into public.guild_look_votes (poll_id, user_id, option_index)
  values (p_poll, auth.uid(), p_option)
  on conflict (poll_id, user_id) do update set option_index = excluded.option_index;
end;
$$;

revoke all on function public.guild_look_vote(uuid, integer) from public;
grant execute on function public.guild_look_vote(uuid, integer) to authenticated;

-- Applies the winning look once the vote is closed and 60% of active members
-- have voted. Any active member may call it; the winner is derived here, never
-- passed in, so the verdict cannot be swapped.
create or replace function public.guild_look_apply(p_poll uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll public.guild_look_polls%rowtype;
  v_active int;
  v_votes int;
  v_required int;
  v_index int;
  v_banner text;
  v_emblem text;
begin
  select * into v_poll from public.guild_look_polls where id = p_poll for update;
  if v_poll.id is null then
    raise exception 'That look vote does not exist.';
  end if;
  if not public.is_mess_member(v_poll.mess_id) then
    raise exception 'You are not a member of this mess.';
  end if;

  if v_poll.applied then
    return (
      select jsonb_build_object('banner', m.guild_banner, 'emblem', m.guild_emblem)
        from public.messes m where m.id = v_poll.mess_id
    );
  end if;

  if v_poll.closes_at > now() then
    raise exception 'This vote is still open.';
  end if;

  select count(*) into v_active
    from public.mess_members
   where mess_id = v_poll.mess_id and status = 'active';
  select count(*) into v_votes
    from public.guild_look_votes
   where poll_id = p_poll;
  v_required := ceil(coalesce(v_active, 0) * 0.6)::int;
  if v_votes < greatest(v_required, 1) then
    raise exception 'Only % of % mates voted; % votes are needed.', v_votes, v_active, v_required;
  end if;

  select vote.option_index into v_index
    from (
      select option_index, count(*) as total
        from public.guild_look_votes
       where poll_id = p_poll
       group by option_index
       order by total desc, option_index asc
       limit 1
    ) vote;
  if v_index is null then
    raise exception 'No votes were counted.';
  end if;

  v_banner := coalesce(v_poll.options -> v_index ->> 'banner', 'midnight');
  v_emblem := coalesce(v_poll.options -> v_index ->> 'emblem', '🏠');

  update public.messes
     set guild_banner = v_banner,
         guild_emblem = v_emblem
   where id = v_poll.mess_id;

  update public.guild_look_polls
     set applied = true, result_index = v_index
   where id = p_poll;

  return jsonb_build_object('banner', v_banner, 'emblem', v_emblem);
end;
$$;

revoke all on function public.guild_look_apply(uuid) from public;
grant execute on function public.guild_look_apply(uuid) to authenticated;

-- ============================================================================
-- 2. Cross-mess challenges
-- ============================================================================
create table if not exists public.mess_challenges (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  game_type text not null default 'ludo' check (game_type in ('ludo')),
  challenger_mess_id uuid not null references public.messes (id) on delete cascade,
  challenger_team jsonb not null default '[]'::jsonb,
  opponent_mess_id uuid not null references public.messes (id) on delete cascade,
  opponent_team jsonb not null default '[]'::jsonb,
  room_id uuid references public.game_rooms (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'active', 'declined', 'finished')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (challenger_mess_id <> opponent_mess_id)
);

create index if not exists idx_mess_challenges_challenger on public.mess_challenges (challenger_mess_id, created_at desc);
create index if not exists idx_mess_challenges_opponent on public.mess_challenges (opponent_mess_id, created_at desc);

alter table public.mess_challenges enable row level security;

drop policy if exists mess_challenges_select on public.mess_challenges;
create policy mess_challenges_select on public.mess_challenges for select
  using (public.is_mess_member(challenger_mess_id) or public.is_mess_member(opponent_mess_id));

grant select on public.mess_challenges to authenticated;

-- A room that belongs to a challenge is readable by both messes as well.
drop policy if exists games_select_challenge on public.game_rooms;
create policy games_select_challenge on public.game_rooms for select
  using (exists (
    select 1 from public.mess_challenges challenge
     where challenge.room_id = game_rooms.id
       and (public.is_mess_member(challenge.challenger_mess_id)
            or public.is_mess_member(challenge.opponent_mess_id))
  ));

create or replace function public.challenge_team(p_team uuid[], p_mess uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'user_id', team.user_id,
               'name', coalesce(nullif(member.display_name, ''), profile.full_name, 'Mate')
             )
             order by team.ord
           ),
           '[]'::jsonb
         )
    from unnest(p_team) with ordinality as team(user_id, ord)
    join public.mess_members member
      on member.mess_id = p_mess
     and member.user_id = team.user_id
     and member.status = 'active'
    left join public.profiles profile on profile.id = team.user_id;
$$;

revoke all on function public.challenge_team(uuid[], uuid) from public;

grant execute on function public.challenge_team(uuid[], uuid) to authenticated;

create or replace function public.create_mess_challenge(
  p_code text,
  p_game_type text,
  p_team uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.mess_members%rowtype;
  v_opponent uuid;
  v_team jsonb;
  v_challenge public.mess_challenges%rowtype;
  v_code text;
begin
  select * into v_member
    from public.mess_members
   where user_id = auth.uid() and status = 'active'
   order by joined_at
   limit 1;
  if v_member.id is null then
    raise exception 'Join a mess before challenging another one.';
  end if;

  if coalesce(p_game_type, 'ludo') <> 'ludo' then
    raise exception 'Mess-vs-mess rooms are Ludo for now.';
  end if;

  select id into v_opponent
    from public.messes
   where upper(invite_code) = upper(btrim(coalesce(p_code, '')));
  if v_opponent is null then
    raise exception 'No mess uses that invite code.';
  end if;
  if v_opponent = v_member.mess_id then
    raise exception 'That is your own mess code.';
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
        where mate.mess_id = v_member.mess_id
          and mate.user_id = entry
          and mate.status = 'active'
     )
  ) then
    raise exception 'Every player on your team must be an active member of your own mess.';
  end if;

  v_team := public.challenge_team(p_team, v_member.mess_id);
  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));

  insert into public.mess_challenges (
    code, game_type, challenger_mess_id, challenger_team, opponent_mess_id, created_by
  ) values (
    v_code, 'ludo', v_member.mess_id, v_team, v_opponent, auth.uid()
  )
  returning * into v_challenge;

  return jsonb_build_object(
    'id', v_challenge.id,
    'code', v_challenge.code,
    'game_type', v_challenge.game_type,
    'status', v_challenge.status,
    'challenger_mess_id', v_challenge.challenger_mess_id,
    'challenger_mess_name', (select name from public.messes where id = v_challenge.challenger_mess_id),
    'challenger_team', v_challenge.challenger_team,
    'opponent_mess_id', v_challenge.opponent_mess_id,
    'opponent_mess_name', (select name from public.messes where id = v_challenge.opponent_mess_id),
    'opponent_team', v_challenge.opponent_team,
    'created_by', v_challenge.created_by,
    'created_at', v_challenge.created_at
  );
end;
$$;

revoke all on function public.create_mess_challenge(text, text, uuid[]) from public;
grant execute on function public.create_mess_challenge(text, text, uuid[]) to authenticated;

create or replace function public.accept_mess_challenge(p_challenge uuid, p_team uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_challenge public.mess_challenges%rowtype;
  v_opponent_member public.mess_members%rowtype;
  v_team jsonb;
  v_room_id uuid;
  v_room_code text;
  v_first text;
  v_second text;
  v_third text;
  v_fourth text;
  v_state jsonb;
begin
  perform set_config('mm.game_rpc', 'on', true);

  select * into v_challenge from public.mess_challenges where id = p_challenge for update;
  if v_challenge.id is null then
    raise exception 'That challenge does not exist.';
  end if;
  if v_challenge.status <> 'open' then
    raise exception 'That challenge is no longer open.';
  end if;

  select * into v_opponent_member
    from public.mess_members
   where mess_id = v_challenge.opponent_mess_id
     and user_id = auth.uid()
     and status = 'active';
  if v_opponent_member.id is null then
    raise exception 'Only a member of the challenged mess can accept this.';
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
        where mate.mess_id = v_challenge.opponent_mess_id
          and mate.user_id = entry
          and mate.status = 'active'
     )
  ) then
    raise exception 'Every player on your team must be an active member of your own mess.';
  end if;

  v_team := public.challenge_team(p_team, v_challenge.opponent_mess_id);
  v_first := v_challenge.challenger_team -> 0 ->> 'user_id';
  v_second := v_team -> 0 ->> 'user_id';
  v_third := v_challenge.challenger_team -> 1 ->> 'user_id';
  v_fourth := v_team -> 1 ->> 'user_id';

  v_state := jsonb_build_object(
    'version', 1,
    'seats', jsonb_build_array(v_first, v_second, v_third, v_fourth),
    'tokens', (
      select jsonb_agg(
               jsonb_build_object('id', 's' || seat || 't' || slot, 'seat', seat, 'step', -1)
               order by seat, slot
             )
        from generate_series(0, 3) seat,
             generate_series(0, 3) slot
    ),
    'turn', 0,
    'dice', null,
    'seq', 0,
    'rolls', '[]'::jsonb,
    'phase', 'playing',
    'winnerSeat', null,
    'winnerTeam', null,
    'challengeId', v_challenge.id,
    'challengerMessId', v_challenge.challenger_mess_id,
    'opponentMessId', v_challenge.opponent_mess_id,
    'rosters', (
      select jsonb_object_agg(player ->> 'user_id', player ->> 'name')
        from jsonb_array_elements(v_challenge.challenger_team || v_team) player
    )
  );

  v_room_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));

  insert into public.game_rooms (
    mess_id, game_type, code, title, state_json, status, created_by
  ) values (
    v_challenge.challenger_mess_id,
    'ludo',
    v_room_code,
    'Mess vs Mess',
    v_state,
    'active',
    auth.uid()
  )
  returning id into v_room_id;

  update public.mess_challenges
     set opponent_team = v_team,
         room_id = v_room_id,
         status = 'active',
         updated_at = now()
   where id = p_challenge
  returning * into v_challenge;

  return jsonb_build_object(
    'id', v_challenge.id,
    'code', v_challenge.code,
    'game_type', v_challenge.game_type,
    'status', v_challenge.status,
    'challenger_mess_id', v_challenge.challenger_mess_id,
    'challenger_mess_name', (select name from public.messes where id = v_challenge.challenger_mess_id),
    'challenger_team', v_challenge.challenger_team,
    'opponent_mess_id', v_challenge.opponent_mess_id,
    'opponent_mess_name', (select name from public.messes where id = v_challenge.opponent_mess_id),
    'opponent_team', v_challenge.opponent_team,
    'created_by', v_challenge.created_by,
    'created_at', v_challenge.created_at
  );
end;
$$;

revoke all on function public.accept_mess_challenge(uuid, uuid[]) from public;
grant execute on function public.accept_mess_challenge(uuid, uuid[]) to authenticated;

create or replace function public.decline_mess_challenge(p_challenge uuid)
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
  if not public.is_mess_member(v_challenge.opponent_mess_id) then
    raise exception 'Only the challenged mess can decline this.';
  end if;
  if v_challenge.status <> 'open' then
    raise exception 'That challenge is no longer open.';
  end if;
  update public.mess_challenges
     set status = 'declined', updated_at = now()
   where id = p_challenge;
end;
$$;

revoke all on function public.decline_mess_challenge(uuid) from public;
grant execute on function public.decline_mess_challenge(uuid) to authenticated;

-- The lobby: everything either side may see, with the room payload attached so
-- the visiting mess does not have to find a row its workspace query excludes.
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
      select jsonb_build_object(
               'id', challenge.id,
               'code', challenge.code,
               'game_type', challenge.game_type,
               'status', challenge.status,
               'challenger_mess_id', challenge.challenger_mess_id,
               'challenger_mess_name', (select name from public.messes where id = challenge.challenger_mess_id),
               'challenger_team', challenge.challenger_team,
               'opponent_mess_id', challenge.opponent_mess_id,
               'opponent_mess_name', (select name from public.messes where id = challenge.opponent_mess_id),
               'opponent_team', challenge.opponent_team,
               'created_by', challenge.created_by,
               'created_at', challenge.created_at,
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
              or public.is_mess_member(challenge.opponent_mess_id))
         and challenge.status <> 'declined'
       order by challenge.created_at desc
       limit 30
    ) rows;

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

revoke all on function public.my_challenges() from public;
grant execute on function public.my_challenges() to authenticated;

-- ============================================================================
-- 3. Ludo for both messes
-- ============================================================================
create or replace function public.game_room_player(p_room uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
           select 1 from public.game_rooms room
            where room.id = p_room and public.is_mess_member(room.mess_id)
         )
      or exists (
           select 1 from public.mess_challenges challenge
            where challenge.room_id = p_room
              and (public.is_mess_member(challenge.challenger_mess_id)
                   or public.is_mess_member(challenge.opponent_mess_id))
         );
$$;

revoke all on function public.game_room_player(uuid) from public;
grant execute on function public.game_room_player(uuid) to authenticated;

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
  if not public.game_room_player(p_room) then
    raise exception 'You are not part of this match.';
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
  if not public.game_room_player(p_room) then
    raise exception 'You are not part of this match.';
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
  if not public.game_room_player(p_room) then
    raise exception 'You are not part of this match.';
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

-- The win is still read from the board. The only change is who gets paid: the
-- winner's own mess, not always the mess that happens to own the room row.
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

  if p_winner is null then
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

  if p_winner <> auth.uid() then
    raise exception 'Only the winner can claim this game.';
  end if;

  if v_phase <> 'finished' then
    raise exception 'The game state is not finished yet.';
  end if;

  v_pay_mess := v_room.mess_id;

  -- A challenge room has two possible payees. Find which side the winning seat
  -- belongs to from the roster the server itself stored when the teams locked.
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

  update public.messes set guild_points = guild_points + 25 where id = v_pay_mess;
  update public.profiles set xp_points = xp_points + 10 where id = p_winner;

  update public.mess_challenges
     set status = 'finished', updated_at = now()
   where room_id = p_room;
end;
$$;

revoke all on function public.game_finish(uuid, uuid) from public;
grant execute on function public.game_finish(uuid, uuid) to authenticated;
