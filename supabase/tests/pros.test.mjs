// Two-user RLS, RPC, quota and re-run tests for v2.2 "Find pros nearby" (migration 20261210100000_pros.sql, ADR 0006 section 4).
// Runs the real migration files on PGlite (Postgres 17) on the shared Supabase emulation in tests/db/. Run: node --test supabase/tests/pros.test.mjs
// Every deny test sits next to its allow test. Not covered here: true concurrency (two callers at once; needs a real
// Postgres, see tests/db/concurrency.test.mjs), the hosted auth schema and PostgREST role switching.
import { describe, test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createDb } from "../../tests/db/harness.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const V2 = ["20261209100000_households", "20261209100100_chores", "20261209100200_chore_photos_storage"].map((m) => `../migrations/${m}.sql`);
const PROS = "../migrations/20261210100000_pros.sql";
const A = "aaaaaaaa-0000-4000-8000-00000000000a"; // owner of H1
const B = "bbbbbbbb-0000-4000-8000-00000000000b"; // member of H1
const C = "cccccccc-0000-4000-8000-00000000000c"; // owner of H2
const D = "dddddddd-0000-4000-8000-00000000000d"; // member of H1
const E = "eeeeeeee-0000-4000-8000-00000000000e"; // signed in, no household
const PLACE = "ChIJN1t_tDeuEmsRUsoyG83frY4";
const PLACE2 = "ChIJ-second_place_id-0000000";

