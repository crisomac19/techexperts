// The console end to end with nothing faked inside netlify/: the REAL default exports of netlify/functions-console/*, the real
// guard (netlify/lib/auth/index.mjs with @supabase/supabase-js), real @netlify/blobs against its own BlobsServer, and Quinn's three
// mocks in-process on free 127.0.0.1 ports. Env as the local runner sets it (CONTEXT=dev, URL=http://localhost:8888, dummy keys).
// This stands in for `tests/local/run.mjs console` when port 8888 is taken; it does not exercise netlify dev's routing.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import { startSupabaseMock } from "../mocks/supabase.mjs";
import { startAnthropicMock } from "../mocks/anthropic.mjs";
import { startGithubMock } from "../mocks/github.mjs";
import { ROOT, assertConsoleHeaders } from "./helpers.mjs";

const ORIGIN = "http://localhost:8888";
const FN = (n) => import(pathToFileURL(path.join(ROOT, "netlify/functions-console", n)).href).then((m) => m.default);
let sb, claude, gh, blobs, dir, savedEnv;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "console-blobs-"));
  blobs = new BlobsServer({ directory: dir, token: "local-blobs-token", port: 0 });
  const { port } = await blobs.start();
  setEnvironmentContext({ siteID: "local-site", token: "local-blobs-token", edgeURL: `http://127.0.0.1:${port}`, uncachedEdgeURL: `http://127.0.0.1:${port}` });
  [sb, claude, gh] = await Promise.all([startSupabaseMock({ port: 0 }), startAnthropicMock({ port: 0 }), startGithubMock({ root: ROOT, port: 0 })]);
  savedEnv = { ...process.env };
  Object.assign(process.env, {
    CONTEXT: "dev", URL: ORIGIN, CONSOLE_ENABLED: "true", SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: sb.publishableKey,
    CONSOLE_ADMIN_USER_IDS: sb.seed.users.admin.id, ANTHROPIC_API_KEY: "sk-" + "ant-local-dummy", GITHUB_TOKEN: "github_" + "pat_local_dummy",
    DEV_ANTHROPIC_BASE_URL: claude.url, DEV_GITHUB_API_URL: gh.url,
  });
});
after(async () => {
  for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
  Object.assign(process.env, savedEnv);
  await Promise.all([sb?.close(), claude?.close(), gh?.close(), blobs?.stop()]);
  await rm(dir, { recursive: true, force: true });
});

const mint = async (body) => (await (await fetch(`${sb.url}/__mock/mint`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()).access_token;
const now = () => Math.floor(Date.now() / 1000);
const adminToken = (totpAgo = 10) => mint({ user: "admin", aal: "aal2", amr: [{ method: "totp", timestamp: now() - totpAgo }, { method: "password", timestamp: now() - 120 }] });
const call = async (file, p, { method = "GET", token, body } = {}) => (await FN(file))(new Request(`${ORIGIN}${p}`, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: { "sec-fetch-site": "same-origin", ...(method !== "GET" ? { origin: ORIGIN, "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
}), {});

test("local stack: config, agents, chat -> proposal, hash, Approve -> commit on the GitHub mock; run + jobs", async () => {
  // config (public)
  const cfg = await call("config.mjs", "/api/console/config");
  assert.equal(cfg.status, 200);
  assert.deepEqual(await cfg.json(), { supabaseUrl: sb.url, publishableKey: sb.publishableKey });

  // aal1 gets mfa_required; aal2 admin gets the list
  const aal1 = await mint({ user: "admin" });
  const denied = await call("agents.mjs", "/api/console/agents", { token: aal1 });
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "forbidden", code: "mfa_required" });
  const token = await adminToken();
  const agents = await call("agents.mjs", "/api/console/agents", { token });
  assert.equal(agents.status, 200, await agents.clone().text());
  assertConsoleHeaders(assert, agents, "agents");
  assert.equal((await agents.json()).agents.length, 13);

  // A plain user is refused, even at aal2.
  const userTok = await mint({ user: "user", aal: "aal2", amr: [{ method: "totp", timestamp: now() }, { method: "password", timestamp: now() - 60 }] });
  assert.equal((await call("agents.mjs", "/api/console/agents", { token: userTok })).status, 403);

  // chat -> proposal (the Anthropic mock proposes docs/mock-note.md for "add")
  const chat = await call("chat.mjs", "/api/console/chat", { method: "POST", token, body: { agent: "orchestrator", messages: [{ role: "user", content: "please add a note" }] } });
  assert.equal(chat.status, 200);
  const events = (await chat.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const prop = events.find((e) => e.type === "proposal");
  assert.ok(prop, JSON.stringify(events));
  assert.equal(events.at(-1).type, "done");
  assert.equal(claude.requests()[0].model, "claude-opus-5-5");

  // the page's side: fetch, hash the canonical string, approve
  const got = await call("proposals.mjs", `/api/console/proposals/${prop.id}`, { token });
  const { canonical } = await got.json();
  const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical))).toString("hex");
  const list = await (await call("proposals.mjs", "/api/console/proposals", { token })).json();
  assert.equal(list.proposals[0].id, prop.id);

  // Approve with a stale TOTP: the guard refuses before the handler.
  const stale = await call("approve.mjs", `/api/console/proposals/${prop.id}/approve`, { method: "POST", token: await adminToken(400), body: { sha256: digest } });
  assert.equal(stale.status, 403);
  assert.deepEqual(await stale.json(), { error: "forbidden", code: "fresh_mfa_required" });

  const ok = await call("approve.mjs", `/api/console/proposals/${prop.id}/approve`, { method: "POST", token: await adminToken(), body: { sha256: digest } });
  assert.equal(ok.status, 200, await ok.clone().text());
  const res = await ok.json();
  const state = await (await fetch(`${gh.url}/__mock/commits`)).json();
  assert.equal(state.head, res.commit.sha);
  assert.deepEqual(state.commits.at(-1).files.map((f) => f.path), ["docs/mock-note.md"]);
  // A second Approve of the same proposal is refused (Blobs compare-and-set and status, real BlobsServer).
  const again = await call("approve.mjs", `/api/console/proposals/${prop.id}/approve`, { method: "POST", token: await adminToken(), body: { sha256: digest } });
  assert.equal(again.status, 409);

  // background run + polling
  const jobId = "9a9a9a9a-9a9a-4a9a-8a9a-9a9a9a9a9a9a";
  await call("run-background.mjs", "/api/console/run", { method: "POST", token, body: { jobId, agent: "ux-designer-apple-hig", messages: [{ role: "user", content: "hello" }] } });
  const poll = await (await call("jobs.mjs", `/api/console/jobs/${jobId}?after=-1`, { token })).json();
  assert.equal(poll.finished, true);
  assert.deepEqual(poll.events.map((e) => e.type), ["start", "progress", "text", "done"]);
  assert.match(poll.events[2].data.text, /claude-sonnet-5-5/);
});

test("local stack: Blobs create-only and compare-and-set behave as the console assumes on BlobsServer", async () => {
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name: "console-selftest", consistency: "strong" });
  assert.equal((await s.set("k", "1", { onlyIfNew: true })).modified, true);
  assert.equal((await s.set("k", "2", { onlyIfNew: true })).modified, false);
  assert.equal(await s.get("k"), "1");
  const { etag } = await s.getWithMetadata("k");
  assert.equal((await s.set("k", "3", { onlyIfMatch: etag })).modified, true);
  assert.equal((await s.set("k", "4", { onlyIfMatch: etag })).modified, false);
  assert.equal(await s.get("k"), "3");
});
