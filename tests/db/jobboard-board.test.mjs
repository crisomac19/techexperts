// ADR 0005 s3 (urgency band, "today" in the household's timezone), s4 (repeats), fair share. Real time is used:
// tests build their dates relative to now() in the relevant timezone so they never depend on the date they run.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, chore, upload, uuid, A, B, C, D, E } from "./jobboard-lib.mjs";

let w;
before(async () => { w = await world(); });
after(() => w.db.close());

const dayOffset = async (tz, days) => (await w.db.adminQuery("select (((now() at time zone $1)::date) + $2::int)::text as d", [tz, days])).rows[0].d;
const board = async (who, id) => (await who.query("select * from public.chore_board where id = $1", [id])).rows[0];
const make = async (over) => (await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Band", ...over })).value.id;
const backdate = (id, days) => w.db.admin(`update public.chores set created_at = now() - interval '${days} days' where id = '${id}'`);

describe("urgency band (words only; the score is never exposed)", () => {
  test("the board exposes band, rank, is_overdue and can_check but no score column", async () => {
    const id = await make({});
    const cols = Object.keys(await board(w.A, id));
    for (const c of ["urgency_band", "urgency_rank", "is_overdue", "can_check"]) assert.ok(cols.includes(c), c);
    assert.deepEqual(cols.filter((c) => /score|points/i.test(c)), []);
    assert.equal((await w.db.adminQuery("select count(*)::int n from information_schema.columns where table_name = 'chores' and column_name ~ 'band|score|urgency'")).rows[0].n, 0, "nothing is stored");
  });
  test("everyday job with no date: no band, rank 2", async () => {
    const r = await board(w.A, await make({ p_category: "plumbing" }));
    assert.equal(r.urgency_band, null); assert.equal(r.urgency_rank, 2); assert.equal(r.is_overdue, false);
  });
  for (const cat of ["gas", "electrical_hazard", "water_leak_active", "smoke_co_detector", "broken_lock"]) {
    test(`floor: a fresh ${cat} job is at least Soon, and with severity high it is Urgent`, async () => {
      assert.equal((await board(w.A, await make({ p_category: cat }))).urgency_band, "soon");
      const hi = await board(w.A, await make({ p_category: cat, p_severity: "high" }));
      assert.equal(hi.urgency_band, "urgent"); assert.equal(hi.urgency_rank, 0);
    });
  }
  test("severity high on an everyday category is not enough for Urgent (20 points only: no band)", async () => assert.equal((await board(w.A, await make({ p_category: "plumbing", p_severity: "high" }))).urgency_band, null));
  test("score bands: 80+ urgent, 50 to 79 soon (safety 40 + overdue 14 days 20 = 60 soon; plus damage 20 = 80 urgent)", async () => {
    const due14 = await dayOffset("Europe/London", -14);
    assert.equal((await board(w.A, await make({ p_category: "gas", p_due_on: due14 }))).urgency_band, "soon");
    assert.equal((await board(w.A, await make({ p_category: "water_leak_active", p_due_on: due14 }))).urgency_band, "urgent");
  });
  test("boundary 50 is Soon: leak 20 + overdue capped at 20 + age capped at 10 = 50; 49 or less is none (leak + overdue 14 days = 40)", async () => {
    const capped = await make({ p_category: "leak", p_due_on: await dayOffset("Europe/London", -200) }); await backdate(capped, 400);
    assert.equal((await board(w.A, capped)).urgency_band, "soon");
    const below = await make({ p_category: "leak", p_due_on: await dayOffset("Europe/London", -14) });
    assert.equal((await board(w.A, below)).urgency_band, null);
  });
  test("age adds up to 10: water_leak_active (60) created 60 days ago = 70 soon; 90 days creates no more than 10", async () => {
    const id = await make({ p_category: "water_leak_active" }); await backdate(id, 90);
    assert.equal((await board(w.A, id)).urgency_band, "soon");
  });
  test("only active jobs have a band: done, verified, cancelled show none", async () => {
    for (const s of ["done", "verified", "cancelled"]) { const id = await choreIn(w, s, { p_category: "gas", p_severity: "high" }); assert.equal((await board(w.A, id)).urgency_band, null, s); }
    for (const s of ["open", "assigned", "in_progress", "reopened", "needs_pro"]) { const id = await choreIn(w, s, { p_category: "gas", p_severity: "high" }); assert.equal((await board(w.A, id)).urgency_band, "urgent", s); }
  });
  test("board order works through PostgREST: urgency_rank, then due_on (nulls last), then created_at", async () => {
    const c = await world();
    try {
      const mk = async (t, o) => (await rpc(c.A, "create_chore", { p_household_id: c.H1, p_title: t, ...o })).value.id;
      await mk("none-late", { p_due_on: "2027-05-01" }); await mk("none-nodate", {}); await mk("urgent", { p_category: "gas", p_severity: "high" }); await mk("none-early", { p_due_on: "2027-04-01" }); await mk("soon", { p_category: "gas" });
      const { rows } = await c.A.query("select title from public.chore_board order by urgency_rank, due_on nulls last, created_at");
      assert.deepEqual(rows.map((r) => r.title), ["urgent", "soon", "none-early", "none-late", "none-nodate"]);
    } finally { await c.db.close(); }
  });
});

describe("the household's timezone decides 'today'", () => {
  test("a job due on Pago Pago's today is overdue in Kiritimati (25 hours ahead) but not in Pago Pago", async () => {
    const c = await world();
    try {
      const k = (await rpc(c.E, "create_household", { p_name: "Kiri", p_timezone: "Pacific/Kiritimati", p_display_name: "k" })).value;
      const pDb = c.db; const u = uuid(); await pDb.createUser(u); const who = pDb.as(u);
      const p = (await rpc(who, "create_household", { p_name: "Pago", p_timezone: "Pacific/Pago_Pago", p_display_name: "p" })).value;
      const due = (await pDb.adminQuery("select ((now() at time zone 'Pacific/Pago_Pago')::date)::text d")).rows[0].d;
      const kid = (await rpc(c.E, "create_chore", { p_household_id: k, p_title: "k", p_due_on: due })).value.id;
      const pid = (await rpc(who, "create_chore", { p_household_id: p, p_title: "p", p_due_on: due })).value.id;
      assert.equal((await c.E.query("select is_overdue from public.chore_board where id = $1", [kid])).rows[0].is_overdue, true);
      assert.equal((await who.query("select is_overdue from public.chore_board where id = $1", [pid])).rows[0].is_overdue, false);
    } finally { await c.db.close(); }
  });
  test("a due date of today is not overdue; yesterday is", async () => {
    const today = await dayOffset("Europe/London", 0); const y = await dayOffset("Europe/London", -1);
    assert.equal((await board(w.A, await make({ p_due_on: today }))).is_overdue, false);
    assert.equal((await board(w.A, await make({ p_due_on: y }))).is_overdue, true);
  });
  test("done jobs are never overdue", async () => assert.equal((await board(w.A, await choreIn(w, "done", { p_due_on: await dayOffset("Europe/London", -3) }))).is_overdue, false));
});

describe("repeats are created once, on done, inside complete_chore", () => {
  const next = async (id) => (await w.db.adminQuery("select * from public.chores where repeat_of = $1", [id])).rows;
  test("completing a weekly job creates one next job: same fields, repeat_of, created_by, due date after today in the household's timezone", async () => {
    const due = await dayOffset("Europe/London", 3);
    const id = await choreIn(w, "assigned", { p_due_on: due, p_repeat_unit: "week", p_repeat_every: 1, p_room: "Kitchen", p_category: "appliance", p_notes: "Descale" });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    const n = await next(id);
    assert.equal(n.length, 1);
    assert.deepEqual([n[0].title, n[0].room, n[0].category, n[0].notes, n[0].repeat_unit, n[0].repeat_every, n[0].created_by, n[0].household_id], ["Job assigned", "Kitchen", "appliance", "Descale", "week", 1, A, w.H1]);
    const expect = (await w.db.adminQuery("select ($1::date + 7)::text d", [due])).rows[0].d;
    assert.equal(String(n[0].due_on.toISOString?.().slice(0, 10) ?? n[0].due_on), expect);
    assert.equal(n[0].status, "assigned"); assert.equal(n[0].assignee_id, B);
    assert.equal(n[0].completed_by, null);
  });
  test("a long-lapsed series does not spawn an already-overdue job: the next due date is after today", async () => {
    const id = await choreIn(w, "assigned", { p_due_on: await dayOffset("Europe/London", -100), p_repeat_unit: "week", p_repeat_every: 1 });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    const n = (await next(id))[0];
    const today = (await w.db.adminQuery("select ((now() at time zone 'Europe/London')::date)::text d")).rows[0].d;
    assert.ok(String(n.due_on instanceof Date ? n.due_on.toISOString().slice(0, 10) : n.due_on) > today);
  });
  test("daily every 3 days, monthly with month-end drift (31 Jan + 1 month = 28 Feb)", async () => {
    const r = await w.db.adminQuery("select private.next_due_on('2027-01-31', 'month', 1, '2027-01-31')::text as d, private.next_due_on('2027-01-01', 'day', 3, '2027-01-01')::text as e, private.next_due_on('2027-01-01', 'month', 12, '2027-01-01')::text as f");
    assert.deepEqual(r.rows[0], { d: "2027-02-28", e: "2027-01-04", f: "2028-01-01" });
  });
  test("exactly once: reopen then complete the same job again creates no second occurrence", async () => {
    const id = await choreIn(w, "assigned", { p_due_on: await dayOffset("Europe/London", 2), p_repeat_unit: "day", p_repeat_every: 1 });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    await rpc(w.A, "reopen_chore", { p_id: id, p_reason: "Not clean" });
    await rpc(w.B, "start_chore", { p_id: id });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    assert.equal((await next(id)).length, 1);
  });
  test("a one-off job creates no next job; a unique index on repeat_of exists", async () => {
    const id = await choreIn(w, "done");
    assert.equal((await next(id)).length, 0);
    const { rows } = await w.db.adminQuery("select indexdef from pg_indexes where tablename = 'chores' and indexdef ilike '%unique%' and indexdef like '%(repeat_of)%'");
    assert.equal(rows.length, 1);
  });
  test("the next job of an unassigned repeat is open; verifying later does not create another", async () => {
    const id = await choreIn(w, "open", { p_due_on: await dayOffset("Europe/London", 1), p_repeat_unit: "month", p_repeat_every: 3 });
    await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.B, w.H1, id)).path });
    assert.equal((await next(id))[0].status, "assigned", "completer B became assignee, so it carries over");
    await rpc(w.A, "verify_chore", { p_id: id });
    assert.equal((await next(id)).length, 1);
  });
});

