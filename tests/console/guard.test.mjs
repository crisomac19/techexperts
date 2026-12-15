// Guard wiring of the console functions: T-GUARD-1 (static tripwire), T-GUARD-1b (runtime mark), T-GUARD-2 (imports),
// A50 headers on every status through the REAL default exports, the config route, deny-before-handler through a guard instance,
// the dev override ignored in production, and static rules on netlify/lib/console (single p/ writer, one GITHUB_TOKEN reader).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkConsoleFile } from "../auth/helpers/check-wrappers.mjs";
import { checkConsoleDir } from "../auth/helpers/check-runtime.mjs";
import { createGuard } from "../../netlify/lib/auth/guard-core.mjs";
import { createDevOverride } from "../../netlify/lib/auth/dev-override.mjs";
import { githubSettings, anthropicSettings } from "../../netlify/lib/console/settings.mjs";
import { createGitHub } from "../../netlify/lib/console/github.mjs";
import { makeClaudeClient } from "../../netlify/lib/console/claude.mjs";
import { handleAgents, handleApprove } from "../../netlify/lib/console/handlers.mjs";
import { ROOT, makeDeps, githubStub, memoryStores, assertConsoleHeaders } from "./helpers.mjs";

const FN_DIR = path.join(ROOT, "netlify/functions-console");
const LIB_DIR = path.join(ROOT, "netlify/lib/console");
const fnFiles = async () => (await readdir(FN_DIR)).filter((n) => n.endsWith(".mjs")).sort();
const EXPECTED = ["agents.mjs", "approve.mjs", "chat.mjs", "config.mjs", "jobs.mjs", "proposals.mjs", "reject.mjs", "run-background.mjs"];

test("the console has exactly the 04 section 2 endpoints, one file each", async () => {
  assert.deepEqual(await fnFiles(), EXPECTED);
  const paths = {};
  for (const n of EXPECTED) paths[n] = (await import(pathToFileURL(path.join(FN_DIR, n)).href)).config.path;
  assert.deepEqual(paths, {
    "agents.mjs": "/api/console/agents", "approve.mjs": "/api/console/proposals/:id/approve", "chat.mjs": "/api/console/chat",
    "config.mjs": "/api/console/config", "jobs.mjs": "/api/console/jobs/:id", "proposals.mjs": ["/api/console/proposals", "/api/console/proposals/:id"],
    "reject.mjs": "/api/console/proposals/:id/reject", "run-background.mjs": "/api/console/run",
  });
  const run = (await import(pathToFileURL(path.join(FN_DIR, "run-background.mjs")).href)).config;
  assert.equal(run.background, true);
  assert.deepEqual(run.rateLimit, { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] });
  const chat = (await import(pathToFileURL(path.join(FN_DIR, "chat.mjs")).href)).config;
  assert.deepEqual(chat.rateLimit, { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] });
});

test("T-GUARD-1 (static tripwire, guard specifier pinned to ../lib/auth/index.mjs)", async () => {
  const problems = [];
  for (const n of await fnFiles()) problems.push(...checkConsoleFile(`netlify/functions-console/${n}`, await readFile(path.join(FN_DIR, n), "utf8"), { guardSpecifier: "../lib/auth/index.mjs" }));
  assert.deepEqual(problems, []);
});

test("T-GUARD-1b (runtime): every default export carries the guard's mark; config is public+console; only approve has approve:true", async () => {
  assert.deepEqual(await checkConsoleDir(FN_DIR), []);
  const { guardInfo } = await import("../../netlify/lib/auth/index.mjs");
  for (const n of EXPECTED) {
    const info = guardInfo((await import(pathToFileURL(path.join(FN_DIR, n)).href)).default);
    if (n === "config.mjs") assert.deepEqual({ ...info }, { kind: "public", console: true });
    else assert.deepEqual({ ...info }, { kind: "console", approve: n === "approve.mjs" }, n);
  }
});

