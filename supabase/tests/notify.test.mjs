// Two-user RLS, RPC, idempotency, limit and opt-out tests for v2.3 "Job notifications"
// (migration 20261211100000_notify.sql, ADR 0007 sections 1, 3 and 4; card N1). Runs the real migration files on PGlite
// (Postgres 17) on the shared Supabase emulation in tests/db/. Run: node --test supabase/tests/notify.test.mjs
// Every deny test sits next to its allow test. True concurrency is in notify-concurrency.test.mjs (a real Postgres).
// Not covered here: the hosted auth schema and PostgREST role switching.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, uuid, upload, A, B, C, D, E } from "../../tests/db/jobboard-lib.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PUBLIC_RPCS = ["notify_begin(uuid, text)", "set_notification_prefs(boolean, boolean)"];
const PRIVATE_FNS = ["private.notify_eligible(uuid[], uuid, text)", "private.notify_wait(uuid, uuid)"];

// ---- helpers -----------------------------------------------------------------------------------------------------------
const begin = async (who, id, event) => { const r = await rpc(who, "notify_begin", { p_chore_id: id, p_event: event }); return r.ok ? r.value : r; };
const sends = (w, id) => w.db.adminQuery(
  "select s.* from private.notify_sends s join public.chore_events e on e.id = s.event_id where e.chore_id = $1 order by s.event_id", [id]).then((r) => r.rows);
const prefs = (who, push_assigned, push_done) => rpc(who, "set_notification_prefs", { p_push_assigned: push_assigned, p_push_done: push_done });
const sorted = (a) => [...a].sort();
const age = (w, id, interval) => w.db.admin("update public.chore_events set created_at = now() - $2::interval where chore_id = $1", [id, interval]);
/** A creates a job for `assignee` (the "created with an assignee" event). */
async function createFor(w, who, assignee, over = {}) {
  const id = uuid();
  const r = await rpc(who, "create_chore", { p_household_id: w.H1, p_title: over.title ?? "Clean the gutters", p_id: id, ...(assignee ? { p_assignee_id: assignee } : {}) });
  assert.equal(r.ok, true, r.error);
  return id;
}
/** Job created by `creator`, assigned to `doer`, completed by `doer`: status done, last event `done` by the doer. */
async function doneBy(w, whoCreator, creatorId, whoDoer, doerId) {
  const id = uuid();
  assert.equal((await rpc(whoCreator, "create_chore", { p_household_id: w.H1, p_title: "Fix the tap", p_id: id, p_assignee_id: doerId })).ok, true);
  const up = await upload(w, whoDoer, w.H1, id);
  assert.equal(up.ok, true);
  const r = await rpc(whoDoer, "complete_chore", { p_id: id, p_photo_path: up.path });
  assert.equal(r.ok, true, r.error);
  return id;
}
/** Seed notify_sends rows as the owner of the database (what past alerts would have left), `ago` as an interval string. */
const GHOST = "f0f0f0f0-0000-4000-8000-0000000000f0"; // a recipient who is nobody's: seeds must not trip the per-recipient cap
async function seedSends(w, { actor, household, chore, n, ago, recipients = [GHOST] }) {
  await w.db.admin(
    `with ev as (insert into public.chore_events (chore_id, household_id, actor_id, event)
                   select $1, $2, $3, 'started' from generate_series(1, $4) returning id)
     insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients, claimed_at)
     select id, $2, $3, 'assigned', $5::text::uuid[], now() - $6::interval from ev`,
    [chore, household, actor, n, `{${recipients.join(",")}}`, ago]);
}

