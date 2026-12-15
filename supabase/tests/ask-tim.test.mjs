// Two-user RPC, cap, privacy and hardening tests for Ask Tim (migration 20261215100000_ask_tim.sql, D38, D39; card T6).
// Runs the real migration files on PGlite (Postgres 17) on the shared Supabase emulation in tests/db/.
// Run: node --test supabase/tests/ask-tim.test.mjs
// Every deny test sits next to its allow test. Real concurrency is in ask-tim-concurrency.test.mjs (a real Postgres).
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { world, rpc, choreIn, uuid, A, B, C, D, E } from "../../tests/db/jobboard-lib.mjs";
import { MIGRATIONS_DIR } from "../../tests/db/harness.mjs";

const begin = async (who, jobId) => { const r = await rpc(who, "ask_tim_begin", jobId === undefined ? {} : { p_chore_id: jobId }); return r.ok ? r.value : r; };
const uses = (w, user) => w.db.adminQuery("select count(*)::int as n from private.ask_tim_uses where user_id = $1", [user]).then((r) => r.rows[0].n);
/** Seed `n` past uses as the owner of the database. `ago` is an interval string. */
async function seed(w, { user, household, n, ago }) {
  await w.db.admin(
    `insert into private.ask_tim_uses (user_id, household_id, used_at)
     select $1, $2, now() - $3::interval + (g || ' seconds')::interval from generate_series(1, $4) g`, [user, household, ago, n]);
}
const clear = (w) => w.db.admin("delete from private.ask_tim_uses");

