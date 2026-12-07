# data-profiles: public.profiles and the app-wide role  (owner: data-auth-engineer)

Status: design note with run-tested SQL. **No migration file exists yet** (owner: "don't build the app yet"). When the build starts, the SQL in section 2 becomes `supabase/migrations/<timestamp>_profiles.sql` unchanged, the SQL in section 10 becomes a second migration (`<timestamp>_session_liveness.sql`), and the tests in section 9 go into `supabase/tests/`. Vera approved the first version (`docs/security/auth-and-console-review.md` section 12b) with two low changes; both are applied in this version (sections 4 and 5). The session-liveness RPC (section 10) is a defined, tested design that is **unverified on hosted Supabase**; it needs Vera's review and test T-SESS-1. A read-only factor-list RPC for the console's "authenticator changed" banner (section 11, Vera Q14) is new in the wave-4 version and needs the same review; it becomes a third migration (`<timestamp>_mfa_factor_list.sql`).

Path / table: `public.profiles` (one row per `auth.users` row)
Auth: Supabase access token (JWT). Clients and functions use only the **project URL and the publishable key** (`sb_publishable_...`); the secret key is never used for anything here.
Input: none from clients. Rows are created by a trigger; the role changes only through an owner-run, guarded SQL block (section 4). Two RPCs, both with no arguments and both answering only for `auth.uid()`: `public.session_is_live()` (section 10) and `public.my_mfa_factors()` (section 11).
Output: a signed-in user can `select` their own row: `id`, `role`, `created_at`.
Errors: `42501` (PostgREST 401/403) on any write by a client; an empty result (not an error) when selecting another user's row; `permission denied` for `anon`.
Limits: none.
Side effects: signup inserts a `profiles` row (role `user`); deleting an auth user deletes the row (cascade).
Changed: 2026-12-07 first version. 2026-12-07 (wave 2): promotion block now refuses unless the email is confirmed and a verified TOTP factor exists (Vera low change 1, A10, A32); section 5 guard marked "role check only" with the other console checks listed (Vera low change 2); session-liveness RPC added (section 10, A24); tests extended from 13 to 34. 2026-12-07 (wave 4, owner decisions): ADR citation corrected to ADR 0002 section 4 step 4 (I3, F7g); `session_is_live` described as defined, with the `not_after` clause written as a conditional change (section 10); read-only factor-list RPC `my_mfa_factors()` added (section 11, Vera Q14); tests extended from 34 to 46. 2026-12-07 (A53): promotion block also refuses any non-`email` identity in `auth.identities` (column names unverified); tests extended from 46 to 48.

## 1. Table design

| Column | Type | Why |
|---|---|---|
| `id` | `uuid primary key references auth.users(id) on delete cascade` | Same id as the auth user; the cascade deletes the profile with the account (privacy skill rule 6). Supabase's guide says to reference the primary key and use `on delete cascade`. |
| `role` | `text not null default 'user' check (role in ('user','super_admin'))` | The app-wide authorization tier. `text` + `check` (not a Postgres enum) so adding a value later is a one-line constraint change. |
| `created_at` | `timestamptz not null default now()` | Audit basics. |

Left out on purpose: email and phone (already in `auth.users`, the Auth schema is not exposed, and copying PII doubles the places to protect), display name, avatar. If Wren's flows need a display name, a later request names the table, field and reason, and we add it with its own column privilege.

## 2. The SQL (tested; copy as the migration)

```sql
-- Hearthlist: public.profiles (app-wide role), signup trigger, role lock, is_super_admin().
-- Sources: https://supabase.com/docs/guides/auth/managing-user-data
--          https://supabase.com/docs/guides/database/postgres/row-level-security
--          https://supabase.com/docs/guides/database/postgres/column-level-security

create schema if not exists private;  -- not exposed through the API

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 1. RLS on. 2. Take back the default grants. 3. Give back SELECT only.
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
-- No INSERT, UPDATE or DELETE grant for any client role: the table has no safe client-writable column today.

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );
-- Deliberately no insert, update or delete policies.

-- Role lock (second layer): even if someone later grants UPDATE and adds an UPDATE policy,
-- a client session cannot change role, id or created_at.
-- Runs as the caller (security invoker), so current_user is the request's role.
create function private.profiles_lock_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.role is distinct from old.role
       or new.id is distinct from old.id
       or new.created_at is distinct from old.created_at then
      raise exception 'profiles.role, id and created_at cannot be changed by clients'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_lock_columns
  before update on public.profiles
  for each row execute function private.profiles_lock_columns();

-- Signup trigger: one profile per new auth user. Role is never read from metadata.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);  -- role takes its default, 'user'
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Helper for future RLS policies. Security definer so it can read profiles without recursion;
-- it only ever answers about the caller.
create function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'super_admin'
  );
$$;

-- Functions in private: nobody can call the trigger functions; signed-in users can call the helper.
revoke all on function private.profiles_lock_columns() from public;
revoke all on function private.handle_new_user() from public;
revoke all on function private.is_super_admin() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_super_admin() to authenticated;
```

Notes on the SQL:
- Trigger functions live in the unexposed `private` schema (same convention as `knowledge/data-auth-engineer/examples/01-household-rls-pglite/migration.sql`). If an earlier migration already created `private`, `if not exists` makes this safe. Only `public` is exposed through the API, so nobody can call them over RPC.
- `private.handle_new_user()` is `security definer` (runs as its owner, `postgres`, which bypasses RLS, so it can insert despite there being no insert policy), `set search_path = ''`, every name schema-qualified. It inserts only `id`. It never reads `raw_user_meta_data` or `raw_app_meta_data`, so metadata cannot choose the role.
- **A failing signup trigger blocks every signup** (Supabase warns about this). The tests below include the signup path; run them on any change to the function.
- `private.is_super_admin()` is `security definer` because it reads `profiles`; it only answers about the caller (`auth.uid()`), so it leaks nothing. In a policy write `(select private.is_super_admin())` so Postgres evaluates it once per statement, as the RLS guide advises for `auth.uid()`.

## 3. Why no client can change `role` (three independent layers)

1. **No grant.** `revoke all ... from anon, authenticated`, then `grant select` only. Without the `UPDATE` privilege, a client `update`, an `insert ... on conflict do update` (upsert), and `delete` all fail with `42501 permission denied` before any policy runs. Supabase's column-level-security guide: restrict with privileges, and "a table-level privilege is still in effect" unless revoked, which is why we revoke the table-level ones first. There are no safe columns to grant today (`role`, `id`, `created_at` are all server-owned), so there is no column-level `grant update (...)`. When a safe column such as `display_name` arrives, add `grant update (display_name) on public.profiles to authenticated;` plus an update policy, and nothing else.
2. **No policy.** RLS is on and only a select policy exists. No insert/update/delete policy means those commands match zero rows even if a grant were added.
3. **A trigger.** `profiles_lock_columns` raises `42501` when `current_user` is `anon` or `authenticated` and `role`, `id` or `created_at` differs. PostgREST runs each request under `SET LOCAL ROLE`, so `current_user` is the client's role. The trigger is `security invoker`, so it sees that role. Postgres fires it on every `UPDATE` regardless of grants or policies.

