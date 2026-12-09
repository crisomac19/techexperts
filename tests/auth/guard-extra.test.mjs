import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createDevOverride } from "../../netlify/lib/auth/dev-override.mjs";
import { createGuard, guardInfo } from "../../netlify/lib/auth/guard-core.mjs";
import { checkConsoleDir } from "./helpers/check-runtime.mjs";
import { checkConsoleFile } from "./helpers/check-wrappers.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const exists = (p) => stat(p).then(() => true, () => false);

// ---- dev-override (ADR 0003 sections 2 and 3) -------------------------------------------------------------------------
const dev = (env) => { const logs = []; return { ...createDevOverride({ env, log: (m) => logs.push(m) }), logs }; };
test("devBaseUrl: four names only; CONTEXT=dev and an exact loopback hostname; value-free log line, once per name", () => {
  assert.equal(dev({ CONTEXT: "dev", DEV_ANTHROPIC_BASE_URL: "http://127.0.0.1:54331" }).devBaseUrl("DEV_ANTHROPIC_BASE_URL"), "http://127.0.0.1:54331");
  assert.equal(dev({ CONTEXT: "dev", DEV_GITHUB_API_URL: "http://localhost:54332/" }).devBaseUrl("DEV_GITHUB_API_URL"), "http://localhost:54332");
  for (const name of ["DEV_SUPABASE_URL", "ANTHROPIC_BASE_URL", "GITHUB_API_URL", "", undefined]) assert.throws(() => dev({ CONTEXT: "dev" }).devBaseUrl(name), TypeError, String(name));
  const bad = ["https://api.anthropic.com", "http://evil.example", "http://127.0.0.1@evil.example", "http://localhost.evil.example", "http://127.0.0.1.evil.example",
    "http://[::1]:1", "ftp://127.0.0.1", "http://user:pw@127.0.0.1", "http://127.0.0.1:1/?x=1", "http://127.0.0.1:1/#x", "not a url", "http://0.0.0.0:1", "http://LOCALHOST.evil.example"];
  for (const value of bad) {
    const d = dev({ CONTEXT: "dev", DEV_ANTHROPIC_BASE_URL: value });
    assert.equal(d.devBaseUrl("DEV_ANTHROPIC_BASE_URL"), undefined, value);
    assert.equal(d.devBaseUrl("DEV_ANTHROPIC_BASE_URL"), undefined, "second call");
    assert.equal(d.logs.length, 1, `${value}: one line per name per instance`);
    assert.ok(!d.logs[0].includes(value) && !d.logs[0].includes("evil") && /not loopback|unparseable/.test(d.logs[0]), d.logs[0]);
  }
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", undefined]) {
    const d = dev({ CONTEXT, DEV_ANTHROPIC_BASE_URL: "http://127.0.0.1:54331" });
    assert.equal(d.devBaseUrl("DEV_ANTHROPIC_BASE_URL"), undefined, String(CONTEXT));
    assert.deepEqual(d.logs.length, 1); assert.match(d.logs[0], /not dev/);
  }
  const unset = dev({ CONTEXT: "dev" });
  assert.equal(unset.devBaseUrl("DEV_GITHUB_API_URL"), undefined); assert.equal(unset.logs.length, 0, "unset: no log");
  const two = dev({ CONTEXT: "dev", DEV_ANTHROPIC_BASE_URL: "http://evil.example", DEV_GITHUB_API_URL: "http://evil.example" });
  two.devBaseUrl("DEV_ANTHROPIC_BASE_URL"); two.devBaseUrl("DEV_GITHUB_API_URL"); assert.equal(two.logs.length, 2);
});