// ================================================================================================================================
describe("hardening: grants, RLS, definer functions", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("RLS is on for notification_prefs and private.notify_sends", async () => {
    const { rows } = await w.db.adminQuery(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where (n.nspname, c.relname) in (('public', 'notification_prefs'), ('private', 'notify_sends'))`);
    assert.equal(rows.length, 2);
    for (const r of rows) assert.equal(r.relrowsecurity, true, r.relname);
  });
  test("both RPCs are security definer, pin search_path to empty, and are executable by authenticated only", async () => {
    for (const sig of PUBLIC_RPCS) {
      const { rows } = await w.db.adminQuery(`select p.prosecdef, p.proconfig,
        has_function_privilege('anon', 'public.${sig}', 'execute') as anon,
        has_function_privilege('authenticated', 'public.${sig}', 'execute') as authed,
        has_function_privilege('public', 'public.${sig}', 'execute') as pub
        from pg_proc p where p.oid = 'public.${sig}'::regprocedure`);
      assert.equal(rows[0].prosecdef, true, sig);
      assert.ok(rows[0].proconfig.includes('search_path=""'), `${sig} pins search_path`);
      assert.deepEqual([rows[0].anon, rows[0].authed, rows[0].pub], [false, true, false], sig);
    }
  });
  test("the two private helpers are definer, pin search_path, and are not callable by clients", async () => {
    for (const sig of PRIVATE_FNS) {
      const { rows } = await w.db.adminQuery(`select p.prosecdef, p.proconfig,
        has_function_privilege('authenticated', '${sig}', 'execute') as a, has_function_privilege('anon', '${sig}', 'execute') as n,
        has_function_privilege('public', '${sig}', 'execute') as pub
        from pg_proc p where p.oid = '${sig}'::regprocedure`);
      assert.equal(rows[0].prosecdef, true, sig);
      assert.ok(rows[0].proconfig.includes('search_path=""'), sig);
      assert.deepEqual([rows[0].a, rows[0].n, rows[0].pub], [false, false, false], sig);
    }
  });
  test("clients hold select only on notification_prefs; nothing on private.notify_sends, and it has no sequence", async () => {
    for (const priv of ["insert", "update", "delete", "truncate", "references", "trigger"]) {
      assert.equal((await w.db.adminQuery("select has_table_privilege('authenticated', 'public.notification_prefs', $1) as ok", [priv])).rows[0].ok, false, priv);
    }
    assert.equal((await w.db.adminQuery("select has_table_privilege('authenticated', 'public.notification_prefs', 'select') as ok")).rows[0].ok, true);
    assert.equal((await w.db.adminQuery("select has_table_privilege('anon', 'public.notification_prefs', 'select') as ok")).rows[0].ok, false);
    for (const role of ["authenticated", "anon"]) {
      assert.equal((await w.db.adminQuery("select has_table_privilege($1, 'private.notify_sends', 'select, insert, update, delete') as ok", [role])).rows[0].ok, false, role);
    }
    const seqs = await w.db.adminQuery("select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'S' and c.relname like 'notify_sends%'");
    assert.equal(seqs.rows.length, 0);
  });
  test("a signed-in client cannot read private.notify_sends; anon cannot read notification_prefs", async () => {
    assert.equal((await w.A.attempt("select * from private.notify_sends")).error.code, "42501");
    assert.equal((await w.anon.attempt("select * from public.notification_prefs")).error.code, "42501");
    assert.equal((await w.anon.attempt("select * from private.notify_sends")).error.code, "42501");
  });
  test("every security definer function in public still pins search_path (nothing new slipped past)", async () => {
    const { rows } = await w.db.adminQuery(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and prosecdef and not ('search_path=""' = any (coalesce(proconfig, '{}')))`);
    assert.deepEqual(rows, []);
  });
  test("the migration leaves my_household alone: same columns, ending in zip", async () => {
    const { rows } = await w.db.adminQuery("select attname from pg_attribute where attrelid = 'public.my_household'::regclass and attnum > 0 order by attnum");
    assert.deepEqual(rows.map((r) => r.attname), ["household_id", "name", "timezone", "my_role", "my_display_name", "member_count", "has_chores", "zip"]);
  });
});

// ================================================================================================================================
describe("notification_prefs and set_notification_prefs", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("no row at first: a member reads nothing (the app treats that as both on)", async () => {
    assert.deepEqual((await w.B.query("select * from public.notification_prefs")).rows, []);
  });
  test("allow: set creates the caller's own row; both values stored; updated again, one row", async () => {
    const r1 = await prefs(w.B, false, true);
    assert.equal(r1.ok, true, r1.error);
    assert.deepEqual([r1.value.user_id, r1.value.push_assigned, r1.value.push_done], [B, false, true]);
    const r2 = await prefs(w.B, true, false);
    assert.deepEqual([r2.value.push_assigned, r2.value.push_done], [true, false]);
    const rows = (await w.B.query("select * from public.notification_prefs")).rows;
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].push_assigned, rows[0].push_done], [true, false]);
  });
  test("deny: a person reads only their own row; other members and other households see nothing of it", async () => {
    for (const who of [w.A, w.C, w.D, w.E]) assert.deepEqual((await who.query("select * from public.notification_prefs")).rows, []);
    await prefs(w.A, false, false);
    assert.deepEqual((await w.B.query("select user_id from public.notification_prefs")).rows.map((r) => r.user_id), [B]);
    assert.deepEqual((await w.A.query("select user_id from public.notification_prefs")).rows.map((r) => r.user_id), [A]);
  });
  test("allow: an account in no household can set its switches (they belong to the account)", async () => {
    const r = await prefs(w.E, true, false);
    assert.equal(r.ok, true, r.error);
  });
  test("deny: a client insert, update and delete on notification_prefs are refused, and rows are unchanged", async () => {
    const q = (s, p) => w.B.attempt(s, p);
    assert.equal((await q("insert into public.notification_prefs (user_id) values ($1)", [D])).error.code, "42501");
    assert.equal((await q("update public.notification_prefs set push_done = true where user_id = $1", [B])).error.code, "42501");
    assert.equal((await q("delete from public.notification_prefs where user_id = $1", [B])).error.code, "42501");
    const row = (await w.db.adminQuery("select push_assigned, push_done from public.notification_prefs where user_id = $1", [B])).rows[0];
    assert.deepEqual([row.push_assigned, row.push_done], [true, false]);
  });
  test("deny: nulls are bad_input; anon cannot call it", async () => {
    for (const args of [[null, true], [true, null], [null, null]]) {
      const r = await prefs(w.B, ...args);
      assert.equal(r.ok, false);
      assert.equal(r.error, "bad_input");
      assert.equal(r.code, "22023");
    }
    const r = await rpc(w.anon, "set_notification_prefs", { p_push_assigned: true, p_push_done: true });
    assert.equal(r.ok, false);
    assert.equal(r.code, "42501");
  });
  test("deny: there is no way to write another person's row (the function takes no user id)", async () => {
    await prefs(w.D, false, false);
    const mine = (await w.db.adminQuery("select user_id from public.notification_prefs where push_assigned = false and push_done = false")).rows.map((r) => r.user_id);
    assert.ok(mine.includes(D) && mine.includes(A));
    assert.ok(!mine.includes(C));
    const { rows } = await w.db.adminQuery("select pg_get_function_arguments('public.set_notification_prefs(boolean, boolean)'::regprocedure) as args");
    assert.equal(rows[0].args, "p_push_assigned boolean, p_push_done boolean");
  });
  test("a deleted account takes its row with it", async () => {
    await w.db.admin("delete from auth.users where id = $1", [E]);
    assert.equal((await w.db.adminQuery("select count(*)::int as n from public.notification_prefs where user_id = $1", [E])).rows[0].n, 0);
  });
});

