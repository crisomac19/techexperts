// ADR 0005 s5: invites without email. The code is the only door into a household: strictest tests.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, uuid, A, B, C, D, E } from "./jobboard-lib.mjs";

let w;
before(async () => { w = await world(); });
after(() => w.db.close());
const invite = async (h = w.H1, who = w.A) => (await rpc(who, "create_invite", { p_household_id: h })).value;
const redeem = async (who, code, name = "Newcomer") => (await rpc(who, "redeem_invite", { p_code: code, p_display_name: name })).value;
const fresh = async () => { const c = await world(); return c; };

describe("create_invite / revoke_invite", () => {
  test("any member creates; the code is 10 Crockford base32 chars shown XXXXX-XXXXX; expires in 7 days", async () => {
    for (const who of [w.A, w.B]) {
      const inv = await invite(w.H1, who);
      assert.match(inv.code, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
      const days = (new Date(inv.expires_at) - Date.now()) / 86_400_000;
      assert.ok(days > 6.99 && days <= 7.01, `expires in ${days} days`);
    }
  });
  test("the plaintext is never stored: no row contains it, only a 32 byte hash; the hash column cannot be read by members", async () => {
    const inv = await invite(); const plain = inv.code.replace("-", "");
    const { rows } = await w.db.adminQuery("select code_hash from public.household_invites");
    for (const r of rows) { assert.equal(r.code_hash.length, 32); assert.equal(Buffer.from(r.code_hash).toString("utf8").includes(plain), false); }
    assert.equal((await w.A.attempt("select code_hash from public.household_invites")).error?.code, "42501");
    assert.equal((await w.A.attempt("select * from public.household_invites")).error?.code, "42501");
    const ok = await w.A.attempt("select id, household_id, expires_at, used_at, revoked_at from public.household_invites");
    assert.equal(ok.ok, true); assert.ok(ok.rows.length >= 1);
    assert.deepEqual((await w.C.query("select id from public.household_invites")).rows.filter((r) => ok.rows.some((x) => x.id === r.id)), []);
  });
  test("a non-member and another household's member get not_found; clients cannot write the table", async () => {
    assert.equal((await rpc(w.C, "create_invite", { p_household_id: w.H1 })).error, "not_found");
    assert.equal((await rpc(w.E, "create_invite", { p_household_id: w.H1 })).error, "not_found");
    assert.equal((await rpc(w.C, "revoke_invite", { p_household_id: w.H1 })).error, "not_found");
    assert.equal((await w.A.attempt(`update public.household_invites set used_at = null where household_id = '${w.H1}'`)).error?.code, "42501");
  });
  test("a new invite revokes the previous live one (one live invite at a time)", async () => {
    const c = await fresh();
    try {
      const first = await invite(c.H1, c.A); const second = await invite(c.H1, c.A);
      assert.equal((await redeem(c.E, first.code)).error, "invalid_code");
      assert.equal((await redeem(c.E, second.code)).ok, true);
    } finally { await c.db.close(); }
  });
  test("revoke_invite kills the live code, and it looks like any wrong code", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A); await rpc(c.B, "revoke_invite", { p_household_id: c.H1 });
      assert.deepEqual(await redeem(c.E, inv.code), { ok: false, error: "invalid_code" });
    } finally { await c.db.close(); }
  });
  test("at most 10 invites per household per 24 hours (limit_reached)", async () => {
    const c = await fresh();
    try {
      let last;
      for (let i = 0; i < 11; i++) last = await rpc(c.C, "create_invite", { p_household_id: c.H2 });
      assert.equal(last.error, "limit_reached");
      assert.equal((await rpc(c.A, "create_invite", { p_household_id: c.H1 })).ok, true, "other households are unaffected");
    } finally { await c.db.close(); }
  });
  test("a household with 8 members cannot create a new invite (household_full)", async () => {
    const c = await fresh();
    try {
      for (let i = 0; i < 5; i++) { const id = uuid(); await c.db.createUser(id); await c.db.admin(`insert into public.household_members (household_id, user_id, display_name) values ('${c.H1}', '${id}', 'M${i}')`); }
      assert.equal((await rpc(c.A, "create_invite", { p_household_id: c.H1 })).error, "household_full");
    } finally { await c.db.close(); }
  });
  test("anon cannot call either (permission denied)", async () => {
    assert.equal((await rpc(w.anon, "create_invite", { p_household_id: w.H1 })).code, "42501");
    assert.equal((await rpc(w.anon, "redeem_invite", { p_code: "AAAAA-AAAAA", p_display_name: "x" })).code, "42501");
  });
});

