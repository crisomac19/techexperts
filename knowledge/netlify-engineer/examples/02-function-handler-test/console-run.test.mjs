// Call the function's default export directly with a web Request: no Netlify CLI needed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import handler, { config, deps } from "./console-run.mjs";

const ENV = { ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "y", SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_dummy", URL: "https://hearthlist.example" };
const post = (body) => new Request("https://hearthlist.example/api/console/run", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
let started;
beforeEach(() => {
  started = [];
  deps.env = { ...ENV };
  deps.checkAdmin = async () => null;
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

test("not an admin -> 401 or 403 from the guard; bad JSON / empty task -> 400; worker not started", async () => {
  deps.checkAdmin = async () => new Response("{}", { status: 401 });
  assert.equal((await handler(post({ task: "x" }), {})).status, 401);
  deps.checkAdmin = async () => new Response("{}", { status: 403 });
  assert.equal((await handler(post({ task: "x" }), {})).status, 403);
  deps.checkAdmin = async () => null;
  assert.equal((await handler(post("{not json"), {})).status, 400);
  assert.equal((await handler(post({ task: "   " }), {})).status, 400);
  assert.equal((await handler(post({ task: "x".repeat(4001) }), {})).status, 400);
  assert.equal(started.length, 0);
});