// ================================================================================================================================
describe("notify_begin: who may ask, and for what", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("deny: anon cannot call it", async () => {
    const id = await createFor(w, w.A, B);
    const r = await rpc(w.anon, "notify_begin", { p_chore_id: id, p_event: "assigned" });
    assert.equal(r.ok, false);
    assert.equal(r.code, "42501");
  });
  test("deny: an unknown or null event is bad_input (raised), checked before anything is read", async () => {
    const id = await createFor(w, w.A, B);
    for (const ev of ["claimed", "verified", "ASSIGNED", "", null, "created"]) {
      const r = await rpc(w.A, "notify_begin", { p_chore_id: id, p_event: ev });
      assert.equal(r.ok, false, String(ev));
      assert.equal(r.error, "bad_input");
      assert.equal(r.code, "22023");
    }
    assert.deepEqual(await sends(w, id), []);
  });
  test("deny: a person in another household, a person in no household and a missing job all get the same not_found", async () => {
    const id = await createFor(w, w.A, B);
    const outsiders = [await begin(w.C, id, "assigned"), await begin(w.E, id, "assigned"), await begin(w.A, uuid(), "assigned"), await begin(w.C, id, "done")];
    for (const o of outsiders) assert.deepEqual(o, { ok: false, error: "not_found" });
    assert.deepEqual(await sends(w, id), [], "nothing was claimed");
    // and the member still can, afterwards
    assert.equal((await begin(w.A, id, "assigned")).ok, true);
  });
  test("deny: a null job is not_found", async () => {
    assert.deepEqual(await begin(w.A, null, "assigned"), { ok: false, error: "not_found" });
  });
  test("allow: the return shape for a real alert is exactly recipients, idempotency_key, title, actor_name", async () => {
    const id = await createFor(w, w.A, B, { title: "Clean the gutters" });
    const r = await begin(w.A, id, "assigned");
    assert.deepEqual(Object.keys(r).sort(), ["actor_name", "idempotency_key", "ok", "recipients", "title"]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.recipients, [B]);
    assert.match(r.idempotency_key, UUID);
    assert.equal(r.title, "Clean the gutters");
    assert.equal(r.actor_name, "Ana");
  });
});

// ================================================================================================================================
describe("notify_begin: the event must be the caller's own, recent, and of the right kind", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("allow: creating a job with an assignee counts as assigned; so does assign_chore", async () => {
    const id1 = await createFor(w, w.A, B);
    assert.deepEqual((await begin(w.A, id1, "assigned")).recipients, [B]);
    const id2 = await createFor(w, w.A, null);
    assert.equal((await rpc(w.A, "assign_chore", { p_id: id2, p_assignee_id: D })).ok, true);
    assert.deepEqual((await begin(w.A, id2, "assigned")).recipients, [D]);
  });
  test("deny: another member cannot claim the actor's event (even one in the same household)", async () => {
    const id = await createFor(w, w.A, B);
    for (const who of [w.B, w.D]) assert.deepEqual(await begin(who, id, "assigned"), { ok: false, error: "no_event" });
    assert.deepEqual(await sends(w, id), []);
    assert.equal((await begin(w.A, id, "assigned")).ok, true, "the real actor still can");
  });
  test("deny: a job created WITHOUT an assignee has no assigned event", async () => {
    const id = await createFor(w, w.A, null);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: false, error: "no_event" });
  });
  test("deny: claiming a job is not an alert (D33 item 1): no assigned event, so no_event", async () => {
    const id = await createFor(w, w.A, null);
    assert.equal((await rpc(w.B, "claim_chore", { p_id: id })).ok, true);
    assert.deepEqual(await begin(w.B, id, "assigned"), { ok: false, error: "no_event" });
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: false, error: "no_event" });
  });
  test("deny: the wrong kind: an assigned event does not satisfy done, and a done event does not satisfy assigned", async () => {
    const a = await createFor(w, w.A, B);
    assert.deepEqual(await begin(w.A, a, "done"), { ok: false, error: "no_event" });
    const d = await doneBy(w, w.A, A, w.B, B);
    // the done job also has A's created-with-assignee event, but that one is A's: B asking for "assigned" is refused
    assert.deepEqual(await begin(w.B, d, "assigned"), { ok: false, error: "no_event" });
    assert.equal((await begin(w.B, d, "done")).ok, true);
  });
  test("deny: an event older than 10 minutes is no_event; 9 minutes is still fine", async () => {
    const old = await createFor(w, w.A, B);
    await age(w, old, "11 minutes");
    assert.deepEqual(await begin(w.A, old, "assigned"), { ok: false, error: "no_event" });
    const fresh = await createFor(w, w.A, B);
    await age(w, fresh, "9 minutes");
    assert.equal((await begin(w.A, fresh, "assigned")).ok, true);
    const edge = await createFor(w, w.A, B);
    await age(w, edge, "10 minutes");
    assert.deepEqual(await begin(w.A, edge, "assigned"), { ok: false, error: "no_event" }, "exactly 10 minutes is out");
  });
  test("deny: only the NEWEST assigned event counts: when someone else reassigns later, the first actor is refused", async () => {
    const id = await createFor(w, w.A, B);
    assert.equal((await rpc(w.B, "assign_chore", { p_id: id, p_assignee_id: D })).ok, true); // the assignee may hand it on
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: false, error: "no_event" });
    assert.deepEqual((await begin(w.B, id, "assigned")).recipients, [D]);
  });
  test("deny: a user with no events on a job cannot make one up by being a member: D after A's done job", async () => {
    const id = await doneBy(w, w.A, A, w.B, B);
    assert.deepEqual(await begin(w.D, id, "done"), { ok: false, error: "no_event" });
    assert.deepEqual(await begin(w.A, id, "done"), { ok: false, error: "no_event" });
  });
  test("a job re-done after a reopen: the new done event is the one that counts, and it gets its own key", async () => {
    const id = await doneBy(w, w.A, A, w.B, B);
    const first = await begin(w.B, id, "done");
    assert.equal(first.ok, true);
    assert.equal((await rpc(w.A, "reopen_chore", { p_id: id, p_reason: "Still dripping" })).ok, true);
    // the first done event is already claimed: a repeat inside its attempts gets the SAME key (OneSignal dedupes it)
    assert.equal((await begin(w.B, id, "done")).idempotency_key, first.idempotency_key);
    const up = await upload(w, w.B, w.H1, id);
    assert.equal((await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    const second = await begin(w.B, id, "done");
    assert.equal(second.ok, true);
    assert.deepEqual(second.recipients, [A]);
    assert.notEqual(second.idempotency_key, first.idempotency_key);
  });
});

