// The browser helpers in site/app/js/data/notify-prefs.mjs, against a fake supabase client (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { getNotificationPrefs, setNotificationPrefs, DEFAULT_NOTIFICATION_PREFS } from "../../site/app/js/data/notify-prefs.mjs";
import * as data from "../../site/app/js/data/index.mjs";

function fake({ row = null, rpcResult, rpcError, selectError } = {}) {
  const calls = { rpc: [], from: [] };
  return {
    calls,
    from(table) {
      calls.from.push(table);
      const b = { select: () => b, maybeSingle: async () => ({ data: row, error: selectError ?? null }) };
      return b;
    },
    rpc: async (fn, args) => { calls.rpc.push({ fn, args }); return { data: rpcResult ?? { push_assigned: args.p_push_assigned, push_done: args.p_push_done }, error: rpcError ?? null }; },
  };
}

test("no row means both on, and the default object is not shared", async () => {
  const p = await getNotificationPrefs(fake());
  assert.deepEqual(p, { pushAssigned: true, pushDone: true });
  p.pushDone = false;
  assert.equal(DEFAULT_NOTIFICATION_PREFS.pushDone, true);
});
test("a stored row is mapped to camelCase, from the notification_prefs table", async () => {
  const c = fake({ row: { push_assigned: false, push_done: true } });
  assert.deepEqual(await getNotificationPrefs(c), { pushAssigned: false, pushDone: true });
  assert.deepEqual(c.calls.from, ["notification_prefs"]);
});
test("both switches given: one rpc, no read", async () => {
  const c = fake();
  assert.deepEqual(await setNotificationPrefs(c, { pushAssigned: false, pushDone: false }), { pushAssigned: false, pushDone: false });
  assert.deepEqual(c.calls.rpc, [{ fn: "set_notification_prefs", args: { p_push_assigned: false, p_push_done: false } }]);
  assert.deepEqual(c.calls.from, []);
});
test("one switch given: the other keeps its current value (stored row, or on when there is none)", async () => {
  const stored = fake({ row: { push_assigned: false, push_done: true } });
  await setNotificationPrefs(stored, { pushDone: false });
  assert.deepEqual(stored.calls.rpc[0].args, { p_push_assigned: false, p_push_done: false });
  const none = fake();
  await setNotificationPrefs(none, { pushAssigned: false });
  assert.deepEqual(none.calls.rpc[0].args, { p_push_assigned: false, p_push_done: true });
});
test("non-booleans and an empty call are bad_input before any request", async () => {
  const c = fake();
  for (const bad of [{ pushDone: "no" }, { pushAssigned: null }, { pushAssigned: 0 }, {}, null]) {
    await assert.rejects(setNotificationPrefs(c, bad), (e) => e.code === "bad_input");
  }
  assert.deepEqual(c.calls.rpc, []);
});
test("database errors become DataError codes", async () => {
  await assert.rejects(setNotificationPrefs(fake({ rpcError: { message: "bad_input", code: "22023" } }), { pushDone: true, pushAssigned: true }), (e) => e.code === "bad_input");
  await assert.rejects(setNotificationPrefs(fake({ rpcError: { message: "x", code: "PGRST202" } }), { pushDone: true, pushAssigned: true }), (e) => e.code === "not_deployed");
  await assert.rejects(getNotificationPrefs(fake({ selectError: { message: "x", code: "42P01" } })), (e) => e.code === "not_deployed");
});
test("there is no browser wrapper for notify_begin, and a client is required", async () => {
  assert.equal(Object.keys(data).some((k) => /notifyBegin/i.test(k)), false);
  await assert.rejects(getNotificationPrefs(null), TypeError);
  await assert.rejects(setNotificationPrefs({}, { pushDone: true }), TypeError);
});
