// The browser's two calls to /api/pros/* (card P7): Bearer token, JSON body, 12 s limit, error codes kept, nothing stored on the device.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { callPros, searchPros, getSavedPro, ProsError, TIMEOUT_MS } from "../../site/app/js/lib/pros-api.mjs";

const auth = (token = "tok-123") => ({ getAccessToken: async () => token });
const resp = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k] ?? null }, json: async () => { if (body === undefined) throw new Error("no json"); return body; } });
const seen = () => { const calls = []; return { calls, fetchImpl: async (url, init) => { calls.push({ url, init }); return seen.next(url, init); } }; };

test("a search posts the job, the trade and the details with the access token, and nothing else", async () => {
  const s = seen(); seen.next = () => resp(200, { results: [{ place_id: "p1" }] });
  const out = await searchPros(auth(), { choreId: "c1", trade: "plumber", details: "water heater" }, { fetchImpl: s.fetchImpl });
  assert.deepEqual(out, [{ place_id: "p1" }]);
  const { url, init } = s.calls[0];
  assert.equal(url, "/api/pros/search"); assert.equal(init.method, "POST"); assert.equal(init.cache, "no-store");
  assert.equal(init.headers.Authorization, "Bearer tok-123");
  assert.deepEqual(JSON.parse(init.body), { chore_id: "c1", trade: "plumber", details: "water heater" });
});
test("empty details are not sent; a ZIP or place ID is never part of a search body", async () => {
  const s = seen(); seen.next = () => resp(200, { results: [] });
  await searchPros(auth(), { choreId: "c1", trade: "hvac", details: "" }, { fetchImpl: s.fetchImpl });
  assert.deepEqual(Object.keys(JSON.parse(s.calls[0].init.body)).sort(), ["chore_id", "trade"]);
});
test("the saved pro call sends only the job id", async () => {
  const s = seen(); seen.next = () => resp(200, { pro: { place_id: "p1", name: "Example Plumbing 1" } });
  assert.equal((await getSavedPro(auth(), "c1", { fetchImpl: s.fetchImpl })).name, "Example Plumbing 1");
  assert.equal(s.calls[0].url, "/api/pros/saved");
  assert.deepEqual(JSON.parse(s.calls[0].init.body), { chore_id: "c1" });
});
test("no token means unauthorized before any request", async () => {
  const s = seen(); seen.next = () => resp(200, { results: [] });
  await assert.rejects(searchPros(auth(null), { choreId: "c", trade: "plumber" }, { fetchImpl: s.fetchImpl }), (e) => e instanceof ProsError && e.code === "unauthorized");
  assert.equal(s.calls.length, 0);
});
test("error answers keep the code, the reason and the wait", async () => {
  const s = seen();
  seen.next = () => resp(429, { error: "rate_limited", retry_after_seconds: 1834 });
  await assert.rejects(callPros(auth(), "/api/pros/search", {}, { fetchImpl: s.fetchImpl }), (e) => e.code === "rate_limited" && e.retryAfter === 1834 && e.status === 429);
  seen.next = () => resp(500, { error: "server_error", reason: "not_configured" });
  await assert.rejects(callPros(auth(), "/x", {}, { fetchImpl: s.fetchImpl }), (e) => e.code === "server_error" && e.reason === "not_configured");
  seen.next = () => resp(429, { error: "rate_limited" }, { "Retry-After": "90" });
  await assert.rejects(callPros(auth(), "/x", {}, { fetchImpl: s.fetchImpl }), (e) => e.retryAfter === 90);
  seen.next = () => resp(502, undefined);
  await assert.rejects(callPros(auth(), "/x", {}, { fetchImpl: s.fetchImpl }), (e) => e.code === "server_error" && e.status === 502);
});
test("a network failure is `network`; an answer too slow is `timeout` (the limit is 12 s)", async () => {
  assert.equal(TIMEOUT_MS, 12000);
  await assert.rejects(callPros(auth(), "/x", {}, { fetchImpl: async () => { throw new TypeError("fetch failed"); } }), (e) => e.code === "network");
  await assert.rejects(callPros(auth(), "/x", {}, { timeoutMs: 20, fetchImpl: (u, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")))) }), (e) => e.code === "timeout");
});
test("an answer of the wrong shape is an upstream error, not a crash", async () => {
  const s = seen(); seen.next = () => resp(200, { nope: 1 });
  await assert.rejects(searchPros(auth(), { choreId: "c", trade: "plumber" }, { fetchImpl: s.fetchImpl }), (e) => e.code === "upstream_error");
  await assert.rejects(getSavedPro(auth(), "c", { fetchImpl: s.fetchImpl }), (e) => e.code === "upstream_error");
});

test("Google data never touches the device: no storage in the pros modules, no /api/ response in the service worker cache", () => {
  const root = new URL("../../site/app/", import.meta.url);
  for (const f of ["js/pages/pros.mjs", "js/lib/pros-api.mjs", "js/components/saved-pro.mjs", "js/components/pro-parts.mjs", "js/lib/pros-model.mjs"]) {
    assert.doesNotMatch(fs.readFileSync(new URL(f, root), "utf8").replace(/\/\/.*$/gm, ""), /localStorage|sessionStorage|indexedDB|caches\.|visibilitychange/, f);
  }
  const sw = fs.readFileSync(new URL("sw.js", root), "utf8");
  assert.match(sw, /startsWith\("\/api\/"\)\) return;/);
  assert.match(sw, /const VERSION = "2\.3\.0"/);
  assert.match(sw, /"\/app\/job\/pros\/"/);
  assert.match(sw, /"\/app\/css\/pros\.css"/);
  assert.doesNotMatch(sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];", sw.indexOf("const PRECACHE"))), /\/api\//); // nothing from /api/ is ever precached
});