describe("redeem_invite", () => {
  test("redeem joins as member with the chosen name; returns ok, household_id and name, and nothing else", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H2, c.C);
      const r = await redeem(c.E, inv.code, "  Eve  ");
      assert.deepEqual(Object.keys(r).sort(), ["household_id", "household_name", "ok"]);
      assert.equal(r.household_id, c.H2); assert.equal(r.household_name, "Home Two");
      const m = (await c.db.adminQuery("select role, display_name from public.household_members where user_id = $1", [E])).rows[0];
      assert.deepEqual(m, { role: "member", display_name: "Eve" });
    } finally { await c.db.close(); }
  });
  test("input is normalised: lower case, spaces and hyphens ignored, O reads as 0, I and L as 1", async () => {
    const c = await fresh();
    try {
      for (const mangle of [(s) => s.toLowerCase(), (s) => s.replace("-", " "), (s) => s.replace("-", ""), (s) => ` ${s} `]) {
        const u = uuid(); await c.db.createUser(u);
        const inv = await invite(c.H1, c.A);
        assert.equal((await redeem(c.db.as(u), mangle(inv.code))).ok, true, mangle(inv.code));
      }
      assert.equal((await c.db.adminQuery("select private.normalize_invite_code('o1lI-abcd') as n")).rows[0].n, "0111ABCD");
    } finally { await c.db.close(); }
  });
  test("single use: the second person with the same code gets the same answer as a wrong code", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      const u1 = uuid(), u2 = uuid(); await c.db.createUser(u1); await c.db.createUser(u2);
      assert.equal((await redeem(c.db.as(u1), inv.code)).ok, true);
      const reuse = await redeem(c.db.as(u2), inv.code);
      const wrong = await redeem(c.db.as(u2), "ZZZZZ-ZZZZZ");
      assert.deepEqual(reuse, { ok: false, error: "invalid_code" });
      assert.deepEqual(reuse, wrong);
      assert.equal((await c.db.adminQuery("select count(*)::int n from public.household_members where user_id = $1", [u2])).rows[0].n, 0);
    } finally { await c.db.close(); }
  });
  test("expired codes look like wrong codes", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      await c.db.admin(`update public.household_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where household_id = '${c.H1}'`);
      assert.deepEqual(await redeem(c.E, inv.code), { ok: false, error: "invalid_code" });
    } finally { await c.db.close(); }
  });
  test("malformed codes (null, empty, 9 or 11 chars, SQL-ish text) are invalid_code, never an exception", async () => {
    for (const bad of [null, "", "ABCDE-FGHJ", "ABCDE-FGHJKM", "'; drop table households;--", "%%%%%-%%%%%", "ａｂｃｄｅ-ｆｇｈｊｋ"]) {
      const r = await rpc(w.E, "redeem_invite", { p_code: bad, p_display_name: "x" });
      assert.equal(r.ok, true, `${bad}: ${r.error}`); assert.equal(r.value.ok, false);
      assert.ok(["invalid_code", "too_many_attempts"].includes(r.value.error), r.value.error);
    }
    await w.db.admin(`delete from private.invite_attempts`);
  });
  test("5 failures in 15 minutes lock the caller out, even for a correct code; the failures are recorded (committed), the lock is per user", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      for (let i = 0; i < 5; i++) assert.equal((await redeem(c.E, `ZZZZ${i}-ZZZZZ`)).error, "invalid_code");
      assert.equal((await c.db.adminQuery("select count(*)::int n from private.invite_attempts where user_id = $1", [E])).rows[0].n, 5);
      const locked = await redeem(c.E, inv.code);
      assert.equal(locked.error, "too_many_attempts"); assert.ok(locked.retry_after_seconds >= 1);
      assert.equal((await c.db.adminQuery("select count(*)::int n from public.household_members where user_id = $1", [E])).rows[0].n, 0);
      const other = uuid(); await c.db.createUser(other);
      assert.equal((await redeem(c.db.as(other), inv.code)).ok, true, "another person is not locked");
      await c.db.admin(`update private.invite_attempts set attempted_at = now() - interval '16 minutes'`);
      const inv2 = await invite(c.H1, c.A);
      assert.equal((await redeem(c.E, inv2.code)).ok, true, "after the window the lock lifts");
    } finally { await c.db.close(); }
  });
  test("invite_attempts is not readable or writable by clients", async () => {
    for (const who of [w.A, w.anon]) assert.equal((await who.attempt("select * from private.invite_attempts")).ok, false);
    assert.equal((await w.A.attempt("insert into private.invite_attempts (user_id) values (gen_random_uuid())")).ok, false);
  });
  test("bad display names (empty, 41 chars, control characters) are bad_input and do not burn the code", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      for (const name of ["", "   ", "x".repeat(41), "a\u0007b", null]) assert.deepEqual(await redeem(c.E, inv.code, name), { ok: false, error: "bad_input" }, JSON.stringify(name));
      assert.equal((await redeem(c.E, inv.code, "Eve")).ok, true);
    } finally { await c.db.close(); }
  });
  test("already_in_household when the caller's household has other members or any chore; the invite stays usable", async () => {
    const d = await fresh();
    try {
      await rpc(d.C, "create_chore", { p_household_id: d.H2, p_title: "has a chore" });
      const inv = await invite(d.H1, d.A);
      assert.deepEqual(await redeem(d.C, inv.code), { ok: false, error: "already_in_household" });
      assert.equal((await d.db.adminQuery("select count(*)::int n from public.households where id = $1", [d.H2])).rows[0].n, 1);
      assert.equal((await redeem(d.E, inv.code)).ok, true, "the code was not consumed");
    } finally { await d.db.close(); }
    const e = await fresh();
    try {
      const inv = await invite(e.H1, e.A);
      assert.equal((await redeem(e.B, inv.code)).error, "already_in_household", "B is already in H1");
    } finally { await e.db.close(); }
  });
  test("a caller whose own household has only them and no chores: it is deleted and the redeem continues", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      const r = await redeem(c.C, inv.code, "Cleo");
      assert.equal(r.ok, true);
      assert.equal((await c.db.adminQuery("select count(*)::int n from public.households where id = $1", [c.H2])).rows[0].n, 0);
      assert.equal((await c.db.adminQuery("select household_id from public.household_members where user_id = $1", [C])).rows[0].household_id, c.H1);
    } finally { await c.db.close(); }
  });
  test("household_full: the 9th person is refused and the code survives", async () => {
    const c = await fresh();
    try {
      const inv = await invite(c.H1, c.A);
      for (let i = 0; i < 5; i++) { const id = uuid(); await c.db.createUser(id); await c.db.admin(`insert into public.household_members (household_id, user_id, display_name) values ('${c.H1}', '${id}', 'M${i}')`); }
      assert.deepEqual(await redeem(c.E, inv.code), { ok: false, error: "household_full" });
    } finally { await c.db.close(); }
  });
  test("a user with an unknown household id cannot probe: no function previews a household by code", async () => {
    const { rows } = await w.db.adminQuery("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname ~ 'preview|lookup|peek|invite_info'");
    assert.deepEqual(rows, []);
  });
});

