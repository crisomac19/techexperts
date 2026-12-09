// Job notifications, pure rules: device state, dismissal memory, offer eligibility, who gave me this job (flow spec notifications.md 4 and 5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceState, isDismissed, afterNotNow, afterFinal, createDismissStore, assignedToMeBy, movedAwayFromMe, offerVariant, cardAllowed, normalizePrefs, onVariant, shouldLoadSdk, DAY_MS } from "../../site/app/js/lib/push-model.mjs";

const base = { live: true, hasHousehold: true, ios: false, standalone: false, supported: true, permission: "default", linked: false };
test("device state: first match wins, in the spec's order", () => {
  assert.equal(deviceState({ ...base, live: false }), "hidden");
  assert.equal(deviceState({ ...base, hasHousehold: false }), "hidden");
  assert.equal(deviceState({ ...base, ios: true, permission: "denied" }), "ios");          // a browser tab on iPhone: Home Screen first, even if blocked
  assert.equal(deviceState({ ...base, ios: true, standalone: true, supported: false }), "unsupported-ios");
  assert.equal(deviceState({ ...base, supported: false }), "unsupported");
  assert.equal(deviceState({ ...base, permission: "denied", linked: true }), "blocked");
  assert.equal(deviceState({ ...base, permission: "granted", linked: true }), "on");
  assert.equal(deviceState({ ...base, permission: "granted", linked: false }), "off");     // granted but not linked to this account
  assert.equal(deviceState(base), "off");
});
test("both switches off gives the on-none variant", () => {
  assert.equal(onVariant({ pushAssigned: false, pushDone: false }), "on-none");
  assert.equal(onVariant({ pushAssigned: true, pushDone: false }), "on");
});
test("dismissal: first Not now hides for 90 days, the second is for good, Don't allow is for good", () => {
  const t0 = 1_000_000_000_000;
  assert.equal(isDismissed(null, t0), false);
  const one = afterNotNow(null, t0);
  assert.equal(isDismissed(one, t0 + 89 * DAY_MS), true);
  assert.equal(isDismissed(one, t0 + 91 * DAY_MS), false);
  const two = afterNotNow(one, t0 + 91 * DAY_MS);
  assert.equal(isDismissed(two, t0 + 5000 * DAY_MS), true);
  assert.equal(isDismissed(afterFinal(t0), t0 + 5000 * DAY_MS), true);
});
test("dismissal is stored per account, survives bad data, and never uses the hl.data. prefix", () => {
  const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const store = createDismissStore(storage);
  store.notNow("user-a", 5);
  assert.equal(store.get("user-a").count, 1);
  assert.equal(store.get("user-b"), null);
  store.never("user-b", 6);
  assert.equal(isDismissed(store.get("user-b"), 7), true);
  assert.ok([...mem.keys()].every((k) => k.startsWith("hl.push.dismiss.v1.") && !k.startsWith("hl.data.")));
  mem.set("hl.push.dismiss.v1.user-c", "{not json"); assert.equal(store.get("user-c"), null);
});
const ev = (event, actor_id, assignee_id, at, id) => ({ event, actor_id, assignee_id, created_at: at, id });
test("who gave me this job: only the newest assignment event counts, and only if another member made it", () => {
  const me = "me", ryan = "ryan";
  assert.deepEqual(assignedToMeBy([ev("created", ryan, null, "1", 1), ev("assigned", ryan, me, "2", 2)], me, me), { by: ryan });
  assert.deepEqual(assignedToMeBy([ev("created", ryan, me, "1", 1)], me, me), { by: ryan });
  assert.equal(assignedToMeBy([ev("assigned", ryan, me, "1", 1), ev("claimed", me, me, "2", 2)], me, me), null); // she took it herself since
  assert.equal(assignedToMeBy([ev("assigned", me, me, "1", 1)], me, me), null);
  assert.equal(assignedToMeBy([ev("assigned", ryan, me, "1", 1)], me, "someone-else"), null);
  assert.equal(assignedToMeBy(null, me, me), null);
});
test("moved away: I held it before and someone else holds it now", () => {
  assert.equal(movedAwayFromMe([ev("assigned", "ryan", "me", "1", 1), ev("assigned", "me", "sam", "2", 2)], "me", "sam"), true);
  assert.equal(movedAwayFromMe([ev("assigned", "ryan", "sam", "1", 1)], "me", "sam"), false);
  assert.equal(movedAwayFromMe([], "me", "me"), false);
});
test("offer variants: N1a only right after she assigned someone else; N1b for a job given to her, Open or Reopened", () => {
  const job = { created_by: "me", assignee_id: "ryan", status: "assigned" };
  assert.deepEqual(offerVariant({ job, me: "me", events: [], justAssignedTo: "ryan", nameOf: () => "Ryan" }), { variant: "assign", name: "Ryan" });
  assert.equal(offerVariant({ job, me: "me", events: [], justAssignedTo: null }), null);                    // not "just now": no card
  assert.equal(offerVariant({ job: { ...job, created_by: "sam" }, me: "me", events: [], justAssignedTo: "ryan" }), null); // only the creator
  const mine = { created_by: "ryan", assignee_id: "me", status: "open" };
  assert.deepEqual(offerVariant({ job: mine, me: "me", events: [ev("assigned", "ryan", "me", "1", 1)] }), { variant: "assigned" });
  assert.equal(offerVariant({ job: { ...mine, status: "in_progress" }, me: "me", events: [ev("assigned", "ryan", "me", "1", 1)] }), null);
  assert.equal(offerVariant({ job: { ...mine, status: "done" }, me: "me", events: [ev("assigned", "ryan", "me", "1", 1)] }), null);
});
test("a card shows only when off or iOS-in-a-tab, online and not dismissed", () => {
  assert.equal(cardAllowed({ state: "off", online: true, dismissed: false }), true);
  assert.equal(cardAllowed({ state: "ios", online: true, dismissed: false }), true);
  for (const state of ["on", "blocked", "unsupported", "unsupported-ios", "hidden"]) assert.equal(cardAllowed({ state, online: true, dismissed: false }), false, state);
  assert.equal(cardAllowed({ state: "off", online: false, dismissed: false }), false);
  assert.equal(cardAllowed({ state: "off", online: true, dismissed: true }), false);
});
test("the SDK is only wanted where push can be asked for or is on", () => {
  assert.equal(shouldLoadSdk({ state: "off", optedIn: false }), true);
  assert.equal(shouldLoadSdk({ state: "ios", optedIn: false }), false);
  assert.equal(shouldLoadSdk({ state: "blocked", optedIn: false }), false);
  assert.equal(shouldLoadSdk({ state: "hidden", optedIn: true }), true);
});
test("no row means both switches on; both snake_case and camelCase are read", () => {
  assert.deepEqual(normalizePrefs(null), { pushAssigned: true, pushDone: true });
  assert.deepEqual(normalizePrefs({ push_assigned: false, push_done: true }), { pushAssigned: false, pushDone: true });
  assert.deepEqual(normalizePrefs({ pushAssigned: true, pushDone: false }), { pushAssigned: true, pushDone: false });
});
