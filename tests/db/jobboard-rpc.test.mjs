// ADR 0005 section 2: one test group per RPC, from the transition table. For each: who may call it, from which
// states, what the state becomes, and the fixed error for everything else. Other household and unknown id are the
// same `not_found` (no existence oracle). anon cannot execute any of them.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, chore, upload, photoPath, uuid, A, B, C, D, E } from "./jobboard-lib.mjs";

let w;
before(async () => { w = await world(); });
after(() => w.db.close());

const ACTIVE = ["open", "assigned", "in_progress", "reopened", "needs_pro"];
const TERMINAL = ["verified", "cancelled"];
const who = (key) => ({ A: w.A, B: w.B, D: w.D, C: w.C, E: w.E, anon: w.anon })[key];

/** Run `fn` as `actor` on a fresh chore in `state` and report {ok, error, after}. */
async function tryIt(state, actor, fn, args = {}) {
  const id = await choreIn(w, state);
  const extra = typeof args === "function" ? await args(id) : args;
  const r = await rpc(who(actor), fn, { p_id: id, ...extra });
  return { ...r, id, after: await chore(w, id) };
}

const ALL_CHORE_RPCS = ["create_chore", "update_chore", "claim_chore", "assign_chore", "start_chore", "complete_chore", "verify_chore", "reopen_chore", "mark_needs_pro", "cancel_chore", "add_chore_photo"];