async function freshDb({ pros = true } = {}) {
  const db = (await createDb({ migrations: false })).pg;
  for (const m of V2) await db.exec(read(m));
  if (pros) await db.exec(read(PROS));
  for (const u of [A, B, C, D, E]) await db.query("insert into auth.users (id, email) values ($1, $2)", [u, `${u}@example.test`]);
  return db;
}
function runner(db) {
  return async function q(user, sql, params = []) {
    return db.transaction(async (tx) => {
      await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
      if (user) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      return tx.query(sql, params);
    });
  };
}
function rpcRunner(q) {
  return async function rpc(user, fn, args = {}) {
    const keys = Object.keys(args);
    const res = await q(user, `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, keys.map((k) => args[k]));
    const row = res.rows[0] ?? null;
    return row && fn in row ? row[fn] : row; // jsonb and scalar functions come back as one column named after the function
  };
}
async function denied(promise, message, code) {
  await assert.rejects(promise, (e) => { assert.equal(e.message, message); if (code) assert.equal(e.code, code); return true; });
}
const rlsDenied = (promise) => assert.rejects(promise, (e) => e.code === "42501");

// H1: A owner, B and D members. H2: C. E: nobody's. Chores are inserted as the superuser in an exact status.
async function world(opts) {
  const db = await freshDb(opts);
  const q = runner(db);
  const rpc = rpcRunner(q);
  const h1 = await rpc(A, "create_household", { p_name: "Ana & Ben", p_timezone: "UTC", p_display_name: "Ana" });
  const h2 = await rpc(C, "create_household", { p_name: "The Lees", p_timezone: "UTC", p_display_name: "Cy" });
  for (const [u, name] of [[B, "Ben"], [D, "Dee"]]) {
    const inv = await rpc(A, "create_invite", { p_household_id: h1 });
    assert.equal((await rpc(u, "redeem_invite", { p_code: inv.code, p_display_name: name })).ok, true);
  }
  const choreIn = async (status, household = h1) => {
    const id = randomUUID();
    await db.query("insert into public.chores (id, household_id, title, status, created_by) values ($1,$2,'Leaky tap',$3,$4)", [id, household, status, household === h1 ? A : C]);
    return id;
  };
  const setStatus = (id, status) => db.query("update public.chores set status = $2 where id = $1", [id, status]);
  const events = async (id) => (await db.query("select actor_id, event, assignee_id from public.chore_events where chore_id = $1 order by id", [id])).rows;
  const lookups = async () => (await db.query("select * from private.pro_lookups")).rows;
  // Seed quota rows as the superuser, `ago` as an interval string, so windows can be tested without waiting.
  const seed = (user, household, kind, n, ago) =>
    db.query("insert into private.pro_lookups (user_id, household_id, kind, at) select $1, $2, $3, now() - $4::interval from generate_series(1, $5)", [user, household, kind, ago, n]);
  return { db, q, rpc, h1, h2, choreIn, setStatus, events, lookups, seed };
}

const PUBLIC_RPCS = ["set_household_zip(uuid, text)", "save_chore_pro(uuid, text)", "remove_chore_pro(uuid)", "pro_search_begin(uuid)", "pro_details_begin(uuid)"];

describe("hardening: grants, RLS, definer functions", () => {
  let w;
  before(async () => { w = await world(); });

  test("RLS is on for chore_pros and private.pro_lookups", async () => {
    const { rows } = await w.db.query(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where (n.nspname, c.relname) in (('public', 'chore_pros'), ('private', 'pro_lookups'))`);
    assert.equal(rows.length, 2);
    for (const r of rows) assert.equal(r.relrowsecurity, true, r.relname);
  });
  test("the five RPCs are security definer, pin search_path to empty, and are not executable by anon or public", async () => {
    for (const sig of PUBLIC_RPCS) {
      const { rows } = await w.db.query(`select p.prosecdef, p.proconfig,
        has_function_privilege('anon', 'public.${sig}', 'execute') as anon,
        has_function_privilege('authenticated', 'public.${sig}', 'execute') as authed,
        has_function_privilege('public', 'public.${sig}', 'execute') as pub
        from pg_proc p where p.oid = 'public.${sig}'::regprocedure`);
      assert.equal(rows[0].prosecdef, true, sig);
      assert.ok(rows[0].proconfig.includes('search_path=""'), `${sig} pins search_path`);
      assert.deepEqual([rows[0].anon, rows[0].authed, rows[0].pub], [false, true, false], sig);
    }
  });
  test("the quota helper is not callable by clients", async () => {
    const sig = "private.pro_lookup_wait(text, uuid, uuid, int, interval, int, interval)";
    const { rows } = await w.db.query(`select has_function_privilege('authenticated', '${sig}', 'execute') as a, has_function_privilege('anon', '${sig}', 'execute') as n, p.proconfig
      from pg_proc p where p.oid = '${sig}'::regprocedure`);
    assert.deepEqual([rows[0].a, rows[0].n], [false, false]);
    assert.ok(rows[0].proconfig.includes('search_path=""'));
  });
  test("clients hold select only on chore_pros; nothing at all on private.pro_lookups, and it has no sequence", async () => {
    for (const priv of ["insert", "update", "delete", "truncate", "references", "trigger"]) {
      assert.equal((await w.db.query("select has_table_privilege('authenticated', 'public.chore_pros', $1) as ok", [priv])).rows[0].ok, false, priv);
    }
    assert.equal((await w.db.query("select has_table_privilege('authenticated', 'public.chore_pros', 'select') as ok")).rows[0].ok, true);
    for (const role of ["authenticated", "anon"]) {
      assert.equal((await w.db.query("select has_table_privilege($1, 'private.pro_lookups', 'select, insert, update, delete') as ok", [role])).rows[0].ok, false, role);
    }
    const seqs = await w.db.query("select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'S' and c.relname like 'pro_lookups%'");
    assert.equal(seqs.rows.length, 0);
  });
  test("a signed-in client cannot read private.pro_lookups; anon cannot read chore_pros", async () => {
    await rlsDenied(w.q(A, "select * from private.pro_lookups"));
    await rlsDenied(w.q(null, "select * from public.chore_pros"));
  });
  test("my_household is still security_invoker, and zip is its last column", async () => {
    const v = (await w.db.query("select reloptions from pg_class where oid = 'public.my_household'::regclass")).rows[0];
    assert.ok(v.reloptions.includes("security_invoker=true"));
    const cols = (await w.db.query("select attname from pg_attribute where attrelid = 'public.my_household'::regclass and attnum > 0 order by attnum")).rows.map((r) => r.attname);
    assert.deepEqual(cols, ["household_id", "name", "timezone", "my_role", "my_display_name", "member_count", "has_chores", "zip"]);
  });
  test("the pre-check stops the migration when the job board is missing", async () => {
    const db = (await createDb({ migrations: false })).pg;
    await assert.rejects(db.exec(read(PROS)), /job board is missing/);
  });
});

