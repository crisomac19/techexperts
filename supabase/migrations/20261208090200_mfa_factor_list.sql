-- ALREADY APPLIED on the owner's hosted Supabase project as "Part 2".
-- DO NOT RE-RUN on that project. Still to be run by the owner on the second (dev/preview) project.
-- Source of truth: docs/api/data-profiles.md section 11 (tested, PGlite 48 of 48).
-- Security change (touches profiles / security definer / auth): needs security-expert review sign-off.
-- No promotion SQL lives in any migration: the first super_admin is set by the owner in the SQL editor.
-- Forward-only.

-- Read-only factor list for the console's "authenticator changed" banner (Vera Q14).
-- In public so PostgREST can expose it as /rest/v1/rpc/my_mfa_factors; no arguments, so it can only
-- ever answer about the caller's own factors. Returns no secret, phone number or friendly name.
create function public.my_mfa_factors()
returns table (id uuid, factor_type text, status text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select f.id, f.factor_type::text, f.status::text, f.created_at, f.updated_at
  from auth.mfa_factors f
  where f.user_id = (select auth.uid())
  order by f.created_at, f.id;
$$;
revoke all on function public.my_mfa_factors() from public, anon;
grant execute on function public.my_mfa_factors() to authenticated;