describe("every RPC", () => {
  test("anon cannot execute any chore, household or invite RPC (permission denied)", async () => {
    const { rows } = await w.db.adminQuery(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')`);
    assert.deepEqual(rows, []);
  });
  test("each RPC is security definer with search_path pinned, and is executable by authenticated", async () => {
    const { rows } = await w.db.adminQuery(`select p.proname, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') as ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.proname = any($1::text[])`, [ALL_CHORE_RPCS]);
    assert.equal(rows.length, ALL_CHORE_RPCS.length, "all eleven chore RPCs exist once");
    for (const r of rows) { assert.equal(r.prosecdef, true, r.proname); assert.ok(r.proconfig.includes('search_path=""'), r.proname); assert.equal(r.ok, true, r.proname); }
  });
  test("signed-in user in no household, a user of another household, and an unknown id all get not_found", async () => {
    const id = await choreIn(w, "open");
    for (const [name, call] of [["claim_chore", {}], ["start_chore", {}], ["verify_chore", {}], ["cancel_chore", {}], ["mark_needs_pro", {}], ["reopen_chore", { p_reason: "x" }], ["assign_chore", { p_assignee_id: null }], ["complete_chore", { p_photo_path: photoPath(w.H1, id) }], ["add_chore_photo", { p_kind: "before", p_photo_path: photoPath(w.H1, id) }]]) {
      for (const [label, actor, target] of [["other household", w.C, id], ["no household", w.E, id], ["unknown id", w.A, uuid()]]) {
        const r = await rpc(actor, name, { p_id: target, ...call });
        assert.equal(r.error, "not_found", `${name} as ${label}`);
        assert.equal(r.code, "P0002", `${name} as ${label}`);
      }
    }
  });
  test("an unauthenticated session (no sub) is refused", async () => {
    const r = await rpc(w.db.as({ sub: null, role: "authenticated" }), "claim_chore", { p_id: uuid() });
    assert.ok(!r.ok);
  });
});

describe("create_chore", () => {
  test("any member creates: open, or assigned when an assignee (a member, self included) is given", async () => {
    const open = await rpc(w.D, "create_chore", { p_household_id: w.H1, p_title: "  Bleed radiators " });
    assert.equal(open.ok, true, open.error);
    assert.equal(open.value.status, "open"); assert.equal(open.value.title, "Bleed radiators"); assert.equal(open.value.created_by, D);
    const mine = await rpc(w.D, "create_chore", { p_household_id: w.H1, p_title: "Mine", p_assignee_id: D });
    assert.equal(mine.value.status, "assigned"); assert.equal(mine.value.assignee_id, D);
    const other = await rpc(w.D, "create_chore", { p_household_id: w.H1, p_title: "Yours", p_assignee_id: B });
    assert.equal(other.value.assignee_id, B);
  });
  test("a non-member and another household's member get not_found; an assignee outside the household is bad_input", async () => {
    assert.equal((await rpc(w.C, "create_chore", { p_household_id: w.H1, p_title: "x" })).error, "not_found");
    assert.equal((await rpc(w.E, "create_chore", { p_household_id: w.H1, p_title: "x" })).error, "not_found");
    assert.equal((await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "x", p_assignee_id: C })).error, "bad_input");
  });
  test("bad input: empty or long title, unknown category or severity, a repeat without a due date, half a repeat rule", async () => {
    const bad = async (over) => (await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "ok", ...over })).error;
    assert.equal(await bad({ p_title: "   " }), "bad_input");
    assert.equal(await bad({ p_title: "x".repeat(121) }), "bad_input");
    assert.equal(await bad({ p_category: "nonsense" }), "bad_input");
    assert.equal(await bad({ p_severity: "extreme" }), "bad_input");
    assert.equal(await bad({ p_repeat_unit: "week", p_repeat_every: 1 }), "bad_input", "a repeat needs a due date");
    assert.equal(await bad({ p_repeat_unit: "week", p_due_on: "2027-01-01" }), "bad_input", "unit without every");
    assert.equal(await bad({ p_repeat_unit: "year", p_repeat_every: 1, p_due_on: "2027-01-01" }), "bad_input");
    assert.equal(await bad({ p_repeat_unit: "day", p_repeat_every: 366, p_due_on: "2027-01-01" }), "bad_input");
    assert.equal(await bad({ p_repeat_unit: "month", p_repeat_every: 13, p_due_on: "2027-01-01" }), "bad_input", "month 13 refused");
    assert.equal(await bad({ p_repeat_unit: "week", p_repeat_every: 53, p_due_on: "2027-01-01" }), "bad_input", "week 53 refused");
    assert.equal(await bad({ p_repeat_unit: "month", p_repeat_every: 0, p_due_on: "2027-01-01" }), "bad_input");
    assert.equal(await bad({ p_notes: "n".repeat(1001) }), "bad_input");
    assert.equal(await bad({ p_room: "r".repeat(41) }), "bad_input");
  });
  test("repeat ranges accepted: month 1, 3, 6, 12; week 1, 52; day 1, 365", async () => {
    for (const [unit, every] of [["month", 1], ["month", 3], ["month", 6], ["month", 12], ["week", 1], ["week", 52], ["day", 1], ["day", 365]]) {
      const r = await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: `every ${every} ${unit}`, p_due_on: "2027-06-01", p_repeat_unit: unit, p_repeat_every: every });
      assert.equal(r.ok, true, `${unit} ${every}: ${r.error}`);
    }
  });
  test("the client may supply the id; a replay by the same person returns the same row, another household's id is refused", async () => {
    const id = uuid();
    const first = await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Once", p_id: id });
    const again = await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: "Once", p_id: id });
    assert.equal(first.value.id, id); assert.equal(again.value.id, id);
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chores where id = $1", [id])).rows[0].n, 1);
    const stolen = await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "Hijack", p_id: id });
    assert.equal(stolen.error, "bad_input");
    assert.equal((await chore(w, id)).household_id, w.H1);
  });
  test("refused past 500 active chores per household (limit_reached)", async () => {
    const c = await world();
    try {
      await c.db.admin(`insert into public.chores (household_id, title, created_by) select '${c.H2}', 'bulk ' || g, '${C}' from generate_series(1, 500) g`);
      const r = await rpc(c.C, "create_chore", { p_household_id: c.H2, p_title: "one too many" });
      assert.equal(r.error, "limit_reached");
      assert.equal((await rpc(c.A, "create_chore", { p_household_id: c.H1, p_title: "other household unaffected" })).ok, true);
    } finally { await c.db.close(); }
  });
  test("client cannot write chores directly: no insert, update or delete grant (the RPCs are the only door)", async () => {
    const id = await choreIn(w, "open");
    for (const sql of [`insert into public.chores (household_id, title) values ('${w.H1}', 'direct')`, `update public.chores set status = 'verified' where id = '${id}'`, `delete from public.chores where id = '${id}'`]) {
      assert.equal((await w.A.attempt(sql)).error?.code, "42501", sql);
    }
  });
});