describe("households.zip and set_household_zip", () => {
  let w;
  before(async () => { w = await world(); });
  const zipOf = async (h) => (await w.db.query("select zip from public.households where id = $1", [h])).rows[0].zip;

  test("allow: any member (owner and plain member) sets it; my_household shows it", async () => {
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: "94110" });
    assert.equal(await zipOf(w.h1), "94110");
    await w.rpc(B, "set_household_zip", { p_household_id: w.h1, p_zip: "10001" });
    assert.equal(await zipOf(w.h1), "10001");
    assert.equal((await w.q(D, "select zip from public.my_household")).rows[0].zip, "10001");
  });
  test("deny: another household's member and a user with no household get not_found; the ZIP is unchanged", async () => {
    await denied(w.rpc(C, "set_household_zip", { p_household_id: w.h1, p_zip: "99999" }), "not_found", "P0002");
    await denied(w.rpc(E, "set_household_zip", { p_household_id: w.h1, p_zip: "99999" }), "not_found", "P0002");
    await denied(w.rpc(A, "set_household_zip", { p_household_id: randomUUID(), p_zip: "99999" }), "not_found", "P0002");
    await denied(w.rpc(A, "set_household_zip", { p_household_id: null, p_zip: "99999" }), "not_found", "P0002");
    assert.equal(await zipOf(w.h1), "10001");
    assert.equal(await zipOf(w.h2), null);
  });
  test("deny: anon cannot call it", async () => {
    await rlsDenied(w.rpc(null, "set_household_zip", { p_household_id: w.h1, p_zip: "94110" }));
  });
  test("the check: 9411, 94110-1234, abcde, empty, spaces inside, six digits and letters are bad_input", async () => {
    for (const bad of ["9411", "94110-1234", "abcde", "", "   ", "94 110", "941101", "9411a", "٩٤١١٠"]) {
      await denied(w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: bad }), "bad_input", "22023");
    }
    assert.equal(await zipOf(w.h1), "10001");
  });
  test("surrounding spaces are trimmed; null clears it", async () => {
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: " 94110 " });
    assert.equal(await zipOf(w.h1), "94110");
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: null });
    assert.equal(await zipOf(w.h1), null);
  });
  test("the table check also holds for a direct write by the owner of the migrations", async () => {
    for (const bad of ["9411", "94110-1234", "abcde"]) {
      await assert.rejects(w.db.query("update public.households set zip = $2 where id = $1", [w.h1, bad]), (e) => e.code === "23514");
    }
  });
  test("a client cannot write the column directly", async () => {
    await rlsDenied(w.q(A, "update public.households set zip = '94110' where id = $1", [w.h1]));
  });
  test("it writes no chore event", async () => {
    assert.equal((await w.db.query("select count(*)::int as n from public.chore_events")).rows[0].n, 0);
  });
});

describe("chore_pros: isolation and read-only clients", () => {
  let w, chore;
  before(async () => {
    w = await world();
    chore = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: chore, p_place_id: PLACE });
  });
  test("every member of the household reads the row; another household and a user with none see nothing", async () => {
    for (const u of [A, B, D]) assert.deepEqual((await w.q(u, "select place_id from public.chore_pros")).rows, [{ place_id: PLACE }], u);
    for (const u of [C, E]) assert.deepEqual((await w.q(u, "select * from public.chore_pros")).rows, [], u);
    assert.deepEqual((await w.q(C, "select * from public.chore_pros where chore_id = $1", [chore])).rows, []);
  });
  test("a member's insert, update and delete are refused", async () => {
    await rlsDenied(w.q(A, "insert into public.chore_pros (chore_id, household_id, place_id) values ($1, $2, 'x')", [randomUUID(), w.h1]));
    await rlsDenied(w.q(A, "update public.chore_pros set place_id = 'x'"));
    await rlsDenied(w.q(A, "delete from public.chore_pros"));
    await rlsDenied(w.q(C, "delete from public.chore_pros"));
    assert.equal((await w.db.query("select place_id from public.chore_pros")).rows[0].place_id, PLACE);
  });
  test("the row cannot point at a chore of another household (composite key)", async () => {
    const other = await w.choreIn("needs_pro", w.h2);
    await assert.rejects(w.db.query("insert into public.chore_pros (chore_id, household_id, place_id) values ($1, $2, 'x')", [other, w.h1]), (e) => e.code === "23503");
  });
  test("deleting the job removes its saved pro (cascade)", async () => {
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 });
    await w.db.query("delete from public.chores where id = $1", [c]);
    assert.equal((await w.db.query("select count(*)::int as n from public.chore_pros where chore_id = $1", [c])).rows[0].n, 0);
  });
});

