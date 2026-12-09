// Real concurrency, two connections to a throwaway local PostgreSQL (unix socket, no network service).
// PGlite is one connection and cannot do this. If no local Postgres can start, these tests are reported as SKIPPED
// with the reason: that means NOT RUN, not passed.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { startPgServer, pgServerAvailable } from "./pgserver.mjs";
import { listMigrations, MIGRATIONS_DIR, USERS } from "./harness.mjs";

const why = pgServerAvailable();
const { A, B, C, D } = USERS;
let pg; const H = "11111111-1111-4111-8111-111111111111";
const claims = (u) => JSON.stringify({ sub: u, role: "authenticated", aal: "aal1" }).replaceAll("'", "''");
const asUser = (u, body) => `begin; set local role authenticated; select set_config('request.jwt.claims', '${claims(u)}', true), set_config('request.jwt.claim.sub', '${u}', true);\n${body}\ncommit;`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (why) return;
  pg = await startPgServer();
  if (pg.unavailable) return;
  const r0 = pg.psql("postgres", "create database hl");
  assert.equal(r0.status, 0, r0.stderr);
  const sql = (s) => { const r = pg.psql("hl", s); assert.equal(r.status, 0, r.stderr); };
  sql("create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; alter database hl set search_path = \"$user\", public, extensions");
  assert.equal(pg.psqlFile("hl", pg.emulationFile).status, 0);
  for (const f of listMigrations()) { const r = pg.psqlFile("hl", path.join(MIGRATIONS_DIR, f)); assert.equal(r.status, 0, `${f}: ${r.stderr}`); }
  for (const u of [A, B, C, D]) sql(`insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
});
after(async () => { if (pg && !pg.unavailable) await pg.stop(); });

const skip = () => why ?? (pg?.unavailable ?? false);
const sessionOut = (r) => `${r.out}\n${r.err}`;

describe("two connections at the same instant", () => {
  test("two members claim the same job: exactly one wins, the other gets bad_state (row lock before the status read)", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const mk = (u, body) => pg.session("hl", asUser(u, body));
    const setup = pg.session("hl", asUser(A, `select public.create_household('Conc', 'UTC', 'Ana'); `));
    const s0 = await setup; assert.equal(s0.code, 0, s0.err);
    const hid = pg.psql("hl", "select household_id from public.household_members where user_id = '" + A + "'").stdout.trim();
    const inv = pg.session("hl", asUser(A, `select code from public.create_invite('${hid}');`)); const code = (await inv).out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
    assert.ok(code, "invite code");
    await pg.session("hl", asUser(B, `select public.redeem_invite('${code}', 'Ben');`));
    const code2 = (await pg.session("hl", asUser(A, `select code from public.create_invite('${hid}');`))).out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
    await pg.session("hl", asUser(D, `select public.redeem_invite('${code2}', 'Dee');`));
    const cid = "22222222-2222-4222-8222-222222222222";
    assert.equal((await mk(A, `select 1 from public.create_chore('${hid}', 'Race', '${cid}');`)).code, 0);
    const p1 = mk(B, `select 'S1' from public.claim_chore('${cid}'); select pg_sleep(1.5);`);
    await sleep(500);
    const p2 = mk(D, `select 'S2' from public.claim_chore('${cid}');`);
    const [r1, r2] = await Promise.all([p1, p2]);
    const wins = [r1, r2].filter((r) => r.code === 0); const losses = [r1, r2].filter((r) => r.code !== 0);
    assert.equal(wins.length, 1, `${sessionOut(r1)} | ${sessionOut(r2)}`);
    assert.equal(losses.length, 1); assert.match(losses[0].err, /bad_state/);
    const assignee = pg.psql("hl", `select assignee_id from public.chores where id = '${cid}'`).stdout.trim();
    assert.equal(assignee, r1.code === 0 ? B : D);
    assert.equal(pg.psql("hl", `select count(*) from public.chore_events where chore_id = '${cid}' and event = 'claimed'`).stdout.trim(), "1");
  });

  test("one invite code redeemed by two people at the same instant: exactly one joins, the other gets invalid_code", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const hid = pg.psql("hl", "select household_id from public.household_members where user_id = '" + A + "'").stdout.trim();
    const code = (await pg.session("hl", asUser(A, `select code from public.create_invite('${hid}');`))).out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
    const u1 = "33333333-3333-4333-8333-333333333331", u2 = "33333333-3333-4333-8333-333333333332";
    for (const u of [u1, u2]) pg.psql("hl", `insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
    const p1 = pg.session("hl", asUser(u1, `select public.redeem_invite('${code}', 'One'); select pg_sleep(1.5);`));
    await sleep(500);
    const p2 = pg.session("hl", asUser(u2, `select public.redeem_invite('${code}', 'Two');`));
    const [r1, r2] = await Promise.all([p1, p2]);
    const outs = [r1, r2].map((r) => r.out);
    assert.equal(outs.filter((o) => /"ok": true/.test(o)).length, 1, outs.join(" | "));
    assert.equal(outs.filter((o) => /invalid_code/.test(o)).length, 1, outs.join(" | "));
    assert.equal(pg.psql("hl", `select count(*) from public.household_members where household_id = '${hid}' and user_id in ('${u1}', '${u2}')`).stdout.trim(), "1");
  });

  // ---- JB-5 (docs/security/v2-review-job-board.md): found by reading the code, reproduced here with two real connections ----
  const mkUser = (u) => pg.psql("hl", `insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
  const codeOf = (r) => r.out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
  const household = async (u, name) => { await mkUser(u); const r = await pg.session("hl", asUser(u, `select public.create_household('${name}', 'UTC', '${name}');`)); assert.equal(r.code, 0, r.err); return pg.psql("hl", `select household_id from public.household_members where user_id = '${u}'`).stdout.trim(); };

  test("JB-5a: two members creating an invite at the same instant leave exactly ONE live invite", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const X = "44444444-4444-4444-8444-444444444441", M = "44444444-4444-4444-8444-444444444442";
    const hid = await household(X, "RaceInvite"); await mkUser(M);
    const first = await pg.session("hl", asUser(X, `select code from public.create_invite('${hid}');`));
    assert.equal((await pg.session("hl", asUser(M, `select public.redeem_invite('${codeOf(first)}', 'M');`))).code, 0);
    const p1 = pg.session("hl", asUser(X, `select code from public.create_invite('${hid}'); select pg_sleep(1.5);`));
    await sleep(500);
    const p2 = pg.session("hl", asUser(M, `select code from public.create_invite('${hid}');`));
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.code, 0, r1.err); assert.equal(r2.code, 0, r2.err);
    const live = pg.psql("hl", `select count(*) from public.household_invites where household_id = '${hid}' and used_at is null and revoked_at is null and expires_at > now()`).stdout.trim();
    assert.equal(live, "1", "two live invites: create_invite does not serialise on the household");
    // and only the later code works
    const codes = [codeOf(r1), codeOf(r2)]; const joiners = ["44444444-4444-4444-8444-4444444444a1", "44444444-4444-4444-8444-4444444444a2"];
    for (const u of joiners) await mkUser(u);
    const wins = [];
    for (let i = 0; i < 2; i++) wins.push(/"ok": true/.test((await pg.session("hl", asUser(joiners[i], `select public.redeem_invite('${codes[i]}', 'J${i}');`))).out));
    assert.equal(wins.filter(Boolean).length, 1, `exactly one of the two codes may work: ${wins}`);
  });

  test("JB-5b: someone joining a person's empty household while that person joins elsewhere is never silently removed", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const HX = "55555555-5555-4555-8555-555555555551", J = "55555555-5555-4555-8555-555555555552", K = "55555555-5555-4555-8555-555555555553";
    const hx = await household(HX, "Target"); const hj = await household(J, "JEmpty"); await mkUser(K);
    const codeX = codeOf(await pg.session("hl", asUser(HX, `select code from public.create_invite('${hx}');`)));
    const codeJ = codeOf(await pg.session("hl", asUser(J, `select code from public.create_invite('${hj}');`)));
    // K joins J's household and holds the transaction open; J meanwhile joins the other household, which deletes J's "empty" household.
    const pK = pg.session("hl", asUser(K, `select public.redeem_invite('${codeJ}', 'Kay'); select pg_sleep(1.5);`));
    await sleep(500);
    const pJ = pg.session("hl", asUser(J, `select public.redeem_invite('${codeX}', 'Jay');`));
    const [rK, rJ] = await Promise.all([pK, pJ]);
    const told = (r) => /"ok": true/.test(r.out);
    const member = (u) => pg.psql("hl", `select household_id from public.household_members where user_id = '${u}'`).stdout.trim();
    if (told(rK)) assert.ok(member(K), `K was told ok:true but is in no household (silently removed). J said: ${rJ.out}`);
    if (told(rJ)) assert.equal(member(J), hx, "J was told ok:true so must be in the target household");
    // Nobody ends up homeless after being told yes, and nobody is in two households.
    for (const u of [J, K]) assert.ok(pg.psql("hl", `select count(*) from public.household_members where user_id = '${u}'`).stdout.trim() <= "1");
    assert.ok(told(rK) || told(rJ), `at least one redeem must succeed: ${rK.out} | ${rJ.out}`);
  });

  // ---- Vera section 7: the removed or departing member's own invite made at the same instant (JB-R1, both orderings) ----
  const redeemOk = async (u, code, name) => /"ok": true/.test((await pg.session("hl", asUser(u, `select public.redeem_invite('${code}', '${name}');`))).out);
  const isMember = (u, hid) => pg.psql("hl", `select count(*) from public.household_members where user_id = '${u}' and household_id = '${hid}'`).stdout.trim() === "1";

  test("JB-R1a: an invite B makes while the owner removes B can never bring B back", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "66666666-6666-4666-8666-6666666666a1", R = "66666666-6666-4666-8666-6666666666b1";
    const hid = await household(O, "RaceRemove"); await mkUser(R);
    const c0 = codeOf(await pg.session("hl", asUser(O, `select code from public.create_invite('${hid}');`)));
    assert.ok(await redeemOk(R, c0, "R"));
    const pR = pg.session("hl", asUser(R, `select code from public.create_invite('${hid}'); select pg_sleep(1.5);`)); // R holds its transaction open
    await sleep(500);
    const pO = pg.session("hl", asUser(O, `select public.remove_member('${hid}', '${R}');`));
    const [rR, rO] = await Promise.all([pR, pO]);
    assert.equal(rO.code, 0, rO.err);
    assert.equal(isMember(R, hid), false, "R is removed");
    const code = codeOf(rR); // may be absent if create_invite lost the race, which is fine
    if (code) assert.equal(await redeemOk(R, code, "R"), false, "R rejoined with the invite it made during its own removal");
    const live = pg.psql("hl", `select count(*) from public.household_invites where household_id = '${hid}' and used_at is null and revoked_at is null and expires_at > now()`).stdout.trim();
    assert.equal(live, "0", "a live invite created by the removed member survived the removal");
    assert.equal(isMember(R, hid), false);
  });

  test("JB-R1b: an invite B asks for while B's own leave_household holds the lock can never bring B back", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "77777777-7777-4777-8777-7777777777a1", L = "77777777-7777-4777-8777-7777777777b1";
    const hid = await household(O, "RaceLeave"); await mkUser(L);
    const c0 = codeOf(await pg.session("hl", asUser(O, `select code from public.create_invite('${hid}');`)));
    assert.ok(await redeemOk(L, c0, "L"));
    const pL = pg.session("hl", asUser(L, `select public.leave_household('${hid}'); select pg_sleep(1.5);`));
    await sleep(500);
    const pI = pg.session("hl", asUser(L, `select code from public.create_invite('${hid}');`)); // waits behind the leave, with a membership check made before the wait
    const [rL, rI] = await Promise.all([pL, pI]);
    assert.equal(rL.code, 0, rL.err);
    assert.equal(isMember(L, hid), false, "L left");
    const code = codeOf(rI);
    if (code) assert.equal(await redeemOk(L, code, "L"), false, "L rejoined with an invite made while leaving");
    const live = pg.psql("hl", `select count(*) from public.household_invites where household_id = '${hid}' and used_at is null and revoked_at is null and expires_at > now()`).stdout.trim();
    assert.equal(live, "0", "a live invite made by someone who had left survived");
  });

  // ---- JB-R2 / JB-9: membership is checked BEFORE the lock, so a stranger cannot make members wait ----
  test("JB-R2: a stranger who knows a household id cannot queue on its lock: leave_household answers not_found at once while a member holds the lock", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "88888888-8888-4888-8888-8888888888a1", S = "88888888-8888-4888-8888-8888888888b1";
    const hid = await household(O, "LockProbe"); await mkUser(S);
    const holder = pg.session("hl", asUser(O, `select code from public.create_invite('${hid}'); select pg_sleep(2.5);`)); // owner holds the household lock
    await sleep(600);
    const t0 = Date.now();
    const probe = await pg.session("hl", asUser(S, `select public.leave_household('${hid}');`));
    const took = Date.now() - t0;
    assert.match(sessionOut(probe), /not_found/, `a stranger must get not_found: ${sessionOut(probe)}`);
    assert.ok(took < 1500, `the stranger waited ${took} ms: leave_household locks the household before checking membership (JB-9)`);
    assert.equal((await holder).code, 0);
  });
});

// ---- v2.2 find pros (ADR 0006 section 7): the household quotas are exact when two members race at the boundary ----
// The rows are seeded straight into private.pro_lookups (owner connection), then two members call at the same instant. The first
// call holds the household lock with pg_sleep; if the quota count were not made under that lock, both would see the same count and both would pass.
describe("pro lookup quotas under two real connections", () => {
  // The limits are read from the migration itself, so a change of limit (ADR 0006 section 2) moves these tests with it instead of silently drifting.
  const LIM = (() => {
    const sql = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /pros\.sql$/.test(f)).map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8")).join("\n");
    const get = (kind) => {
      const m = new RegExp(`pro_lookup_wait\\('${kind}', v_uid, v_h, (\\d+), interval '1 (hour|day)', (\\d+), interval '1 (hour|day)'\\)`).exec(sql);
      assert.ok(m, `could not read the ${kind} limits from the pros migration: the call to private.pro_lookup_wait changed shape`);
      return { person: Number(m[1]), personWindow: m[2], household: Number(m[3]) };
    };
    return { search: get("search"), details: get("details") };
  })();
  const mkUser = (u) => pg.psql("hl", `insert into auth.users (id, aud, role, email) values ('${u}', 'authenticated', 'authenticated', '${u}@x.test')`);
  const q = (sql) => { const r = pg.psql("hl", sql); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const codeOf = (r) => r.out.split("\n").find((l) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(l));
  /** Two members (owner O, member M) in a household with a ZIP and a Needs a pro job. Returns { hid, cid }. */
  async function setup(O, M, name) {
    mkUser(O); mkUser(M);
    assert.equal((await pg.session("hl", asUser(O, `select public.create_household('${name}', 'UTC', 'Owner');`))).code, 0);
    const hid = q(`select household_id from public.household_members where user_id = '${O}'`);
    const code = codeOf(await pg.session("hl", asUser(O, `select code from public.create_invite('${hid}');`)));
    assert.match((await pg.session("hl", asUser(M, `select public.redeem_invite('${code}', 'Member');`))).out, /"ok": true/);
    assert.equal((await pg.session("hl", asUser(O, `select public.set_household_zip('${hid}', '94110');`))).code, 0);
    return { hid };
  }
  async function job(O, hid, title) {
    const r = await pg.session("hl", asUser(O, `select id from public.create_chore('${hid}', '${title}', gen_random_uuid());`));
    assert.equal(r.code, 0, r.err);
    const cid = q(`select id from public.chores where household_id = '${hid}' and title = '${title}'`);
    assert.equal((await pg.session("hl", asUser(O, `select public.mark_needs_pro('${cid}');`))).code, 0);
    return cid;
  }
  const seed = (hid, kind, rows) => { // rows: [[user, ageInterval, count]]
    for (const [u, age, n] of rows) q(`insert into private.pro_lookups (user_id, household_id, kind, at) select '${u}', '${hid}', '${kind}', now() - interval '${age}' from generate_series(1, ${n})`);
  };
  const okCount = (rs) => rs.filter((r) => /"ok": true/.test(r.out)).length;
  const limited = (rs) => rs.filter((r) => /"error": "rate_limited"/.test(r.out)).length;

  test(`household limit, search: ${LIM.search.household - 1} of ${LIM.search.household} used, two members search at the same instant: exactly ONE is allowed, the other is rate_limited`, async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "a1000000-0000-4000-8000-0000000000a1", M = "a1000000-0000-4000-8000-0000000000b1";
    const { hid } = await setup(O, M, "QuotaSearch"); const cid = await job(O, hid, "Leaky");
    const used = LIM.search.household - 1, half = Math.floor(used / 2);
    assert.ok(half < LIM.search.person, "each person stays under their own hourly limit, so only the household limit decides");
    seed(hid, "search", [[O, "3 hours", half], [M, "3 hours", used - half]]); // old enough to miss the per-person hour, inside the household day
    const p1 = pg.session("hl", asUser(O, `select public.pro_search_begin('${cid}'); select pg_sleep(1.5);`));
    await sleep(500);
    const p2 = pg.session("hl", asUser(M, `select public.pro_search_begin('${cid}');`));
    const rs = await Promise.all([p1, p2]);
    assert.equal(okCount(rs), 1, rs.map(sessionOut).join(" | "));
    assert.equal(limited(rs), 1, rs.map(sessionOut).join(" | "));
    assert.equal(q(`select count(*) from private.pro_lookups where household_id = '${hid}' and kind = 'search'`), String(LIM.search.household), "the quota was never exceeded");
  });

  test(`household limit, details: ${LIM.details.household - 1} of ${LIM.details.household} used, two members look up the saved pro at the same instant: exactly ONE is allowed`, async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "a2000000-0000-4000-8000-0000000000a1", M = "a2000000-0000-4000-8000-0000000000b1", X = "a2000000-0000-4000-8000-0000000000c1";
    mkUser(X);
    const { hid } = await setup(O, M, "QuotaDetails"); const cid = await job(O, hid, "Saved");
    assert.equal((await pg.session("hl", asUser(O, `select public.save_chore_pro('${cid}', 'ChIJquota-01');`))).code, 0);
    const used = LIM.details.household - 1, third = Math.floor(used / 3);
    assert.ok(used - 2 * third < LIM.details.person, "each person stays under their own daily limit, so only the household limit decides");
    seed(hid, "details", [[O, "2 hours", third], [M, "2 hours", third], [X, "2 hours", used - 2 * third]]); // X is a stranger to the household: a row is a row for the household count
    const p1 = pg.session("hl", asUser(O, `select public.pro_details_begin('${cid}'); select pg_sleep(1.5);`));
    await sleep(500);
    const p2 = pg.session("hl", asUser(M, `select public.pro_details_begin('${cid}');`));
    const rs = await Promise.all([p1, p2]);
    assert.equal(okCount(rs), 1, rs.map(sessionOut).join(" | "));
    assert.equal(limited(rs), 1, rs.map(sessionOut).join(" | "));
    assert.equal(q(`select count(*) from private.pro_lookups where household_id = '${hid}' and kind = 'details'`), String(LIM.details.household));
  });

  test(`person limit, search: one person with two devices at ${LIM.search.person - 1} of ${LIM.search.person} an hour: exactly ONE of two simultaneous searches is allowed`, async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "a3000000-0000-4000-8000-0000000000a1", M = "a3000000-0000-4000-8000-0000000000b1";
    const { hid } = await setup(O, M, "QuotaPerson"); const cid = await job(O, hid, "Twice");
    assert.ok(LIM.search.person - 1 < LIM.search.household, "the household limit must not decide this test");
    seed(hid, "search", [[O, "10 minutes", LIM.search.person - 1]]);
    const p1 = pg.session("hl", asUser(O, `select public.pro_search_begin('${cid}'); select pg_sleep(1.5);`));
    await sleep(500);
    const p2 = pg.session("hl", asUser(O, `select public.pro_search_begin('${cid}');`));
    const rs = await Promise.all([p1, p2]);
    assert.equal(okCount(rs), 1, rs.map(sessionOut).join(" | "));
    assert.equal(limited(rs), 1);
    const wait = Number(/"retry_after_seconds": (\d+)/.exec(rs.map((r) => r.out).join("\n"))?.[1]);
    assert.ok(wait >= 1 && wait <= 3600, `a wait of ${wait} s that fits inside the hour`);
    assert.equal(q(`select count(*) from private.pro_lookups where user_id = '${O}' and kind = 'search'`), String(LIM.search.person));
  });

  test("a stranger cannot make a member wait: pro_search_begin answers not_found at once while a member holds the household lock", async (t) => {
    if (skip()) return t.skip(String(skip()));
    const O = "a4000000-0000-4000-8000-0000000000a1", M = "a4000000-0000-4000-8000-0000000000b1", S = "a4000000-0000-4000-8000-0000000000c1";
    mkUser(S);
    const { hid } = await setup(O, M, "QuotaStranger"); const cid = await job(O, hid, "Probe");
    const holder = pg.session("hl", asUser(O, `select public.pro_search_begin('${cid}'); select pg_sleep(2.5);`));
    await sleep(600);
    const t0 = Date.now();
    const probe = await pg.session("hl", asUser(S, `select public.pro_search_begin('${cid}');`));
    const took = Date.now() - t0;
    assert.match(sessionOut(probe), /"error": "not_found"/);
    assert.ok(took < 1500, `the stranger waited ${took} ms behind the lock`);
    assert.equal((await holder).code, 0);
  });
});