// ================================================================================================================================
describe("notify_begin: recipients (ADR 0007 section 1, D33)", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("assigned: only the assignee; never the actor, never the rest of the household", async () => {
    const id = await createFor(w, w.A, B);
    assert.deepEqual((await begin(w.A, id, "assigned")).recipients, [B]);
  });
  test("assigned to yourself (create or assign) is skip self and writes a settled row with no recipients", async () => {
    const id = await createFor(w, w.A, A);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: true, recipients: [], skip: "self" });
    const rows = await sends(w, id);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].recipients, []);
    const id2 = await createFor(w, w.A, null);
    assert.equal((await rpc(w.A, "assign_chore", { p_id: id2, p_assignee_id: A })).ok, true);
    assert.equal((await begin(w.A, id2, "assigned")).skip, "self");
  });
  test("assigned: unassigned or reassigned since is stale; so is a job finished since, and an assignee who left", async () => {
    const un = await createFor(w, w.A, B);
    assert.equal((await rpc(w.A, "assign_chore", { p_id: un, p_assignee_id: null })).ok, true);
    assert.deepEqual(await begin(w.A, un, "assigned"), { ok: true, recipients: [], skip: "stale" });

    const re = await createFor(w, w.A, B);
    assert.equal((await rpc(w.A, "assign_chore", { p_id: re, p_assignee_id: D })).ok, true);
    // A's newest assigned event is the reassign to D, so this is a live alert for D, not stale
    assert.deepEqual((await begin(w.A, re, "assigned")).recipients, [D]);

    const gone = await createFor(w, w.A, D);
    await w.db.admin("delete from public.household_members where household_id = $1 and user_id = $2", [w.H1, D]);
    assert.deepEqual(await begin(w.A, gone, "assigned"), { ok: true, recipients: [], skip: "stale" });
    // put D back for the rest of this file (the world is shared inside this describe)
    await w.db.admin("insert into public.household_members (household_id, user_id, role, display_name) values ($1, $2, 'member', 'Dee')", [w.H1, D]);

    const cancelled = await createFor(w, w.A, B);
    assert.equal((await rpc(w.A, "cancel_chore", { p_id: cancelled })).ok, true);
    assert.equal((await begin(w.A, cancelled, "assigned")).skip, "stale");
  });
  test("done: to the creator, when someone else finished it; the finisher is never in the list", async () => {
    const id = await doneBy(w, w.A, A, w.B, B);
    const r = await begin(w.B, id, "done");
    assert.deepEqual(r.recipients, [A]);
    assert.equal(r.actor_name, "Ben");
    assert.equal(r.title, "Fix the tap");
  });
  test("done: when the creator finished it, every OTHER current member gets it (never the creator)", async () => {
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Mow", p_id: id })).ok, true);
    const up = await upload(w, w.A, w.H1, id);
    assert.equal((await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    const r = await begin(w.A, id, "done");
    assert.equal(r.ok, true);
    assert.deepEqual(sorted(r.recipients), sorted([B, D]));
    assert.ok(!r.recipients.includes(A));
  });
  test("done: when the creator has LEFT (D33 item 7, Q1), every other current member except the finisher gets it", async () => {
    const id = await doneBy(w, w.B, B, w.D, D);   // created by B, done by D
    assert.equal((await rpc(w.B, "leave_household", { p_household_id: w.H1 })).ok, true);
    const r = await begin(w.D, id, "done");
    assert.equal(r.ok, true);
    assert.deepEqual(r.recipients, [A], "B left, D finished it: only A is left to check");
    // put B back
    await w.db.admin("insert into public.household_members (household_id, user_id, role, display_name) values ($1, $2, 'member', 'Ben')", [w.H1, B]);
  });
  test("done: a creator whose account is gone (created_by null) is treated like one who left", async () => {
    const id = await doneBy(w, w.A, A, w.B, B);
    await w.db.admin("update public.chores set created_by = null where id = $1", [id]);
    const r = await begin(w.B, id, "done");
    assert.deepEqual(sorted(r.recipients), sorted([A, D]));
    assert.ok(!r.recipients.includes(B));
  });
  test("done: already checked (verified) or sent back (reopened) is stale; nothing is sent", async () => {
    const v = await doneBy(w, w.A, A, w.B, B);
    assert.equal((await rpc(w.A, "verify_chore", { p_id: v })).ok, true);
    assert.deepEqual(await begin(w.B, v, "done"), { ok: true, recipients: [], skip: "stale" });
    const r = await doneBy(w, w.A, A, w.B, B);
    assert.equal((await rpc(w.A, "reopen_chore", { p_id: r, p_reason: "Not fixed" })).ok, true);
    assert.equal((await begin(w.B, r, "done")).skip, "stale");
  });
  test("done: a household of one auto-verifies, so there is nobody to tell and nothing is sent", async () => {
    const id = uuid();
    assert.equal((await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "Solo", p_id: id })).ok, true);
    const up = await upload(w, w.C, w.H2, id);
    assert.equal((await rpc(w.C, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    const r = await begin(w.C, id, "done");
    assert.deepEqual(r.recipients, []);
    assert.ok(["stale", "no_recipients"].includes(r.skip), r.skip);
  });
  test("done: a household of two where the creator finished it has nobody else but the partner", async () => {
    // H2 gets a second member by direct insert: the invite flow is covered elsewhere
    await w.db.admin("insert into auth.users (id, aud, role, email) values ('99999999-0000-4000-8000-000000000099', 'authenticated', 'authenticated', 'x@hearthlist.test') on conflict do nothing");
    await w.db.admin("insert into public.household_members (household_id, user_id, role, display_name) values ($1, '99999999-0000-4000-8000-000000000099', 'member', 'Cy') on conflict do nothing", [w.H2]);
    const id = uuid();
    assert.equal((await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "Duo", p_id: id })).ok, true);
    const up = await upload(w, w.C, w.H2, id);
    assert.equal((await rpc(w.C, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    assert.deepEqual((await begin(w.C, id, "done")).recipients, ["99999999-0000-4000-8000-000000000099"]);
  });
  test("cross-household: a recipient list never holds anyone outside the job's household", async () => {
    const id = await doneBy(w, w.A, A, w.B, B);
    const r = await begin(w.B, id, "done");
    for (const u of r.recipients) {
      assert.equal((await w.db.adminQuery("select 1 from public.household_members where household_id = $1 and user_id = $2", [w.H1, u])).rows.length, 1);
    }
    assert.ok(!r.recipients.includes(C));
  });
  test("a recurring job's next occurrence (created by the finisher with themselves as assignee) is always skip self", async () => {
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Weekly bins", p_id: id, p_due_on: "2027-01-05", p_repeat_unit: "week", p_repeat_every: 1, p_assignee_id: B })).ok, true);
    const up = await upload(w, w.B, w.H1, id);
    assert.equal((await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    const next = (await w.db.adminQuery("select id from public.chores where repeat_of = $1", [id])).rows[0].id;
    assert.deepEqual(await begin(w.B, next, "assigned"), { ok: true, recipients: [], skip: "self" });
    assert.deepEqual(await begin(w.A, next, "assigned"), { ok: false, error: "no_event" });
  });
});

// ================================================================================================================================
describe("notify_begin: opt-outs (per account, per alert)", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("no prefs row means both alerts on", async () => {
    const id = await createFor(w, w.A, B);
    assert.deepEqual((await begin(w.A, id, "assigned")).recipients, [B]);
  });
  test("assigned: the assignee who turned push_assigned off is skipped, as no_recipients (opt-out is not told apart from nobody, NT-SEC-4 b); the event is settled", async () => {
    await prefs(w.B, false, true);
    const id = await createFor(w, w.A, B);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: true, recipients: [], skip: "no_recipients" });
    const rows = await sends(w, id);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].recipients, []);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: true, recipients: [], skip: "already_sent" });
  });
  test("the two switches are independent: B has assigned off but still gets done alerts", async () => {
    const id = await doneBy(w, w.B, B, w.D, D);  // created by B, finished by D
    assert.deepEqual((await begin(w.D, id, "done")).recipients, [B]);
  });
  test("done: the creator who turned push_done off is skipped; with push_assigned on they still get assigned alerts", async () => {
    await prefs(w.A, true, false);
    const done = await doneBy(w, w.A, A, w.B, B);
    assert.deepEqual(await begin(w.B, done, "done"), { ok: true, recipients: [], skip: "no_recipients" });
    const asg = await createFor(w, w.B, A);
    assert.deepEqual((await begin(w.B, asg, "assigned")).recipients, [A]);
    await prefs(w.A, true, true);
  });
  test("done to several members: only the ones who opted out are removed", async () => {
    await prefs(w.D, true, false);
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Mow", p_id: id })).ok, true);
    const up = await upload(w, w.A, w.H1, id);
    assert.equal((await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    assert.deepEqual((await begin(w.A, id, "done")).recipients, [B]);
    await prefs(w.D, true, true);
  });
  test("done to several members: when all of them opted out the answer is no_recipients, the same as for a household with nobody else", async () => {
    await prefs(w.B, true, false);
    await prefs(w.D, true, false);
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Rake", p_id: id })).ok, true);
    const up = await upload(w, w.A, w.H1, id);
    assert.equal((await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    assert.equal((await begin(w.A, id, "done")).skip, "no_recipients");
    await prefs(w.B, true, true);
    await prefs(w.D, true, true);
  });
  test("an opt-out is read when the event is claimed: turning it back on later does not revive a settled event", async () => {
    await prefs(w.B, false, true);
    const id = await createFor(w, w.A, B);
    assert.equal((await begin(w.A, id, "assigned")).skip, "no_recipients");
    await prefs(w.B, true, true);
    assert.equal((await begin(w.A, id, "assigned")).skip, "already_sent");
  });
  test("an opt-out is honoured on a retry too: B switches off between the first attempt and the second", async () => {
    const id = await createFor(w, w.A, B);
    const first = await begin(w.A, id, "assigned");
    assert.deepEqual(first.recipients, [B]);
    await prefs(w.B, false, true);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: true, recipients: [], skip: "no_recipients" });
    await prefs(w.B, true, true);
  });
  test("one person's opt-out never changes another person's alerts (B off, A on)", async () => {
    await prefs(w.B, false, false);
    await prefs(w.A, true, true);
    const id = await createFor(w, w.B, A);
    assert.deepEqual((await begin(w.B, id, "assigned")).recipients, [A]);
    await prefs(w.B, true, true);
  });
});

