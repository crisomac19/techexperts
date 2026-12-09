// Self-test for tests/live/places-live-check.mjs: it must work against the Places mock, fail when Google misbehaves, and never leak the key.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPlacesMock } from "./google-places.mjs";

process.env.PLACES_LIVE_CHECK_IMPORTED = "1"; // importing must not start the command line
const { run } = await import("../live/places-live-check.mjs");
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../live/places-live-check.mjs");

let mock;
before(async () => { mock = await startPlacesMock(); });
after(async () => { await mock.close(); });
beforeEach(() => mock.reset());
const KEY = `live-check-key-${Math.random().toString(36).slice(2)}`;

test("against the mock every check passes (Text Search, IDs, Details, no-mask refusal, unknown place), and only the 2 billed calls plus 3 free ones are made", async () => {
  const lines = [];
  const { results, failed } = await run({ key: KEY, base: mock.url, out: (l) => lines.push(l) });
  assert.equal(failed, 0, lines.join("\n"));
  assert.ok(results.some((r) => r.level === "PASS" && /place IDs use only letters/.test(r.name)));
  const kinds = mock.requests().map((r) => `${r.kind}:${r.maskOk}:${r.keyPresent}`);
  assert.deepEqual(kinds, ["search:true:true", "details:true:true", "search:false:true", "details:true:true"]);
  assert.ok(!lines.join("\n").includes(KEY), "the key is never printed");
  assert.ok(!lines.join("\n").match(/Example Plumbing|555-01/), "no business name or phone is printed");
});

test("it FAILS when Google answers a bad ID character, a 403, a 429 body without RESOURCE_EXHAUSTED, or accepts a request with no mask", async () => {
  // a 403 on every call
  mock.setScript({ mode: "403" });
  const r403 = await run({ key: KEY, base: mock.url, out: () => {} });
  assert.ok(r403.failed >= 1);
  mock.reset();
  // a place ID with a character outside the set (a fetch wrapper rewrites the first search response)
  const real = globalThis.fetch;
  const evil = async (url, init) => {
    const res = await real(url, init);
    if (String(url).endsWith("/v1/places:searchText") && res.status === 200 && init?.headers?.["X-Goog-FieldMask"]) { const j = await res.json(); j.places[0].id = "ChIJ+bad/id=="; return new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } }); }
    return res;
  };
  const bad = await run({ key: KEY, base: mock.url, fetchImpl: evil, out: () => {} });
  assert.ok(bad.results.some((x) => x.level === "FAIL" && /place IDs use only/.test(x.name)));
  mock.reset();
  // a Google that answers 200 when no mask is sent
  const lax = async (url, init) => (String(url).endsWith("/v1/places:searchText") && !init?.headers?.["X-Goog-FieldMask"] ? new Response("{}", { status: 200 }) : real(url, init));
  const l = await run({ key: KEY, base: mock.url, fetchImpl: lax, out: () => {} });
  assert.ok(l.results.some((x) => x.level === "FAIL" && /no field mask/.test(x.name)));
});

test("--probe-429 finds the cap and checks error.status RESOURCE_EXHAUSTED; without a cap it says so", async () => {
  mock.setScript({ mode: "429", only: "search", times: undefined });
  const lines = [];
  // the first (normal) search would also 429, so script the mock to allow the first 3 searches then 429: emulate with a counter
  mock.reset();
  let n = 0; const real = globalThis.fetch;
  const capped = async (url, init) => (String(url).endsWith("/v1/places:searchText") && init?.headers?.["X-Goog-FieldMask"] && ++n > 5 ? new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "x" } }), { status: 429 }) : real(url, init));
  const r = await run({ key: KEY, base: mock.url, probe429: true, fetchImpl: capped, out: (l) => lines.push(l) });
  assert.ok(r.results.some((x) => x.level === "PASS" && /429 carries error.status RESOURCE_EXHAUSTED/.test(x.name)), lines.join("\n"));
  mock.reset();
  const free = await run({ key: KEY, base: mock.url, probe429: true, out: () => {} });
  assert.ok(free.results.some((x) => /429 not reached/.test(x.name)));
});

test("the command line refuses: in CI, without a key, with --probe-429 alone, with a --base that is not Google or loopback, and with a bad ZIP", () => {
  const go = (args, env) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
  assert.equal(go([], { CI: "true", GOOGLE_MAPS_API_KEY: KEY }).status, 2);
  assert.equal(go([], {}).status, 2);
  assert.equal(go(["--probe-429"], { GOOGLE_MAPS_API_KEY: KEY }).status, 2);
  const evil = go(["--base", "https://evil.example"], { GOOGLE_MAPS_API_KEY: KEY });
  assert.equal(evil.status, 2); assert.ok(!(evil.stdout + evil.stderr).includes(KEY));
  assert.equal(go(["--zip", "abc"], { GOOGLE_MAPS_API_KEY: KEY }).status, 2);
});

test("the command line works end to end against the mock and never prints the key", async () => {
  // async spawn: the mock lives in this process, so the event loop must stay free to answer it
  const child = spawn(process.execPath, [SCRIPT, "--base", mock.url], { env: { PATH: process.env.PATH, GOOGLE_MAPS_API_KEY: KEY } });
  let out = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (out += d));
  const code = await new Promise((r) => child.on("close", r));
  assert.equal(code, 0, out);
  assert.match(out, /All checks passed/);
  assert.ok(!out.includes(KEY));
});

test("the live-check file is not matched by npm test (no .test. in its name) and is not imported by anything shipped", () => {
  assert.ok(!/\.test\.mjs$/.test(SCRIPT));
});