// ---- T-GUARD-2: imports ------------------------------------------------------------------------------------------------
const PACKAGES = new Set(["@anthropic-ai/sdk", "@netlify/blobs", "yaml"]);
const importsOf = (src) => [...src.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2]);
async function importGraph() {
  const problems = [], seen = new Set(), queue = (await fnFiles()).map((n) => path.join(FN_DIR, n));
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = await readFile(file, "utf8");
    if (/\brequire\s*\(/.test(src)) problems.push(`${path.relative(ROOT, file)}: require()`);
    for (const spec of importsOf(src)) {
      if (spec.startsWith("node:")) continue;
      if (spec.startsWith(".")) {
        const target = path.resolve(path.dirname(file), spec);
        const rel = path.relative(ROOT, target).split(path.sep).join("/");
        if (rel.startsWith("netlify/lib/auth/")) {
          if (file.startsWith(FN_DIR) && !["netlify/lib/auth/index.mjs", "netlify/lib/auth/dev-override.mjs"].includes(rel)) problems.push(`${path.relative(ROOT, file)} -> ${rel}`);
          if (rel.endsWith("guard-core.mjs")) problems.push(`${path.relative(ROOT, file)} imports guard-core.mjs`);
          continue; // Iris's folder: not walked here
        }
        if (!rel.startsWith("netlify/lib/console/")) { problems.push(`${path.relative(ROOT, file)} -> ${rel}`); continue; }
        queue.push(target);
      } else if (!PACKAGES.has(spec)) problems.push(`${path.relative(ROOT, file)} -> package ${spec}`);
    }
  }
  return { problems, seen };
}

test("T-GUARD-2: console functions import only netlify/lib/console/**, netlify/lib/auth/{index,dev-override}.mjs, node: builtins and the listed packages", async () => {
  const { problems, seen } = await importGraph();
  assert.deepEqual(problems, []);
  const libFiles = (await readdir(LIB_DIR)).filter((n) => n.endsWith(".mjs")).map((n) => path.join(LIB_DIR, n));
  assert.deepEqual(libFiles.filter((f) => !seen.has(f)).map((f) => path.basename(f)), [], "every lib/console module is reachable (no dead code)");
  // The scanner itself can fail.
  assert.deepEqual(importsOf('import x from "../../tests/mocks/a.mjs";\nimport { y } from "lodash";'), ["../../tests/mocks/a.mjs", "lodash"]);
});

test("T-GUARD-2: the packages console code imports are pinned to exact versions in package.json", async () => {
  const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  for (const p of PACKAGES) assert.match(String(pkg.dependencies[p]), /^\d+\.\d+\.\d+$/, p);
  // P2-4: ADR 0003 section 3's constructor guarantees were checked on 1.17.0 only. An upgrade re-reads the constructor first.
  assert.equal(pkg.dependencies["@anthropic-ai/sdk"], "1.17.0");
  const installed = JSON.parse(await readFile(path.join(ROOT, "node_modules/@anthropic-ai/sdk/package.json"), "utf8"));
  assert.equal(installed.version, "1.17.0", "the installed SDK matches the pin");
});