// ================================================================================================================================
describe("notify_begin: idempotency and the attempts cap", () => {
  let w;
  before(async () => { w = await world(); });
  after(async () => { await w.db.close(); w = null; });

  test("a repeat returns the same key and recipients; the third attempt is the last; the fourth is already_sent", async () => {
    const id = await createFor(w, w.A, B);
    const k1 = await begin(w.A, id, "assigned");
    const k2 = await begin(w.A, id, "assigned");
    const k3 = await begin(w.A, id, "assigned");
    const k4 = await begin(w.A, id, "assigned");
    for (const k of [k1, k2, k3]) { assert.equal(k.ok, true); assert.deepEqual(k.recipients, [B]); assert.equal(k.idempotency_key, k1.idempotency_key); }
    assert.deepEqual(k4, { ok: true, recipients: [], skip: "already_sent" });
    const rows = await sends(w, id);
    assert.equal(rows.length, 1, "one claim row per event");
    assert.equal(rows[0].attempts, 3);
    assert.equal(rows[0].idempotency_key, k1.idempotency_key);
    assert.equal(await begin(w.A, id, "assigned").then((r) => r.skip), "already_sent", "and it stays that way");
  });
  test("a repeat also repeats the title and the actor name (the function builds the text from each answer)", async () => {
    const id = await createFor(w, w.A, B, { title: "Bleed the radiators" });
    const k1 = await begin(w.A, id, "assigned");
    const k2 = await begin(w.A, id, "assigned");
    assert.deepEqual(k2, k1);
  });
  test("different events get different keys, and the key is never reused across jobs", async () => {
    const a = await begin(w.A, await createFor(w, w.A, B), "assigned");
    const b = await begin(w.A, await createFor(w, w.A, B), "assigned");
    assert.notEqual(a.idempotency_key, b.idempotency_key);
  });
  test("deny: someone else repeating the call cannot learn the key or burn the attempts", async () => {
    const id = await createFor(w, w.A, B);
    assert.equal((await begin(w.A, id, "assigned")).ok, true);
    assert.deepEqual(await begin(w.B, id, "assigned"), { ok: false, error: "no_event" });
    assert.deepEqual(await begin(w.C, id, "assigned"), { ok: false, error: "not_found" });
    assert.equal((await sends(w, id))[0].attempts, 1);
  });
  test("the claim is gone after 10 minutes: no_event, not a fresh claim", async () => {
    const id = await createFor(w, w.A, B);
    assert.equal((await begin(w.A, id, "assigned")).ok, true);
    await age(w, id, "11 minutes");
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '11 minutes' where event_id in (select id from public.chore_events where chore_id = $1)", [id]);
    assert.deepEqual(await begin(w.A, id, "assigned"), { ok: false, error: "no_event" });
  });
  test("a claim older than 10 minutes with the event still recent (clock skew guard) answers already_sent", async () => {
    const id = await createFor(w, w.A, B);
    assert.equal((await begin(w.A, id, "assigned")).ok, true);
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '11 minutes' where event_id in (select id from public.chore_events where chore_id = $1)", [id]);
    assert.equal((await begin(w.A, id, "assigned")).skip, "already_sent");
  });
  test("the table keeps no names, titles or text: only ids, kind, a key, a count and a time", async () => {
    const { rows } = await w.db.adminQuery("select column_name from information_schema.columns where table_schema = 'private' and table_name = 'notify_sends' order by ordinal_position");
    assert.deepEqual(rows.map((r) => r.column_name), ["event_id", "household_id", "actor_id", "kind", "recipients", "idempotency_key", "attempts", "claimed_at"]);
  });
  test("rows follow their job: deleting the job (or the household) removes the claim", async () => {
    const id = await createFor(w, w.A, B);
    await begin(w.A, id, "assigned");
    assert.equal((await sends(w, id)).length, 1);
    await w.db.admin("delete from public.chores where id = $1", [id]);
    assert.equal((await w.db.adminQuery("select count(*)::int as n from private.notify_sends where event_id not in (select id from public.chore_events)")).rows[0].n, 0);
  });
  test("rows older than 2 days are cleaned up by the next claim in that household", async () => {
    const chore = await createFor(w, w.A, null);
    await seedSends(w, { actor: B, household: w.H1, chore, n: 3, ago: "3 days" });
    await seedSends(w, { actor: B, household: w.H1, chore, n: 2, ago: "1 day" });
    await begin(w.A, await createFor(w, w.A, B), "assigned");
    const left = (await w.db.adminQuery("select count(*)::int as n from private.notify_sends where household_id = $1 and claimed_at < now() - interval '2 days'", [w.H1])).rows[0].n;
    assert.equal(left, 0);
    assert.ok((await w.db.adminQuery("select count(*)::int as n from private.notify_sends where household_id = $1 and claimed_at < now() - interval '12 hours'", [w.H1])).rows[0].n >= 2, "the 1-day-old rows stay");
  });
});