test("devBaseUrl: DEV_GOOGLE_PLACES_URL (ADR 0006 P2) passes the same double gate, and only that", () => {
  const N = "DEV_GOOGLE_PLACES_URL";
  assert.equal(dev({ CONTEXT: "dev", [N]: "http://127.0.0.1:54333" }).devBaseUrl(N), "http://127.0.0.1:54333");
  assert.equal(dev({ CONTEXT: "dev", [N]: "http://localhost:54333/" }).devBaseUrl(N), "http://localhost:54333");
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", undefined]) {
    const d = dev({ CONTEXT, [N]: "http://127.0.0.1:54333" });
    assert.equal(d.devBaseUrl(N), undefined, `refused when CONTEXT=${CONTEXT}`);
    assert.equal(d.logs.length, 1); assert.match(d.logs[0], /not dev/); assert.ok(!d.logs[0].includes("54333"), "value-free log");
  }
  for (const value of ["http://evil.example", "http://places.googleapis.com", "https://places.googleapis.com", "https://evil.example:443", "http://localhost.evil.example",
    "http://127.0.0.1@evil.example", "http://user:pw@127.0.0.1:54333", "http://127.0.0.1:54333/?key=1", "https://api.example.com/v1"]) {
    const d = dev({ CONTEXT: "dev", [N]: value });
    assert.equal(d.devBaseUrl(N), undefined, value);
    assert.equal(d.logs.length, 1, value); assert.match(d.logs[0], /not loopback|unparseable/); assert.ok(!d.logs[0].includes("evil") && !d.logs[0].includes("google"), "value-free log");
  }
  assert.equal(dev({ CONTEXT: "dev" }).devBaseUrl(N), undefined, "unset");
  assert.equal(dev({ CONTEXT: "dev", [N]: "" }).devBaseUrl(N), undefined, "empty");
  for (const name of ["GOOGLE_PLACES_URL", "DEV_GOOGLE_PLACES_URL2", "DEV_GOOGLE_MAPS_URL", "DEV_PLACES_URL"]) assert.throws(() => dev({ CONTEXT: "dev" }).devBaseUrl(name), TypeError, name);
});

test("devBaseUrl: DEV_ONESIGNAL_URL (ADR 0007 N2, D34) passes the same double gate, and only that", () => {
  const N = "DEV_ONESIGNAL_URL";
  assert.equal(dev({ CONTEXT: "dev", [N]: "http://127.0.0.1:54334" }).devBaseUrl(N), "http://127.0.0.1:54334");
  assert.equal(dev({ CONTEXT: "dev", [N]: "http://localhost:54334/" }).devBaseUrl(N), "http://localhost:54334");
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", undefined]) {
    const d = dev({ CONTEXT, [N]: "http://127.0.0.1:54334" });
    assert.equal(d.devBaseUrl(N), undefined, `refused when CONTEXT=${CONTEXT}`);
    assert.equal(d.logs.length, 1); assert.match(d.logs[0], /not dev/); assert.ok(!d.logs[0].includes("54334"), "value-free log");
  }
  for (const value of ["http://evil.example", "https://api.onesignal.com", "https://onesignal.com", "http://localhost.evil.example",
    "http://127.0.0.1@evil.example", "http://user:pw@127.0.0.1:54334", "http://127.0.0.1:54334/?key=1", "not a url"]) {
    const d = dev({ CONTEXT: "dev", [N]: value });
    assert.equal(d.devBaseUrl(N), undefined, value);
    assert.equal(d.logs.length, 1, value); assert.match(d.logs[0], /not loopback|unparseable/); assert.ok(!d.logs[0].includes("evil") && !d.logs[0].includes("onesignal"), "value-free log");
  }
  assert.equal(dev({ CONTEXT: "dev" }).devBaseUrl(N), undefined, "unset");
  assert.equal(dev({ CONTEXT: "dev", [N]: "" }).devBaseUrl(N), undefined, "empty");
  for (const name of ["ONESIGNAL_URL", "DEV_ONESIGNAL_URL2", "DEV_ONESIGNAL_API_URL", "DEV_ONESIGNAL_BASE_URL"]) assert.throws(() => dev({ CONTEXT: "dev" }).devBaseUrl(name), TypeError, name);
});

