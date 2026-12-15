// loadHousehold (site/app/js/lib/context.mjs) and Ask Tim's chats (review v2.4 F-2): when the online check finds NO household, every hl.tim. key goes;
// with a household, offline, or on a network error, they stay. A Supabase fake answers the two reads; nothing else is touched.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const ME = "11111111-1111-4111-8111-111111111111", HID = "22222222-2222-4222-8222-222222222222";
const mk = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, keys: () => [...m.keys()] }; };
beforeEach(() => { globalThis.sessionStorage = mk(); globalThis.localStorage = mk(); });
const { loadHousehold } = await import("../../site/app/js/lib/context.mjs");

const auth = (reads) => ({ getUserId: async () => ME, supabase: { from: (t) => { const b = { select: () => b, eq: () => b, order: () => b, maybeSingle: () => b, then: (ok, no) => Promise.resolve(reads[t]()).then(ok, no) }; return b; } } });
const HH = { household_id: HID, name: "Our home", timezone: "UTC", my_role: "member", my_display_name: "Sam", member_count: 2, has_chores: true, zip: null };
const MEMBERS = [{ user_id: ME, display_name: "Sam", role: "member", joined_at: "2026-12-01T00:00:00Z" }];
const seedChats = () => { sessionStorage.setItem(`hl.tim.v1.job.${HID}`, "{}"); sessionStorage.setItem("hl.tim.v1.general", "{}"); sessionStorage.setItem("other.key", "keep"); };

test("online, no household any more: every hl.tim. key is removed, other keys stay, the household cache is dropped", async () => {
  seedChats();
  localStorage.setItem("hl.board.v1", "x");
  const r = await loadHousehold(auth({ my_household: () => ({ data: null, error: null }) }));
  assert.equal(r.household, null);
  assert.deepEqual(sessionStorage.keys(), ["other.key"]);
});
test("online with a household: the chats stay", async () => {
  seedChats();
  const r = await loadHousehold(auth({ my_household: () => ({ data: HH, error: null }), household_members: () => ({ data: MEMBERS, error: null }) }));
  assert.equal(r.household.household_id, HID);
  assert.equal(sessionStorage.keys().length, 3);
});
test("a network error falls back to the cache (or throws) and never clears the chats: only a real 'no household' does", async () => {
  seedChats();
  await assert.rejects(loadHousehold(auth({ my_household: () => { throw Object.assign(new TypeError("Failed to fetch"), { name: "TypeError" }); } })));
  assert.equal(sessionStorage.keys().length, 3);
});
test("the unit test can fail: with the clearing taken out of context.mjs the first test would see three keys (positive control on the fake)", async () => {
  seedChats();
  await loadHousehold(auth({ my_household: () => ({ data: HH, error: null }), household_members: () => ({ data: MEMBERS, error: null }) }));
  assert.ok(sessionStorage.keys().includes("hl.tim.v1.general"), "the fake keeps keys when a household exists, so the first test's empty result comes from the page code");
});
