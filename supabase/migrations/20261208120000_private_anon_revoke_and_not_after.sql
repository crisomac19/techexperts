-- NEW, NOT YET RUN ANYWHERE. The owner must run this BY HAND (SQL editor) on BOTH projects:
-- the hosted project and the second (dev/preview) project. Run it once on each; it is safe to re-run.
-- (The three earlier migrations, "Part 1" and "Part 2", are already applied on the hosted project: do not re-run those there.)
-- Review: docs/security/v1-review-platform.md P1-5 and P1-6 (low). Security change: needs security-expert sign-off.
--
-- P1-5: revoke execute on the three private.* functions from anon (A31 pattern names anon as well as public).
-- P1-6: session_is_live() also requires auth.sessions.not_after to be null or in the future.
--       Chosen form: GUARDED. If auth.sessions has no not_after column, the function is left unchanged and a
--       notice is raised, so this file cannot fail on a missing column. Re-run it once the column exists.
-- Forward-only. No promotion SQL.

revoke execute on function private.is_super_admin() from anon;
revoke execute on function private.handle_new_user() from anon;
revoke execute on function private.profiles_lock_columns() from anon;

do $migration$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'sessions' and column_name = 'not_after'
  ) then
    execute $fn$
      create or replace function public.session_is_live() returns boolean
      language sql stable security definer set search_path = '' as $body$
        select exists (
          select 1
          from auth.sessions s
          where s.user_id = (select auth.uid())
            and s.id::text = (select auth.jwt() ->> 'session_id')
            and (s.not_after is null or s.not_after > now())
        );
      $body$
    $fn$;
    -- create or replace keeps the existing grants (authenticated only); re-assert them to be sure.
    revoke all on function public.session_is_live() from public, anon;
    grant execute on function public.session_is_live() to authenticated;
  else
    raise notice 'auth.sessions.not_after not found: session_is_live() left unchanged';
  end if;
end
$migration$;
