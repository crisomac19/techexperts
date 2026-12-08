-- ALREADY APPLIED on the owner's hosted Supabase project as "Part 2".
-- DO NOT RE-RUN on that project. Still to be run by the owner on the second (dev/preview) project.
-- Source of truth: docs/api/data-profiles.md section 10 (tested, PGlite 48 of 48).
-- Security change (touches profiles / security definer / auth): needs security-expert review sign-off.
-- No promotion SQL lives in any migration: the first super_admin is set by the owner in the SQL editor.
-- Forward-only.

-- Session-liveness RPC (A24, ADR 0002 section 4 step 4).
-- In public so PostgREST can expose it as /rest/v1/rpc/session_is_live; no arguments, so it can only
-- ever answer about the caller's own token.
create function public.session_is_live() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.sessions s
    where s.user_id = (select auth.uid())
      and s.id::text = (select auth.jwt() ->> 'session_id')
  );
$$;
revoke all on function public.session_is_live() from public, anon;
grant execute on function public.session_is_live() to authenticated;
