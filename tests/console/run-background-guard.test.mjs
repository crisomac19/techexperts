// POST /api/console/run: Netlify answers 202 to everyone before the background handler runs, so the guard inside the REAL default
// export of netlify/functions-console/run-background.mjs is the only gate. Invoked with no token, a non-admin token, an aal1 admin
// or a wrong Origin, it must refuse and do no work: no Blobs operation at all (not even the sweep), no Claude call, no GitHub call,
// no job event. A positive control shows the same harness does see work when the caller is a valid admin.
// Real guard (netlify/lib/auth/index.mjs, real supabase-js) against Quinn's Supabase mock; Blobs replaced by a recording store.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startSupabaseMock, SEED_IDS } from "../mocks/supabase.mjs";
import { startAnthropicMock } from "../mocks/anthropic.mjs";
import { memoryStore, githubStub } from "./helpers.mjs";

const ops = [];
const stores = new Map();
function recordingStore(name) {
  const base = memoryStore();
  const wrap = (op) => (...a) => { ops.push(`${name}.${op}`); return base[op].call(base, ...a); };
  return { data: base.data, get: wrap("get"), getWithMetadata: wrap("getWithMetadata"), set: wrap("set"), delete: wrap("delete"), list: wrap("list") };
}
mock.module("@netlify/blobs", { namedExports: { getStore: ({ name }) => { if (!stores.has(name)) stores.set(name, recordingStore(name)); return stores.get(name); } } });

let supa, claude, ghServer, ghCalls = 0, run;
const ORIGIN = "http://localhost:8888";
const ENV_KEYS = ["URL", "CONTEXT", "CONSOLE_ENABLED", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "CONSOLE_ADMIN_USER_IDS", "ANTHROPIC_API_KEY", "DEV_ANTHROPIC_BASE_URL", "GITHUB_TOKEN", "DEV_GITHUB_API_URL"];
const saved = {};

before(async () => {
  supa = await startSupabaseMock({ port: 0 });
  claude = await startAnthropicMock({ port: 0 });
  const gh = githubStub({ files: { "docs/plan.md": "the plan\n" } });
  ghServer = http.createServer(async (req, res) => {
    ghCalls += 1;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await gh.fetchImpl(`http://127.0.0.1${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks).toString() : undefined });
    res.writeHead(r.status, { "content-type": "application/json" });
    res.end(await r.text());
  });
  await new Promise((r) => ghServer.listen(0, "127.0.0.1", r));
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  Object.assign(process.env, {
    URL: ORIGIN, CONTEXT: "dev", CONSOLE_ENABLED: "true", SUPABASE_URL: supa.url, SUPABASE_PUBLISHABLE_KEY: supa.publishableKey,
    CONSOLE_ADMIN_USER_IDS: SEED_IDS.admin, ANTHROPIC_API_KEY: "sk-" + "ant-dummy-for-tests", DEV_ANTHROPIC_BASE_URL: claude.url,
    GITHUB_TOKEN: "github_" + "pat_dummy_for_tests", DEV_GITHUB_API_URL: `http://127.0.0.1:${ghServer.address().port}`,
  });
  run = (await import("../../netlify/functions-console/run-background.mjs")).default;
});
after(async () => {
  for (const k of ENV_KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]));
  supa.close(); claude.close(); await new Promise((r) => ghServer.close(r));
});

const now = () => Math.floor(Date.now() / 1000);
async function mint(body) {
  const r = await fetch(`${supa.url}/__mock/mint`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await r.json()).access_token;
}
const aal2 = (user) => mint({ user, aal: "aal2", amr: [{ method: "totp", timestamp: now() }, { method: "password", timestamp: now() - 30 }] });
let n = 0;
const post = (headers = {}) => run(new Request(`${ORIGIN}/api/console/run`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", ...headers },
  body: JSON.stringify({ jobId: `${String(++n).padStart(8, "0")}-0000-4000-8000-000000000000`, agent: "orchestrator", messages: [{ role: "user", content: "please add a note" }] }),
}), {});
const work = () => ({ blobs: ops.length, claude: claude.requests().length, github: ghCalls });

test("the real background export refuses no token, a non-admin, an aal1 admin and a wrong Origin, and does no work", async () => {
  const cases = [
    ["no token", {}, 401],
    ["malformed token", { authorization: "Bearer not.a.jwt" }, 401],
    ["non-admin (role user, aal2)", { authorization: `Bearer ${await aal2("user")}` }, 403],
    ["admin at aal1", { authorization: `Bearer ${await mint({ user: "admin" })}` }, 403],
    ["admin, wrong Origin", { authorization: `Bearer ${await aal2("admin")}`, origin: "https://evil.example" }, 403],
    ["admin, cross-site", { authorization: `Bearer ${await aal2("admin")}`, "sec-fetch-site": "cross-site" }, 403],
  ];
  for (const [label, headers, status] of cases) {
    const r = await post(headers);
    assert.equal(r.status, status, label);
    assert.deepEqual(work(), { blobs: 0, claude: 0, github: 0 }, `${label}: no Blobs operation, no Claude or GitHub call`);
  }
  assert.equal(stores.get("console-jobs"), undefined, "the jobs store was never even opened");
});

test("positive control: a valid aal2 admin passes the guard, and the same harness sees the job events, the Claude call and GitHub", async () => {
  const r = await post({ authorization: `Bearer ${await aal2("admin")}` });
  assert.equal(r.status, 202);
  const w = work();
  assert.ok(w.blobs > 0 && w.claude > 0 && w.github > 0, JSON.stringify(w));
  const jobs = stores.get("console-jobs");
  const events = [...jobs.data.keys()].filter((k) => /\/\d{4}$/.test(k)).sort().map((k) => JSON.parse(jobs.data.get(k).value).type);
  assert.equal(events[0], "start");
  assert.equal(events.at(-1), "done", events.join(","));
});
