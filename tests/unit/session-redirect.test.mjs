// requireSession and watchSession keep the query string through a login (v2 job board fix batch, Iris item):
// /app/job/?id=... and /app/start/?join=1 must come back after the person logs in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { requireSession, watchSession, loginUrl } from "../../site/app/js/core/session.mjs";

function fakeBrowser(pathname, search) {
  const store = new Map();
  const mk = () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
  const replaced = [];
  globalThis.location = { pathname, search, replace: (u) => replaced.push(u) };
  globalThis.sessionStorage = mk();
  globalThis.localStorage = mk();
  return { replaced, store };
}
const JOB = "/app/job/", Q = "?id=2c0d7a5e-1f3b-4c1e-9f33-0a1b2c3d4e5f";

test("requireSession sends a signed-out visitor to login with the path AND the query as next", async () => {
  const { replaced } = fakeBrowser(JOB, Q);
  const ok = await requireSession({ hasStoredSession: () => false, isSignedIn: async () => false });
  assert.equal(ok, false);
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0], `/app/login/?next=${encodeURIComponent(JOB + Q)}`);
  assert.equal(new URL(replaced[0], "https://x.test").searchParams.get("next"), JOB + Q);
});

test("requireSession keeps /app/start/?join=1", async () => {
  const { replaced } = fakeBrowser("/app/start/", "?join=1");
  await requireSession({ hasStoredSession: () => false, isSignedIn: async () => false });
  assert.equal(new URL(replaced[0], "https://x.test").searchParams.get("next"), "/app/start/?join=1");
});

test("requireSession with no query still works, and a dead session drops the board cache and sets the expired flash", async () => {
  const { replaced, store } = fakeBrowser("/app/household/", "");
  store.set("hl.data.board.v1", "{}");
  await requireSession({ hasStoredSession: () => true, isSignedIn: async () => false });
  assert.equal(replaced[0], `/app/login/?next=${encodeURIComponent("/app/household/")}`);
  assert.equal(store.get("hl.flash"), "expired");
  assert.equal(store.has("hl.data.board.v1"), false);
});

test("watchSession: a SIGNED_OUT event while a screen is open keeps the query string and drops the board cache", () => {
  const { replaced, store } = fakeBrowser(JOB, Q);
  store.set("hl.data.board.v1", "{}");
  let cb; watchSession({ onAuthChange: (f) => { cb = f; } });
  cb("TOKEN_REFRESHED"); assert.equal(replaced.length, 0);
  cb("SIGNED_OUT");
  assert.equal(new URL(replaced[0], "https://x.test").searchParams.get("next"), JOB + Q);
  assert.equal(store.has("hl.data.board.v1"), false);
});

test("loginUrl still refuses an off-site next", () => {
  assert.equal(loginUrl("https://evil.example/"), `/app/login/?next=${encodeURIComponent("/app/")}`);
});

test("F-1: a dead session at cold start clears every Ask Tim chat in this tab and leaves the invite carry", async () => {
  const { store } = fakeBrowser("/app/tim/", "");
  store.set("hl.tim.v1.general", "{}"); store.set("hl.tim.v1.job.x", "{}"); store.set("hl.carry.invite", "abc");
  await requireSession({ hasStoredSession: () => true, isSignedIn: async () => false });
  assert.equal(store.has("hl.tim.v1.general"), false); assert.equal(store.has("hl.tim.v1.job.x"), false);
  assert.equal(store.get("hl.carry.invite"), "abc"); // the invite carry survives, as before
});