**Why it holds even if someone later adds an UPDATE policy:** a policy only filters rows; it does not grant the privilege (layer 1) and it does not run the trigger (layer 3). Test 10 proves it: it grants `UPDATE` and adds `using (true) with check (true)`, and the role change is still refused. With the trigger removed, that test fails (checked), so it guards the lock.

What the lock does not stop: anyone who can run SQL as `postgres` (SQL editor, migrations) or hold the **secret key** (`service_role`, bypasses RLS) can change roles. That is why the secret key is not used in this feature and stays out of the browser. Also: Postgres roles of other kinds (for example a future `security definer` function in `public` that updates `profiles`) bypass the lock by design; test 8 asserts today that no `public` function touches `profiles`. Any later change that writes `profiles.role` needs a Vera review.

Never use `user_metadata` for roles: users can edit it (Supabase's managing-user-data guide says not to use it in RLS or authorization). We do not use `app_metadata` either; the table is the single source of truth.

## 4. Promote the first super_admin, and demote

Owner runs this once in the Supabase dashboard SQL editor (runs as `postgres`, so the role-lock trigger allows it). Preconditions (A32, A13, A10): the dedicated console account has signed up, **confirmed its email**, signed in on the console origin and **enrolled and verified a TOTP factor**. The block below **refuses** (raises an exception, changes nothing) unless all of these hold:

1. exactly one `auth.users` row has that email (compared case-insensitively);
2. that row's `email_confirmed_at` is not null;
3. that user has a factor in `auth.mfa_factors` with `factor_type = 'totp'` and `status = 'verified'` (Vera's condition; phone factors do not count, A5);
4. the user has **no identity whose provider is not `email`** (A53: Google or any other provider linked to this account refuses the promotion, because automatic linking by verified email is on and a linked Google identity would put a `super_admin` session on the main origin, V1);
5. the user has a `profiles` row (the signup trigger ran) and exactly one row is updated.

```sql
-- Promote. Replace the email on the first line of the block. Never commit the real email.
do $$
declare
  v_email     constant text := 'owner@example.com';  -- the dedicated console account
  v_matches   int;
  v_id        uuid;
  v_confirmed timestamptz;
  v_updated   int;
begin
  select count(*) into v_matches from auth.users u where lower(u.email) = lower(v_email);
  if v_matches <> 1 then
    raise exception 'promotion refused: expected exactly 1 auth user for that email, found %', v_matches;
  end if;

  select u.id, u.email_confirmed_at into v_id, v_confirmed
  from auth.users u where lower(u.email) = lower(v_email);

  if v_confirmed is null then
    raise exception 'promotion refused: the email address is not confirmed';
  end if;

  if not exists (
    select 1 from auth.mfa_factors f
    where f.user_id = v_id and f.factor_type = 'totp' and f.status = 'verified'
  ) then
    raise exception 'promotion refused: no verified TOTP factor on this account';
  end if;

  -- A53: refuse when any identity other than 'email' is linked (e.g. 'google').
  -- auth.identities.user_id and .provider are UNVERIFIED on hosted Supabase (see below).
  if exists (
    select 1 from auth.identities i
    where i.user_id = v_id and i.provider <> 'email'
  ) then
    raise exception 'promotion refused: this account has a non-email identity (e.g. google); unlink it or use another account';
  end if;

  update public.profiles set role = 'super_admin' where id = v_id;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'promotion refused: no profiles row for this user (did the signup trigger run?)';
  end if;

  raise notice 'promoted user id % to super_admin', v_id;
end
$$;

-- Check the result (the SQL editor may not show notices). Expect exactly the accounts you intend.
select p.id, p.role from public.profiles p where p.role = 'super_admin';

-- Demote. No guard needed: removing the role only ever narrows access.
update public.profiles
set role = 'user'
where id = (select id from auth.users where lower(email) = lower('owner@example.com'))
returning id, role;
```

What this guard is and is not:
- It is a procedure guard, not a database wall. Anyone running raw SQL as `postgres` can still set the role directly; the block makes the owner's normal path safe, and the first three conditions are exactly what A10 and A32 need before the role lands (an unconfirmed address, or an account without TOTP, could otherwise be taken over and reach `aal2` by enrolling its own factor).
- It checks the state at promotion time. If the factor is unenrolled later, the console's per-request checks (A5 to A9: `aal2` in the token, fresh TOTP on Approve) are what stop the account. Unenrolling needs an `aal2` session (S6).
- Why a one-off block and not a stored function: a persistent function that writes `profiles.role` would be one more thing that must stay out of the API and be reviewed (section 3, last paragraph). A block leaves nothing behind. A stricter alternative is to make the lock trigger itself check these conditions when `role` becomes `super_admin`; that would also guard raw SQL, at the cost of blocking an emergency promotion from the editor. Not done; say if the owner wants it.
- A53 identity check: if the console account ever had Google linked, unlink it (and re-run the block, or run `select i.provider from auth.identities i where i.user_id = '<id>'`, after any identity or factor change) before relying on the role. The console address must also never be a Google account (`docs/api/data-auth-settings.md`). **Unverified:** the column names `auth.identities.user_id` and `auth.identities.provider` and the value `'email'` for password accounts on hosted Supabase; I did not find them in the pages I fetched. Run `select provider, user_id from auth.identities limit 5;` on a test project, and sign in once with Google there, before the owner relies on this check. The PGlite stub assumes exactly those names.
- Verified here on PGlite with stubbed `auth.users.email_confirmed_at`, `auth.mfa_factors` and `auth.identities` (section 9, tests 14 to 24, 47 and 48). **Not verified:** the column and enum values on the real `auth.mfa_factors` table. They come from Supabase's MFA guide (`status = 'verified'`, https://supabase.com/docs/guides/auth/auth-mfa, fetched 2026-12-07) and the docs list `totp` and `phone` factor types; run the block once against a Supabase test project before the owner relies on it.

Demotion takes effect on the next request, because functions read the role from the table (section 5), not from the token. Keep the number of super_admins tiny and the statement out of the repo with real emails. Optional later: log promotions in `audit_events`.

## 5. How a Netlify Function reads the role (publishable key + caller's JWT)

The select-own policy means a client created with the **publishable key and the caller's access token** can read exactly one row, the caller's, and RLS enforces that. No secret key needed. Pattern for the role lookup (the supabase-auth-engineer owns the code; this is the data contract).

**This sample is the role check only.** It is correct for answering "is this user a `super_admin`?" and nothing more. A console route (`/api/console/*`) must also pass these checks from `docs/security/auth-and-console-review.md`, and the guard in `netlify/lib/auth/` has to add them:
- A23: `iss`, `aud = authenticated`, `role = authenticated`, `is_anonymous !== true` and `exp` from the verified claims;
- A6: `aal === "aal2"` in the verified claims, on every request;
- A7 and A3: no `amr` entry is `oauth` and the newest `password` entry is under 12 hours old (A53, review §19.2 a);
- A24: the session is still live, by calling `public.session_is_live()` (section 10) with the caller's token on every request, and `getUser(token)` once on Approve;
- A8 and A9: Approve also needs the most recent `totp` entry in `amr` at most 5 minutes old, re-checked on the server;
- A1, A16, A20: Bearer header only, `Origin` check on writes, `CONSOLE_ENABLED` kill switch.

```js
import { createClient } from "@supabase/supabase-js";

// ROLE CHECK ONLY. Not a complete console guard: see the list above.
export async function checkSuperAdminRole(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  if (!token) return { status: 401 };
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: claims, error } = await supabase.auth.getClaims(token); // verifies signature + expiry
  if (error || !claims?.claims?.sub) return { status: 401 };
  const { data: profile } = await supabase
    .from("profiles").select("role").eq("id", claims.claims.sub).maybeSingle(); // RLS: own row only
  if (profile?.role !== "super_admin") return { status: 403 };               // no row = deny
  return { status: 200, userId: claims.claims.sub, supabase };               // supabase: caller-scoped client for the liveness RPC
}

// Session liveness (A24), run after the role check on every console request. Anything but `true` is a 401.
//   const { data: live, error } = await supabase.rpc("session_is_live");
//   if (error || live !== true) return { status: 401 };
// (supabase-js `rpc` call not run here; the SQL behind it is tested in section 9.)
```

Rules: 401 for no or invalid token, 403 for a valid user who is not `super_admin` (also when the profile row is missing: fail closed), 401 when the session is no longer live. Check on every request, never cache the role across requests. Do not read the role from the JWT or from `user_metadata`. Env vars: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (both public values; the rest of the key rules are in `knowledge/data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md`). Verify the exact `getClaims` return shape against the installed supabase-js version when this is built (not run here).

Why not a custom access-token hook that puts the role in the JWT: a demoted admin would keep access until the token expires, and it adds a hook to maintain. One indexed primary-key read per protected request is cheap and always current. Revisit if request volume makes it matter.

Future RLS policies (for example on an `agent_proposals` table in Postgres, if one is ever added) use the helper:
```sql
create policy "super_admin reads x" on public.x for select to authenticated
  using ( (select private.is_super_admin()) );
```

## 6. App-wide role vs homeowner/pro: recommendation

**Keep them separate.** `profiles.role` answers one question: "may this person use the Agent Console / approve changes?" (`user` or `super_admin`). It must not also carry "homeowner" or "pro":
- Household role is per household, not per person: it already lives in `household_members.role` (owner/member). One person can be an owner in one household and a member in another.
- "Pro" is a fact about a business, not a login tier: derive it from a `pros` row linked to the user (`pros.user_id`) created by the pro sign-up function (never by the client alone), and pro access to a chore comes from a `jobs` row, as in the existing examples.
- A person can be a homeowner and a pro; a single text role cannot express that. Mixing them also puts the console gate and ordinary signup in one column, so a bug in pro onboarding could touch the admin gate.

This conflicts with the current wording of the `supabase-data-auth` skill ("Roles: homeowner (default) and pro") and probably `docs/03-architecture.md` §7. Reported in the Handoff for agent-builder / Theo to align; `docs/decisions.md` has no entry on it.

## 7. Operational notes
- Free plan projects pause after about a week of low activity; a paused project fails sign-in and every role check, so protected functions return an error until it is resumed. Pro never pauses (flag to the orchestrator before real users).
- Existing auth users created before the migration get no profile from the trigger. Include a one-time backfill in the migration only if any exist: `insert into public.profiles (id) select id from auth.users on conflict do nothing;` (pre-launch: likely none).
- No views over `profiles` in `public` (they would bypass RLS unless `security_invoker = true`).

## 8. Sources
- Profiles table and signup trigger, `security definer` + `search_path = ''`, no client insert, user_metadata warning: https://supabase.com/docs/guides/auth/managing-user-data (fetched 2026-12-07). Note: that page's example grants `INSERT, UPDATE, DELETE` and an update policy to `authenticated`; we deliberately do not, because it would let users edit `role`.
- RLS, grants plus policies, `(select auth.uid())`, security definer helpers in a private schema: https://supabase.com/docs/guides/database/postgres/row-level-security (`knowledge/data-auth-engineer/docs/01-...`).
- Column-level privileges: https://supabase.com/docs/guides/database/postgres/column-level-security (fetched 2026-12-07). The page calls them an advanced feature and prefers RLS; here we use them only as the "no grant" layer.
- Keys and JWTs, `getClaims()`: https://supabase.com/docs/guides/getting-started/api-keys and https://supabase.com/docs/guides/auth/jwts (`knowledge/data-auth-engineer/docs/03-...`).
- Sessions, `session_id` claim, sign-out removes the `auth.sessions` row, expired rows can remain: https://supabase.com/docs/guides/auth/sessions (fetched 2026-12-07).
- MFA: `auth.mfa_factors` with `status = 'verified'`, `aal` and `amr` claims: https://supabase.com/docs/guides/auth/auth-mfa and https://supabase.com/docs/guides/auth/auth-mfa/totp (fetched 2026-12-07).
- Security review that sets the requirements (A5 to A10, A24, A27 to A32, T-SESS-1; the S-numbers used in this note, such as S4, S6, S11 and S15, are the source references in its section 0): `docs/security/auth-and-console-review.md`; design: `docs/adr/0002-supabase-auth-and-roles.md` section 4 step 4 (the session-liveness RPC; I3, F7g).
- Postgres trigger/`current_user` behaviour: https://www.postgresql.org/docs/current/plpgsql-trigger.html (not re-fetched; behaviour verified by the tests below).

## 9. RLS tests to ship with the migration

Run now against the SQL in sections 2, 4, 10 and 11 on PGlite (Postgres in WebAssembly), Node 22, `@electric-sql/pglite` 0.6: **48 of 48 pass** (the original 13, 21 for the promotion guard and liveness, 12 for the factor-list RPC and the `not_after` variant, and 2 for the A53 identity check). The two new tests are rows 47 and 48 below but sit right after the unconfirmed/no-factor promotion tests in the file, so the file's own numbering (node's `not ok N`) is shifted by 2 from test 20 on; the mutation numbers in the next two sentences use the pre-A53 numbering. Mutation checks (each makes the suite fail, so the tests detect the mistake): trigger removed, tests 10 fails (12 pass, 1 fail); promotion guard conditions removed, tests 16 to 19 fail; `user_id` condition removed from the liveness function, tests 27 and 30 fail; `security definer` removed, tests 26 to 30 and 34 fail. Factor-list mutations: `user_id` filter replaced by `true`, tests 36, 38, 39, 40 and 45 fail; `security definer` removed, tests 36 to 40, 44 and 45 fail; `f.secret` added to the output, test 37 fails. A53 mutations (file numbering): `i.provider <> 'email'` replaced by `false` makes the google test fail (1 fail); `i.user_id = v_id` replaced by `true` makes 4 promotion tests fail (another user's Google identity must not block this account, and the successful promotions now refuse). All earlier mutations were re-run against the 48-test suite and still fail the same tests.

| # | Test | Expected |
|---|---|---|
| 1 | RLS enabled on `public.profiles` | true |
| 2 | Signup trigger: one row per new user, role `user`; metadata `{"role":"super_admin"}` in both `raw_user_meta_data` and `raw_app_meta_data` ignored | role = `user` |
| 3 | User A selects: sees only A's row; `where id = B` returns 0 rows | pass |
| 4 | `anon` select | `42501 permission denied` |
| 5 | A updates own `role` or `created_at` | `42501` |
| 6 | A upserts own role (`insert ... on conflict do update`) | `42501` |
| 7 | A inserts or deletes a profile | `42501` |
| 8 | RPC: no function in `public` mentions `profiles`; A calling `private.handle_new_user()` or the lock function | none found; `42501` |
| 9 | RPC: a security-invoker `public` function that updates role | `42501` |
| 10 | Future mistake: `grant update` + `using (true)` policy added; A updates role | still refused by the trigger |
| 11 | Owner (`postgres`) promotes and demotes | works |
| 12 | `private.is_super_admin()`: true for a super_admin caller, false for a user, `anon` denied | pass |
| 13 | Deleting the auth user deletes the profile | cascade |
| 14 | Promotion guard: set up accounts (unconfirmed, no factor, unverified TOTP, verified phone only, good, duplicate email) | setup |
| 15 | Promotion block, unknown email | refused (`expected exactly 1 auth user`) |
| 16 | Email not confirmed, even with a verified TOTP factor | refused, role stays `user` |
| 17 | Confirmed email, no factor | refused, role stays `user` |
| 18 | TOTP factor enrolled but `unverified` | refused, role stays `user` |
| 19 | Only a verified phone factor | refused (A5: TOTP required) |
| 20 | Two auth users with the same email (different case) | refused (`found 2`), nothing changes |
| 21 | Confirmed and TOTP-verified but no `profiles` row | refused (`no profiles row`) |
| 22 | Confirmed + verified TOTP, email typed in a different case | promoted; exactly one more `super_admin` |
| 23 | Demotion statement | works, no guard |
| 24 | A client session reads `auth.mfa_factors` or `auth.users` | `42501` |
| 25 | Liveness: set up sessions for A and B | setup |
| 26 | `session_is_live()` with A's own live `session_id` | `true` |
| 27 | A's token carrying B's `session_id` | `false` (the `user_id` must match `auth.uid()`) |
| 28 | After the session row is deleted (sign-out); B's session unaffected | `false` for A, `true` for B |
| 29 | Missing, empty or malformed (`not-a-uuid`) `session_id` claim | `false`, no error |
| 30 | Role `authenticated` with no `sub` claim | `false` |
| 31 | `anon` calls it | `42501` |
| 32 | Called with an argument | `42883` (no such function: it takes no argument) |
| 33 | A client reads `auth.sessions` directly | `42501` (only the definer function can) |
| 34 | Function is `security definer`, `search_path=""`, execute only for `authenticated` (no PUBLIC, no `anon`) | pass |
| 35 | Factor list: set up factors for A (two) and B (one) with secret, phone and friendly name filled in | setup |
| 36 | `my_mfa_factors()` as A | A's two factor ids, types and statuses, oldest first; none of B's |
| 37 | Columns returned | exactly `id, factor_type, status, created_at, updated_at`; no secret, phone, friendly name or `user_id` |
| 38 | B calls it, and filters for A's factor id | only B's factor; 0 rows for A's id |
| 39 | Authenticated user with no factors | empty list, no error |
| 40 | Authenticated role with no `sub` claim | empty list |
| 41 | `anon` calls it | `42501` |
| 42 | Called with an argument | `42883` |
| 43 | A client selects, inserts, updates or deletes `auth.mfa_factors` directly | `42501` each |
| 44 | Function is `stable`, `security definer`, `search_path=""`, execute only for `authenticated` | pass |
| 45 | A new factor or a status change shows on the next call | pass |
| 46 | Conditional `not_after` variant (separate database with the column added): null and future stay live, past is not live | pass |
| 47 | Promotion block, account confirmed with verified TOTP but with an `email` and a `google` identity (A53) | refused (`non-email identity`), role stays `user` |
| 48 | Same account with an email-only identity, while another account has a `google` identity | promoted (the check is per user); exactly that account changes |

In the repo, the same assertions go into `supabase/tests/profiles.test.sql` as pgTAP (`throws_ok(..., '42501')`, `results_eq`) and run with `supabase test db` on a local Supabase. The promotion block is not a migration, so its cases run in the test as a `do` block with the email substituted; in pgTAP, wrap each in `throws_ok($$ ... $$, 'P0001')`. **Not verified here:** the real `auth` schema (the test uses stubs for `auth.users`, `auth.mfa_factors`, `auth.sessions`, `auth.uid()` and `auth.jwt()`), PostgREST's `SET LOCAL ROLE` handling, the real `supabase test db` run, whether a `security definer` function can read `auth.sessions` on hosted Supabase (test T-SESS-1, section 10), and the supabase-js calls in section 5. Test 2's signup path should be repeated once with a real sign-up on a Supabase test project. The PGlite harness reuses the stub pattern of `knowledge/data-auth-engineer/examples/01-household-rls-pglite/`.

Test file used (Node, `node --test`; `./stubs.sql`, `./profiles.sql` = section 2, `./liveness.sql` = section 10, `./factors.sql` = section 11, `./liveness_not_after.sql` = the conditional change in section 10, `./promote.sql` = the section 4 block; the stub below also has `auth.identities`):

```js
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const here = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002",
      ADMIN = "dddddddd-0000-4000-8000-000000000004", EVIL = "eeeeeeee-0000-4000-8000-000000000005";
let db;
async function as(user, sql, params = [], pre = "", claims = {}) {
  let out, err;
  await db.transaction(async (tx) => {
    if (pre) await tx.exec(pre);
    await tx.exec(`set local role ${user || claims.anonymousRole ? "authenticated" : "anon"}`);
    const c = { ...(user ? { sub: user } : {}), ...claims }; delete c.anonymousRole;
    if (user || Object.keys(c).length) await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(c)]);
    try { out = await tx.query(sql, params); } catch (e) { err = e; }
    await tx.rollback();
  });
  if (err) throw err; return out;
}
const denied = (e) => e.code === "42501";
before(async () => {
  db = new PGlite();
  await db.exec(here("./stubs.sql")); await db.exec(here("./profiles.sql")); await db.exec(here("./liveness.sql")); await db.exec(here("./factors.sql"));
  await db.exec(`insert into auth.users (id, email) values ('${A}','a@x'),('${B}','b@x'),('${ADMIN}','admin@x');
    insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
      ('${EVIL}','evil@x','{"role":"super_admin"}','{"role":"super_admin"}');
    update public.profiles set role = 'super_admin' where id = '${ADMIN}';`);
});
test("RLS is on for public.profiles", async () => {
  const { rows } = await db.query("select relrowsecurity from pg_class where oid = 'public.profiles'::regclass");
  assert.equal(rows[0].relrowsecurity, true);
});
test("trigger creates a profile for each signup, role user; metadata role ignored", async () => {
  const { rows } = await db.query("select id, role from public.profiles order by id");
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.id === EVIL).role, "user");
  assert.equal(rows.find((r) => r.id === A).role, "user");
});
test("user A reads only their own row; B's is invisible", async () => {
  assert.deepEqual((await as(A, "select id from public.profiles")).rows.map((r) => r.id), [A]);
  assert.equal((await as(A, "select id from public.profiles where id = $1", [B])).rows.length, 0);
});
test("anon can't read anything", async () => {
  await assert.rejects(as(null, "select * from public.profiles"), (e) => denied(e) && /permission denied/.test(e.message));
});
test("UPDATE of own role is refused (no grant)", async () => {
  await assert.rejects(as(A, "update public.profiles set role = 'super_admin' where id = $1", [A]), denied);
  await assert.rejects(as(A, "update public.profiles set created_at = now() where id = $1", [A]), denied);
});
test("upsert of own role is refused (no insert/update grant)", async () => {
  await assert.rejects(as(A, "insert into public.profiles (id, role) values ($1,'super_admin') on conflict (id) do update set role = excluded.role", [A]), denied);
});
test("insert and delete are refused for clients", async () => {
  await assert.rejects(as(A, "insert into public.profiles (id, role) values (gen_random_uuid(),'user')"), denied);
  await assert.rejects(as(A, "delete from public.profiles where id = $1", [A]), denied);
});
test("RPC: no function in public touches profiles; private trigger functions aren't callable", async () => {
  const { rows } = await db.query("select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and prosrc ilike '%profiles%'");
  assert.deepEqual(rows, []);
  await assert.rejects(as(A, "select private.handle_new_user()"), denied);
  await assert.rejects(as(A, "select private.profiles_lock_columns()"), denied);
});
test("RPC: a security-invoker function can't change role either", async () => {
  const pre = `create function public.try_promote() returns void language sql as $$ update public.profiles set role='super_admin' where id = auth.uid() $$;
               grant execute on function public.try_promote() to authenticated;`;
  await assert.rejects(as(A, "select public.try_promote()", [], pre), denied);
});
test("role lock holds even if a later migration grants UPDATE and adds a permissive policy", async () => {
  const pre = `grant update on public.profiles to authenticated;
               create policy oops on public.profiles for update to authenticated using (true) with check (true);`;
  await assert.rejects(as(A, "update public.profiles set role = 'super_admin' where id = $1", [A], pre),
    (e) => denied(e) && /cannot be changed/.test(e.message));
  // even touching another user's row via the oops policy can't change role
  await assert.rejects(as(A, "update public.profiles set role = 'super_admin'", [], pre), (e) => /cannot be changed/.test(e.message));
});
test("owner (postgres) can promote and demote", async () => {
  await db.exec(`update public.profiles set role='super_admin' where id='${A}'`);
  assert.equal((await db.query("select role from public.profiles where id=$1",[A])).rows[0].role, "super_admin");
  await db.exec(`update public.profiles set role='user' where id='${A}'`);
  assert.equal((await db.query("select role from public.profiles where id=$1",[A])).rows[0].role, "user");
});
test("is_super_admin(): true only for the super_admin caller; false for anon-less users", async () => {
  assert.equal((await as(ADMIN, "select private.is_super_admin() as r")).rows[0].r, true);
  assert.equal((await as(A, "select private.is_super_admin() as r")).rows[0].r, false);
  await assert.rejects(as(null, "select private.is_super_admin()"), denied);
});
test("deleting the auth user deletes the profile", async () => {
  await db.exec(`delete from auth.users where id='${EVIL}'`);
  assert.equal((await db.query("select 1 from public.profiles where id=$1",[EVIL])).rows.length, 0);
});

// ---------- Promotion guard (section 4) ----------
const promoteSql = (email) => here("./promote.sql").replace("owner@example.com", email);
const P = {
  unconf: "11111111-0000-4000-8000-0000000000a1", nofactor: "11111111-0000-4000-8000-0000000000a2",
  unver:  "11111111-0000-4000-8000-0000000000a3", phone:    "11111111-0000-4000-8000-0000000000a4",
  good:   "11111111-0000-4000-8000-0000000000a5", dup1:     "11111111-0000-4000-8000-0000000000a6",
};
const roleOf = async (id) => (await db.query("select role from public.profiles where id=$1", [id])).rows[0].role;
test("promotion guard: set up accounts", async () => {
  await db.exec(`
    insert into auth.users (id, email, email_confirmed_at) values
      ('${P.unconf}','unconf@x', null), ('${P.nofactor}','nofactor@x', now()), ('${P.unver}','unver@x', now()),
      ('${P.phone}','phone@x', now()), ('${P.good}','Good@X', now());
    insert into auth.mfa_factors (user_id, factor_type, status) values
      ('${P.unconf}','totp','verified'),    -- verified TOTP but unconfirmed email
      ('${P.unver}','totp','unverified'),   -- enrolled, never verified
      ('${P.phone}','phone','verified'),    -- verified, but not TOTP
      ('${P.good}','totp','verified');`);
});
test("promotion refused: unknown email", async () => {
  await assert.rejects(db.exec(promoteSql("nobody@x")), /promotion refused: expected exactly 1 auth user/);
});
test("promotion refused: email not confirmed (even with a verified TOTP factor)", async () => {
  await assert.rejects(db.exec(promoteSql("unconf@x")), /email address is not confirmed/);
  assert.equal(await roleOf(P.unconf), "user");
});
test("promotion refused: confirmed email but no factor", async () => {
  await assert.rejects(db.exec(promoteSql("nofactor@x")), /no verified TOTP factor/);
  assert.equal(await roleOf(P.nofactor), "user");
});
test("promotion refused: TOTP factor enrolled but not verified", async () => {
  await assert.rejects(db.exec(promoteSql("unver@x")), /no verified TOTP factor/);
  assert.equal(await roleOf(P.unver), "user");
});
test("promotion refused: only a verified phone factor (A5: TOTP required)", async () => {
  await assert.rejects(db.exec(promoteSql("phone@x")), /no verified TOTP factor/);
  assert.equal(await roleOf(P.phone), "user");
});
test("promotion refused: a google identity exists (A53), even with confirmed email + verified TOTP", async () => {
  await db.exec(`insert into auth.identities (user_id, provider) values ('${P.good}','email'), ('${P.good}','google')`);
  await assert.rejects(db.exec(promoteSql("good@x")), /non-email identity/);
  assert.equal(await roleOf(P.good), "user");
  await db.exec(`delete from auth.identities where user_id='${P.good}'`);
});
test("promotion passes with an email-only identity (A53)", async () => {
  // another account's google identity must not block this one (the check is per user)
  await db.exec(`insert into auth.identities (user_id, provider) values ('${P.good}','email'), ('${P.nofactor}','google')`);
  await db.exec(promoteSql("good@x"));
  assert.equal(await roleOf(P.good), "super_admin");
  await db.exec(`update public.profiles set role='user' where id='${P.good}'`);
  await db.exec(`delete from auth.identities where user_id in ('${P.good}','${P.nofactor}')`);
});
test("promotion refused: two auth users share the email (ambiguous)", async () => {
  await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${P.dup1}','dup@x', now()), (gen_random_uuid(),'DUP@x', now())`);
  await assert.rejects(db.exec(promoteSql("dup@x")), /found 2/);
  assert.equal(await roleOf(P.dup1), "user");
});
test("promotion refused: confirmed + TOTP but no profiles row", async () => {
  await db.exec(`delete from public.profiles where id='${P.good}'`);
  await assert.rejects(db.exec(promoteSql("good@x")), /no profiles row/);
  await db.exec(`insert into public.profiles (id) values ('${P.good}')`);
});
test("promotion works: confirmed email + verified TOTP (email match ignores case); exactly one row changes", async () => {
  const before = (await db.query("select count(*)::int n from public.profiles where role='super_admin'")).rows[0].n;
  await db.exec(promoteSql("GOOD@x"));
  assert.equal(await roleOf(P.good), "super_admin");
  const after = (await db.query("select count(*)::int n from public.profiles where role='super_admin'")).rows[0].n;
  assert.equal(after, before + 1);
});
test("demotion (section 4) still works as postgres, no guard needed", async () => {
  await db.exec(`update public.profiles set role='user' where id = (select id from auth.users where email='Good@X')`);
  assert.equal(await roleOf(P.good), "user");
});
test("a client session can't read auth.mfa_factors or auth.users to probe the guard", async () => {
  await assert.rejects(as(A, "select * from auth.mfa_factors"), denied);
  await assert.rejects(as(A, "select * from auth.users"), denied);
});