describe("atomic single use under concurrency", () => {
  test("two sessions redeeming one code at the same instant: exactly one joins (needs a real server: see tests/db/concurrency.test.mjs)", { skip: "PGlite is one connection; covered by concurrency.test.mjs when a local postgres can run" }, () => {});
});

describe("leave_household / remove_member", () => {
  test("leave: active jobs go back to open, the unfinished list is cleaned, the next-longest member becomes owner", async () => {
    const c = await fresh();
    try {
      const a = await choreIn(c, "assigned"); const done = await choreIn(c, "done");
      const lone = await choreIn(c, "needs_pro");
      await c.db.admin(`update public.chores set assignee_id = '${B}' where id = '${lone}'`);
      assert.equal((await rpc(c.A, "leave_household", { p_household_id: c.H1 })).ok, true);
      const owner = (await c.db.adminQuery("select user_id from public.household_members where household_id = $1 and role = 'owner'", [c.H1])).rows;
      assert.equal(owner.length, 1); assert.notEqual(owner[0].user_id, A);
      assert.equal((await c.db.adminQuery("select count(*)::int n from public.household_members where user_id = $1", [A])).rows[0].n, 0);
      await rpc(c.B, "leave_household", { p_household_id: c.H1 });
      const st = Object.fromEntries((await c.db.adminQuery("select id, status, assignee_id from public.chores where id = any($1::uuid[])", [[a, done, lone]])).rows.map((r) => [r.id, r]));
      assert.equal(st[a].status, "open"); assert.equal(st[a].assignee_id, null);
      assert.equal(st[lone].status, "needs_pro"); assert.equal(st[lone].assignee_id, null);
      assert.equal(st[done].status, "done");
    } finally { await c.db.close(); }
  });
  test("the last member can leave only when there are no chores (then the household is deleted), else not_allowed", async () => {
    const c = await fresh();
    try {
      assert.equal((await rpc(c.C, "leave_household", { p_household_id: c.H2 })).value.household_deleted, true);
      assert.equal((await c.db.adminQuery("select count(*)::int n from public.households where id = $1", [c.H2])).rows[0].n, 0);
      const x = uuid(); await c.db.createUser(x); const hx = (await rpc(c.db.as(x), "create_household", { p_name: "X", p_timezone: "UTC", p_display_name: "x" })).value;
      await rpc(c.db.as(x), "create_chore", { p_household_id: hx, p_title: "j" });
      assert.equal((await rpc(c.db.as(x), "leave_household", { p_household_id: hx })).error, "not_allowed");
    } finally { await c.db.close(); }
  });
  test("a non-member leaving someone else's household is not_found", async () => assert.equal((await rpc(w.C, "leave_household", { p_household_id: w.H1 })).error, "not_found"));
  test("create_household: one per user (already_in_household), bad timezone and bad names are bad_input", async () => {
    assert.equal((await rpc(w.A, "create_household", { p_name: "Again", p_timezone: "UTC", p_display_name: "A" })).error, "already_in_household");
    assert.equal((await rpc(w.E, "create_household", { p_name: "Z", p_timezone: "Mars/Olympus", p_display_name: "E" })).error, "bad_input");
    assert.equal((await rpc(w.E, "create_household", { p_name: "", p_timezone: "UTC", p_display_name: "E" })).error, "bad_input");
    assert.equal((await rpc(w.E, "create_household", { p_name: "n".repeat(61), p_timezone: "UTC", p_display_name: "E" })).error, "bad_input");
    assert.equal((await rpc(w.E, "create_household", { p_name: "ok", p_timezone: "UTC", p_display_name: "d".repeat(41) })).error, "bad_input");
  });
  test("remove_member (addition to the ADR): owner only, not oneself, only members; non-owner gets not_allowed", async () => {
    const c = await fresh();
    try {
      assert.equal((await rpc(c.B, "remove_member", { p_household_id: c.H1, p_user_id: D })).error, "not_allowed");
      assert.equal((await rpc(c.A, "remove_member", { p_household_id: c.H1, p_user_id: A })).error, "bad_input");
      assert.equal((await rpc(c.A, "remove_member", { p_household_id: c.H1, p_user_id: C })).error, "not_found");
      assert.equal((await rpc(c.C, "remove_member", { p_household_id: c.H1, p_user_id: D })).error, "not_found");
      assert.equal((await rpc(c.A, "remove_member", { p_household_id: c.H1, p_user_id: D })).ok, true);
    } finally { await c.db.close(); }
  });
});