// ---- the real default exports: deny paths and A50 headers --------------------------------------------------------------
async function withEnv(env, fn) {
  const keys = ["URL", "CONTEXT", "CONSOLE_ENABLED", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "CONSOLE_ADMIN_USER_IDS"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  try { return await fn(); } finally { for (const k of keys) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])); }
}
const BASE = { URL: "https://console.example", CONTEXT: "production", SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_value", CONSOLE_ADMIN_USER_IDS: "11111111-1111-4111-8111-111111111111" };
const URLS = { "agents.mjs": "/api/console/agents", "approve.mjs": "/api/console/proposals/22222222-2222-4222-8222-222222222222/approve", "chat.mjs": "/api/console/chat",
  "config.mjs": "/api/console/config", "jobs.mjs": "/api/console/jobs/22222222-2222-4222-8222-222222222222", "proposals.mjs": "/api/console/proposals",
  "reject.mjs": "/api/console/proposals/22222222-2222-4222-8222-222222222222/reject", "run-background.mjs": "/api/console/run" };
const METHOD = { "approve.mjs": "POST", "chat.mjs": "POST", "reject.mjs": "POST", "run-background.mjs": "POST" };

test("real exports: 404 when disabled, 404 on a foreign host (old permalink), 403 cross-site, 401 without a token; all with the A50 headers", async () => {
  for (const n of EXPECTED) {
    const fn = (await import(pathToFileURL(path.join(FN_DIR, n)).href)).default;
    const call = (host, headers = {}) => fn(new Request(`https://${host}${URLS[n]}`, { method: METHOD[n] ?? "GET", headers: METHOD[n] ? { origin: `https://${host}`, ...headers } : headers, body: METHOD[n] ? "{}" : undefined }), {});
    const statuses = [];
    await withEnv(BASE, async () => statuses.push((await call("console.example")).status)); // CONSOLE_ENABLED unset
    await withEnv({ ...BASE, CONSOLE_ENABLED: "true" }, async () => {
      const r1 = await call("deploy-123--console.netlify.app");
      const r2 = await call("console.example", { "sec-fetch-site": "cross-site" });
      const r3 = await call("console.example");
      for (const r of [r1, r2, r3]) assertConsoleHeaders(assert, r, n);
      statuses.push(r1.status, r2.status, r3.status);
    });
    assert.deepEqual(statuses, n === "config.mjs" ? [404, 404, 403, 200] : [404, 404, 403, 401], n); // config needs no token
  }
});

test("config route: exactly { supabaseUrl, publishableKey }; sb_" + "secret_ or a non-publishable key is 500; http only on loopback in dev; GET only", async () => {
  const fn = (await import(pathToFileURL(path.join(FN_DIR, "config.mjs")).href)).default;
  const get = (host = "console.example", method = "GET", headers = {}) => fn(new Request(`https://${host}/api/console/config`, { method, headers }), {});
  await withEnv({ ...BASE, CONSOLE_ENABLED: "true" }, async () => {
    const r = await get();
    assert.equal(r.status, 200);
    assertConsoleHeaders(assert, r, "config");
    assert.deepEqual(await r.json(), { supabaseUrl: "https://abc.supabase.co", publishableKey: "sb_publishable_test_value" });
    assert.equal((await get("console.example", "POST", { origin: "https://console.example" })).status, 405);
  });
  for (const env of [{ SUPABASE_PUBLISHABLE_KEY: "sb_" + "secret_abc" }, { SUPABASE_PUBLISHABLE_KEY: "eyJhbGciOi.legacy.key" }, { SUPABASE_PUBLISHABLE_KEY: "" }, { SUPABASE_URL: "http://abc.supabase.co" }, { SUPABASE_URL: "http://127.0.0.1:54321" }]) {
    await withEnv({ ...BASE, CONSOLE_ENABLED: "true", ...env }, async () => {
      const r = await get();
      assert.equal(r.status, 500, JSON.stringify(env));
      assert.ok(!(await r.text()).includes("sb_" + "secret_"));
    });
  }
  await withEnv({ ...BASE, CONSOLE_ENABLED: "true", CONTEXT: "dev", URL: "http://localhost:8888", SUPABASE_URL: "http://127.0.0.1:54321" }, async () => {
    const r = await fn(new Request("http://localhost:8888/api/console/config"), {});
    assert.deepEqual(await r.json(), { supabaseUrl: "http://127.0.0.1:54321", publishableKey: "sb_publishable_test_value" });
  });
});

// ---- through a guard instance: deny before the handler; allow passes user -----------------------------------------------
const NOW = 1_800_000_000, AD = "11111111-1111-4111-8111-111111111111";
function guardWith({ aal = "aal2", role = "super_admin", totpAge = 20 } = {}) {
  const createClient = () => ({
    auth: { getClaims: async () => ({ data: { claims: { iss: "https://abc.supabase.co/auth/v1", aud: "authenticated", role: "authenticated", sub: AD, exp: NOW + 600, aal,
      amr: [{ method: "password", timestamp: NOW - 100 }, { method: "totp", timestamp: NOW - totpAge }] } }, error: null }),
    getUser: async () => ({ data: { user: { id: AD } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role }, error: null }) }) }) }),
    rpc: async () => ({ data: true, error: null }),
  });
  return createGuard({ env: { ...BASE, CONSOLE_ENABLED: "true" }, createClient, now: () => NOW });
}
test("deny paths never reach the handler; the allow path hands it the user", async () => {
  let ran = 0;
  const deps = makeDeps({ stores: memoryStores(), gh: githubStub() });
  const h = (r, ctx) => { ran += 1; return handleAgents(r, ctx, deps); };
  const reqA = () => new Request("https://console.example/api/console/agents", { headers: { authorization: "Bearer tok-valid-0123456789" } });
  assert.equal((await guardWith({ aal: "aal1" }).requireConsoleAdmin(h)(reqA(), {})).status, 403);
  assert.equal((await guardWith({ role: "user" }).requireConsoleAdmin(h)(reqA(), {})).status, 403);
  assert.equal(ran, 0);
  const ok = await guardWith().requireConsoleAdmin(h)(reqA(), {});
  assert.equal(ok.status, 200);
  assert.equal(ran, 1);
  // Approve with a stale TOTP never reaches the handler either.
  let approveRan = 0;
  const ha = (r, ctx) => { approveRan += 1; return handleApprove(r, ctx, deps); };
  const reqP = new Request("https://console.example/api/console/proposals/22222222-2222-4222-8222-222222222222/approve", { method: "POST", headers: { authorization: "Bearer tok-valid-0123456789", origin: "https://console.example" }, body: "{}" });
  const stale = await guardWith({ totpAge: 301 }).requireConsoleAdmin(ha, { approve: true })(reqP, {});
  assert.equal(stale.status, 403);
  assert.deepEqual(await stale.json(), { error: "forbidden", code: "fresh_mfa_required" });
  assert.equal(approveRan, 0);
});