describe("save_chore_pro", () => {
  let w;
  before(async () => { w = await world(); });

  test("allow: any member saves while the job is needs_pro; the row records who and when; status is unchanged", async () => {
    const c = await w.choreIn("needs_pro");
    const row = await w.rpc(B, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    assert.equal(row.chore_id, c);
    assert.equal(row.household_id, w.h1);
    assert.equal(row.place_id, PLACE);
    assert.equal(row.saved_by, B);
    assert.ok(row.saved_at);
    assert.equal((await w.db.query("select status from public.chores where id = $1", [c])).rows[0].status, "needs_pro");
  });
  test("deny: every other status is bad_state, and nothing is saved or logged", async () => {
    for (const st of ["open", "assigned", "in_progress", "done", "verified", "reopened", "cancelled"]) {
      const c = await w.choreIn(st);
      await denied(w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }), "bad_state", "P0001");
      assert.equal((await w.db.query("select count(*)::int as n from public.chore_pros where chore_id = $1", [c])).rows[0].n, 0, st);
      assert.deepEqual(await w.events(c), [], st);
    }
  });
  test("deny: another household's member and a missing id both get not_found; anon is refused", async () => {
    const c = await w.choreIn("needs_pro");
    await denied(w.rpc(C, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }), "not_found", "P0002");
    await denied(w.rpc(E, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }), "not_found", "P0002");
    await denied(w.rpc(A, "save_chore_pro", { p_chore_id: randomUUID(), p_place_id: PLACE }), "not_found", "P0002");
    await rlsDenied(w.rpc(null, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }));
    assert.equal((await w.db.query("select count(*)::int as n from public.chore_pros where chore_id = $1", [c])).rows[0].n, 0);
  });
  test("the place ID shape and length: empty, null, 513 characters, spaces, slashes, quotes and unicode are bad_input", async () => {
    const c = await w.choreIn("needs_pro");
    for (const bad of ["", null, "x".repeat(513), "has space", "a/b", "a;drop table x", "a'b", "a.b", "naïve", "a\nb"]) {
      await denied(w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: bad }), "bad_input", "22023");
    }
    for (const ok of ["a", "x".repeat(512), "ChIJ_-AZaz09"]) {
      await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: ok });
    }
    assert.equal((await w.db.query("select place_id from public.chore_pros where chore_id = $1", [c])).rows[0].place_id, "ChIJ_-AZaz09");
  });
  test("a second save changes the pro (one row per job), by whoever saved last", async () => {
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    const row = await w.rpc(D, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 });
    assert.equal(row.place_id, PLACE2);
    assert.equal(row.saved_by, D);
    assert.equal((await w.db.query("select count(*)::int as n from public.chore_pros where chore_id = $1", [c])).rows[0].n, 1);
  });
  test("events: one pro_saved per real save, actor only, and no place ID anywhere in the event rows", async () => {
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }); // the same place again: a retry, no second event
    await w.rpc(B, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 });
    assert.deepEqual(await w.events(c), [
      { actor_id: A, event: "pro_saved", assignee_id: null },
      { actor_id: B, event: "pro_saved", assignee_id: null }]);
    const all = JSON.stringify((await w.db.query("select * from public.chore_events where chore_id = $1", [c])).rows);
    assert.ok(!all.includes(PLACE) && !all.includes(PLACE2));
    assert.deepEqual(Object.keys((await w.db.query("select * from public.chore_events limit 1")).rows[0]).sort(),
      ["actor_id", "assignee_id", "chore_id", "created_at", "event", "household_id", "id"], "chore_events gained no column");
    // members can read the events (the history reads "{Name} saved a pro")
    assert.equal((await w.q(D, "select count(*)::int as n from public.chore_events where chore_id = $1 and event = 'pro_saved'", [c])).rows[0].n, 2);
    assert.equal((await w.q(C, "select count(*)::int as n from public.chore_events where chore_id = $1", [c])).rows[0].n, 0);
  });
  test("the saved pro stays when the job moves on, and terminal jobs keep it read-only", async () => {
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    await w.setStatus(c, "assigned");
    assert.equal((await w.q(B, "select place_id from public.chore_pros where chore_id = $1", [c])).rows[0].place_id, PLACE);
    await denied(w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 }), "bad_state", "P0001");
    await w.setStatus(c, "needs_pro"); // "Needs a pro" again allows a change
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 });
    assert.equal((await w.db.query("select place_id from public.chore_pros where chore_id = $1", [c])).rows[0].place_id, PLACE2);
  });
});

