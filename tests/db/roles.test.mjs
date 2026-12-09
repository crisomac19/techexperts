// T-ROLE-1 to T-ROLE-4 and the v1 database contracts, against real Postgres (PGlite) with every migration applied.
// Ids are from .claude/skills/security-testing. These run on every `npm test`.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createDb, USERS, listMigrations, V1_LAST_MIGRATION } from "./harness.mjs";

let db;
before(async () => {
  db = await createDb();
  await db.createUser(USERS.A);
  await db.createUser(USERS.B);
  await db.createUser(USERS.ADMIN);
  // The owner promotes in the SQL editor, never in a migration.
  await db.admin(`update public.profiles set role = 'super_admin' where id = '${USERS.ADMIN}'`);
});
after(() => db.close());

test("every migration file applies in order on an empty Supabase-shaped database", () => {
  assert.ok(listMigrations().length >= 4);
  assert.ok(listMigrations().includes(V1_LAST_MIGRATION));
});

test("T-ROLE-1: user B cannot update, insert or delete profiles, and sees only their own row", async () => {
  const b = db.as(USERS.B);
  const up = await b.attempt("update public.profiles set role = 'super_admin' where id = $1", [USERS.B]);
  assert.equal(up.error?.code, "42501");
  const upOther = await b.attempt("update public.profiles set role = 'super_admin' where id = $1", [USERS.A]);
  assert.equal(upOther.error?.code, "42501");
  const ins = await b.attempt("insert into public.profiles (id, role) values (gen_random_uuid(), 'super_admin')");
  assert.equal(ins.error?.code, "42501");
  const del = await b.attempt("delete from public.profiles where id = $1", [USERS.B]);
  assert.equal(del.error?.code, "42501");
  const rows = (await b.query("select id, role from public.profiles")).rows;
  assert.deepEqual(rows, [{ id: USERS.B, role: "user" }]);
  // and the admin row is untouched
  const admin = (await db.adminQuery("select role from public.profiles where id = $1", [USERS.ADMIN])).rows;
  assert.equal(admin[0].role, "super_admin");
});

test("T-ROLE-1: anon has no access to profiles at all", async () => {
  const r = await db.asAnon().attempt("select * from public.profiles");
  assert.equal(r.error?.code, "42501");
});

test("T-ROLE-2: sign-up metadata never decides the role (user_metadata and app_metadata)", async () => {
  const id = "11111111-0000-4000-8000-000000000001";
  await db.createUser(id, { meta: { role: "super_admin" }, appMeta: { provider: "email", role: "super_admin" } });
  const { rows } = await db.adminQuery("select role from public.profiles where id = $1", [id]);
  assert.deepEqual(rows, [{ role: "user" }]);
  await db.admin(`delete from auth.users where id = '${id}'`);
});

test("T-ROLE-3: even with an UPDATE grant and a permissive UPDATE policy, a client cannot change role, id or created_at", async () => {
  await db.admin(`
    grant update on public.profiles to authenticated;
    create policy "test only: update own" on public.profiles for update to authenticated
      using ((select auth.uid()) = id) with check ((select auth.uid()) = id);`);
  try {
    const b = db.as(USERS.B);
    const role = await b.attempt("update public.profiles set role = 'super_admin' where id = $1", [USERS.B]);
    assert.equal(role.error?.code, "42501");
    assert.match(role.error.message, /cannot be changed by clients/);
    const created = await b.attempt("update public.profiles set created_at = now() - interval '1 year' where id = $1", [USERS.B]);
    assert.equal(created.error?.code, "42501");
    const id = await b.attempt("update public.profiles set id = gen_random_uuid() where id = $1", [USERS.B]);
    assert.ok(!id.ok, "changing id must fail (lock trigger or foreign key)");
    // The lock is precise, not a blanket deny: a no-op update passes, so the failures above come from the lock.
    const noop = await b.attempt("update public.profiles set role = role where id = $1", [USERS.B]);
    assert.equal(noop.ok, true);
    assert.equal((await db.adminQuery("select role from public.profiles where id = $1", [USERS.B])).rows[0].role, "user");
  } finally {
    await db.admin(`drop policy "test only: update own" on public.profiles; revoke update on public.profiles from authenticated;`);
  }
});

test("T-ROLE-4: signup trigger and role-lock functions cannot be called by clients", async () => {
  for (const fn of ["private.handle_new_user()", "private.profiles_lock_columns()"]) {
    for (const who of [db.as(USERS.B), db.asAnon()]) {
      const r = await who.attempt(`select ${fn}`);
      // 42501: no EXECUTE or no USAGE on the schema. 0A000: the emulation's worst-case default privileges let
      // `authenticated` reach the function, and Postgres still refuses to run a trigger function outside a trigger.
      assert.ok(["42501", "0A000"].includes(r.error?.code), `${who.role} must not be able to run ${fn}, got ${r.error?.code}`);
      if (who.role === "anon") assert.equal(r.error.code, "42501");
    }
  }
});