test("agents list: 14 agents, persona and personality from docs/agent-brains.md, mapped model IDs, knowledge sorted docs first", async () => {
  const deps = makeDeps({ stores: memoryStores(), gh: githubStub() });
  const r = await handleAgents(new Request("http://localhost:8888/api/console/agents"), { user: { id: AD } }, deps);
  assertConsoleHeaders(assert, r, "agents");
  const b = await r.json();
  assert.equal(b.agents.length, 14);
  assert.equal(b.repo, "crisomac19/techexperts");
  assert.equal(b.source, "deploy");
  const wren = b.agents.find((a) => a.name === "ux-designer-apple-hig");
  assert.equal(wren.persona, "Wren");
  assert.equal(wren.model, "claude-sonnet-5-5");
  assert.equal(wren.modelAlias, "sonnet");
  assert.equal(wren.personality, "Gentle, observant, practical; designs for a tired parent at 11 p.m.");
  assert.deepEqual(wren.writeArea, ["docs/design/flows"]);
  assert.ok(wren.skills.includes("apple-hig"));
  const firstEx = wren.knowledge.findIndex((k) => k.startsWith("examples/"));
  assert.ok(firstEx === -1 || wren.knowledge.slice(firstEx).every((k) => !k.startsWith("docs/")));
  assert.deepEqual(Object.fromEntries(b.agents.map((a) => [a.name, a.model])), {
    "agent-builder": "claude-sonnet-5-5", "agent-console-engineer": "claude-opus-5-5", "api-integration-expert": "claude-sonnet-5-5",
    "data-auth-engineer": "claude-sonnet-5-5", "home-repair-expert": "claude-sonnet-5-5", "mobile-pwa-expert": "claude-sonnet-5-5", "netlify-engineer": "claude-haiku-5-5",
    orchestrator: "claude-opus-5-5", "qa-engineer": "claude-sonnet-5-5", "security-expert": "claude-opus-5-5", "software-architect": "claude-opus-5-5",
    "supabase-auth-engineer": "claude-sonnet-5-5", "ui-designer-apple-liquid-glass": "claude-sonnet-5-5", "ux-designer-apple-hig": "claude-sonnet-5-5",
  });
  assert.ok(b.agents.every((a) => a.persona && a.personality && typeof a.prompt === "string" && !a.prompt.startsWith("---")));
  assert.equal((await handleAgents(new Request("http://localhost:8888/api/console/agents", { method: "POST" }), { user: { id: AD } }, deps)).status, 405);
});

// ---- dev override ignored in production --------------------------------------------------------------------------------
test("dev overrides are ignored outside CONTEXT=dev: GitHub and Anthropic go to the real hosts with explicit key and logLevel warn", async () => {
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", undefined]) {
    const env = { CONTEXT, GITHUB_TOKEN: "github_" + "pat_dummy", ANTHROPIC_API_KEY: "sk-" + "ant-dummy", DEV_GITHUB_API_URL: "http://127.0.0.1:54332", DEV_ANTHROPIC_BASE_URL: "http://127.0.0.1:54331", ANTHROPIC_BASE_URL: "http://evil.example" };
    const { devBaseUrl } = createDevOverride({ env, log: () => {} });
    const g = githubSettings(env, devBaseUrl);
    assert.equal(g.value.api, "https://api.github.com", String(CONTEXT));
    const a = anthropicSettings(env, devBaseUrl);
    assert.equal(a.value.baseURL, "https://api.anthropic.com");
    const client = makeClaudeClient(a.value, { timeout: 1000, maxRetries: 0 });
    assert.equal(client.baseURL, "https://api.anthropic.com");
    assert.equal(client.apiKey, "sk-" + "ant-dummy");
    assert.equal(client.logLevel, "warn");
    const hosts = [];
    const gh = createGitHub({ ...g.value, fetchImpl: async (u) => { hosts.push(new URL(u).host); return new Response('{"object":{"sha":"' + "a".repeat(40) + '"}}'); } });
    await gh.head();
    assert.deepEqual(hosts, ["api.github.com"]);
  }
  // In dev, loopback is honoured; a non-loopback override is not.
  const dev = { CONTEXT: "dev", GITHUB_TOKEN: "t", DEV_GITHUB_API_URL: "http://127.0.0.1:54332", ANTHROPIC_API_KEY: "k", DEV_ANTHROPIC_BASE_URL: "http://api.evil.example" };
  const d = createDevOverride({ env: dev, log: () => {} }).devBaseUrl;
  assert.equal(githubSettings(dev, d).value.api, "http://127.0.0.1:54332");
  assert.equal(anthropicSettings(dev, d).value.baseURL, "https://api.anthropic.com");
});

