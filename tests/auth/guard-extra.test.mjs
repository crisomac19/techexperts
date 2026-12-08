import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { devBaseUrl, supabaseUrlOk } from "../../netlify/lib/auth/dev-override.mjs";
import { createGuard, guardInfo } from "../../netlify/lib/auth/guard-core.mjs";
import { checkConsoleDir } from "./helpers/check-runtime.mjs";
import { checkConsoleFile } from "./helpers/check-wrappers.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const exists = (p) => stat(p).then(() => true, () => false);

// ---- dev-override ------------------------------------------------------------------------------------------------
test("devBaseUrl: only CONTEXT=dev plus a 127.0.0.1 or localhost host; everything else is undefined with one value-free log line", () => {
  const run = (env, name = "DEV_ANTHROPIC_BASE_URL") => { const logs = []; const v = devBaseUrl(name, { env, log: (m) => logs.push(m) }); return { v, logs }; };
  assert.equal(run({ CONTEXT: "dev", DEV_ANTHROPIC_BASE_URL: "http://127.0.0.1:54322" }).v, "http://127.0.0.1:54322");
  assert.equal(run({ CONTEXT: "dev", DEV_GITHUB_API_URL: "http://localhost:54323/" }, "DEV_GITHUB_API_URL").v, "http://localhost:54323");
  assert.equal(run({ CONTEXT: "dev", DEV_SUPABASE_URL: "http://127.0.0.1:54321" }, "DEV_SUPABASE_URL").v, "http://127.0.0.1:54321");
  const bad = ["https://api.anthropic.com", "http://evil.example", "http://127.0.0.1@evil.example", "http://localhost.evil.example", "http://127.0.0.1.evil.example",
    "http://[::1]:1", "ftp://127.0.0.1", "http://user:pw@127.0.0.1", "http://127.0.0.1:1/?x=1", "http://127.0.0.1:1/#x", "not a url", "http://0.0.0.0:1"];
  for (const value of bad) {
    const { v, logs } = run({ CONTEXT: "dev", DEV_ANTHROPIC_BASE_URL: value });
    assert.equal(v, undefined, value);
    assert.equal(logs.length, 1, value);
    assert.ok(!logs[0].includes(value) && !logs[0].includes("evil"), "the log line never holds the value");
  }
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", undefined]) {
    const { v, logs } = run({ CONTEXT, DEV_ANTHROPIC_BASE_URL: "http://127.0.0.1:54322" });
    assert.equal(v, undefined, String(CONTEXT));
    assert.equal(logs.length, 1);
  }
  assert.deepEqual(run({ CONTEXT: "dev" }), { v: undefined, logs: [] }, "unset: undefined, no log");
  assert.equal(run({ CONTEXT: "dev", ANTHROPIC_BASE_URL: "http://127.0.0.1:1" }, "ANTHROPIC_BASE_URL").v, undefined, "the SDK's own variable is never honoured");
});

test("supabaseUrlOk: https always; http only in CONTEXT=dev and only for loopback", () => {
  assert.equal(supabaseUrlOk("https://abc.supabase.co", { CONTEXT: "production" }), true);
  assert.equal(supabaseUrlOk("http://abc.supabase.co", { CONTEXT: "production" }), false);
  assert.equal(supabaseUrlOk("http://127.0.0.1:54321", { CONTEXT: "production" }), false);
  assert.equal(supabaseUrlOk("http://127.0.0.1:54321", { CONTEXT: "dev" }), true);
  assert.equal(supabaseUrlOk("http://localhost:54321", { CONTEXT: "dev" }), true);
  assert.equal(supabaseUrlOk("http://abc.supabase.co", { CONTEXT: "dev" }), false);
  for (const v of [undefined, "", "abc.supabase.co", "ftp://abc.supabase.co"]) assert.equal(supabaseUrlOk(v, { CONTEXT: "dev" }), false, String(v));
});