describe("remove_chore_pro", () => {
  let w;
  before(async () => { w = await world(); });
  const saved = async () => { const c = await w.choreIn("needs_pro"); await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE }); return c; };
  const count = async (c) => (await w.db.query("select count(*)::int as n from public.chore_pros where chore_id = $1", [c])).rows[0].n;

  test("allow: any member removes it while the job is active, from every active status; one pro_removed event each", async () => {
    for (const st of ["needs_pro", "open", "assigned", "in_progress", "reopened"]) {
      const c = await saved();
      await w.setStatus(c, st);
      await w.rpc(st === "needs_pro" ? A : D, "remove_chore_pro", { p_chore_id: c });
      assert.equal(await count(c), 0, st);
      assert.deepEqual(await w.events(c), [{ actor_id: A, event: "pro_saved", assignee_id: null }, { actor_id: st === "needs_pro" ? A : D, event: "pro_removed", assignee_id: null }], st);
    }
  });
  test("deny: done, verified and cancelled jobs are read-only (bad_state); the pro stays", async () => {
    for (const st of ["done", "verified", "cancelled"]) {
      const c = await saved();
      await w.setStatus(c, st);
      await denied(w.rpc(A, "remove_chore_pro", { p_chore_id: c }), "bad_state", "P0001");
      assert.equal(await count(c), 1, st);
    }
  });
  test("deny: nothing saved is bad_state (and logs nothing); outsiders and missing ids are not_found; anon is refused", async () => {
    const none = await w.choreIn("needs_pro");
    await denied(w.rpc(A, "remove_chore_pro", { p_chore_id: none }), "bad_state", "P0001");
    assert.deepEqual(await w.events(none), []);
    const c = await saved();
    await denied(w.rpc(C, "remove_chore_pro", { p_chore_id: c }), "not_found", "P0002");
    await denied(w.rpc(E, "remove_chore_pro", { p_chore_id: c }), "not_found", "P0002");
    await denied(w.rpc(A, "remove_chore_pro", { p_chore_id: randomUUID() }), "not_found", "P0002");
    await rlsDenied(w.rpc(null, "remove_chore_pro", { p_chore_id: c }));
    assert.equal(await count(c), 1);
  });
  test("removing twice: the second is bad_state, not a second event", async () => {
    const c = await saved();
    await w.rpc(A, "remove_chore_pro", { p_chore_id: c });
    await denied(w.rpc(B, "remove_chore_pro", { p_chore_id: c }), "bad_state", "P0001");
    assert.equal((await w.events(c)).filter((e) => e.event === "pro_removed").length, 1);
  });
});