describe("update_chore (creator or assignee, active only, details only)", () => {
  const args = { p_title: "Renamed", p_category: "leak", p_severity: "high", p_notes: "n", p_room: "Kitchen", p_due_on: "2027-02-01" };
  test("creator and assignee may; another member may not", async () => {
    const ok1 = await tryIt("assigned", "A", "update_chore", args);
    assert.equal(ok1.ok, true, ok1.error); assert.equal(ok1.after.title, "Renamed"); assert.equal(ok1.after.status, "assigned"); assert.equal(ok1.after.assignee_id, B);
    assert.equal((await tryIt("assigned", "B", "update_chore", args)).ok, true);
    const no = await tryIt("assigned", "D", "update_chore", args);
    assert.equal(no.error, "not_allowed"); assert.equal(no.after.title, "Job assigned");
  });
  for (const s of TERMINAL) test(`refused in ${s} (bad_state)`, async () => assert.equal((await tryIt(s, "A", "update_chore", args)).error, "bad_state"));
  test("done is not active: bad_state", async () => assert.equal((await tryIt("done", "A", "update_chore", args)).error, "bad_state"));
  test("bad input is bad_input and changes nothing", async () => {
    const r = await tryIt("open", "A", "update_chore", { ...args, p_category: "nope" });
    assert.equal(r.error, "bad_input"); assert.equal(r.after.title, "Job open");
  });
});

describe("claim_chore (any member, active, unassigned)", () => {
  for (const s of ["open", "needs_pro"]) test(`from ${s}: any member claims; assignee = caller, status assigned`, async () => {
    const r = await tryIt(s, "D", "claim_chore");
    assert.equal(r.ok, true, r.error); assert.equal(r.after.assignee_id, D); assert.equal(r.after.status, "assigned");
  });
  for (const s of ["assigned", "in_progress", "reopened", "done", "verified", "cancelled"]) test(`from ${s}: bad_state`, async () => {
    const r = await tryIt(s, "D", "claim_chore");
    assert.equal(r.error, "bad_state"); assert.notEqual(r.after.assignee_id, D);
  });
  test("two claims on the same job: the second gets bad_state and the first keeps it", async () => {
    const id = await choreIn(w, "open");
    assert.equal((await rpc(w.B, "claim_chore", { p_id: id })).ok, true);
    assert.equal((await rpc(w.D, "claim_chore", { p_id: id })).error, "bad_state");
    assert.equal((await chore(w, id)).assignee_id, B);
  });
  test("the locking helper takes the row lock before reading status", async () => {
    const { rows } = await w.db.adminQuery("select pg_get_functiondef('private.chore_for_update(uuid)'::regprocedure) as def");
    assert.match(rows[0].def, /for update/i);
  });
});

describe("assign_chore (creator or current assignee, active)", () => {
  test("creator assigns a member, then unassigns back to open", async () => {
    const id = await choreIn(w, "open");
    const a = await rpc(w.A, "assign_chore", { p_id: id, p_assignee_id: D });
    assert.equal(a.value.status, "assigned"); assert.equal(a.value.assignee_id, D);
    const back = await rpc(w.A, "assign_chore", { p_id: id, p_assignee_id: null });
    assert.equal(back.value.status, "open"); assert.equal(back.value.assignee_id, null);
  });
  test("the current assignee may hand it on; a third member may not", async () => {
    assert.equal((await tryIt("assigned", "B", "assign_chore", { p_assignee_id: D })).ok, true);
    assert.equal((await tryIt("assigned", "D", "assign_chore", { p_assignee_id: D })).error, "not_allowed");
  });
  test("the assignee must be a member of this household", async () => assert.equal((await tryIt("open", "A", "assign_chore", { p_assignee_id: C })).error, "bad_input"));
  for (const s of ["done", ...TERMINAL]) test(`from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "A", "assign_chore", { p_assignee_id: D })).error, "bad_state"));
});

describe("start_chore (assignee only, from assigned or reopened)", () => {
  for (const s of ["assigned", "reopened"]) test(`the assignee starts from ${s}`, async () => {
    const r = await tryIt(s, "B", "start_chore");
    assert.equal(r.ok, true, r.error); assert.equal(r.after.status, "in_progress");
  });
  test("the creator or another member cannot start someone else's job (not_allowed)", async () => {
    assert.equal((await tryIt("assigned", "A", "start_chore")).error, "not_allowed");
    assert.equal((await tryIt("assigned", "D", "start_chore")).error, "not_allowed");
  });
  test("an unassigned job cannot be started: not_allowed", async () => assert.equal((await tryIt("open", "A", "start_chore")).error, "not_allowed"));
  for (const s of ["in_progress", "done", "verified"]) test(`the assignee (B) from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "B", "start_chore")).error, "bad_state"));
  test("from cancelled nobody starts it (no assignee: not_allowed; never ok) and the status is unchanged", async () => {
    const r = await tryIt("cancelled", "B", "start_chore");
    assert.equal(r.ok, false); assert.equal(r.after.status, "cancelled");
  });
});

