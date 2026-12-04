-- 020: signed-out visitors cannot call the challenge-code functions.
--
-- 019 revoked these from `public` only. Supabase also grants new functions to
-- `anon` directly, so a signed-out request reached them. Each one already
-- refused without a signed-in user ("Sign in first." / no rows), so nothing
-- leaked; this makes them match 017 and 018, which refuse anon outright.
-- `challenge_json` is an internal helper and is closed to clients entirely.
--
-- Idempotent: grants and revokes can run any number of times.

revoke all on function public.challenge_json(public.mess_challenges) from public, anon, authenticated;

revoke all on function public.challenge_open(uuid, uuid[]) from public, anon;
revoke all on function public.challenge_peek(text) from public, anon;
revoke all on function public.challenge_accept_code(text, uuid, uuid[]) from public, anon;
revoke all on function public.challenge_cancel(uuid) from public, anon;
revoke all on function public.my_challenges() from public, anon;
revoke all on function public.challenge_guard_expiry() from public, anon, authenticated;

grant execute on function public.challenge_open(uuid, uuid[]) to authenticated;
grant execute on function public.challenge_peek(text) to authenticated;
grant execute on function public.challenge_accept_code(text, uuid, uuid[]) to authenticated;
grant execute on function public.challenge_cancel(uuid) to authenticated;
grant execute on function public.my_challenges() to authenticated;