// ---- A50 headers on every guard response -------------------------------------------------------------------------
test("A50: every guard-made response (401, 403, 404, 500) carries no-store, nosniff and noindex", async () => {
  const env = { URL: "https://console.example", CONSOLE_ENABLED: "true", SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", SUPABASE_HOOK_SECRET: "nothex" };
  const g = createGuard({ env, createClient: () => { throw new Error("must not be reached"); } });
  const mk = (url, headers = {}, method = "GET") => new Request(url, { method, headers });
  const cases = [
    await g.requireUser(async () => new Response("x"))(mk("https://console.example/api/x")),                                              // 401
    await g.requireUser(async () => new Response("x"))(mk("https://console.example/api/x", { "sec-fetch-site": "cross-site" })),          // 403
    await g.requireConsoleAdmin(async () => new Response("x"))(mk("https://other.example/api/x")),                                        // 404
    await g.requireUser(async () => new Response("x"))(mk("https://console.example/api/x", { authorization: "Bearer aaaaaaaaaaaa" })).then((r) => r), // createClient throws -> caught
    await g.requireMachine(async () => new Response("x"))(mk("https://console.example/h", {}, "POST")),                                   // 500
    await g.publicRoute(async () => new Response("x"))(mk("https://console.example/p", { origin: "https://evil.example" }, "POST")),      // 403
  ];
  assert.deepEqual(cases.map((r) => r.status), [401, 403, 404, 401, 500, 403]);
  for (const r of cases) {
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-robots-tag"), "noindex");
  }
});

test("Sec-Fetch-Site is matched after trim and lower-casing", async () => {
  const g = createGuard({ env: { URL: "https://console.example" }, createClient: () => {} });
  const route = g.publicRoute(async () => new Response("ok"));
  const get = (v) => route(new Request("https://console.example/p", { headers: { "sec-fetch-site": v } }));
  assert.equal((await get(" Same-Origin ")).status, 200);
  assert.equal((await get("CROSS-SITE")).status, 403);
});

// ---- T-GUARD-1, 1b and "unlisted means guarded" against the real folders (skipped until the folder exists) ---------
test("T-GUARD-1 and 1b on netlify/functions-console (when it exists): static tripwire, then the runtime mark", async (t) => {
  const dir = path.join(ROOT, "netlify/functions-console");
  if (!(await exists(dir))) return t.skip("netlify/functions-console does not exist yet");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".mjs"));
  const problems = [];
  for (const n of names) problems.push(...checkConsoleFile(`netlify/functions-console/${n}`, await readFile(path.join(dir, n), "utf8"), { guardSpecifier: "../lib/auth/index.mjs" }).map((p) => `${n}: ${p}`));
  assert.deepEqual(problems, []);
  assert.deepEqual(await checkConsoleDir(dir), []);
});

test("every function under netlify/functions is wrapped, except the documented public exception /api/chat (docs/api/auth.md section 7)", async (t) => {
  const dir = path.join(ROOT, "netlify/functions");
  if (!(await exists(dir))) return t.skip("no folder");
  const EXCEPTIONS = new Set(["chat.mjs"]);
  const { pathToFileURL } = await import("node:url");
  const bad = [];
  for (const n of (await readdir(dir)).filter((n) => n.endsWith(".mjs") && !EXCEPTIONS.has(n))) {
    const mod = await import(pathToFileURL(path.join(dir, n)).href);
    if (!guardInfo(mod.default)) bad.push(n);
  }
  assert.deepEqual(bad, [], "a function that is not requireUser, publicRoute or requireMachine is a bug; add it to the section 7 list only with security-expert's agreement");
});

// ---- T-GUARD-2 part: no secret-key vocabulary in our auth code ---------------------------------------------------
async function sources(dir, skip = () => false) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (skip(p)) continue;
    if (e.isDirectory()) out.push(...await sources(p, skip)); else if (/\.(m?js|html|md)$/.test(e.name)) out.push(p);
  }
  return out;
}
test("no secret key, service_role key or JWT secret appears in netlify/lib/auth or site/app/js/auth (vendor folder aside)", async () => {
  const files = [...await sources(path.join(ROOT, "netlify/lib/auth")), ...await sources(path.join(ROOT, "site/app/js/auth"), (p) => p.includes(`${path.sep}vendor`))];
  assert.ok(files.length >= 6);
  const hits = [];
  for (const f of files) {
    const text = (await readFile(f, "utf8")).replace(/startsWith\("sb_secret_"\)/g, "");
    for (const re of [/sb_secret_/, /service_role/i, /SUPABASE_SECRET_KEY/, /SERVICE_ROLE_KEY/, /JWT_SECRET/, /eyJ[A-Za-z0-9_-]{20,}/]) if (re.test(text)) hits.push(`${path.relative(ROOT, f)}: ${re}`);
  }
  assert.deepEqual(hits, []);
});