test("supabaseUrl: https anywhere; http only with CONTEXT=dev and an exact loopback host; no DEV_SUPABASE_URL; undefined otherwise", () => {
  const u = (env) => dev(env).supabaseUrl();
  assert.equal(u({ CONTEXT: "production", SUPABASE_URL: "https://abc.supabase.co" }), "https://abc.supabase.co");
  assert.equal(u({ SUPABASE_URL: "https://abc.supabase.co/" }), "https://abc.supabase.co");
  assert.equal(u({ CONTEXT: "dev", SUPABASE_URL: "http://127.0.0.1:54321" }), "http://127.0.0.1:54321");
  assert.equal(u({ CONTEXT: "dev", SUPABASE_URL: "http://localhost:54321/" }), "http://localhost:54321");
  for (const env of [{ CONTEXT: "production", SUPABASE_URL: "http://abc.supabase.co" }, { CONTEXT: "production", SUPABASE_URL: "http://127.0.0.1:54321" }, { SUPABASE_URL: "http://127.0.0.1:54321" },
    { CONTEXT: "dev", SUPABASE_URL: "http://abc.supabase.co" }, { CONTEXT: "dev", SUPABASE_URL: "http://127.0.0.1@evil.example" }, { CONTEXT: "dev", SUPABASE_URL: "http://localhost.evil.example" },
    { CONTEXT: "dev" }, { SUPABASE_URL: "" }, { SUPABASE_URL: "abc.supabase.co" }, { SUPABASE_URL: "ftp://abc.supabase.co" }, { SUPABASE_URL: "https://abc.supabase.co/rest/v1" },
    { SUPABASE_URL: "https://user@abc.supabase.co" }, { CONTEXT: "dev", DEV_SUPABASE_URL: "http://127.0.0.1:54321" }]) assert.equal(u(env), undefined, JSON.stringify(env));
  const d = dev({ CONTEXT: "production", SUPABASE_URL: "http://secret-host.example" });
  d.supabaseUrl(); d.supabaseUrl(); assert.equal(d.logs.length, 1); assert.ok(!d.logs[0].includes("secret-host"));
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

// ---- single-step isolation (each of these pins one guard step on its own; found by tests/auth/mutation-check.mjs) -------------------
const NOW = 1_800_000_000, AD = "11111111-1111-4111-8111-111111111111", URL_ = "https://abc.supabase.co";
function mini({ claims = {}, profile = { data: { role: "super_admin" }, error: null }, rpc = { data: true, error: null }, user = { data: { user: { id: AD } }, error: null }, env = {}, jwtOk = true } = {}) {
  const counts = { clients: 0, getUser: 0 };
  const createClient = () => { counts.clients += 1; return {
    auth: { getClaims: async () => jwtOk ? { data: { claims: { iss: `${URL_}/auth/v1`, aud: "authenticated", role: "authenticated", sub: AD, exp: NOW + 600, aal: "aal2",
      amr: [{ method: "password", timestamp: NOW - 100 }, { method: "totp", timestamp: NOW - 20 }], ...claims } }, error: null } : { data: null, error: { message: "bad" } },
      getUser: async () => { counts.getUser += 1; return user; } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => profile }) }) }), rpc: async () => rpc }; };
  const g = createGuard({ env: { URL: "https://console.example", CONSOLE_ENABLED: "true", SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", CONSOLE_ADMIN_USER_IDS: AD, ...env }, createClient, now: () => NOW });
  const call = (route, token = "tok-valid-0123456789") => route(new Request("https://console.example/api/console/x", { method: "GET", headers: token ? { authorization: `Bearer ${token}` } : {} }));
  return { g, counts, call, ok: async () => new Response("ok") };
}
test("a token shorter than 10 characters is refused before any Supabase client exists", async () => {
  const m = mini();
  assert.equal((await m.call(m.g.requireUser(m.ok), "short123")).status, 401);
  assert.equal(m.counts.clients, 0);
});
test("claims without a sub are 401, even with everything else valid", async () => {
  const m = mini({ claims: { sub: undefined } });
  assert.equal((await m.call(m.g.requireUser(m.ok))).status, 401);
  assert.equal((await m.call(m.g.requireConsoleAdmin(m.ok))).status, 401);
});
test("a profile read that returns a role together with an error is still 403", async () => {
  const m = mini({ profile: { data: { role: "super_admin" }, error: { message: "boom" } } });
  assert.equal((await m.call(m.g.requireUser(m.ok))).status, 403);
  assert.equal((await m.call(m.g.requireConsoleAdmin(m.ok))).status, 403);
});
test("A33: uppercase and padded UUIDs in CONSOLE_ADMIN_USER_IDS still match a lower-case sub", async () => {
  const LETTERS = "abcdef01-2345-4678-89ab-cdef01234567";
  const m = mini({ claims: { sub: LETTERS }, env: { CONSOLE_ADMIN_USER_IDS: `  ${LETTERS.toUpperCase()} , 22222222-2222-4222-8222-222222222222` } });
  assert.equal((await m.call(m.g.requireConsoleAdmin(m.ok))).status, 200);
});
test("A24: the liveness RPC erroring (missing function, network) is 401, not a pass", async () => {
  for (const rpc of [{ data: null, error: { message: "function does not exist" } }, { data: null, error: null }, { data: "true", error: null }, { data: false, error: null }]) {
    const m = mini({ rpc });
    assert.equal((await m.call(m.g.requireConsoleAdmin(m.ok))).status, 401, JSON.stringify(rpc));
  }
  assert.equal((await mini().call(mini().g.requireConsoleAdmin(async () => new Response("ok")))).status, 200);
});
test("A9: Approve calls getUser exactly once, refuses a failed getUser or another user's id; ordinary console requests never call it", async () => {
  const m = mini();
  assert.equal((await m.call(m.g.requireConsoleAdmin(m.ok, { approve: true }))).status, 200);
  assert.equal(m.counts.getUser, 1);
  const plain = mini(); await plain.call(plain.g.requireConsoleAdmin(plain.ok)); assert.equal(plain.counts.getUser, 0);
  const failed = mini({ user: { data: null, error: { message: "session_not_found" } } });
  assert.equal((await failed.call(failed.g.requireConsoleAdmin(failed.ok, { approve: true }))).status, 401);
  const other = mini({ user: { data: { user: { id: "22222222-2222-4222-8222-222222222222" } }, error: null } });
  assert.equal((await other.call(other.g.requireConsoleAdmin(other.ok, { approve: true }))).status, 401);
});

// ---- review P1-1 and P1-2 ---------------------------------------------------------------------------------------------
test("P1-1: SUPABASE_PUBLISHABLE_KEY must be sb_publishable_...; JWT-shaped, legacy, secret, empty and unset keys are 500, no client is built, the log names no value", async () => {
  const jwtShaped = ["eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", "c2ln"].join(".");   // a legacy anon or admin key looks like this
  const secret = ["sb", "secret"].join("_") + "_dummy_must_never_be_used";
  for (const key of [jwtShaped, "legacy-anon-key-0123456789", secret, "sb_publishable_", "sb_publishable_bad key", " sb_publishable_x", "", undefined]) {
    const logs = [];
    const created = [];
    const env = { URL: "https://console.example", CONSOLE_ENABLED: "true", SUPABASE_URL: URL_, ...(key === undefined ? {} : { SUPABASE_PUBLISHABLE_KEY: key }) };
    const g = createGuard({ env, createClient: () => { created.push(1); return {}; }, log: (m) => logs.push(m) });
    let ran = 0;
    for (const route of [g.requireUser(async () => { ran += 1; return new Response("ok"); }), g.requireConsoleAdmin(async () => { ran += 1; return new Response("ok"); })]) {
      const res = await route(new Request("https://console.example/api/console/x", { headers: { authorization: "Bearer tok-valid-0123456789" } }));
      assert.equal(res.status, 500, String(key));
      assert.deepEqual(await res.json(), { error: "server_error" });
    }
    assert.equal(created.length, 0); assert.equal(ran, 0);
    assert.ok(logs.length > 0 && logs.every((m) => /SUPABASE_PUBLISHABLE_KEY/.test(m) && (!key || !m.includes(key))), JSON.stringify(logs));
  }
  const ok = mini();
  assert.equal((await ok.call(ok.g.requireUser(ok.ok))).status, 200, "sb_publishable_x passes");
});
test("P1-2: a user with no profile row gets 403 on a requireUser route and the handler never runs", async () => {
  const m = mini({ profile: { data: null, error: null }, claims: { aal: "aal1" } });
  let ran = 0;
  const res = await m.call(m.g.requireUser(async () => { ran += 1; return new Response("ok"); }));
  assert.deepEqual({ status: res.status, body: await res.json() }, { status: 403, body: { error: "forbidden" } });
  assert.equal(ran, 0);
  for (const profile of [{ data: { role: "admin" }, error: null }, { data: { role: null }, error: null }, { data: {}, error: null }]) {
    const x = mini({ profile }); assert.equal((await x.call(x.g.requireUser(x.ok))).status, 403, JSON.stringify(profile));
  }
});

test("PUBLISHABLE_KEY_RE: index.mjs exports the very regex the guard enforces, and it accepts only sb_publishable_ keys", async () => {
  const idx = await import("../../netlify/lib/auth/index.mjs");
  const core = await import("../../netlify/lib/auth/guard-core.mjs");
  assert.ok(idx.PUBLISHABLE_KEY_RE instanceof RegExp);
  assert.equal(idx.PUBLISHABLE_KEY_RE, core.PUBLISHABLE_KEY_RE, "same object, not a copy");
  assert.equal(idx.PUBLISHABLE_KEY_RE.source, "^sb_publishable_[A-Za-z0-9_-]+$");
  assert.equal(idx.PUBLISHABLE_KEY_RE.global, false, "no sticky lastIndex state");
  for (const ok of ["sb_publishable_abc-DEF_123"]) assert.ok(idx.PUBLISHABLE_KEY_RE.test(ok));
  for (const bad of ["", "sb_publishable_", "sb_publishable_a b", ["sb", "secret"].join("_") + "_x", "eyJhbGciOi.e30.x", " sb_publishable_x", "sb_publishable_x\n"]) assert.ok(!idx.PUBLISHABLE_KEY_RE.test(bad), JSON.stringify(bad));
});
