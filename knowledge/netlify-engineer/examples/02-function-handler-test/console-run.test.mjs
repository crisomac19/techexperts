// Call the function's default export directly with a web Request: no Netlify CLI needed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import handler, { config, deps } from "./console-run.mjs";

const ENV = { ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "y", CONSOLE_SESSION_SECRET: "z", URL: "https://hearthlist.example" };
const post = (body) => new Request("https://hearthlist.example/api/console/run", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
let started;
beforeEach(() => {
  started = [];
  deps.env = { ...ENV };
  deps.checkSession = async () => true;
  deps.startBackground = async (url, body) => { started.push({ url, body }); return new Response(null, { status: 202 }); };
});

test("config declares path and method", () => {
  assert.deepEqual(config, { path: "/api/console/run", method: "POST" });
});

test("valid request starts the background worker and returns 202 + runId", async () => {
  const res = await handler(post({ task: "Fix the jobs heading" }), {});
  assert.equal(res.status, 202);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { runId, poll } = await res.json();
  assert.match(runId, /^[0-9a-f-]{36}$/);
  assert.equal(poll, `/api/console/runs/${runId}`);
  assert.deepEqual(started, [{ url: "https://hearthlist.example/api/console/worker", body: { runId, task: "Fix the jobs heading" } }]);
});

test("missing env var fails closed and logs only the name", async (t) => {
  delete deps.env.GITHUB_TOKEN;
  const logs = [];
  t.mock.method(console, "error", (m) => logs.push(m));
  const res = await handler(post({ task: "x" }), {});
  assert.equal(res.status, 500);
  assert.deepEqual(logs, ["console-run: missing env vars: GITHUB_TOKEN"]);
  assert.equal(started.length, 0);
});

test("no session -> 401; bad JSON / empty task -> 400; worker not started", async () => {
  deps.checkSession = async () => false;
  assert.equal((await handler(post({ task: "x" }), {})).status, 401);
  deps.checkSession = async () => true;
  assert.equal((await handler(post("{not json"), {})).status, 400);
  assert.equal((await handler(post({ task: "   " }), {})).status, 400);
  assert.equal((await handler(post({ task: "x".repeat(4001) }), {})).status, 400);
  assert.equal(started.length, 0);
});
