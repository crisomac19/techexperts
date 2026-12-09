// Contract test for site/app/js/data/*: the RPC names, argument names and selected columns the data layer uses must exist in
// the migrations (run on PGlite), plus unit tests of the pure helpers. Run: node --test supabase/tests/data-layer.test.mjs
import { describe, test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDb } from "../../tests/db/harness.mjs"; // the one Supabase emulation (tests/db/supabase-emulation.sql)
import * as data from "../../site/app/js/data/index.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

// A recording stand-in for supabase-js: remembers every rpc call and every table read.
function fakeClient({ rpcData = null, rows = [], storage = {} } = {}) {
  const calls = { rpc: [], reads: [], uploads: [] };
  const builder = (table, cols) => {
    const rec = { table, cols, ops: [] };
    calls.reads.push(rec);
    const b = {
      eq: (...a) => (rec.ops.push(["eq", ...a]), b), in: (...a) => (rec.ops.push(["in", ...a]), b),
      order: (...a) => (rec.ops.push(["order", ...a]), b), limit: (...a) => (rec.ops.push(["limit", ...a]), b),
      maybeSingle: () => (rec.single = true, b),
      then: (res, rej) => Promise.resolve({ data: rec.single ? (rows[0] ?? null) : rows, error: null }).then(res, rej),
    };
    return b;
  };
  return {
    calls,
    from: (t) => ({ select: (c) => builder(t, c) }),
    rpc: async (fn, args) => (calls.rpc.push({ fn, args }), { data: typeof rpcData === "function" ? rpcData(fn) : rpcData, error: null }),
    storage: {
      from: (bucket) => ({
        upload: async (path, blob, opts) => (calls.uploads.push({ bucket, path, type: blob.type, opts }), storage.uploadError ? { data: null, error: storage.uploadError } : { data: { path }, error: null }),
        download: async (path) => storage.downloadError ? { data: null, error: storage.downloadError } : { data: new Blob(["x"], { type: "image/webp" }), error: null },
      }),
    },
  };
}
const blob = (type, size = 10) => ({ type, size });