describe("complete_chore (assignee, or any member when unassigned; after-photo required)", () => {
  const withPhoto = (actor, state) => async (id) => ({ p_photo_path: (await upload(w, who(actor), w.H1, id)).path });
  test("the assignee completes: done, completed_by, an after-photo row; a non-creator does not skip verification", async () => {
    const id = await choreIn(w, "in_progress");
    const up = await upload(w, w.B, w.H1, id);
    const r = await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path, p_note: " Replaced the washer " });
    assert.equal(r.ok, true, r.error);
    const c = await chore(w, id);
    assert.equal(c.status, "done"); assert.equal(c.completed_by, B); assert.ok(c.completed_at); assert.equal(c.completion_note, "Replaced the washer");
    const photos = (await w.db.adminQuery("select kind, uploaded_by, storage_path from public.chore_photos where chore_id = $1", [id])).rows;
    assert.deepEqual(photos, [{ kind: "after", uploaded_by: B, storage_path: up.path }]);
  });
  test("any member completes an unassigned job and becomes its assignee", async () => {
    const r = await tryIt("open", "D", "complete_chore", withPhoto("D"));
    assert.equal(r.ok, true, r.error); assert.equal(r.after.assignee_id, D); assert.equal(r.after.status, "done");
  });
  test("a member cannot complete a job assigned to someone else (not_allowed)", async () => {
    const r = await tryIt("assigned", "D", "complete_chore", withPhoto("D"));
    assert.equal(r.error, "not_allowed"); assert.equal(r.after.status, "assigned");
  });
  test("ADR s10 Q1: when the creator completes in a household of several, it waits for a partner (done, not verified)", async () => {
    const id = await choreIn(w, "open");
    const up = await upload(w, w.A, w.H1, id);
    await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: up.path });
    const c = await chore(w, id);
    assert.equal(c.status, "done"); assert.equal(c.completed_by, A); assert.equal(c.verified_by, null);
  });
  test("ADR s10 Q1: in a household of ONE member, completing verifies automatically", async () => {
    const solo = await world();
    try {
      const h = await rpc(solo.E, "create_household", { p_name: "Solo", p_timezone: "UTC", p_display_name: "Eve" });
      const id = (await rpc(solo.E, "create_chore", { p_household_id: h.value, p_title: "Alone" })).value.id;
      const up = await upload(solo, solo.E, h.value, id);
      const r = await rpc(solo.E, "complete_chore", { p_id: id, p_photo_path: up.path });
      assert.equal(r.ok, true, r.error);
      const c = await chore(solo, id);
      assert.equal(c.status, "verified"); assert.equal(c.verified_by, E);
    } finally { await solo.db.close(); }
  });
  test("photo_missing: no path, a path in another household or chore, an object nobody uploaded, one uploaded by someone else, a bad shape; nothing changes", async () => {
    const id = await choreIn(w, "assigned"); const other = await choreIn(w, "open");
    const cases = {
      "null": null,
      "not uploaded": photoPath(w.H1, id),
      "other chore's folder": (await upload(w, w.B, w.H1, other)).path,
      "uploaded by someone else": (await upload(w, w.D, w.H1, id)).path,
      "bad shape": `household/${w.H1}/chore/${id}/pic.png`,
      "traversal": `household/${w.H1}/chore/${id}/../../x.webp`,
    };
    for (const [label, p] of Object.entries(cases)) {
      const r = await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: p });
      assert.equal(r.error, "photo_missing", label);
    }
    assert.equal((await chore(w, id)).status, "assigned");
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chore_photos where chore_id = $1", [id])).rows[0].n, 0);
  });
  test("a photo path that belongs to another household's chore is photo_missing even if the object exists", async () => {
    const theirs = (await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "theirs" })).value.id;
    const up = await upload(w, w.C, w.H2, theirs);
    const id = await choreIn(w, "assigned");
    assert.equal((await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path })).error, "photo_missing");
  });
  for (const s of ["done", ...TERMINAL]) test(`from ${s}: bad_state`, async () => {
    const id = await choreIn(w, s);
    const up = await upload(w, w.B, w.H1, id); // may be refused by storage policy in terminal states; the RPC must still say bad_state or photo_missing, never succeed
    const r = await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path });
    assert.equal(r.ok, false);
    assert.ok(["bad_state", "not_allowed", "photo_missing"].includes(r.error), r.error);
  });
  test("at most 10 photos per job (limit_reached)", async () => {
    const id = await choreIn(w, "assigned");
    for (let i = 0; i < 10; i++) { const up = await upload(w, w.B, w.H1, id); const r = await rpc(w.B, "add_chore_photo", { p_id: id, p_kind: "progress", p_photo_path: up.path }); assert.equal(r.ok, true, r.error); }
    const up = await upload(w, w.B, w.H1, id);
    assert.equal((await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path })).error, "limit_reached");
  });
});

