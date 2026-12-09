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
});
