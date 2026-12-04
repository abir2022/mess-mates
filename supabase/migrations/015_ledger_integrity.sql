-- 015_ledger_integrity.sql — close the direct-write holes in the money tables.
--
-- The 001 policies let a plain member write rows the UI never offers them:
--   * insert/update their own member_deposits (credit themselves money without
--     the request_deposit approval flow);
--   * flip their own pending bazar to 'approved' and change the amount;
--   * move their own meal row to another member or another (unlocked) date.
-- Messes and profiles also carried columns a client could forge (guild_points,
-- Pro fields, xp_points, email). 014 seeded platform owners by profiles.email,
-- which the user can edit.
--
-- Guards check current_user, not the JWT role: a SECURITY DEFINER RPC runs as its
-- owner, so approve/award functions keep working while direct PostgREST writes
-- (current_user = authenticated/anon) are refused. The service role and the SQL
-- editor are unaffected. Idempotent: safe to run more than once.

-- ---------------------------------------------------------------------------
-- Deposits: managers only. Members go through request_deposit / approval.
drop policy if exists deposits_insert on public.member_deposits;
create policy deposits_insert on public.member_deposits for insert
  with check (public.can_manage_cycle(cycle_id));

drop policy if exists deposits_update on public.member_deposits;
create policy deposits_update on public.member_deposits for update
  using (public.can_manage_cycle(cycle_id))
  with check (public.can_manage_cycle(cycle_id));

-- Bazar: a buyer may edit their own row only while it stays pending.
drop policy if exists bazar_update on public.bazar_expenses;
create policy bazar_update on public.bazar_expenses for update
  using (
    public.can_manage_cycle(cycle_id)
    or (buyer_id = auth.uid() and status = 'pending')
  )
  with check (
    public.can_manage_cycle(cycle_id)
    or (buyer_id = auth.uid() and status = 'pending'
        and public.is_mess_member(public.mess_of_cycle(cycle_id)))
  );

-- Meals: a member's updated row must still be their own.
drop policy if exists meals_update on public.daily_meals;
create policy meals_update on public.daily_meals for update
  using (
    public.can_manage_cycle(cycle_id)
    or (user_id = auth.uid() and public.is_mess_member(public.mess_of_cycle(cycle_id)))
  )
  with check (
    public.can_manage_cycle(cycle_id)
    or (user_id = auth.uid() and public.is_mess_member(public.mess_of_cycle(cycle_id)))
  );

-- Members may not re-key a ledger row (owner, cycle, date). Moving a locked
-- past-day meal to tomorrow used to pass the lock check, which reads new.date.
create or replace function public.guard_ledger_keys()
returns trigger
language plpgsql
as $$
declare
  v_role text;
  n jsonb := to_jsonb(new);
  o jsonb := to_jsonb(old);
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  v_role := public.role_in_mess(public.mess_of_cycle(old.cycle_id));
  if v_role in ('admin', 'manager') then
    return new;
  end if;

  if n->'cycle_id' is distinct from o->'cycle_id'
     or n->'user_id' is distinct from o->'user_id'
     or n->'buyer_id' is distinct from o->'buyer_id'
     or n->'date' is distinct from o->'date' then
    raise exception 'Only an admin or manager can move an entry to another member, month or day.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_meal_keys on public.daily_meals;
create trigger trg_meal_keys
  before update on public.daily_meals
  for each row execute function public.guard_ledger_keys();

drop trigger if exists trg_bazar_keys on public.bazar_expenses;
create trigger trg_bazar_keys
  before update on public.bazar_expenses
  for each row execute function public.guard_ledger_keys();

-- ---------------------------------------------------------------------------
-- Messes: created only through create_mess(); points and Pro set only by RPCs
-- or support. Banner and emblem stay client-writable (the guild look picker).
revoke insert on public.messes from authenticated, anon;

create or replace function public.guard_mess_columns()
returns trigger
language plpgsql
as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := to_jsonb(old);
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if n->'guild_points' is distinct from o->'guild_points'
     or n->'is_pro_mess' is distinct from o->'is_pro_mess'
     or n->'pro_until' is distinct from o->'pro_until'
     or n->'pro_plan' is distinct from o->'pro_plan'
     or n->'created_by' is distinct from o->'created_by' then
    raise exception 'Guild points and Pro are set by MessGuild, not from the app.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists messes_column_guard on public.messes;
create trigger messes_column_guard
  before update on public.messes
  for each row execute function public.guard_mess_columns();

-- 006's protect_pro_flag() named new.is_pro_mess / new.is_pro in one shared
-- function. PL/pgSQL resolves record fields when the IF is prepared, so a client
-- update of a profile failed with 'record "new" has no field "is_pro_mess"' (and a
-- mess update on "is_pro"). Compare through jsonb so each table only reads its own
-- columns.
create or replace function public.protect_pro_flag()
returns trigger
language plpgsql
as $$
declare
  claims jsonb;
  caller text;
  flag text := case tg_table_name when 'messes' then 'is_pro_mess' else 'is_pro' end;
begin
  if nullif(current_setting('request.jwt.claims', true), '') is not null then
    claims := current_setting('request.jwt.claims', true)::jsonb;
  end if;
  caller := coalesce(claims ->> 'role', '');

  if caller in ('authenticated', 'anon')
     and current_user in ('authenticated', 'anon')
     and to_jsonb(new) -> flag is distinct from to_jsonb(old) -> flag then
    raise exception 'Pro is activated by MessGuild support, not from the app.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Profiles: XP, Pro and the account email are not client-editable.
create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := to_jsonb(old);
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if n->'xp_points' is distinct from o->'xp_points'
     or n->'is_pro' is distinct from o->'is_pro'
     or n->'email' is distinct from o->'email' then
    raise exception 'That profile field is managed by MessGuild.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_column_guard on public.profiles;
create trigger profiles_column_guard
  before update on public.profiles
  for each row execute function public.guard_profile_columns();

-- ---------------------------------------------------------------------------
-- Platform owner: re-seed from the verified auth email, and remove any owner
-- row whose verified auth email does not match (undoes a forged-profile seed).
do $$
begin
  if to_regclass('public.platform_admins') is not null then
    delete from public.platform_admins pa
     where pa.note = 'owner'
       and not exists (
         select 1 from auth.users u
          where u.id = pa.user_id
            and lower(u.email) = lower('nexabir@gmail.com')
            and u.email_confirmed_at is not null
       );

    insert into public.platform_admins (user_id, note)
    select u.id, 'owner'
      from auth.users u
     where lower(u.email) = lower('nexabir@gmail.com')
       and u.email_confirmed_at is not null
    on conflict (user_id) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Push subscriptions: a device may only subscribe to a mess its user belongs to,
-- otherwise it would receive that mess's chat and announcement pushes.
do $$
begin
  if to_regclass('public.push_subscriptions') is not null then
    drop policy if exists push_subscriptions_own on public.push_subscriptions;
    create policy push_subscriptions_own on public.push_subscriptions for all
      using (user_id = auth.uid())
      with check (
        user_id = auth.uid()
        and (mess_id is null or public.is_mess_member(mess_id))
      );
  end if;
end $$;
