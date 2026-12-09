// The browser's /api/notify call and the pending list (ADR 0007 section 2): keepalive, only ids in the body, one re-send within 10 minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createNotifyApi, PENDING_KEY, WINDOW_MS, MAX_ENTRIES } from "../../site/app/js/lib/notify-api.mjs";

const C1 = "11111111-1111-4111-8111-111111111111", C2 = "22222222-2222-4222-8222-222222222222";
const mem = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const setup = (answers = [200], opts = {}) => {
  const storage = mem(), calls = []; let t = 1_000_000, i = 0;
  const api = createNotifyApi({
    getToken: async () => "tok", isLive: () => true, storage, now: () => t, isOnline: () => opts.online ?? true,
    fetchImpl: async (url, init) => { calls.push({ url, init }); const a = answers[Math.min(i++, answers.length - 1)]; if (a === "net") throw new TypeError("network"); return { status: a }; },
  });
  return { api, storage, calls, tick: (ms) => { t += ms; } };
};
const pending = (s) => JSON.parse(s.storage.getItem(PENDING_KEY) ?? "[]");

test("sends the job id and the event name only, with keepalive and the access token, then clears the entry", async () => {
  const s = setup([200]);
  assert.equal(await s.api.notifyAfter({ choreId: C1, event: "done" }), "answered");
  const { url, init } = s.calls[0];
  assert.equal(url, "/api/notify"); assert.equal(init.method, "POST"); assert.equal(init.keepalive, true);
  assert.equal(init.headers.Authorization, "Bearer tok");
  assert.deepEqual(JSON.parse(init.body), { chore_id: C1, event: "done" });
  assert.equal(s.storage.getItem(PENDING_KEY), null);
});
test("the entry is written before the request is made (closing the app right after the tap still leaves it)", async () => {
  const s = setup([200]);
  const p = s.api.notifyAfter({ choreId: C1, event: "assigned" });
  assert.equal(pending(s).length, 1); // synchronous
  await p;
});
test("every HTTP answer except 502 and 504 drops the entry", async () => {
  for (const code of [200, 400, 401, 404, 409, 429, 500, 503]) {
    const s = setup([code]); await s.api.notifyAfter({ choreId: C1, event: "done" });
    assert.equal(pending(s).length, 0, String(code));
  }
  for (const code of [502, 504, "net"]) {
    const s = setup([code]); await s.api.notifyAfter({ choreId: C1, event: "done" });
    assert.equal(pending(s).length, 1, String(code));
  }
});
test("a bad id or event, or a feature that is not live, sends nothing", async () => {
  const s = setup(); assert.equal(await s.api.notifyAfter({ choreId: "nope", event: "done" }), "skipped"); assert.equal(await s.api.notifyAfter({ choreId: C1, event: "claimed" }), "skipped");
  assert.equal(s.calls.length, 0);
  const off = createNotifyApi({ isLive: () => false, storage: mem(), fetchImpl: async () => assert.fail("no call") });
  assert.equal(await off.notifyAfter({ choreId: C1, event: "done" }), "skipped");
});
test("next load: a kept entry younger than 10 minutes is re-sent once, then dropped even if it fails again", async () => {
  const s = setup([504, "net"]);
  await s.api.notifyAfter({ choreId: C1, event: "done" });
  s.tick(60_000);
  assert.equal(await s.api.resendPending(), 1);
  assert.equal(s.calls.length, 2);
  assert.equal(pending(s).length, 0);
  assert.equal(await s.api.resendPending(), 0);
  assert.equal(s.calls.length, 2);
});
test("an entry older than 10 minutes is dropped without a call", async () => {
  const s = setup([504]);
  await s.api.notifyAfter({ choreId: C1, event: "done" });
  s.tick(WINDOW_MS + 1);
  assert.equal(await s.api.resendPending(), 0);
  assert.equal(s.calls.length, 1); assert.equal(pending(s).length, 0);
});
test("offline: the re-send waits for the online event and is not counted as the one retry", async () => {
  const s = setup([504, 200], { online: false });
  await s.api.notifyAfter({ choreId: C1, event: "done" });
  assert.equal(await s.api.resendPending(), 0); assert.equal(pending(s)[0].tries, 1);
  const online = createNotifyApi({ getToken: async () => "tok", isLive: () => true, storage: s.storage, now: () => 1_000_000 + 1000, fetchImpl: async () => ({ status: 200 }) });
  assert.equal(await online.resendPending(), 1); assert.equal(pending(s).length, 0);
});
test("at most 10 entries are kept; the same job and event is one entry", async () => {
  const s = setup(["net"]);
  for (let i = 0; i < MAX_ENTRIES + 3; i++) await s.api.notifyAfter({ choreId: `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, event: "done" });
  assert.equal(pending(s).length, MAX_ENTRIES);
  const t = setup(["net"]); await t.api.notifyAfter({ choreId: C2, event: "done" }); await t.api.notifyAfter({ choreId: C2, event: "done" });
  assert.equal(pending(t).length, 1);
});
test("the pending key is cleared by the sign-out cleanup's hl.data. prefix", () => { assert.ok(PENDING_KEY.startsWith("hl.data.")); });