// ---------- Session-liveness RPC (section 10) ----------
const S = { a: "22222222-0000-4000-8000-0000000000b1", b: "22222222-0000-4000-8000-0000000000b2" };
test("liveness: set up sessions for A and B", async () => {
  await db.exec(`insert into auth.sessions (id, user_id) values ('${S.a}','${A}'), ('${S.b}','${B}')`);
});
test("liveness: true for A's own live session", async () => {
  assert.equal((await as(A, "select public.session_is_live() as r", [], "", { session_id: S.a })).rows[0].r, true);
});
test("liveness: false when the token names B's session (user_id must match auth.uid())", async () => {
  assert.equal((await as(A, "select public.session_is_live() as r", [], "", { session_id: S.b })).rows[0].r, false);
});
test("liveness: false after sign-out (session row deleted); other sessions unaffected", async () => {
  await db.exec(`delete from auth.sessions where id='${S.a}'`);
  assert.equal((await as(A, "select public.session_is_live() as r", [], "", { session_id: S.a })).rows[0].r, false);
  assert.equal((await as(B, "select public.session_is_live() as r", [], "", { session_id: S.b })).rows[0].r, true);
});
test("liveness: false (not an error) for a missing, empty or malformed session_id claim", async () => {
  assert.equal((await as(B, "select public.session_is_live() as r")).rows[0].r, false);
  assert.equal((await as(B, "select public.session_is_live() as r", [], "", { session_id: "" })).rows[0].r, false);
  assert.equal((await as(B, "select public.session_is_live() as r", [], "", { session_id: "not-a-uuid" })).rows[0].r, false);
});
test("liveness: false for an authenticated role with no sub claim", async () => {
  assert.equal((await as(null, "select public.session_is_live() as r", [], "", { anonymousRole: true, session_id: S.b })).rows[0].r, false);
});
test("liveness: anon can't call it (42501)", async () => {
  await assert.rejects(as(null, "select public.session_is_live()"), denied);
});
test("liveness: takes no argument, so a caller can't ask about someone else's session", async () => {
  await assert.rejects(as(B, "select public.session_is_live($1::uuid)", [S.a]), (e) => e.code === "42883");
});
test("liveness: the client role can't read auth.sessions itself (the definer function is what reads it)", async () => {
  await assert.rejects(as(B, "select * from auth.sessions"), denied);
});
test("liveness: function is security definer with search_path = '' and no PUBLIC/anon execute", async () => {
  const { rows } = await db.query(`select prosecdef, proconfig, proacl::text acl from pg_proc where oid = 'public.session_is_live()'::regprocedure`);
  assert.equal(rows[0].prosecdef, true);
  assert.deepEqual(rows[0].proconfig, ['search_path=""']);
  assert.ok(!/(^|[{,])=X/.test(rows[0].acl) && !/anon=/.test(rows[0].acl), rows[0].acl);
  assert.match(rows[0].acl, /authenticated=X/);
});
// ---------- Factor-list RPC (section 11) ----------
const F = { a1: "33333333-0000-4000-8000-0000000000c1", a2: "33333333-0000-4000-8000-0000000000c2", b1: "33333333-0000-4000-8000-0000000000c3" };
test("factors: set up factors for A (two) and B (one), with secret, phone and name filled in", async () => {
  await db.exec(`insert into auth.mfa_factors (id, user_id, factor_type, status, friendly_name, secret, phone, created_at, updated_at) values
    ('${F.a1}','${A}','totp','verified','Phone app','JBSWY3DPEHPK3PXP',null,'2026-01-01 10:00+00','2026-01-02 10:00+00'),
    ('${F.a2}','${A}','phone','unverified','Mobile',null,'+15550100','2026-02-01 10:00+00','2026-02-01 10:00+00'),
    ('${F.b1}','${B}','totp','verified','B app','KRSXG5CTMVRXEZLU',null,'2026-03-01 10:00+00','2026-03-01 10:00+00')`);
});
test("factors: A sees exactly A's two factors, oldest first, and none of B's", async () => {
  const { rows } = await as(A, "select * from public.my_mfa_factors()");
  assert.deepEqual(rows.map((r) => r.id), [F.a1, F.a2]);
  assert.deepEqual(rows.map((r) => [r.factor_type, r.status]), [["totp", "verified"], ["phone", "unverified"]]);
  assert.ok(rows.every((r) => r.created_at instanceof Date && r.updated_at instanceof Date));
});
test("factors: only id, factor_type, status, created_at, updated_at come back (no secret, phone, friendly_name, user_id)", async () => {
  const r = await as(A, "select * from public.my_mfa_factors()");
  assert.deepEqual(r.fields.map((f) => f.name), ["id", "factor_type", "status", "created_at", "updated_at"]);
  assert.ok(!JSON.stringify(r.rows).match(/JBSWY3|\+1555|Phone app|Mobile/));
});
test("factors: a different user cannot see A's factors by any means (B sees only B's)", async () => {
  const { rows } = await as(B, "select * from public.my_mfa_factors()");
  assert.deepEqual(rows.map((r) => r.id), [F.b1]);
  assert.equal((await as(B, "select count(*)::int n from public.my_mfa_factors() where id = $1", [F.a1])).rows[0].n, 0);
});
test("factors: authenticated user with no factors gets an empty list, not an error", async () => {
  assert.equal((await as(ADMIN, "select * from public.my_mfa_factors()")).rows.length, 0);
});
test("factors: authenticated role with no sub claim gets an empty list", async () => {
  assert.equal((await as(null, "select * from public.my_mfa_factors()", [], "", { anonymousRole: true })).rows.length, 0);
});
test("factors: anon can't call it (42501)", async () => {
  await assert.rejects(as(null, "select * from public.my_mfa_factors()"), denied);
});
test("factors: takes no argument, so a caller can't ask about another user (42883)", async () => {
  await assert.rejects(as(B, "select * from public.my_mfa_factors($1::uuid)", [A]), (e) => e.code === "42883");
});
test("factors: read-only; a client can't write auth.mfa_factors or read it directly", async () => {
  await assert.rejects(as(A, "select * from auth.mfa_factors"), denied);
  await assert.rejects(as(A, "delete from auth.mfa_factors where user_id = $1", [A]), denied);
  await assert.rejects(as(A, "update auth.mfa_factors set status = 'verified'"), denied);
  await assert.rejects(as(A, "insert into auth.mfa_factors (user_id, factor_type, status) values ($1,'totp','verified')", [A]), denied);
});
test("factors: function is stable, security definer, search_path = '', execute only for authenticated", async () => {
  const { rows } = await db.query(`select prosecdef, provolatile, proconfig, proacl::text acl from pg_proc where oid = 'public.my_mfa_factors()'::regprocedure`);
  assert.equal(rows[0].prosecdef, true);
  assert.equal(rows[0].provolatile, "s");
  assert.deepEqual(rows[0].proconfig, ['search_path=""']);
  assert.ok(!/(^|[{,])=X/.test(rows[0].acl) && !/anon=/.test(rows[0].acl), rows[0].acl);
  assert.match(rows[0].acl, /authenticated=X/);
});
test("factors: the banner sees a change (new factor, status flip) on the next call", async () => {
  const pre = `insert into auth.mfa_factors (user_id, factor_type, status) values ('${B}','totp','unverified');
               update auth.mfa_factors set status='unverified', updated_at=now() where id='${F.b1}'`;
  const { rows } = await as(B, "select factor_type, status from public.my_mfa_factors() order by status", [], pre);
  assert.deepEqual(rows.map((r) => r.status), ["unverified", "unverified"]);
});

// ---------- Conditional: not_after clause (section 10), run on a separate database with the column added ----------
test("liveness variant: with auth.sessions.not_after present, a timed-out session is not live; null and future are", async () => {
  const d2 = new PGlite();
  await d2.exec(here("./stubs.sql"));
  await d2.exec("alter table auth.sessions add column not_after timestamptz");
  await d2.exec(here("./liveness_not_after.sql"));
  const U = "44444444-0000-4000-8000-000000000001";
  const ids = { nul: "55555555-0000-4000-8000-000000000001", fut: "55555555-0000-4000-8000-000000000002", past: "55555555-0000-4000-8000-000000000003" };
  await d2.exec(`insert into auth.users (id,email) values ('${U}','u@x');
    insert into auth.sessions (id,user_id,not_after) values
      ('${ids.nul}','${U}',null), ('${ids.fut}','${U}', now() + interval '1 hour'), ('${ids.past}','${U}', now() - interval '1 minute')`);
  const live = async (sid) => { let r; await d2.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, session_id: sid })]);
    r = (await tx.query("select public.session_is_live() as r")).rows[0].r; await tx.rollback(); }); return r; };
  assert.equal(await live(ids.nul), true);
  assert.equal(await live(ids.fut), true);
  assert.equal(await live(ids.past), false);
});
```

Stub file used (test only, never a migration; the `auth.*` tables list only the columns the tests use):

```sql
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
-- Stand-ins for the real Supabase auth tables (names and columns used here only).
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  factor_type text not null check (factor_type in ('totp','phone','webauthn')),
  status text not null check (status in ('unverified','verified')),
  -- columns the factor-list RPC must NOT return (names as on Supabase; stub only)
  friendly_name text, secret text, phone text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- Stand-in for auth.identities (A53). Column names user_id and provider are UNVERIFIED on hosted Supabase.