const triggerFns = () => db.admin(`select p.oid::regprocedure::text as fn,
      has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prorettype = 'trigger'::regtype`).then((r) => r.rows);

test("F-2: the signup trigger function private.handle_new_user() is executable by neither anon nor authenticated (the privilege itself, not just the error on a direct call)", async () => {
  const mine = (await triggerFns()).filter((r) => /handle_new_user/.test(r.fn));
  assert.equal(mine.length, 1, "the signup trigger function exists");
  assert.deepEqual(mine.filter((r) => r.anon || r.auth), []);
});

test("F-3: no trigger function in public or private is executable by anon or authenticated (hardening: a trigger function has no client caller)", async () => {
  assert.deepEqual((await triggerFns()).filter((r) => r.anon || r.auth), [], "revoke execute on these from authenticated (profiles_lock_columns was never revoked)");
});

test("T-ROLE-4: the helper is not reachable by anon, and nothing in `public` (the only schema PostgREST exposes) is a helper or trigger", async () => {
  assert.equal((await db.asAnon().attempt("select private.is_super_admin()")).error?.code, "42501");
  const { rows } = await db.adminQuery(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname in ('handle_new_user', 'is_super_admin', 'profiles_lock_columns') or p.prorettype = 'trigger'::regtype)`);
  assert.deepEqual(rows, []);
});

test("is_super_admin() answers only about the caller", async () => {
  assert.equal((await db.as(USERS.ADMIN).query("select private.is_super_admin() as v")).rows[0].v, true);
  assert.equal((await db.as(USERS.B).query("select private.is_super_admin() as v")).rows[0].v, false);
});

// ---------- contracts that every later migration must keep ----------

// Functions anon may execute. Empty today; a v2 function that must be anon-callable has to be added here on purpose.
const ANON_EXECUTABLE_PUBLIC_FUNCTIONS = [];

test("contract: no function in public or private is executable by anon (outside the allow-list)", async () => {
  const { rows } = await db.adminQuery(`select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(rows.map((r) => r.fn).filter((f) => !ANON_EXECUTABLE_PUBLIC_FUNCTIONS.includes(f)), []);
});

test("contract: every table in public has RLS on", async () => {
  const { rows } = await db.adminQuery("select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity");
  assert.deepEqual(rows, []);
});

test("contract: anon holds no privilege on any public table or sequence; authenticated has no TRUNCATE, TRIGGER or REFERENCES", async () => {
  const anon = await db.adminQuery(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'S') and (
      has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger') )`);
  assert.deepEqual(anon.rows, [], "default privileges give anon ALL on new tables; each migration must revoke");
  const auth = await db.adminQuery(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'truncate') or
          n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'trigger') or
          n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'references')`);
  assert.deepEqual(auth.rows, []);
});

test("contract: every security definer function pins search_path to the empty string", async () => {
  const { rows } = await db.adminQuery(`select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not coalesce(p.proconfig, '{}') @> array['search_path=""']`);
  assert.deepEqual(rows, []);
});

test("contract: no role named service_role exists in the emulation (the project has no secret key)", async () => {
  assert.deepEqual((await db.adminQuery("select rolname from pg_roles where rolname = 'service_role'")).rows, []);
});

// ---------- session_is_live and my_mfa_factors (v1 RPCs) ----------

test("session_is_live: true for the caller's own live session, false for a deleted one, an expired one or someone else's", async () => {
  const live = await db.createSession(USERS.B);
  const expired = await db.createSession(USERS.B, { notAfter: new Date(Date.now() - 60_000).toISOString() });
  const others = await db.createSession(USERS.A);
  const call = async (user, sid) => (await db.as(user, { session_id: sid }).query("select public.session_is_live() as v")).rows[0].v;
  assert.equal(await call(USERS.B, live), true);
  assert.equal(await call(USERS.B, expired), false, "not_after in the past");
  assert.equal(await call(USERS.B, others), false, "someone else's session id");
  await db.admin(`delete from auth.sessions where id = '${live}'`);
  assert.equal(await call(USERS.B, live), false, "signed-out session");
  assert.equal((await db.asAnon().attempt("select public.session_is_live()")).error?.code, "42501");
});

test("my_mfa_factors: own factors only, no secret column, anon refused", async () => {
  await db.admin(`insert into auth.mfa_factors (user_id, factor_type, status, secret) values
    ('${USERS.ADMIN}', 'totp', 'verified', 'SECRETSECRET'), ('${USERS.A}', 'totp', 'verified', 'OTHERSECRET')`);
  const rows = (await db.as(USERS.ADMIN).query("select * from public.my_mfa_factors()")).rows;
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["created_at", "factor_type", "id", "status", "updated_at"]);
  assert.equal(JSON.stringify(rows).includes("SECRET"), false);
  assert.equal((await db.asAnon().attempt("select * from public.my_mfa_factors()")).error?.code, "42501");
});
