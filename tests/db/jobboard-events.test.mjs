// ADR 0005 s10: chore_events (one event per transition, written only by the RPCs), my_household, can_check.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, chore, upload, uuid, A, B, C, D, E } from "./jobboard-lib.mjs";

let w;
before(async () => { w = await world(); });
after(() => w.db.close());
const events = async (id) => (await w.db.adminQuery("select event, actor_id, assignee_id, household_id from public.chore_events where chore_id = $1 order by id", [id])).rows;
const names = async (id) => (await events(id)).map((e) => e.event);

describe("chore_events", () => {
  test("clients cannot write or read-around it: no insert, update or delete grant; select only (members)", async () => {
    const id = await choreIn(w, "open");
    for (const sql of [
      `insert into public.chore_events (chore_id, household_id, actor_id, event) values ('${id}', '${w.H1}', '${A}', 'claimed')`,
      `update public.chore_events set event = 'verified' where chore_id = '${id}'`,
      `delete from public.chore_events where chore_id = '${id}'`,
      `truncate public.chore_events`,
    ]) for (const who of [w.A, w.C]) assert.equal((await who.attempt(sql)).error?.code, "42501", sql);
    assert.equal((await w.anon.attempt("select * from public.chore_events")).error?.code, "42501");
  });
  test("members read their household's events; another household reads none", async () => {
    const id = await choreIn(w, "assigned");
    assert.ok((await w.D.query("select * from public.chore_events where chore_id = $1", [id])).rows.length >= 2);
    assert.equal((await w.C.query("select * from public.chore_events")).rows.filter((r) => r.household_id === w.H1).length, 0);
    assert.equal((await w.E.query("select * from public.chore_events")).rows.length, 0);
  });
  test("each transition writes exactly one event with the actor; create with an assignee writes `created` carrying the assignee", async () => {
    const id = uuid();
    const step = async (who, fn, args, expected) => {
      const before = (await events(id)).length;
      const r = await rpc(who, fn, { p_id: id, ...args });
      assert.equal(r.ok, true, `${fn}: ${r.error}`);
      const now = await events(id);
      assert.equal(now.length, before + 1, `${fn} wrote ${now.length - before} events`);
      assert.equal(now.at(-1).event, expected, fn);
      return now.at(-1);
    };
    await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Events", p_id: id, p_assignee_id: B });
    assert.deepEqual(await events(id), [{ event: "created", actor_id: A, assignee_id: B, household_id: w.H1 }]);
    await step(w.A, "assign_chore", { p_assignee_id: null }, "unassigned");
    assert.equal((await events(id)).at(-1).assignee_id, null);
    const claimed = await step(w.B, "claim_chore", {}, "claimed"); assert.equal(claimed.assignee_id, B);
    const reassigned = await step(w.B, "assign_chore", { p_assignee_id: D }, "assigned"); assert.equal(reassigned.assignee_id, D);
    await step(w.D, "start_chore", {}, "started");
    await step(w.D, "mark_needs_pro", {}, "needs_pro");
    await step(w.A, "assign_chore", { p_assignee_id: B }, "assigned");
    const up = await upload(w, w.B, w.H1, id);
    await step(w.B, "complete_chore", { p_photo_path: up.path }, "done");
    await step(w.A, "reopen_chore", { p_reason: "Again" }, "reopened");
    const up2 = await upload(w, w.B, w.H1, id);
    await step(w.B, "complete_chore", { p_photo_path: up2.path }, "done");
    await step(w.D, "verify_chore", {}, "verified");
    assert.equal((await events(id)).filter((e) => e.actor_id === null).length, 0);
  });
  test("cancel writes one `cancelled` event", async () => {
    const id = await choreIn(w, "open"); const n = (await events(id)).length;
    await rpc(w.A, "cancel_chore", { p_id: id });
    assert.deepEqual((await names(id)).slice(n), ["cancelled"]);
  });
  test("update_chore and add_chore_photo write no event; a refused call writes none", async () => {
    const id = await choreIn(w, "open"); const n = (await events(id)).length;
    await rpc(w.A, "update_chore", { p_id: id, p_title: "New", p_category: "other", p_severity: "normal" });
    const up = await upload(w, w.A, w.H1, id);
    await rpc(w.A, "add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: up.path });
    await rpc(w.C, "claim_chore", { p_id: id }); await rpc(w.D, "verify_chore", { p_id: id });
    assert.equal((await events(id)).length, n);
  });
  test("an auto-verify (household of one) writes two events: done, then verified", async () => {
    const solo = await world();
    try {
      const h = (await rpc(solo.E, "create_household", { p_name: "Solo", p_timezone: "UTC", p_display_name: "Eve" })).value;
      const id = (await rpc(solo.E, "create_chore", { p_household_id: h, p_title: "Alone" })).value.id;
      const up = await upload(solo, solo.E, h, id);
      await rpc(solo.E, "complete_chore", { p_id: id, p_photo_path: up.path });
      const ev = (await solo.db.adminQuery("select event from public.chore_events where chore_id = $1 order by id", [id])).rows.map((r) => r.event);
      assert.deepEqual(ev, ["created", "done", "verified"]);
    } finally { await solo.db.close(); }
  });
  test("completing a repeating job writes `done` for it (one event) and creates exactly one next occurrence", async () => {
    // Open question for Theo (docs/qa/v2-plan.md Q-QA-1): should the next occurrence get a `created` event? ADR s10 does not say.
    const id = await choreIn(w, "open", { p_due_on: "2027-03-01", p_repeat_unit: "week", p_repeat_every: 1 });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    assert.deepEqual(await names(id), ["created", "done"]);
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chores where repeat_of = $1", [id])).rows[0].n, 1);
  });
  test("leave_household writes `unassigned` for each job it hands back", async () => {
    const c = await world();
    try {
      const a = await choreIn(c, "assigned"); const b = await choreIn(c, "in_progress");
      await rpc(c.B, "leave_household", { p_household_id: c.H1 });
      for (const id of [a, b]) assert.equal((await c.db.adminQuery("select count(*)::int n from public.chore_events where chore_id = $1 and event = 'unassigned'", [id])).rows[0].n, 1);
    } finally { await c.db.close(); }
  });
});

describe("my_household (security_invoker view)", () => {
  const mine = async (who) => (await who.query("select * from public.my_household")).rows;
  test("a member gets exactly one row with the documented columns", async () => {
    const rows = await mine(w.A);
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0]).sort(), ["has_chores", "household_id", "member_count", "my_display_name", "my_role", "name", "timezone", "zip"]); // zip: v2.2 (ADR 0006 section 4)
    assert.equal(rows[0].household_id, w.H1); assert.equal(rows[0].name, "Home One"); assert.equal(rows[0].timezone, "Europe/London");
    assert.equal(rows[0].my_role, "owner"); assert.equal(rows[0].my_display_name, "Ana"); assert.equal(rows[0].member_count, 3);
    assert.equal((await mine(w.B))[0].my_role, "member"); assert.equal((await mine(w.B))[0].my_display_name, "Ben");
  });
  test("a user with no household gets no rows", async () => assert.deepEqual(await mine(w.E), []));
  test("nothing about another household: C sees only H2, never H1's name, size or chores flag", async () => {
    const rows = await mine(w.C);
    assert.equal(rows.length, 1); assert.equal(rows[0].household_id, w.H2); assert.equal(rows[0].member_count, 1);
    assert.equal(JSON.stringify(rows).includes("Home One"), false);
  });
  test("has_chores is true once any chore exists, whatever its status; false before", async () => {
    const c = await world();
    try {
      assert.equal((await mine(c.C))[0].has_chores, false);
      const id = (await rpc(c.C, "create_chore", { p_household_id: c.H2, p_title: "x" })).value.id;
      await rpc(c.C, "cancel_chore", { p_id: id });
      assert.equal((await mine(c.C))[0].has_chores, true);
    } finally { await c.db.close(); }
  });
  test("anon cannot read it; it is a security_invoker view", async () => {
    assert.equal((await w.anon.attempt("select * from public.my_household")).error?.code, "42501");
    const { rows } = await w.db.adminQuery("select reloptions from pg_class where relname = 'my_household'");
    assert.ok(rows[0].reloptions.includes("security_invoker=true"));
  });
});

describe("chore_board.can_check", () => {
  test("true for done jobs to everyone but the doer; false in every other state", async () => {
    const id = await choreIn(w, "done");
    const can = async (who) => (await who.query("select can_check from public.chore_board where id = $1", [id])).rows[0].can_check;
    assert.equal(await can(w.A), true); assert.equal(await can(w.D), true); assert.equal(await can(w.B), false);
    const open = await choreIn(w, "open");
    assert.equal((await w.A.query("select can_check from public.chore_board where id = $1", [open])).rows[0].can_check, false);
  });
});