create table auth.identities (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null);
create table auth.sessions (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade);
-- Same shape as Supabase's helpers: claims come from the request.jwt.claims setting.
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
grant usage on schema auth to anon, authenticated;
-- No table grants on auth.* for client roles (like the real, unexposed auth schema).
```

## 10. Session-liveness RPC (A24, ADR 0002 section 4 step 4)

**Status: defined and tested on PGlite; not yet run on hosted Supabase.** The SQL below passes the PGlite tests (section 9, tests 25 to 34), but PGlite stubs `auth.sessions`. Whether a `security definer` function owned by `postgres` may read the real `auth.sessions` table is not stated in the Supabase docs and is flagged in both ADR 0002 and Vera's review. Test **T-SESS-1** settles it. Until it passes on a Supabase test project, console functions must not rely on this RPC alone (see "If T-SESS-1 fails").

What it answers: "does the `session_id` claim of the token I was called with exist in `auth.sessions` for the user in that token?" Supabase documents this check for sensitive actions: sign-out removes the session rows, so a missing row means the user signed out (https://supabase.com/docs/guides/auth/sessions, "How to ensure an access token (JWT) cannot be used after a user signs out", fetched 2026-12-07). It proves **not signed out**, not **not expired**: the same page says rows can remain after a time-box or inactivity timeout. Expiry stays with A3 and A7.

Migration `<timestamp>_session_liveness.sql`:

```sql
-- Session-liveness RPC (A24, ADR 0002 section 4 step 4). Not yet run on hosted Supabase: test T-SESS-1.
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
```

Design choices:
- **No arguments.** The only inputs are `auth.uid()` and `auth.jwt()`, both read from the request's verified claims, so a caller cannot ask about anyone else's session (test 32). Vera's T-SESS-1 requires "ignores any argument"; having none is the strongest form.
- **In `public`, not `private`.** Only `public` is exposed through the Data API, so only a `public` function can be called as `supabase.rpc("session_is_live")` with the caller's token. It does not mention `profiles`, so test 8 still holds. It becomes `POST /rest/v1/rpc/session_is_live`.
- **`security definer`** because client roles have no privilege on the `auth` schema's tables (test 33). **`set search_path = ''`**, every name schema-qualified (A31, S15).
- **Grants.** `revoke all ... from public, anon`, then `grant execute ... to authenticated`. Postgres grants execute to `PUBLIC` by default and Supabase's guide says any role can run a function unless revoked (S15), so the explicit revoke is needed; naming `anon` as well is deliberate because Supabase projects can also grant on new functions to `anon` directly (not re-verified here; the extra revoke is harmless). `service_role` is not used by anything in this design. Test 31 proves `anon` is refused; test 34 proves the ACL has only the owner and `authenticated`.
- **Text comparison** (`s.id::text = ...`) so a malformed `session_id` claim returns `false` instead of raising a cast error (test 29).
- **Fails closed.** `null` claim, no `sub`, other user's session, deleted session: all `false`. The caller treats anything other than `true` (including an RPC error or a paused project) as 401.
- **Cost.** One primary-key lookup on `auth.sessions` per console request, through the Data API (unlimited requests on every plan, ADR 0002).
- **Time-box clause: conditional, not in the migration above.** See "Conditional change: `not_after`" below. Vera's ruling (review section 17.4): add it only after T-SESS-1 confirms the column exists.

### Conditional change: `not_after` (apply only after T-SESS-1 confirms the column)

Vera (review section 17.4) accepted adding `and (s.not_after is null or s.not_after > now())` to the function, **only after the T-SESS-1 run shows `auth.sessions.not_after` exists on hosted Supabase**. Until then the migration above ships unchanged. Why it is conditional: the Supabase docs fetched here do not describe the column, and a `language sql` body is checked when the function is created, so a missing column makes the migration fail loudly rather than silently. On Free the column is null and the clause changes nothing; on Pro with a session time-box it stops a timed-out session whose row still exists. It is defence in depth: A3 and A7 (12 hours from `amr`) stay the gate.

Steps: (1) run T-SESS-1 below; (2) in the SQL editor of the test project run `select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'sessions' and column_name = 'not_after'` and expect one row; (3) only then ship a follow-up migration `<timestamp>_session_liveness_not_after.sql`:

```sql
create or replace function public.session_is_live() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.sessions s
    where s.user_id = (select auth.uid())
      and s.id::text = (select auth.jwt() ->> 'session_id')
      and (s.not_after is null or s.not_after > now())
  );