describe("pro_search_begin", () => {
  let w, chore, chore2;
  before(async () => {
    w = await world();
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: "94110" });
    chore = await w.choreIn("needs_pro");
  });
  const begin = (u, c = chore) => w.rpc(u, "pro_search_begin", { p_chore_id: c });

  test("takes only the job id (the ZIP can never come from the caller)", async () => {
    const { rows } = await w.db.query("select proargnames, pronargs from pg_proc where proname = 'pro_search_begin'");
    assert.deepEqual(rows[0].proargnames, ["p_chore_id"]);
    assert.equal(rows[0].pronargs, 1);
  });
  test("allow: any member gets the household ZIP from the database; the attempt is logged with no ZIP", async () => {
    assert.deepEqual(await begin(B), { ok: true, zip: "94110" });
    assert.deepEqual(await begin(A), { ok: true, zip: "94110" });
    const rows = await w.lookups();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((r) => [r.user_id, r.household_id, r.kind]).sort(), [[A, w.h1, "search"], [B, w.h1, "search"]]);
    assert.ok(!JSON.stringify(rows).includes("94110"));
    assert.deepEqual(Object.keys(rows[0]).sort(), ["at", "household_id", "kind", "user_id"]);
  });
  test("deny: other household, no household and a missing id all answer not_found, and record nothing", async () => {
    const before = (await w.lookups()).length;
    for (const u of [C, E]) assert.deepEqual(await begin(u), { ok: false, error: "not_found" });
    assert.deepEqual(await begin(A, randomUUID()), { ok: false, error: "not_found" });
    assert.deepEqual(await w.rpc(A, "pro_search_begin", { p_chore_id: null }), { ok: false, error: "not_found" });
    assert.equal((await w.lookups()).length, before);
    await rlsDenied(w.rpc(null, "pro_search_begin", { p_chore_id: chore }));
  });
  test("deny: a job that is not needs_pro is bad_state; no ZIP is zip_missing; neither is recorded", async () => {
    const before = (await w.lookups()).length;
    for (const st of ["open", "assigned", "in_progress", "done", "verified", "reopened", "cancelled"]) {
      assert.deepEqual(await begin(A, await w.choreIn(st)), { ok: false, error: "bad_state" }, st);
    }
    const bare = await w.choreIn("needs_pro", w.h2); // H2 has no ZIP
    assert.deepEqual(await begin(C, bare), { ok: false, error: "zip_missing" });
    assert.equal((await w.lookups()).length, before);
  });
  test("a cleared ZIP is zip_missing; setting it again works", async () => {
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: null });
    assert.deepEqual(await begin(A), { ok: false, error: "zip_missing" });
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: "30301" });
    assert.deepEqual(await begin(A), { ok: true, zip: "30301" });
  });
  test("per user: the 11th search in an hour is rate_limited with a wait; searches older than an hour do not count", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    const c = await x.choreIn("needs_pro");
    await x.seed(A, x.h1, "search", 10, "61 minutes");
    assert.equal((await x.rpc(A, "pro_search_begin", { p_chore_id: c })).ok, true, "old rows are outside the hour");
    await x.db.query("delete from private.pro_lookups");
    await x.seed(A, x.h1, "search", 10, "30 minutes");
    const r = await x.rpc(A, "pro_search_begin", { p_chore_id: c });
    assert.equal(r.ok, false);
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds >= 1790 && r.retry_after_seconds <= 1801, `wait ${r.retry_after_seconds}`);
    assert.equal((await x.lookups()).length, 10, "a refused search is not recorded");
    assert.equal((await x.rpc(B, "pro_search_begin", { p_chore_id: c })).ok, true, "B has their own hourly allowance");
  });
  test("exactly the 10th search is allowed and the 11th is not", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    const c = await x.choreIn("needs_pro");
    for (let i = 0; i < 10; i++) assert.equal((await x.rpc(A, "pro_search_begin", { p_chore_id: c })).ok, true, `search ${i + 1}`);
    assert.equal((await x.rpc(A, "pro_search_begin", { p_chore_id: c })).error, "rate_limited");
  });
  test("per household: 15 a day across members (FP-3); a day later the allowance is back; another household is unaffected", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    await x.rpc(C, "set_household_zip", { p_household_id: x.h2, p_zip: "10001" });
    const c = await x.choreIn("needs_pro");
    const c2 = await x.choreIn("needs_pro", x.h2);
    await x.seed(B, x.h1, "search", 5, "5 hours");
    await x.seed(D, x.h1, "search", 5, "10 hours");
    await x.seed(D, x.h1, "search", 5, "20 hours");
    const r = await x.rpc(A, "pro_search_begin", { p_chore_id: c });
    assert.equal(r.error, "rate_limited", "A has used none, the household has used 15");
    assert.ok(r.retry_after_seconds > 3 * 3600 && r.retry_after_seconds <= 4 * 3600 + 1, `oldest row ages out in about 4 hours: ${r.retry_after_seconds}`);
    assert.equal((await x.rpc(C, "pro_search_begin", { p_chore_id: c2 })).ok, true, "H2 is separate");
    await x.db.query("update private.pro_lookups set at = at - interval '5 hours' where household_id = $1", [x.h1]);
    assert.equal((await x.rpc(A, "pro_search_begin", { p_chore_id: c })).ok, true, "rows past 24 hours stop counting");
  });
  test("when both limits are hit the longer wait is reported", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    const c = await x.choreIn("needs_pro");
    await x.seed(A, x.h1, "search", 10, "10 minutes");  // user window frees in about 50 minutes
    await x.seed(B, x.h1, "search", 15, "23 hours");     // household (15) frees in about 1 hour
    const r = await x.rpc(A, "pro_search_begin", { p_chore_id: c });
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds >= 3500 && r.retry_after_seconds <= 3601, `wait ${r.retry_after_seconds}`);
  });
  test("details lookups do not use up the search allowance", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    const c = await x.choreIn("needs_pro");
    await x.seed(A, x.h1, "details", 60, "1 minute");
    assert.equal((await x.rpc(A, "pro_search_begin", { p_chore_id: c })).ok, true);
  });
  test("each call removes its household's rows older than 2 days, and only that household's", async () => {
    const x = await world();
    await x.rpc(A, "set_household_zip", { p_household_id: x.h1, p_zip: "94110" });
    const c = await x.choreIn("needs_pro");
    await x.seed(B, x.h1, "search", 3, "3 days");
    await x.seed(C, x.h2, "search", 2, "3 days");
    await x.rpc(A, "pro_search_begin", { p_chore_id: c });
    const rows = await x.lookups();
    assert.equal(rows.filter((r) => r.household_id === x.h1).length, 1);
    assert.equal(rows.filter((r) => r.household_id === x.h2).length, 2);
  });
  test("the quota rows go with the household (cascade)", async () => {
    const x = await world();
    await x.seed(C, x.h2, "search", 2, "1 minute");
    await x.db.query("delete from public.households where id = $1", [x.h2]);
    assert.equal((await x.lookups()).length, 0);
  });
});

