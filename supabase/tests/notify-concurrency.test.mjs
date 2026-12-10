// Real concurrency for notify_begin (ADR 0007 section 3): two connections to a throwaway local PostgreSQL on a unix socket.
// PGlite is one connection and cannot do this. If no local Postgres can start, these tests are reported as SKIPPED with the
// reason: that means NOT RUN, not passed. Run: node --test supabase/tests/notify-concurrency.test.mjs
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { startPgServer, pgServerAvailable } from "../../tests/db/pgserver.mjs";
import { listMigrations, MIGRATIONS_DIR, USERS } from "../../tests/db/harness.mjs";

const why = pgServerAvailable();
const { A, B, D } = USERS;
let pg;
const claims = (u) => JSON.stringify({ sub: u, role: "authenticated", aal: "aal1" }).replaceAll("'", "''");
const asUser = (u, body) => `begin; set local role authenticated; select set_config('request.jwt.claims', '${claims(u)}', true), set_config('request.jwt.claim.sub', '${u}', true);\n${body}\ncommit;`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skip = () => why ?? (pg?.unavailable ?? false);
const sql = (s) => { const r = pg.psql("hl", s); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const asA = (u, body) => pg.session("hl", asUser(u, body));
let H;

before(async () => {
  if (why) return;
  pg = await startPgServer();
  if (pg.unavailable) return;
  assert.equal(pg.psql("postgres", "create database hl").status, 0);
  sql("create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; alter database hl set search_path = \"$user\", public, extensions");
  assert.equal(pg.psqlFile("hl", pg.emulationFile).status, 0);
  for (const f of listMigrations()) { const r = pg.psqlFile("hl", path.join(MIGRATIONS_DIR, f)); assert.equal(r.status, 0, `${f}: ${r.stderr}`); }
  for (const u of [A, B, D]) sql(`insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
  assert.equal((await asA(A, "select public.create_household('Notify', 'UTC', 'Ana');")).code, 0);
  H = sql(`select household_id from public.household_members where user_id = '${A}'`);
  for (const [u, name] of [[B, "Ben"], [D, "Dee"]]) {
    const out = (await asA(A, `select code from public.create_invite('${H}');`)).out;
    const code = out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
    assert.ok(code, "invite code");
    assert.equal((await asA(u, `select public.redeem_invite('${code}', '${name}');`)).code, 0);
  }
});
after(async () => { if (pg && !pg.unavailable) await pg.stop(); });

const newChore = async (title, assignee) => {
  const id = crypto.randomUUID();
  const r = await asA(A, `select 1 from public.create_chore('${H}', '${title}', '${id}', p_assignee_id => ${assignee ? `'${assignee}'` : "null"});`);
  assert.equal(r.code, 0, r.err);
  return id;
};
const json = (r) => { const line = r.out.split("\n").find((l) => l.startsWith("{") && l.includes("\"ok\"")); assert.ok(line, `no json in: ${r.out} | ${r.err}`); return JSON.parse(line); };

describe("two connections at the same instant", () => {
  test("the same event asked twice at once: ONE claim row, the same key to both, attempts = 2", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const id = await newChore("Race same event", B);
    const p1 = asA(A, `select public.notify_begin('${id}', 'assigned'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = asA(A, `select public.notify_begin('${id}', 'assigned');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const [j1, j2] = [json(r1), json(r2)];
    assert.equal(j1.ok, true); assert.equal(j2.ok, true);
    assert.equal(j1.idempotency_key, j2.idempotency_key);
    assert.deepEqual(j1.recipients, [B]); assert.deepEqual(j2.recipients, [B]);
    assert.equal(sql(`select count(*) from private.notify_sends s join public.chore_events e on e.id = s.event_id where e.chore_id = '${id}'`), "1");
    assert.equal(sql(`select attempts from private.notify_sends s join public.chore_events e on e.id = s.event_id where e.chore_id = '${id}'`), "2");
  });

  test("the per-person limit is exact: 19 already used, two new events at once: exactly one is allowed, the other is rate_limited", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql(`delete from private.notify_sends`);
    const seedChore = await newChore("Seed", null);
    sql(`with ev as (insert into public.chore_events (chore_id, household_id, actor_id, event) select '${seedChore}', '${H}', '${A}', 'started' from generate_series(1, 19) returning id)
         insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients, claimed_at)
         select id, '${H}', '${A}', 'assigned', '{f0f0f0f0-0000-4000-8000-0000000000f0}', now() - interval '10 minutes' from ev`);
    const c1 = await newChore("Limit one", B), c2 = await newChore("Limit two", D);
    const p1 = asA(A, `select public.notify_begin('${c1}', 'assigned'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = asA(A, `select public.notify_begin('${c2}', 'assigned');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const outcomes = [json(r1), json(r2)];
    assert.equal(outcomes.filter((o) => o.ok === true).length, 1, JSON.stringify(outcomes));
    assert.equal(outcomes.filter((o) => o.error === "rate_limited").length, 1, JSON.stringify(outcomes));
    assert.equal(sql(`select count(*) from private.notify_sends where actor_id = '${A}' and cardinality(recipients) > 0 and claimed_at > now() - interval '1 hour'`), "20");
  });

  test("the per-household limit is exact across two different people at once", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql(`delete from private.notify_sends`);
    const seedChore = await newChore("Seed household", null);
    sql(`with ev as (insert into public.chore_events (chore_id, household_id, actor_id, event) select '${seedChore}', '${H}', '${D}', 'started' from generate_series(1, 59) returning id)
         insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients, claimed_at)
         select id, '${H}', '${D}', 'assigned', '{${A}}', now() - interval '3 hours' from ev`);
    const ca = await newChore("House A", B);
    const cb = crypto.randomUUID();
    assert.equal((await asA(B, `select 1 from public.create_chore('${H}', 'House B', '${cb}', p_assignee_id => '${D}');`)).code, 0);
    const p1 = asA(A, `select public.notify_begin('${ca}', 'assigned'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = asA(B, `select public.notify_begin('${cb}', 'assigned');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const outcomes = [json(r1), json(r2)];
    assert.equal(outcomes.filter((o) => o.ok === true).length, 1, JSON.stringify(outcomes));
    assert.equal(outcomes.filter((o) => o.error === "rate_limited").length, 1, JSON.stringify(outcomes));
    assert.equal(sql(`select count(*) from private.notify_sends where household_id = '${H}' and cardinality(recipients) > 0 and claimed_at > now() - interval '1 day'`), "60");
  });

  test("the per-person DAY limit is exact: 29 used earlier today, two new events at once: exactly one is allowed, the other is rate_limited", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql(`delete from private.notify_sends`);
    const seedChore = await newChore("Seed day", null);
    sql(`with ev as (insert into public.chore_events (chore_id, household_id, actor_id, event) select '${seedChore}', '${H}', '${A}', 'started' from generate_series(1, 29) returning id)
         insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients, claimed_at)
         select id, '${H}', '${A}', 'assigned', '{f0f0f0f0-0000-4000-8000-0000000000f0}', now() - interval '3 hours' from ev`);
    const c1 = await newChore("Day one", B), c2 = await newChore("Day two", D);
    const p1 = asA(A, `select public.notify_begin('${c1}', 'assigned'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = asA(A, `select public.notify_begin('${c2}', 'assigned');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const outcomes = [json(r1), json(r2)];
    assert.equal(outcomes.filter((o) => o.ok === true).length, 1, JSON.stringify(outcomes));
    assert.equal(outcomes.filter((o) => o.error === "rate_limited").length, 1, JSON.stringify(outcomes));
    assert.equal(sql(`select count(*) from private.notify_sends where actor_id = '${A}' and cardinality(recipients) > 0 and claimed_at > now() - interval '1 day'`), "30");
  });

  test("the per-recipient limit is exact and silent: 9 alerts to Ben in the last hour, two new events for Ben at once: exactly one carries him, the other is ok with no recipients and says nothing about why", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql(`delete from private.notify_sends`);
    const seedChore = await newChore("Seed recipient", null);
    sql(`with ev as (insert into public.chore_events (chore_id, household_id, actor_id, event) select '${seedChore}', '${H}', '${D}', 'started' from generate_series(1, 9) returning id)
         insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients, claimed_at)
         select id, '${H}', '${D}', 'assigned', '{${B}}', now() - interval '10 minutes' from ev`);
    const c1 = await newChore("Ben one", B), c2 = await newChore("Ben two", B);
    const p1 = asA(A, `select public.notify_begin('${c1}', 'assigned'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = asA(A, `select public.notify_begin('${c2}', 'assigned');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const outcomes = [json(r1), json(r2)];
    assert.ok(outcomes.every((o) => o.ok === true), `neither is an error, the cap is silent: ${JSON.stringify(outcomes)}`);
    assert.equal(outcomes.filter((o) => o.recipients.includes(B)).length, 1, JSON.stringify(outcomes));
    assert.equal(outcomes.filter((o) => o.recipients.length === 0).length, 1, JSON.stringify(outcomes));
    for (const o of outcomes) assert.ok(!JSON.stringify(Object.keys(o)).match(/cap|limit|recipient_limit/i) || o.skip === "no_recipients", "the skipped one gives no reason that names the cap");
    assert.equal(sql(`select count(*) from private.notify_sends where household_id = '${H}' and '${B}' = any (recipients) and claimed_at > now() - interval '1 hour'`), "10");
  });

  test("a member with no event of their own takes no household lock: it answers no_event while another call holds the lock (NT-SEC-4 e)", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql(`delete from private.notify_sends`);
    const id = await newChore("No lock", B);
    // someone holds the household row lock for 2.5 s (what a real claim in progress would do)
    const holder = pg.session("hl", `begin; select 1 from public.households where id = '${H}' for no key update; select pg_sleep(2.5); commit;`);
    await sleep(500);
    const t0 = Date.now();
    const noEvent = await asA(D, `select public.notify_begin('${id}', 'assigned');`);   // D never made this event
    const quick = Date.now() - t0;
    assert.equal(json(noEvent).error, "no_event");
    assert.ok(quick < 1500, `no_event took ${quick} ms: it waited for the lock`);
    const t1 = Date.now();
    const real = await asA(A, `select public.notify_begin('${id}', 'assigned');`);      // A's own event: waits for the lock
    assert.equal(json(real).ok, true);
    assert.ok(Date.now() - t1 > 1000, "a real claim does wait for the lock");
    await holder;
  });
});