$$;
-- create or replace keeps the existing grants; confirm with test 34 after applying.
```

Run on PGlite with a stub column added (test 46, a separate database): null and future `not_after` stay live, a past one is not live. That proves the clause, not that the real column exists or means "time-box end".

**Test T-SESS-1** (from `docs/security/auth-and-console-review.md` section 15, verbatim): "The session-liveness RPC returns true for a live session and false after `signOut()`. It ignores any argument and answers only for `auth.uid()`. `anon` can't call it. Confirms a definer function can read `auth.sessions` on hosted Supabase."

Run on a Supabase **test** project (not production), with a throwaway user, using only the publishable key:
1. Sign in; call `rpc("session_is_live")` with that session's access token: expect `true`. (This is the step that confirms the definer function can read `auth.sessions`: a `permission denied for table sessions` error here is the failure.)
2. Call it with only the publishable key and no user token (role `anon`): expect an error (permission denied), not `false`.
3. Call it with a body argument (`{"x": "<another session id>"}`): expect PostgREST `PGRST202` / 404 (no such function), not an answer.
4. Keep a copy of the access token, call `signOut()`, then call the RPC again with the **old access token**: expect `false`. The token itself still verifies until `exp` (S4), which is the point of the RPC.
5. With two throwaway users signed in, confirm user 1's token never reports anything about user 2's session (sign user 2 out, user 1's result stays `true`).
Record the result in `docs/security/` or the QA report; QA (Quinn) owns the automated version in `supabase/tests/` and `tests/functions/`.

If T-SESS-1 fails (permission denied on `auth.sessions`):
- Do not work around it with the secret key (ADR 0002, owner rule).
- Report to Vera and Theo. The fallbacks on the table in the review are: `getUser(token)` on every Approve (A24 already requires it; test T-TOK-4 settles whether it returns `session_not_found` for a signed-out session) and the shorter access-token lifetime (Auth settings, `docs/api/data-auth-settings.md`), which bounds how long a signed-out token works elsewhere. Console polling must not call `getUser` (per-IP limit of 30 per 5 minutes, S11).
- Any grant on `auth.*` objects would change a Supabase-managed schema: needs Vera's review first, and may not be permitted on hosted projects (unverified).

## 11. Read-only factor list for the console banner (Vera Q14)

Why: the console shows an "authenticator changed" banner when the `super_admin`'s MFA factors change (Vera, review section 17.4, Q14). The factor list must come from the server: a client-side `listFactors()` can be suppressed by whoever holds the session. This RPC answers only for the caller; the banner logic (acknowledgement as an audit event, raising again on a new change) is not in the database and belongs to `agent-console-engineer` and `supabase-auth-engineer`.

**Status:** defined and tested on PGlite (tests 35 to 45); not yet run on hosted Supabase. Needs Vera's review (it reads `auth.*`). Migration `<timestamp>_mfa_factor_list.sql`:

```sql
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
```

Contract (for the caller, `POST /rest/v1/rpc/my_mfa_factors` with the caller's access token and the publishable key, body `{}`):
- Returns the caller's rows only: `id` (uuid), `factor_type` (`totp`, `phone` or `webauthn`), `status` (`unverified` or `verified`), `created_at`, `updated_at`. Oldest first, so the list is stable between calls.
- Never returned: the TOTP secret, phone number, friendly name, `user_id` or any other column. Do not add them.
- No factors, or no `sub` claim: an empty list, not an error. `anon`: permission denied (`42501`, PostgREST 401 or 403). Any argument: no such function (`42883`, PostgREST `PGRST202`).
- Read-only: a `stable` SQL function with one `select`. It grants nothing on `auth.mfa_factors`; clients still cannot read or write that table (test 43).
- How the banner detects a change: compare the list (ids, statuses, `updated_at`) with the one acknowledged earlier. A removed factor shows as a missing id; an enrolled or re-verified one as a new id or a newer `updated_at`.
- Cost: one indexed lookup per call through the Data API. Call it on console load and on a slow poll, not on every request.

Design choices: same as section 10 (`security definer` because client roles have no privilege on `auth`, `set search_path = ''`, schema-qualified names, `revoke all ... from public, anon`, then grant to `authenticated` only, no arguments). Enum columns are cast to `text` so the signature does not depend on Supabase's internal enum type names.

**Unverified on hosted Supabase (test T-FACT-1, for Quinn, on a test project with throwaway users):** (1) the migration applies, which also confirms `auth.mfa_factors` has `created_at` and `updated_at` and that `factor_type` and `status` cast to text (the docs fetched here name `status` and `factor_type` only); (2) the definer function, owned by `postgres`, may read `auth.mfa_factors` (same open question as T-SESS-1); (3) user 1's token never returns user 2's factors; (4) `anon` is refused; (5) after enrolling and verifying a TOTP factor, then unenrolling it, the list changes each time. If (2) fails, do not use the secret key; report to Vera and Theo. The banner then stays UX only, as the review already allows (A11 is not a veto condition).