describe("pro_details_begin", () => {
  let w, chore;
  before(async () => {
    w = await world();
    chore = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: chore, p_place_id: PLACE });
  });
  const begin = (u, c = chore) => w.rpc(u, "pro_details_begin", { p_chore_id: c });

  test("takes only the job id (the place ID can never come from the caller)", async () => {
    const { rows } = await w.db.query("select proargnames from pg_proc where proname = 'pro_details_begin'");
    assert.deepEqual(rows[0].proargnames, ["p_chore_id"]);
  });
  test("allow: any member gets the saved place ID, in any job status, and the attempt is logged with no place ID", async () => {
    assert.deepEqual(await begin(B), { ok: true, place_id: PLACE });
    for (const st of ["open", "assigned", "in_progress", "done", "verified", "reopened", "cancelled", "needs_pro"]) {
      await w.setStatus(chore, st);
      assert.deepEqual(await begin(D), { ok: true, place_id: PLACE }, st);
    }
    const rows = await w.lookups();
    assert.ok(rows.length >= 9 && rows.every((r) => r.kind === "details"));
    assert.ok(!JSON.stringify(rows).includes(PLACE));
  });
  test("deny: other household, no household, missing id are not_found; nothing saved is bad_state; none are recorded", async () => {
    const before = (await w.lookups()).length;
    for (const u of [C, E]) assert.deepEqual(await begin(u), { ok: false, error: "not_found" });
    assert.deepEqual(await begin(A, randomUUID()), { ok: false, error: "not_found" });
    assert.deepEqual(await begin(A, await w.choreIn("needs_pro")), { ok: false, error: "bad_state" });
    assert.equal((await w.lookups()).length, before);
    await rlsDenied(w.rpc(null, "pro_details_begin", { p_chore_id: chore }));
  });
  test("after Remove there is nothing to look up (bad_state)", async () => {
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE2 });
    assert.equal((await begin(A, c)).ok, true);
    await w.rpc(A, "remove_chore_pro", { p_chore_id: c });
    assert.deepEqual(await begin(A, c), { ok: false, error: "bad_state" });
  });
  test("per household: 20 a day binds before the per-user 60 (FP-3); rows older than a day do not count", async () => {
    const x = await world();
    const c = await x.choreIn("needs_pro");
    await x.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    await x.seed(A, x.h1, "details", 60, "25 hours");
    assert.equal((await x.rpc(A, "pro_details_begin", { p_chore_id: c })).ok, true);
    await x.db.query("delete from private.pro_lookups");
    await x.seed(A, x.h1, "details", 20, "2 hours");
    const r = await x.rpc(A, "pro_details_begin", { p_chore_id: c });
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds > 21 * 3600 && r.retry_after_seconds <= 22 * 3600 + 1, `wait ${r.retry_after_seconds}`);
    assert.equal((await x.rpc(B, "pro_details_begin", { p_chore_id: c })).error, "rate_limited", "the household is full for B too");
    const hh = await x.rpc(C, "pro_details_begin", { p_chore_id: await x.choreIn("needs_pro", x.h2) });
    assert.equal(hh.error, "bad_state", "another household is not affected (it simply has no saved pro)");
  });
  test("the 20th details lookup of a household is allowed and the 21st is not", async () => {
    const x = await world();
    const c = await x.choreIn("needs_pro");
    await x.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    for (let i = 0; i < 20; i++) assert.equal((await x.rpc(i % 2 ? B : A, "pro_details_begin", { p_chore_id: c })).ok, true, `lookup ${i + 1}`);
    assert.equal((await x.rpc(D, "pro_details_begin", { p_chore_id: c })).error, "rate_limited");
  });
  test("searches do not use up the details allowance", async () => {
    const x = await world();
    const c = await x.choreIn("needs_pro");
    await x.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    await x.seed(A, x.h1, "search", 30, "1 minute");
    assert.equal((await x.rpc(A, "pro_details_begin", { p_chore_id: c })).ok, true);
  });
});