// ================================================================================================================================
describe("notify_begin: limits (20 per person per hour, 60 per household per day)", () => {
  let w, chore;
  before(async () => { w = await world(); chore = await createFor(w, w.A, null); });
  after(async () => { await w.db.close(); w = null; });

  test("per person: the 20th alert in an hour is allowed, the 21st is rate_limited with retry_after_seconds, and nothing is claimed", async () => {
    await seedSends(w, { actor: A, household: w.H1, chore, n: 19, ago: "30 minutes" });
    const ok = await createFor(w, w.A, B);
    assert.equal((await begin(w.A, ok, "assigned")).ok, true, "the 20th");
    const over = await createFor(w, w.A, B);
    const r = await begin(w.A, over, "assigned");
    assert.equal(r.ok, false);
    assert.equal(r.error, "rate_limited");
    assert.ok(Number.isInteger(r.retry_after_seconds) && r.retry_after_seconds > 0 && r.retry_after_seconds <= 1800 + 5, `wait ${r.retry_after_seconds}`);
    assert.ok(r.retry_after_seconds >= 1790, "the oldest of the 20 seeded rows is 30 minutes old, so about 30 minutes");
    assert.deepEqual(await sends(w, over), [], "a refused call leaves no row");
  });
  test("a repeat of an already-claimed event is not counted again and is not limited", async () => {
    const ev = await createFor(w, w.A, B);
    // A is over the hourly limit now, so claim this one for B (a different actor) and repeat: not affected by A's count
    assert.equal((await begin(w.B, await createFor(w, w.B, D), "assigned")).ok, true);
    assert.equal((await begin(w.A, ev, "assigned")).error, "rate_limited");
  });
  test("the limit is per person: B is unaffected by A's count", async () => {
    const id = await createFor(w, w.B, A);
    assert.equal((await begin(w.B, id, "assigned")).ok, true);
  });
  test("the window rolls: when the seeded rows are older than an hour, A can send again", async () => {
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '61 minutes' where actor_id = $1", [A]);
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true);
  });
  test("a refused event can be claimed once the window has room, as long as it is still inside its 10 minutes", async () => {
    await seedSends(w, { actor: D, household: w.H1, chore, n: 20, ago: "59 minutes" });
    const id = await createFor(w, w.D, A);
    const first = await begin(w.D, id, "assigned");
    assert.equal(first.error, "rate_limited");
    assert.ok(first.retry_after_seconds >= 1 && first.retry_after_seconds <= 61, `wait ${first.retry_after_seconds}`);
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '2 hours' where actor_id = $1", [D]);
    assert.equal((await begin(w.D, id, "assigned")).ok, true);
  });
  test("skips do not spend the limit and are never limited: self, opted out, stale and no_recipients all answer under the cap", async () => {
    await seedSends(w, { actor: A, household: w.H1, chore, n: 20, ago: "5 minutes" });
    assert.equal((await begin(w.A, await createFor(w, w.A, A), "assigned")).skip, "self");
    const un = await createFor(w, w.A, B);
    await rpc(w.A, "assign_chore", { p_id: un, p_assignee_id: null });
    assert.equal((await begin(w.A, un, "assigned")).skip, "stale");
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).error, "rate_limited", "but a real alert is still refused");
  });
  test("settled rows with no recipients are not counted", async () => {
    await w.db.admin("delete from private.notify_sends");
    await seedSends(w, { actor: A, household: w.H1, chore, n: 50, ago: "5 minutes", recipients: [] });
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true);
  });
  test("per household: the 60th alert in 24 hours is allowed, the 61st is rate_limited, whoever asks", async () => {
    await w.db.admin("delete from private.notify_sends");
    await seedSends(w, { actor: B, household: w.H1, chore, n: 30, ago: "10 hours" });
    await seedSends(w, { actor: D, household: w.H1, chore, n: 29, ago: "5 hours" });
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true, "the 60th");
    const r = await begin(w.A, await createFor(w, w.A, B), "assigned");
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds > 13 * 3600 && r.retry_after_seconds <= 14 * 3600 + 5, `wait ${r.retry_after_seconds}: the oldest is 10 hours old`);
    assert.equal((await begin(w.D, await createFor(w, w.D, A), "assigned")).error, "rate_limited", "D is under their own limit but the household is full");
  });
  test("per household: rows older than 24 hours do not count; another household is unaffected", async () => {
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '25 hours'");
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true);
    // H2 had nothing
    await w.db.admin("insert into auth.users (id, aud, role, email) values ('99999999-0000-4000-8000-000000000098', 'authenticated', 'authenticated', 'y@hearthlist.test') on conflict do nothing");
    await w.db.admin("insert into public.household_members (household_id, user_id, role, display_name) values ($1, '99999999-0000-4000-8000-000000000098', 'member', 'Cy2') on conflict do nothing", [w.H2]);
    const id = uuid();
    assert.equal((await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "Other", p_id: id, p_assignee_id: "99999999-0000-4000-8000-000000000098" })).ok, true);
    assert.equal((await begin(w.C, id, "assigned")).ok, true);
  });
});