describe("verify_chore (any member except the person who completed it, from done) [ADR 0005 s10 Q1]", () => {
  test("the creator (not the doer) verifies", async () => { const r = await tryIt("done", "A", "verify_chore"); assert.equal(r.after.status, "verified"); assert.equal(r.after.verified_by, A); assert.ok(r.after.verified_at); });
  test("a third member who is not the creator also verifies", async () => assert.equal((await tryIt("done", "D", "verify_chore")).after.status, "verified"));
  test("the person who completed it cannot verify it (not_allowed), and the job stays done", async () => {
    const r = await tryIt("done", "B", "verify_chore");
    assert.equal(r.error, "not_allowed"); assert.equal(r.after.status, "done");
  });
  test("the creator who completed it cannot verify their own work either", async () => {
    const id = await choreIn(w, "open");
    await rpc(w.A, "complete_chore", { p_id: id, p_photo_path: (await upload(w, w.A, w.H1, id)).path });
    assert.equal((await rpc(w.A, "verify_chore", { p_id: id })).error, "not_allowed");
    assert.equal((await rpc(w.B, "verify_chore", { p_id: id })).ok, true);
  });
  for (const s of ["open", "assigned", "in_progress", "reopened", "needs_pro", "verified", "cancelled"]) test(`from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "A", "verify_chore")).error, "bad_state"));
  test("a member who has left cannot verify (not_found)", async () => {
    const c = await world();
    try {
      const id = await choreIn(c, "done");
      assert.equal((await rpc(c.D, "leave_household", { p_household_id: c.H1 })).ok, true);
      assert.equal((await rpc(c.D, "verify_chore", { p_id: id })).error, "not_found");
    } finally { await c.db.close(); }
  });
});

describe("reopen_chore (any member except the person who completed it, from done, with a reason) [ADR 0005 s10 Q1, Q4]", () => {
  test("a checker reopens: reopened, reason kept, assignee and photos kept, completion cleared", async () => {
    const id = await choreIn(w, "done");
    const r = await rpc(w.A, "reopen_chore", { p_id: id, p_reason: "Still leaking at the joint" });
    assert.equal(r.ok, true, r.error);
    const c = await chore(w, id);
    assert.equal(c.status, "reopened"); assert.equal(c.reopen_reason, "Still leaking at the joint"); assert.ok(c.reopened_at);
    assert.equal(c.assignee_id, B); assert.equal(c.completed_by, null); assert.equal(c.completed_at, null);
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chore_photos where chore_id = $1", [id])).rows[0].n, 1);
  });
  test("a non-creator member (D) may reopen", async () => assert.equal((await tryIt("done", "D", "reopen_chore", { p_reason: "no" })).after.status, "reopened"));
  test("the person who completed it cannot reopen it (not_allowed)", async () => {
    const r = await tryIt("done", "B", "reopen_chore", { p_reason: "my own" });
    assert.equal(r.error, "not_allowed"); assert.equal(r.after.status, "done");
  });
  test("empty, whitespace, over-long (301) or null reasons: bad_input", async () => {
    for (const reason of ["", "   ", "x".repeat(301), null]) assert.equal((await tryIt("done", "A", "reopen_chore", { p_reason: reason })).error, "bad_input", JSON.stringify(reason)?.slice(0, 20));
  });
  test("reopening a verified job is bad_state: verified is terminal in v2", async () => {
    const r = await tryIt("verified", "A", "reopen_chore", { p_reason: "oops" });
    assert.equal(r.error, "bad_state"); assert.equal(r.after.status, "verified");
  });
  for (const s of ["open", "assigned", "in_progress", "reopened", "needs_pro", "cancelled"]) test(`from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "A", "reopen_chore", { p_reason: "again" })).error, "bad_state"));
  test("a reopened job can be started and completed again by the doer", async () => {
    const id = await choreIn(w, "reopened");
    assert.equal((await rpc(w.B, "start_chore", { p_id: id })).ok, true);
    const up = await upload(w, w.B, w.H1, id);
    assert.equal((await rpc(w.B, "complete_chore", { p_id: id, p_photo_path: up.path })).ok, true);
    assert.equal((await chore(w, id)).status, "done");
  });
});