test("settings: GITHUB_TOKEN only (never CONSOLE_GITHUB_TOKEN); repo and branch default and validate; missing names, never values", () => {
  const d = () => undefined;
  assert.deepEqual(githubSettings({ CONSOLE_GITHUB_TOKEN: "github_" + "pat_x" }, d), { ok: false, missing: ["GITHUB_TOKEN"] });
  const ok = githubSettings({ GITHUB_TOKEN: "t" }, d).value;
  assert.deepEqual([ok.owner, ok.repo, ok.branch, ok.api], ["crisomac19", "techexperts", "main", "https://api.github.com"]);
  assert.equal(githubSettings({ GITHUB_TOKEN: "t", CONSOLE_GITHUB_REPO: "o/r", CONSOLE_GITHUB_BRANCH: "release/v1" }, d).value.branch, "release/v1");
  for (const bad of [{ CONSOLE_GITHUB_REPO: "o/r/x" }, { CONSOLE_GITHUB_REPO: "../x" }, { CONSOLE_GITHUB_BRANCH: "a..b" }, { CONSOLE_GITHUB_BRANCH: "a b" }]) {
    const r = githubSettings({ GITHUB_TOKEN: "t", ...bad }, d);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(!JSON.stringify(r).includes("\"t\""));
  }
  assert.deepEqual(anthropicSettings({}, d), { ok: false, missing: ["ANTHROPIC_API_KEY"] });
});

// ---- static rules over netlify/lib/console ------------------------------------------------------------------------------
test("static: only proposals.mjs writes p/ keys; GITHUB_TOKEN is read in exactly one module; no process.env outside deps.mjs; every client sets logLevel warn", async () => {
  const files = (await readdir(LIB_DIR)).filter((n) => n.endsWith(".mjs"));
  const src = Object.fromEntries(await Promise.all(files.map(async (n) => [n, await readFile(path.join(LIB_DIR, n), "utf8")])));
  const pWriters = files.filter((n) => /\.set\(\s*`p\//.test(src[n]));
  assert.deepEqual(pWriters, ["proposals.mjs"]);
  assert.ok(!/\.delete\(\s*`p\//.test(Object.values(src).join("\n")), "nothing deletes p/ keys");
  assert.deepEqual(files.filter((n) => src[n].includes("GITHUB_TOKEN")), ["settings.mjs"]);
  assert.deepEqual(files.filter((n) => /process\.env/.test(src[n].replace(/\/\/.*$/gm, ""))), ["deps.mjs"]);
  const fnSrc = await Promise.all((await fnFiles()).map((n) => readFile(path.join(FN_DIR, n), "utf8")));
  assert.deepEqual(fnSrc.filter((s) => /process\.env\.(?!SUPABASE)|GITHUB_TOKEN|ANTHROPIC_API_KEY/.test(s)), [], "functions read no secrets themselves");
  const clientCalls = Object.values(src).join("\n").match(/new Anthropic\(\{[^}]*\}\)/g) ?? [];
  assert.equal(clientCalls.length, 1);
  assert.match(clientCalls[0], /apiKey:/);
  assert.match(clientCalls[0], /baseURL:/);
  assert.match(clientCalls[0], /logLevel: "warn"/);
  assert.ok(!Object.values(src).some((s) => /force:\s*true/.test(s)), "never force");
});
