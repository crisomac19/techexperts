# data-profiles: public.profiles and the app-wide role  (owner: data-auth-engineer)

Status: design note with run-tested SQL. **No migration file exists yet** (owner: "don't build the app yet"). When the build starts, the SQL in section 2 becomes `supabase/migrations/<timestamp>_profiles.sql` unchanged, and the tests in section 9 go into `supabase/tests/`. Security-expert (Vera) reviews before it ships.

Path / table: `public.profiles` (one row per `auth.users` row)
Auth: Supabase access token (JWT). Clients and functions use only the **project URL and the publishable key** (`sb_publishable_...`); the secret key is never used for anything here.
Input: none from clients. Rows are created by a trigger; the role changes only through an owner-run SQL statement (section 4).
Output: a signed-in user can `select` their own row: `id`, `role`, `created_at`.
Errors: `42501` (PostgREST 401/403) on any write by a client; an empty result (not an error) when selecting another user's row; `permission denied` for `anon`.
Limits: none.
Side effects: signup inserts a `profiles` row (role `user`); deleting an auth user deletes the row (cascade).
Changed: 2026-12-07 first version.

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

Owner runs this once in the Supabase dashboard SQL editor (runs as `postgres`, so the trigger allows it). The person must have signed up first so their row exists.

```sql
-- Promote. Replace the email. Check it updated exactly one row.
update public.profiles
set role = 'super_admin'
where id = (select id from auth.users where email = 'owner@example.com')
returning id, role;

-- Demote (same shape).
update public.profiles
set role = 'user'
where id = (select id from auth.users where email = 'owner@example.com')
returning id, role;
```

Demotion takes effect on the next request, because functions read the role from the table (section 5), not from the token. Keep the number of super_admins tiny and the statement out of the repo with real emails. Optional later: log promotions in `audit_events`.

## 5. How a Netlify Function reads the role (publishable key + caller's JWT)

The select-own policy means a client created with the **publishable key and the caller's access token** can read exactly one row, the caller's, and RLS enforces that. No secret key needed. Pattern for every protected function (the supabase-auth-engineer owns the code; this is the data contract):

```js
import { createClient } from "@supabase/supabase-js";

export async function requireSuperAdmin(req) {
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
  return { status: 200, userId: claims.claims.sub };
}
```

Rules: 401 for no or invalid token, 403 for a valid user who is not `super_admin` (also when the profile row is missing: fail closed). Check on every request, never cache the role across requests. Do not read the role from the JWT or from `user_metadata`. Env vars: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (both public values; the rest of the key rules are in `knowledge/data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md`). Verify the exact `getClaims` return shape against the installed supabase-js version when this is built (not run here).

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
- Postgres trigger/`current_user` behaviour: https://www.postgresql.org/docs/current/plpgsql-trigger.html (not re-fetched; behaviour verified by the tests below).

## 9. RLS tests to ship with the migration

Run now against the SQL in section 2 on PGlite (Postgres in WebAssembly), Node 22, `@electric-sql/pglite` latest: **13 of 13 pass**. Mutation check: with the trigger commented out, test 10 fails (12 pass, 1 fail), so the suite detects a missing role lock.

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

In the repo, the same assertions go into `supabase/tests/profiles.test.sql` as pgTAP (`throws_ok(..., '42501')`, `results_eq`) and run with `supabase test db` on a local Supabase. **Not verified here:** the real `auth` schema (the test uses a stub `auth.users` and `auth.uid()`), PostgREST's `SET LOCAL ROLE` handling, the real `supabase test db` run, and the supabase-js calls in section 5. Test 2's signup path should be repeated once with a real sign-up on a Supabase test project. The PGlite harness reuses the stub pattern of `knowledge/data-auth-engineer/examples/01-household-rls-pglite/` with an added `auth.users` table.

Test file used (Node, `node --test`; stubs file adds roles `anon`/`authenticated`, `auth.users`, `auth.uid()` as in the example's `supabase-stubs.sql`):

```js
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const here = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002",
      ADMIN = "dddddddd-0000-4000-8000-000000000004", EVIL = "eeeeeeee-0000-4000-8000-000000000005";
let db;
async function as(user, sql, params = [], pre = "") {
  let out, err;
  await db.transaction(async (tx) => {
    if (pre) await tx.exec(pre);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    if (user) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    try { out = await tx.query(sql, params); } catch (e) { err = e; }
    await tx.rollback();
  });
  if (err) throw err; return out;
}
const denied = (e) => e.code === "42501";
before(async () => {
  db = new PGlite();
  await db.exec(here("./stubs.sql")); await db.exec(here("./profiles.sql"));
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
```

Stub file used (test only, never a migration):

```sql
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text,
  raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
```