describe("mark_needs_pro (any member, from open, assigned, in_progress, reopened)", () => {
  for (const s of ["open", "assigned", "in_progress", "reopened"]) test(`any member from ${s}`, async () => { const r = await tryIt(s, "D", "mark_needs_pro"); assert.equal(r.ok, true, r.error); assert.equal(r.after.status, "needs_pro"); });
  for (const s of ["needs_pro", "done", ...TERMINAL]) test(`from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "D", "mark_needs_pro")).error, "bad_state"));
  test("the assignee is kept when a job becomes needs_pro", async () => assert.equal((await tryIt("assigned", "D", "mark_needs_pro")).after.assignee_id, B));
});

describe("cancel_chore (creator only, any active state)", () => {
  for (const s of ACTIVE) test(`creator from ${s}`, async () => { const r = await tryIt(s, "A", "cancel_chore"); assert.equal(r.after.status, "cancelled"); assert.ok(r.after.cancelled_at); });
  test("another member or the assignee cannot cancel (not_allowed)", async () => {
    assert.equal((await tryIt("assigned", "B", "cancel_chore")).error, "not_allowed");
    assert.equal((await tryIt("open", "D", "cancel_chore")).error, "not_allowed");
  });
  for (const s of ["done", ...TERMINAL]) test(`creator from ${s}: bad_state`, async () => assert.equal((await tryIt(s, "A", "cancel_chore")).error, "bad_state"));
  test("cancelling ends a repeat series: completing never happens, so no next occurrence exists", async () => {
    const id = await choreIn(w, "open", { p_due_on: "2027-03-01", p_repeat_unit: "week", p_repeat_every: 1 });
    await rpc(w.A, "cancel_chore", { p_id: id });
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chores where repeat_of = $1", [id])).rows[0].n, 0);
  });
});

describe("add_chore_photo (any member, active; before or progress only)", () => {
  test("any member adds a before or a progress photo; a retry of the same path returns the same photo", async () => {
    const id = await choreIn(w, "open");
    const up = await upload(w, w.D, w.H1, id);
    const r1 = await rpc(w.D, "add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: up.path });
    const r2 = await rpc(w.D, "add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: up.path });
    assert.equal(r1.ok, true, r1.error); assert.equal(r2.value, r1.value);
    assert.equal((await w.db.adminQuery("select count(*)::int n from public.chore_photos where chore_id = $1", [id])).rows[0].n, 1);
  });
  test("kind after, or an unknown kind: bad_input (after only through complete_chore)", async () => {
    const id = await choreIn(w, "open"); const up = await upload(w, w.A, w.H1, id);
    for (const k of ["after", "receipt", null]) assert.equal((await rpc(w.A, "add_chore_photo", { p_id: id, p_kind: k, p_photo_path: up.path })).error, "bad_input", String(k));
  });
  for (const s of ["done", ...TERMINAL]) test(`new photo on a ${s} job: bad_state or refused upload`, async () => {
    const id = await choreIn(w, s);
    const up = await upload(w, w.A, w.H1, id);
    const r = await rpc(w.A, "add_chore_photo", { p_id: id, p_kind: "progress", p_photo_path: up.path });
    assert.equal(r.ok, false); assert.ok(["bad_state", "photo_missing"].includes(r.error), r.error);
  });
  test("photo_missing for a path never uploaded, or uploaded by another member", async () => {
    const id = await choreIn(w, "open");
    assert.equal((await rpc(w.A, "add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: photoPath(w.H1, id) })).error, "photo_missing");
    const theirs = await upload(w, w.D, w.H1, id);
    assert.equal((await rpc(w.A, "add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: theirs.path })).error, "photo_missing");
  });
});
