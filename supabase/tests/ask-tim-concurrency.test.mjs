// Real concurrency for ask_tim_begin (D39 limits): two connections to a throwaway local PostgreSQL on a unix socket.
// PGlite is one connection and cannot do this. If no local Postgres can start, these tests are reported as SKIPPED with the
// reason: that means NOT RUN, not passed. Run: node --test supabase/tests/ask-tim-concurrency.test.mjs
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { startPgServer, pgServerAvailable } from "../../tests/db/pgserver.mjs";
import { listMigrations, MIGRATIONS_DIR, USERS } from "../../tests/db/harness.mjs";

const why = pgServerAvailable();
const { A, B, D } = USERS;
const E = "ffffffff-0000-4000-8000-00000000000f";   // no household
let pg;
const claims = (u) => JSON.stringify({ sub: u, role: "authenticated", aal: "aal1" }).replaceAll("'", "''");
const asUser = (u, body) => `begin; set local role authenticated; select set_config('request.jwt.claims', '${claims(u)}', true), set_config('request.jwt.claim.sub', '${u}', true);\n${body}\ncommit;`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skip = () => why ?? (pg?.unavailable ?? false);
const sql = (s) => { const r = pg.psql("hl", s); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const asA = (u, body) => pg.session("hl", asUser(u, body));
const json = (r) => { const line = r.out.split("\n").find((l) => l.startsWith("{") && l.includes("\"ok\"")); assert.ok(line, `no json in: ${r.out} | ${r.err}`); return JSON.parse(line); };
let H;

before(async () => {
  if (why) return;
  pg = await startPgServer();
  if (pg.unavailable) return;
  assert.equal(pg.psql("postgres", "create database hl").status, 0);
  sql("create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; alter database hl set search_path = \"$user\", public, extensions");
  assert.equal(pg.psqlFile("hl", pg.emulationFile).status, 0);
  for (const f of listMigrations()) { const r = pg.psqlFile("hl", path.join(MIGRATIONS_DIR, f)); assert.equal(r.status, 0, `${f}: ${r.stderr}`); }
  for (const u of [A, B, D, E]) sql(`insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
  assert.equal((await asA(A, "select public.create_household('Ask Tim', 'UTC', 'Ana');")).code, 0);
  H = sql(`select household_id from public.household_members where user_id = '${A}'`);
  for (const [u, name] of [[B, "Ben"], [D, "Dee"]]) {
    const out = (await asA(A, `select code from public.create_invite('${H}');`)).out;
    const code = out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
    assert.ok(code, "invite code");
    assert.equal((await asA(u, `select public.redeem_invite('${code}', '${name}');`)).code, 0);
  }
});
after(async () => { if (pg && !pg.unavailable) await pg.stop(); });

const seed = (user, household, n, ago) => sql(`insert into private.ask_tim_uses (user_id, household_id, used_at)
  select '${user}', ${household ? `'${household}'` : "null"}, now() - interval '${ago}' + (g || ' seconds')::interval from generate_series(1, ${n}) g`);

describe("two connections at the same instant", () => {
  test("per-person hourly cap is exact: 9 used, two calls at once: exactly one allowed, one rate_limited, 10 rows", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql("delete from private.ask_tim_uses");
    seed(A, H, 9, "10 minutes");
    const p1 = asA(A, "select public.ask_tim_begin(); select pg_sleep(1.5);");
    await sleep(500);
    const p2 = asA(A, "select public.ask_tim_begin();");
    const out = [json(await p1), json(await p2)];
    assert.equal(out.filter((o) => o.ok === true).length, 1, JSON.stringify(out));
    assert.equal(out.filter((o) => o.reason === "rate_limited").length, 1, JSON.stringify(out));
    assert.equal(sql(`select count(*) from private.ask_tim_uses where user_id = '${A}'`), "10");
  });

  test("a person with NO household: the same exactness (the per-person lock, no household row to lock)", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql("delete from private.ask_tim_uses");
    seed(E, null, 9, "10 minutes");
    const p1 = asA(E, "select public.ask_tim_begin(); select pg_sleep(1.5);");
    await sleep(500);
    const p2 = asA(E, "select public.ask_tim_begin();");
    const out = [json(await p1), json(await p2)];
    assert.equal(out.filter((o) => o.ok === true).length, 1, JSON.stringify(out));
    assert.equal(out.filter((o) => o.reason === "rate_limited").length, 1, JSON.stringify(out));
    assert.equal(sql(`select count(*) from private.ask_tim_uses where user_id = '${E}'`), "10");
  });

  test("the household cap is exact across two different people at once: 59 used, exactly one of B and D is allowed", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql("delete from private.ask_tim_uses");
    seed(A, H, 29, "5 hours"); seed(A, H, 30, "4 hours");   // 59 by A: A is at the person day cap, B and D have none
    const p1 = asA(B, "select public.ask_tim_begin(); select pg_sleep(1.5);");
    await sleep(500);
    const p2 = asA(D, "select public.ask_tim_begin();");
    const out = [json(await p1), json(await p2)];
    assert.equal(out.filter((o) => o.ok === true).length, 1, JSON.stringify(out));
    assert.equal(out.filter((o) => o.reason === "rate_limited").length, 1, JSON.stringify(out));
    assert.equal(sql(`select count(*) from private.ask_tim_uses where household_id = '${H}'`), "60");
  });

  test("different people with no shared limit do not wait for each other (no global lock)", async (t) => {
    if (skip()) return t.skip(String(skip()));
    sql("delete from private.ask_tim_uses");
    const holder = asA(E, "select public.ask_tim_begin(); select pg_sleep(2.5);");   // holds E's per-person lock
    await sleep(500);
    const t0 = Date.now();
    const other = await asA(A, "select public.ask_tim_begin();");
    assert.equal(json(other).ok, true);
    assert.ok(Date.now() - t0 < 1500, "A waited for E");
    await holder;
  });
});