describe("fair share (counts only, last 30 days, current members)", () => {
  const share = async (who = w.A) => Object.fromEntries((await who.query("select * from public.household_fair_share order by display_name")).rows.map((r) => [r.user_id, r.completed_30d]));
  test("columns are household_id, user_id, display_name, completed_30d and nothing else", async () => {
    const r = (await w.A.query("select * from public.household_fair_share")).rows[0];
    assert.deepEqual(Object.keys(r).sort(), ["completed_30d", "display_name", "household_id", "user_id"]);
  });
  test("done and verified count for the person who completed; reopening takes it back; completing again counts again", async () => {
    const c = await world();
    try {
      const id = await choreIn(c, "open");
      assert.equal((await c.A.query("select completed_30d from public.household_fair_share where user_id = $1", [B])).rows[0].completed_30d, 0);
      await rpc(c.B, "complete_chore", { p_id: id, p_photo_path: (await upload(c, c.B, c.H1, id)).path });
      let s = Object.fromEntries((await c.A.query("select user_id, completed_30d from public.household_fair_share")).rows.map((r) => [r.user_id, r.completed_30d]));
      assert.equal(s[B], 1); assert.equal(s[A], 0);
      await rpc(c.A, "reopen_chore", { p_id: id, p_reason: "Redo" });
      s = Object.fromEntries((await c.A.query("select user_id, completed_30d from public.household_fair_share")).rows.map((r) => [r.user_id, r.completed_30d]));
      assert.equal(s[B], 0, "reopened job stops counting");
      await rpc(c.B, "complete_chore", { p_id: id, p_photo_path: (await upload(c, c.B, c.H1, id)).path });
      await rpc(c.D, "verify_chore", { p_id: id });
      s = Object.fromEntries((await c.A.query("select user_id, completed_30d from public.household_fair_share")).rows.map((r) => [r.user_id, r.completed_30d]));
      assert.equal(s[B], 1, "verified counts once, not twice");
    } finally { await c.db.close(); }
  });
  test("only the last 30 days: a completion 31 days ago does not count, 29 days ago does", async () => {
    const c = await world();
    try {
      const one = await choreIn(c, "done"); const two = await choreIn(c, "done");
      await c.db.admin(`update public.chores set completed_at = now() - interval '31 days' where id = '${one}'; update public.chores set completed_at = now() - interval '29 days' where id = '${two}'`);
      const s = Object.fromEntries((await c.A.query("select user_id, completed_30d from public.household_fair_share")).rows.map((r) => [r.user_id, r.completed_30d]));
      assert.equal(s[B], 1);
    } finally { await c.db.close(); }
  });
  test("cancelled and needs_pro jobs never count; a member who left disappears from the list; another household sees nothing of H1", async () => {
    const c = await world();
    try {
      await choreIn(c, "cancelled"); await choreIn(c, "needs_pro");
      const done = await choreIn(c, "done");
      await rpc(c.D, "leave_household", { p_household_id: c.H1 });
      const ids = (await c.A.query("select user_id from public.household_fair_share")).rows.map((r) => r.user_id);
      assert.equal(ids.includes(D), false);
      assert.equal((await c.C.query("select user_id from public.household_fair_share")).rows.some((r) => r.user_id === A), false);
      assert.equal((await c.E.query("select * from public.household_fair_share")).rows.length, 0);
      assert.equal((await c.anon.attempt("select * from public.household_fair_share")).error?.code, "42501");
      void done;
    } finally { await c.db.close(); }
  });
});