describe("contract with the migrations", () => {
  let db;
  before(async () => {
    db = (await createDb({ migrations: false })).pg;
    for (const m of ["20261209100000_households", "20261209100100_chores", "20261209100200_chore_photos_storage", "20261210100000_pros"]) await db.exec(read(`../migrations/${m}.sql`));
  });
  const sigs = async () => {
    const { rows } = await db.query(`select p.proname, p.proargnames, p.pronargs, p.pronargdefaults from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
    return Object.fromEntries(rows.map((r) => [r.proname, { names: r.proargnames ?? [], required: r.pronargs - r.pronargdefaults }]));
  };

  test("every RPC the data layer calls exists, with exactly the argument names it sends and all required ones", async () => {
    const known = await sigs();
    const c = fakeClient({ rpcData: (fn) => (fn === "create_invite" ? [{ code: "X", expires_at: "t" }] : fn === "redeem_invite" ? { ok: true } : {}) });
    const id = U1;
    await data.createHousehold(c, { name: "n", displayName: "d", timezone: "UTC" });
    await data.setDisplayName(c, { householdId: id, name: "x" });
    await data.leaveHousehold(c, id);
    await data.removeMember(c, { householdId: id, userId: U2 });
    await data.createInvite(c, id);
    await data.revokeInvite(c, id);
    await data.redeemInvite(c, { code: "ABCDE-FGHJK", displayName: "x" });
    await data.createChore(c, id, { title: "t", id: U2, assigneeId: U3, dueOn: "2027-01-01", repeatUnit: "week", repeatEvery: 1 });
    await data.updateChore(c, id, { title: "t" });
    for (const f of [data.claimChore, data.startChore, data.markNeedsPro, data.cancelChore, data.verifyChore]) await f(c, id);
    await data.assignChore(c, id, null);
    await data.assignChore(c, id, U2);
    await data.reopenChore(c, id, "why");
    await data.completeChore(c, id, { photoPath: "p", note: "n" });
    await data.addChorePhoto(c, { choreId: id, kind: "before", path: "p" });
    await data.setHouseholdZip(c, { householdId: id, zip: "94110" });
    await data.saveChorePro(c, { choreId: id, placeId: "ChIJabc_-123" });
    await data.removeChorePro(c, id);
    const seen = new Set();
    for (const { fn, args } of c.calls.rpc) {
      seen.add(fn);
      const sig = known[fn];
      assert.ok(sig, `${fn} exists`);
      for (const k of Object.keys(args)) assert.ok(sig.names.includes(k), `${fn} has argument ${k}`);
      for (const k of sig.names.slice(0, sig.required)) assert.ok(k in args, `${fn} gets required ${k}`);
    }
    const all = ["create_household", "set_display_name", "leave_household", "remove_member", "create_invite", "revoke_invite", "redeem_invite",
      "create_chore", "update_chore", "claim_chore", "start_chore", "mark_needs_pro", "cancel_chore", "verify_chore", "assign_chore",
      "reopen_chore", "complete_chore", "add_chore_photo", "set_household_zip", "save_chore_pro", "remove_chore_pro"];
    assert.deepEqual([...seen].sort(), all.sort(), "the data layer wraps all 18 job-board RPCs and the 3 pros RPCs (the two _begin RPCs are for the functions)");
  });

  test("every table and column the data layer reads exists", async () => {
    const c = fakeClient({ rows: [] });
    await data.getMyHousehold(c);
    await data.listMembers(c, U1);
    await data.listInvites(c, U1);
    await data.listBoard(c, U1, { statuses: ["open"] });
    await data.getChore(c, U1);
    await data.listEvents(c, U1);
    await data.listChorePhotos(c, U1);
    await data.getFairShare(c, U1);
    await data.getChorePro(c, U1);
    await data.listChorePros(c, U1);
    assert.equal(c.calls.reads.length, 10);
    for (const r of c.calls.reads) await db.query(`select ${r.cols} from public.${r.table} limit 0`);
  });
});

describe("invite helpers", () => {
  test("normalise like the database and format for display", () => {
    assert.equal(data.normalizeInviteCode("abcde-fghjk"), "ABCDEFGHJK");
    assert.equal(data.normalizeInviteCode(" o1ilo 1ilo1 "), "0111011101"); // O to 0, I and L to 1
    assert.equal(data.formatInviteCode("abcdefghjk"), "ABCDE-FGHJK");
    for (const bad of ["", null, undefined, "SHORT", "ABCDE-FGHJK-M", "ABCDE-FGHJU", "ABCDE FGHJ!"]) assert.equal(data.normalizeInviteCode(bad), "", String(bad));
  });
  test("the link keeps the code in the fragment, and reads it back", () => {
    const link = data.inviteLink("https://hearthlist.netlify.app/", "abcde fghjk");
    assert.equal(link, "https://hearthlist.netlify.app/app/join/#code=ABCDE-FGHJK");
    assert.ok(!new URL(link).search && !new URL(link).pathname.includes("ABCDE"));
    assert.equal(data.readInviteFromHash(new URL(link).hash), "ABCDE-FGHJK");
    assert.equal(data.readInviteFromHash("#code=%E0%A4%A"), "");
    assert.equal(data.readInviteFromHash("#other=1"), "");
    assert.throws(() => data.inviteLink("https://x", "nope"), TypeError);
  });
  test("a malformed code is refused locally without a request; outcomes are returned, not thrown", async () => {
    const c = fakeClient({ rpcData: () => ({ ok: false, error: "too_many_attempts", retry_after_seconds: 42 }) });
    assert.deepEqual(await data.redeemInvite(c, { code: "nope", displayName: "x" }), { ok: false, error: "invalid_code" });
    assert.equal(c.calls.rpc.length, 0);
    assert.deepEqual(await data.redeemInvite(c, { code: "abcde-fghjk", displayName: "x" }), { ok: false, error: "too_many_attempts", retryAfterSeconds: 42 });
    assert.equal(c.calls.rpc[0].args.p_code, "ABCDEFGHJK");
    const ok = fakeClient({ rpcData: () => ({ ok: true, household_id: U1, household_name: "H" }) });
    assert.deepEqual(await data.redeemInvite(ok, { code: "abcde-fghjk", displayName: "x" }), { ok: true, householdId: U1, householdName: "H" });
  });
  test("createInvite returns the code and expiry from the one-row table result", async () => {
    const c = fakeClient({ rpcData: [{ code: "ABCDE-FGHJK", expires_at: "2027-01-01T00:00:00Z" }] });
    assert.deepEqual(await data.createInvite(c, U1), { code: "ABCDE-FGHJK", expiresAt: "2027-01-01T00:00:00Z" });
  });
});

describe("errors", () => {
  const map = (e) => data.toDataError(e).code;
  test("fixed database codes pass through; others are classified", () => {
    for (const code of ["not_found", "not_allowed", "bad_state", "bad_input", "photo_missing", "limit_reached", "already_in_household", "household_full"]) {
      assert.equal(map({ message: code, code: "P0001" }), code);
    }
    assert.equal(map({ message: "new row violates row-level security policy", code: "42501" }), "not_allowed");
    assert.equal(map({ message: "Could not find the function", code: "PGRST202" }), "not_deployed");
    assert.equal(map({ message: 'relation "x" does not exist', code: "42P01" }), "not_deployed");
    assert.equal(map({ message: "TypeError: Failed to fetch" }), "network_error");
    assert.equal(map({ message: "not_authenticated", code: "28000" }), "not_authenticated");
    assert.equal(map({ message: "whatever" }), "request_failed");
    assert.equal(map({ message: "x", statusCode: "403" }), "not_allowed");
    assert.equal(map({ message: "The resource already exists", statusCode: "409" }), "bad_input");
  });
  test("the database message never leaks through the code", () => {
    const e = data.toDataError({ message: "secret detail 10.0.0.1", code: "XX000" });
    assert.equal(e.message, "request_failed");
    assert.ok(!JSON.stringify({ code: e.code, message: e.message }).includes("secret"));
  });
  test("a fetch failure inside an RPC becomes network_error", async () => {
    const c = { from() {}, rpc: async () => ({ data: null, error: { message: "TypeError: Failed to fetch" } }) };
    await assert.rejects(data.claimChore(c, U1), (e) => e.code === "network_error");
  });
  test("bad arguments are programmer errors (TypeError), not network errors", async () => {
    await assert.rejects(data.claimChore(fakeClient(), "not-a-uuid"), TypeError);
    await assert.rejects(data.getMyHousehold({}), TypeError);
  });
});

describe("photos", () => {
  test("path shape follows the storage policy (lower-case uuids, webp or jpg)", () => {
    const p = data.buildPhotoPath(U1, U2, "image/webp", U3);
    assert.equal(p, `household/${U1}/chore/${U2}/${U3}.webp`);
    assert.equal(data.buildPhotoPath(U1, U2, "image/jpeg", U3).endsWith(".jpg"), true);
    assert.ok(data.isPhotoPath(p));
    for (const bad of ["../x", `household/${U1}/chore/${U2}/${U3}.png`, "", null]) assert.equal(data.isPhotoPath(bad), false);
    assert.throws(() => data.buildPhotoPath(U1, U2, "image/png"), (e) => e.code === "bad_input");
    assert.throws(() => data.buildPhotoPath("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA", U2, "image/webp"), TypeError);
  });
  test("upload refuses wrong types and sizes before any request, and never overwrites", async () => {
    const c = fakeClient();
    for (const b of [blob("image/png"), blob("image/webp", 0), blob("image/webp", data.MAX_PHOTO_BYTES + 1), null]) {
      await assert.rejects(data.uploadChorePhoto(c, { householdId: U1, choreId: U2, blob: b }), (e) => e.code === "bad_input");
    }
    assert.equal(c.calls.uploads.length, 0);
    const path = await data.uploadChorePhoto(c, { householdId: U1, choreId: U2, blob: blob("image/jpeg") });
    assert.ok(data.isPhotoPath(path) && path.endsWith(".jpg"));
    assert.deepEqual([c.calls.uploads[0].bucket, c.calls.uploads[0].opts], ["chore-photos", { contentType: "image/jpeg", upsert: false }]);
  });
  test("a storage refusal maps to not_allowed", async () => {
    const c = fakeClient({ storage: { uploadError: { message: "new row violates row-level security policy", statusCode: "403" } } });
    await assert.rejects(data.uploadChorePhoto(c, { householdId: U1, choreId: U2, blob: blob("image/webp") }), (e) => e.code === "not_allowed");
  });
  test("T-JB-P2-2: downloadPhoto refuses any blob that is not image/webp or image/jpeg", async () => {
    const p = data.buildPhotoPath(U1, U2, "image/webp", U3);
    const withType = (type) => {
      const c = fakeClient();
      c.storage.from = () => ({ download: async () => ({ data: new Blob(["x"], { type }), error: null }) });
      return c;
    };
    for (const ok of ["image/webp", "image/jpeg"]) assert.equal((await data.downloadPhoto(withType(ok), p)).type, ok);
    for (const bad of ["text/html", "image/svg+xml", "image/png", "application/octet-stream", ""]) {
      await assert.rejects(data.downloadPhoto(withType(bad), p), (e) => e.code === "bad_input", bad);
    }
    const c = fakeClient();
    c.storage.from = () => ({ download: async () => ({ data: null, error: null }) });
    await assert.rejects(data.downloadPhoto(c, p), (e) => e.code === "bad_input");
  });
  test("the loader downloads once per path, hands out object URLs and revokes them all", async () => {
    const made = []; const revoked = [];
    const url = { createObjectURL: () => (made.push(1), `blob:${made.length}`), revokeObjectURL: (u) => revoked.push(u) };
    const c = fakeClient();
    const loader = data.createPhotoLoader(c, url);
    const p = data.buildPhotoPath(U1, U2, "image/webp", U3);
    const [a, b] = await Promise.all([loader.load(p), loader.load(p)]);
    assert.equal(a, b);
    assert.equal(made.length, 1);
    await loader.revokeAll();
    assert.deepEqual(revoked, ["blob:1"]);
    await assert.rejects(loader.load("../bad"), (e) => e.code === "bad_input");
  });
});

describe("board helpers", () => {
  test("groupBoard sorts rows into the sections a screen needs", () => {
    const me = U1;
    const rows = [
      { id: 1, status: "assigned", assignee_id: me }, { id: 2, status: "open", assignee_id: null }, { id: 3, status: "done", can_check: true },
      { id: 4, status: "done", can_check: false }, { id: 5, status: "needs_pro" }, { id: 6, status: "verified" }, { id: 7, status: "assigned", assignee_id: U2 },
      { id: 8, status: "reopened", assignee_id: me },
    ];
    const g = data.groupBoard(rows, me);
    assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map((r) => r.id)])),
      { mine: [1, 8], open: [2], toCheck: [3], needsPro: [5], waiting: [4, 7], finished: [6] });
  });
  test("the board query orders by urgency rank, due date (nulls last) then age", async () => {
    const c = fakeClient({ rows: [] });
    await data.listBoard(c, U1);
    const ops = c.calls.reads[0].ops.filter((o) => o[0] === "order").map((o) => [o[1], o[2]]);
    assert.deepEqual(ops, [["urgency_rank", { ascending: true }], ["due_on", { ascending: true, nullsFirst: false }], ["created_at", { ascending: true }]]);
  });
  test("fair share is sorted by name and carries counts only", async () => {
    const c = fakeClient({ rows: [{ user_id: U2, display_name: "Ben", completed_30d: 3 }, { user_id: U1, display_name: "Ana", completed_30d: 1 }] });
    assert.deepEqual(await data.getFairShare(c, U1), [{ userId: U1, displayName: "Ana", completed30d: 1 }, { userId: U2, displayName: "Ben", completed30d: 3 }]);
  });
});

describe("pros (ADR 0006)", () => {
  const row = { chore_id: U1, household_id: U2, place_id: "ChIJabc_-123", saved_by: U3, saved_at: "2026-12-10T10:00:00Z" };
  test("isZip and isPlaceId mirror the database checks", () => {
    for (const z of ["94110", " 94110 "]) assert.equal(data.isZip(z), true, z);
    for (const z of ["9411", "94110-1234", "abcde", "", null, 94110]) assert.equal(data.isZip(z), false, String(z));
    for (const p of ["ChIJabc_-123", "a", "x".repeat(512)]) assert.equal(data.isPlaceId(p), true, p);
    for (const p of ["", "x".repeat(513), "has space", "a/b", "a;b", null]) assert.equal(data.isPlaceId(p), false, String(p));
  });
  test("setHouseholdZip sends the RPC arguments; null clears; a bad id is refused locally", async () => {
    const c = fakeClient({ rpcData: {} });
    await data.setHouseholdZip(c, { householdId: U1, zip: "94110" });
    await data.setHouseholdZip(c, { householdId: U1, zip: null });
    assert.deepEqual(c.calls.rpc, [
      { fn: "set_household_zip", args: { p_household_id: U1, p_zip: "94110" } },
      { fn: "set_household_zip", args: { p_household_id: U1, p_zip: null } }]);
    await assert.rejects(() => data.setHouseholdZip(c, { householdId: "nope", zip: "94110" }), TypeError);
  });
  test("getChorePro returns the row only (no business details), or null", async () => {
    assert.deepEqual(await data.getChorePro(fakeClient({ rows: [row] }), U1),
      { choreId: U1, householdId: U2, placeId: "ChIJabc_-123", savedBy: U3, savedAt: "2026-12-10T10:00:00Z" });
    assert.equal(await data.getChorePro(fakeClient({ rows: [] }), U1), null);
    const c = fakeClient({ rows: [row] });
    await data.getChorePro(c, U1);
    assert.equal(c.calls.reads[0].table, "chore_pros");
    assert.equal(c.calls.reads[0].cols, "chore_id, household_id, place_id, saved_by, saved_at");
  });
  test("saveChorePro and removeChorePro call the RPCs; a database error becomes its DataError code", async () => {
    const c = fakeClient({ rpcData: row });
    assert.equal((await data.saveChorePro(c, { choreId: U1, placeId: "ChIJabc_-123" })).placeId, "ChIJabc_-123");
    await data.removeChorePro(c, U1);
    assert.deepEqual(c.calls.rpc.map((x) => x.fn), ["save_chore_pro", "remove_chore_pro"]);
    const bad = { rpc: async () => ({ data: null, error: { message: "bad_state", code: "P0001" } }), from: () => ({}) };
    await assert.rejects(() => data.removeChorePro(bad, U1), (e) => e.code === "bad_state");
  });
  test("getMyHousehold carries the zip (null when unset)", async () => {
    const base = { household_id: U1, name: "n", timezone: "UTC", my_role: "owner", my_display_name: "A", member_count: 1, has_chores: false };
    assert.equal((await data.getMyHousehold(fakeClient({ rows: [{ ...base, zip: "94110" }] }))).zip, "94110");
    assert.equal((await data.getMyHousehold(fakeClient({ rows: [{ ...base, zip: null }] }))).zip, null);
  });
});