// ================================================================================================================================
describe("hardening: grants, RLS, definer functions", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("RLS is on for private.ask_tim_uses; clients hold no privilege on it and it has no sequence", async () => {
    const { rows } = await w.db.adminQuery("select relrowsecurity from pg_class where oid = 'private.ask_tim_uses'::regclass");
    assert.equal(rows[0].relrowsecurity, true);
    for (const role of ["authenticated", "anon"]) {
      assert.equal((await w.db.adminQuery("select has_table_privilege($1, 'private.ask_tim_uses', 'select, insert, update, delete, truncate') as ok", [role])).rows[0].ok, false, role);
    }
    const seqs = await w.db.adminQuery("select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'S' and c.relname like 'ask_tim%'");
    assert.equal(seqs.rows.length, 0);
    assert.equal((await w.db.adminQuery("select count(*)::int as n from pg_policies where tablename = 'ask_tim_uses'")).rows[0].n, 0);
  });
  test("a signed-in client and anon cannot read or write the ledger", async () => {
    assert.equal((await w.A.attempt("select * from private.ask_tim_uses")).error.code, "42501");
    assert.equal((await w.A.attempt("insert into private.ask_tim_uses (user_id) values ($1)", [A])).error.code, "42501");
    assert.equal((await w.A.attempt("delete from private.ask_tim_uses")).error.code, "42501");
    assert.equal((await w.anon.attempt("select * from private.ask_tim_uses")).error.code, "42501");
  });
  test("ask_tim_begin is security definer, pins search_path to empty, executable by authenticated only", async () => {
    const sig = "public.ask_tim_begin(uuid)";
    const { rows } = await w.db.adminQuery(`select p.prosecdef, p.proconfig,
      has_function_privilege('anon', '${sig}', 'execute') as anon, has_function_privilege('authenticated', '${sig}', 'execute') as authed,
      has_function_privilege('public', '${sig}', 'execute') as pub from pg_proc p where p.oid = '${sig}'::regprocedure`);
    assert.equal(rows[0].prosecdef, true);
    assert.ok(rows[0].proconfig.includes('search_path=""'));
    assert.deepEqual([rows[0].anon, rows[0].authed, rows[0].pub], [false, true, false]);
  });
  test("the private helper is security invoker (F-7), pins search_path, and is not callable by clients", async () => {
    const sig = "private.ask_tim_wait(uuid, uuid)";
    const { rows } = await w.db.adminQuery(`select p.prosecdef, p.proconfig, has_function_privilege('authenticated', '${sig}', 'execute') as a,
      has_function_privilege('anon', '${sig}', 'execute') as n, has_function_privilege('public', '${sig}', 'execute') as pub
      from pg_proc p where p.oid = '${sig}'::regprocedure`);
    assert.equal(rows[0].prosecdef, false);
    assert.ok(rows[0].proconfig.includes('search_path=""'));
    assert.deepEqual([rows[0].a, rows[0].n, rows[0].pub], [false, false, false]);
    assert.equal((await w.A.attempt("select private.ask_tim_wait($1, null)", [A])).error.code, "42501");
  });
  test("every security definer function in public and private still pins search_path", async () => {
    const { rows } = await w.db.adminQuery(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and prosecdef and not ('search_path=""' = any (coalesce(proconfig, '{}')))`);
    assert.deepEqual(rows, []);
  });
  test("anon is refused (42501); a null auth.uid() raises not_authenticated", async () => {
    assert.equal((await w.anon.attempt("select public.ask_tim_begin()")).error.code, "42501");
    const r = await w.db.admin("select 1"); // owner session has no claims: auth.uid() is null
    assert.ok(r);
    await assert.rejects(() => w.db.admin("select public.ask_tim_begin()"), /not_authenticated/);
  });
  test("no question text: the ledger has exactly id, user_id, household_id, used_at", async () => {
    const { rows } = await w.db.adminQuery("select attname from pg_attribute where attrelid = 'private.ask_tim_uses'::regclass and attnum > 0 and not attisdropped order by attnum");
    assert.deepEqual(rows.map((r) => r.attname), ["id", "user_id", "household_id", "used_at"]);
  });
  test("the migration file never creates a table in public and adds no client grant", () => {
    const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, "20261215100000_ask_tim.sql"), "utf8");
    assert.ok(!/create table (if not exists )?public\./i.test(sqlText));
    assert.ok(!/grant\s+(select|insert|update|delete|all)/i.test(sqlText));
  });
});

// ================================================================================================================================
describe("who may ask, and the job lookup", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("allow: a member with no job id gets {ok:true, job:null} and one use is recorded for them and their household", async () => {
    await clear(w);
    const r = await begin(w.B);
    assert.deepEqual(r, { ok: true, job: null });
    const { rows } = await w.db.adminQuery("select user_id, household_id from private.ask_tim_uses");
    assert.deepEqual(rows, [{ user_id: B, household_id: w.H1 }]);
  });
  test("allow: a member with a job in their household gets its title, room and category from the table", async () => {
    await clear(w);
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Leaky kitchen tap", p_id: id, p_room: "Kitchen", p_category: "plumbing" })).ok, true);
    const r = await begin(w.B, id);
    assert.deepEqual(r, { ok: true, job: { title: "Leaky kitchen tap", room: "Kitchen", category: "plumbing" } });
    assert.equal(await uses(w, B), 1);
  });
  test("a job with no room gives room null", async () => {
    const id = await choreIn(w, "open");
    const r = await begin(w.A, id);
    assert.equal(r.ok, true);
    assert.equal(r.job.room, null);
  });
  test("the job text follows the table: after an edit the new title comes back (the client never supplies it)", async () => {
    const id = await choreIn(w, "open");
    assert.equal((await rpc(w.A, "update_chore", { p_id: id, p_title: "Renamed job", p_category: "other", p_severity: "normal" })).ok, true);
    assert.equal((await begin(w.B, id)).job.title, "Renamed job");
  });
  test("deny: a job in ANOTHER household is not_found, nothing is counted, and its text is not returned", async () => {
    await clear(w);
    const id = uuid();
    assert.equal((await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "Cleo secret job", p_id: id })).ok, true);
    const r = await begin(w.A, id);
    assert.deepEqual(r, { ok: false, error: "not_found" });
    assert.ok(!JSON.stringify(r).includes("Cleo"));
    assert.equal(await uses(w, A), 0);
  });
  test("deny: a job id that does not exist gives the SAME answer as another household's job", async () => {
    assert.deepEqual(await begin(w.A, uuid()), { ok: false, error: "not_found" });
  });
  test("deny: a person with NO household may not use Tim: no_household, nothing recorded", async () => {
    await clear(w);
    assert.deepEqual(await begin(w.E), { ok: false, error: "no_household" });
    assert.equal(await uses(w, E), 0);
  });
  test("deny: no_household also wins over a chore id, real or not, and returns none of its text", async () => {
    const id = await choreIn(w, "open");
    assert.deepEqual(await begin(w.E, id), { ok: false, error: "no_household" });
    assert.deepEqual(await begin(w.E, uuid()), { ok: false, error: "no_household" });
  });
  test("deny: a cancelled job is not_found (one answer with missing and other household), nothing counted", async () => {
    await clear(w);
    const id = await choreIn(w, "cancelled");
    assert.deepEqual(await begin(w.A, id), { ok: false, error: "not_found" });
    assert.equal(await uses(w, A), 0);
  });
  test("allow: done, checked and needs-a-pro jobs are fine", async () => {
    for (const st of ["done", "verified", "needs_pro"]) assert.equal((await begin(w.A, await choreIn(w, st))).ok, true, st);
  });
  test("a person who left their household gets no_household from then on", async () => {
    const id = await choreIn(w, "open");
    assert.equal((await begin(w.D, id)).ok, true);
    await w.db.admin("delete from public.household_members where user_id = $1", [D]);
    assert.deepEqual(await begin(w.D), { ok: false, error: "no_household" });
    assert.deepEqual(await begin(w.D, id), { ok: false, error: "no_household" });
  });
  test("p_chore_id is the only argument; an unknown named argument is refused", async () => {
    const r = await w.A.attempt("select public.ask_tim_begin(p_title => 'x')");
    assert.ok(r.error);
  });
});

// ================================================================================================================================
describe("caps (D39 item 4): 10 per person per hour, 30 per person per day, 60 per household per day", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("the 10th question in an hour is allowed and the 11th is rate_limited with retry_after_seconds, and is not counted", async () => {
    await clear(w);
    for (let i = 1; i <= 10; i++) assert.equal((await begin(w.A)).ok, true, `question ${i}`);
    const r = await begin(w.A);
    assert.equal(r.ok, false);
    assert.equal(r.error, "rate_limited");
    assert.ok(Number.isInteger(r.retry_after_seconds) && r.retry_after_seconds >= 1 && r.retry_after_seconds <= 3600, JSON.stringify(r));
    assert.equal(await uses(w, A), 10);
  });
  test("another person in the same household is not blocked by A's hourly cap", async () => {
    assert.equal((await begin(w.B)).ok, true);
  });
  test("a person in another household is unaffected", async () => {
    assert.equal((await begin(w.C)).ok, true);
  });
  test("retry_after is how long until the oldest counted use ages out of the hour", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 10, ago: "50 minutes" });   // oldest at about 50m - 10s => about 10m left
    const r = await begin(w.A);
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds >= 590 && r.retry_after_seconds <= 610, String(r.retry_after_seconds));
  });
  test("the hourly window rolls: 10 uses 61 minutes ago do not count", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 10, ago: "61 minutes" });
    assert.equal((await begin(w.A)).ok, true);
  });
  test("the daily person cap: 29 over the past day plus this one is allowed, the next is refused", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 29, ago: "5 hours" });
    assert.equal((await begin(w.A)).ok, true);                                   // the 30th
    const r = await begin(w.A);                                                 // the 31st
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds > 3600, "the day cap, not the hour cap, is what blocks: " + r.retry_after_seconds);
  });
  test("the daily window rolls: 30 uses 25 hours ago do not count", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 30, ago: "25 hours" });
    assert.equal((await begin(w.A)).ok, true);
  });
  test("the household cap: 59 by other members today, then one more is allowed and the next (even by a fresh member) is refused", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 29, ago: "5 hours" });
    await seed(w, { user: D, household: w.H1, n: 30, ago: "5 hours" });         // 59 in the household
    assert.equal((await begin(w.B)).ok, true);                                   // B has used none: the 60th
    const r = await begin(w.B);                                                 // the 61st, B is far below the person caps
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds >= 1);
    assert.equal(await uses(w, B), 1);
  });
  test("the household cap does not touch another household", async () => {
    assert.equal((await begin(w.C)).ok, true);
  });
  test("a refused job lookup or a refused cap spends nothing: 10 used, ten refused calls, still 10", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 10, ago: "10 minutes" });
    for (let i = 0; i < 10; i++) await begin(w.A);
    for (let i = 0; i < 3; i++) await begin(w.A, uuid());
    assert.equal(await uses(w, A), 10);
  });
  test("a member at the cap who asks about a foreign job still gets not_found, not a cap hint about the job", async () => {
    const r = await begin(w.A, uuid());
    assert.equal(r.error, "not_found");
  });
  test("rows go when the household is deleted or the account is deleted (cascade); household_id is never null", async () => {
    await clear(w);
    await seed(w, { user: C, household: w.H2, n: 2, ago: "1 hour" });
    await seed(w, { user: B, household: w.H1, n: 1, ago: "1 hour" });
    assert.equal((await w.db.adminQuery("select is_nullable from information_schema.columns where table_schema='private' and table_name='ask_tim_uses' and column_name='household_id'")).rows[0].is_nullable, "NO");
    await w.db.admin("delete from public.households where id = $1", [w.H2]);
    assert.equal(await uses(w, C), 0);
    await w.db.admin("delete from auth.users where id = $1", [B]);
    assert.equal(await uses(w, B), 0);
  });
});

// ================================================================================================================================
describe("purge and idempotent migration", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("a successful call deletes this household's rows older than 2 days, and nobody else's", async () => {
    await clear(w);
    await seed(w, { user: A, household: w.H1, n: 2, ago: "3 days" });
    await seed(w, { user: B, household: w.H1, n: 2, ago: "3 days" });      // same household
    await seed(w, { user: C, household: w.H2, n: 2, ago: "3 days" });      // another household
    await seed(w, { user: A, household: w.H1, n: 1, ago: "47 hours" });    // still inside 2 days
    assert.equal((await begin(w.A)).ok, true);
    assert.equal(await uses(w, A), 2);   // the 47-hour row + the new one
    assert.equal(await uses(w, B), 0);
    assert.equal(await uses(w, C), 2);
  });
  test("running the migration again changes nothing: rows kept, grants and function intact", async () => {
    await clear(w);
    assert.equal((await begin(w.A)).ok, true);
    const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, "20261215100000_ask_tim.sql"), "utf8");
    await w.db.admin(sqlText);
    await w.db.admin(sqlText);
    assert.equal(await uses(w, A), 1);
    assert.equal((await w.db.adminQuery("select has_function_privilege('anon', 'public.ask_tim_begin(uuid)', 'execute') as x")).rows[0].x, false);
    assert.equal((await begin(w.A)).ok, true);
  });
  test("the migration stops with a clear message when the job board is missing", async () => {
    const empty = await world({ migrations: false });
    try {
      await assert.rejects(() => empty.db.admin(fs.readFileSync(path.join(MIGRATIONS_DIR, "20261215100000_ask_tim.sql"), "utf8")), /job board is missing|helpers are missing/);
    } finally { await empty.db.close(); }
  });
});