describe("re-running the migration", () => {
  test("a second and third run change nothing: data, policies, constraints and grants all survive", async () => {
    const w = await world();
    await w.rpc(A, "set_household_zip", { p_household_id: w.h1, p_zip: "94110" });
    const c = await w.choreIn("needs_pro");
    await w.rpc(A, "save_chore_pro", { p_chore_id: c, p_place_id: PLACE });
    await w.rpc(A, "pro_search_begin", { p_chore_id: c });
    const snapshot = async () => ({
      zip: (await w.db.query("select zip from public.households where id = $1", [w.h1])).rows[0].zip,
      pros: (await w.db.query("select * from public.chore_pros")).rows,
      lookups: (await w.db.query("select count(*)::int as n from private.pro_lookups")).rows[0].n,
      events: (await w.db.query("select count(*)::int as n from public.chore_events")).rows[0].n,
      policies: (await w.db.query("select policyname from pg_policies where tablename = 'chore_pros' order by 1")).rows,
      checks: (await w.db.query("select conname from pg_constraint where conrelid in ('public.households'::regclass, 'public.chore_events'::regclass, 'public.chore_pros'::regclass) and contype = 'c' order by 1")).rows,
      fns: (await w.db.query("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and proname ~ 'pro' order by 1")).rows,
      cols: (await w.db.query("select attname from pg_attribute where attrelid = 'public.my_household'::regclass and attnum > 0 order by attnum")).rows,
    });
    const first = await snapshot();
    await w.db.exec(read(PROS));
    await w.db.exec(read(PROS));
    assert.deepEqual(await snapshot(), first);
    // still working and still locked down
    assert.deepEqual(await w.rpc(B, "pro_details_begin", { p_chore_id: c }), { ok: true, place_id: PLACE });
    await rlsDenied(w.q(A, "delete from public.chore_pros"));
    assert.equal((await w.db.query("select has_function_privilege('anon', 'public.pro_search_begin(uuid)', 'execute') as x")).rows[0].x, false);
  });
  test("the new events are accepted by the widened check and an unknown one is still refused", async () => {
    const w = await world();
    const c = await w.choreIn("needs_pro");
    for (const ev of ["pro_saved", "pro_removed"]) await w.db.query("insert into public.chore_events (chore_id, household_id, event) values ($1, $2, $3)", [c, w.h1, ev]);
    await assert.rejects(w.db.query("insert into public.chore_events (chore_id, household_id, event) values ($1, $2, 'pro_called')", [c, w.h1]), (e) => e.code === "23514");
  });
  test("running it on a database that already has households keeps their rows (ZIP starts null)", async () => {
    const w = await world({ pros: false });
    const c = await w.choreIn("needs_pro");
    await w.db.exec(read(PROS));
    assert.equal((await w.db.query("select zip from public.households where id = $1", [w.h1])).rows[0].zip, null);
    assert.equal((await w.db.query("select count(*)::int as n from public.chores where id = $1", [c])).rows[0].n, 1);
    assert.deepEqual(await w.rpc(A, "remove_chore_pro", { p_chore_id: c }).catch((e) => e.message), "bad_state");
  });
});