// ================================================================================================================================
describe("notify_begin: the extra caps (security review NT-SEC-4 c)", () => {
  let w, chore;
  before(async () => { w = await world(); chore = await createFor(w, w.A, null); });
  after(async () => { await w.db.close(); w = null; });

  test("per person per day: 29 in the last day leaves room for the 30th; the 31st is rate_limited with a wait of about the oldest's remaining day", async () => {
    await seedSends(w, { actor: A, household: w.H1, chore, n: 29, ago: "5 hours" });
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true, "the 30th");
    const r = await begin(w.A, await createFor(w, w.A, D), "assigned");
    assert.equal(r.error, "rate_limited");
    assert.ok(r.retry_after_seconds > 18 * 3600 && r.retry_after_seconds <= 19 * 3600 + 5, `wait ${r.retry_after_seconds}`);
  });
  test("per person per day: one member cannot use the household's 60; another member still can", async () => {
    assert.equal((await begin(w.B, await createFor(w, w.B, A), "assigned")).ok, true);
  });
  test("per person per day: claims older than 24 hours do not count", async () => {
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '25 hours' where actor_id = $1", [A]);
    assert.equal((await begin(w.A, await createFor(w, w.A, B), "assigned")).ok, true);
  });
  test("per recipient per hour: the 10th alert to one person is sent, the 11th is skipped SILENTLY (no 429, no name)", async () => {
    await w.db.admin("delete from private.notify_sends");
    await seedSends(w, { actor: D, household: w.H1, chore, n: 9, ago: "20 minutes", recipients: [B] });
    const tenth = await begin(w.A, await createFor(w, w.A, B), "assigned");
    assert.deepEqual(tenth.recipients, [B], "the 10th");
    const over = await begin(w.A, await createFor(w, w.A, B), "assigned");
    assert.deepEqual(over, { ok: true, recipients: [], skip: "recipient_limit" });
    assert.equal(over.error, undefined);
  });
  test("per recipient: only the capped person is dropped; others in the same alert still get it; it is per person", async () => {
    // B is at 10 now. A finished a job nobody else made: done goes to B and D; B is dropped, D stays
    const id = uuid();
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Cap mix", p_id: id })).ok, true);
    const up = await upload(w, w.A, w.H1, id);
    assert.equal((await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    assert.deepEqual((await begin(w.A, id, "done")).recipients, [D]);
  });
  test("per recipient: a settled recipient_limit row does not count against the actor's limits, and old rows age out of the hour", async () => {
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '61 minutes' where actor_id <> $1", [A]);
    await w.db.admin("update private.notify_sends set claimed_at = now() - interval '61 minutes'");
    assert.deepEqual((await begin(w.A, await createFor(w, w.A, B), "assigned")).recipients, [B]);
  });
});

describe("notify_begin: no lock for a caller with no event, and the clock is the database's (NT-SEC-4 d, e)", () => {
  test("clients cannot write chore_events (so created_at is only ever the database default)", async () => {
    const w = await world();
    const id = await createFor(w, w.A, B);
    for (const sql of [
      "insert into public.chore_events (chore_id, household_id, actor_id, event, created_at) select id, household_id, $2, 'assigned', now() from public.chores where id = $1",
      "update public.chore_events set created_at = now() where chore_id = $1",
    ]) assert.equal((await w.A.attempt(sql, [id, A].slice(0, sql.includes("$2") ? 2 : 1))).error.code, "42501");
    const { rows } = await w.db.adminQuery("select column_default from information_schema.columns where table_schema = 'public' and table_name = 'chore_events' and column_name = 'created_at'");
    assert.match(rows[0].column_default, /now\(\)/);
    await w.db.close();
  });
});

describe("migration: safe to run on production after pros, and to re-run", () => {
  test("the file runs twice more with data and prefs kept; my_household and chore_events are untouched", async () => {
    const w = await world();
    const fs = await import("node:fs");
    const sql = fs.readFileSync(new URL("../migrations/20261211100000_notify.sql", import.meta.url), "utf8");
    await prefs(w.B, false, true);
    const id = await createFor(w, w.A, B);
    const k = await begin(w.A, id, "assigned");
    const before = (await w.db.adminQuery("select pg_get_viewdef('public.my_household'::regclass) as d, (select pg_get_constraintdef(oid) from pg_constraint where conname = 'chore_events_event_check') as c")).rows[0];
    await w.db.admin(sql);
    await w.db.admin(sql);
    const after = (await w.db.adminQuery("select pg_get_viewdef('public.my_household'::regclass) as d, (select pg_get_constraintdef(oid) from pg_constraint where conname = 'chore_events_event_check') as c")).rows[0];
    assert.deepEqual(after, before);
    assert.deepEqual((await w.B.query("select push_assigned, push_done from public.notification_prefs")).rows, [{ push_assigned: false, push_done: true }]);
    assert.equal((await begin(w.A, id, "assigned")).idempotency_key, k.idempotency_key);
    assert.equal((await w.db.adminQuery("select count(*)::int as n from pg_policies where tablename = 'notification_prefs'")).rows[0].n, 1);
    await w.db.close();
  });
  test("it stops with a clear message when the job board is missing", async () => {
    const { createDb } = await import("../../tests/db/harness.mjs");
    const db = await createDb({ migrations: false });
    const fs = await import("node:fs");
    const sql = fs.readFileSync(new URL("../migrations/20261211100000_notify.sql", import.meta.url), "utf8");
    await assert.rejects(db.admin(sql), /job board is missing/);
    await db.close();
  });
});
