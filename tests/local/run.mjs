#!/usr/bin/env node
// Local runner: the mocks plus `netlify dev` on a scratch copy of the repo (ADR 0003 sections 4-6).
//
//   node tests/local/run.mjs main|console [--check] [--probe-context] [--keep]
//
//   (default)         start mocks and netlify dev on http://localhost:8888, print the seed, wait for Ctrl-C
//   --check           start everything, request the site root, report, stop (exit 0 = site answered 200)
//   --probe-context   add a probe function to the copy, start WITHOUT passing CONTEXT, and record what
//                     netlify dev itself sets (written to <scratch>/context-probe.json), then stop
//   --keep            keep the scratch copy afterwards (default: delete it)
//
// Environment: NETLIFY_BIN (path to a netlify-cli 27 binary; else <repo>/node_modules/.bin/netlify),
//              QA_SCRATCH (scratch base dir; default <os tmpdir>/hearthlist-qa),
//              MOCK_SEED_PASSWORD (optional; default is random per run).
// Never uses a real key: every secret below is a dummy built at run time.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMocks, LOCAL_PORTS, PORT_OFFSET } from "../mocks/start.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const site = args.find((a) => a === "main" || a === "console");
const flag = (f) => args.includes(f);
if (!site) { console.error("usage: node tests/local/run.mjs main|console [--check] [--probe-context] [--keep]"); process.exit(2); }

// JB-P2-4: netlify dev must never run inside the repo (it would create <repo>/.netlify). The runner works on a scratch copy; refuse to start if the folder is already here.
if (fs.existsSync(path.join(REPO, ".netlify"))) {
  console.error(`run.mjs: refusing to start: ${path.join(REPO, ".netlify")} exists inside the repo. Stop any netlify process using it, delete the folder (it is gitignored local state), then run again.`);
  process.exit(2);
}

const SCRATCH = path.resolve(process.env.QA_SCRATCH ?? path.join(os.tmpdir(), "hearthlist-qa"));
const COPY = path.join(SCRATCH, `local-${site}`);
const LOG = path.join(SCRATCH, `netlify-${site}.log`);
const SITE_PORT = 8888 + PORT_OFFSET;
const FN_PORT = 8889 + PORT_OFFSET; // probe mode only: reaches functions without the edge-functions proxy
const SITE_ORIGIN = `http://localhost:${SITE_PORT}`;
const MOCK_SUPABASE = `http://127.0.0.1:${LOCAL_PORTS.supabase}`;

// Fixed swap table (ADR 0003 section 5). Longest/most specific first.
export const SWAPS = [
  ["wss://<project-ref>.supabase.co", `ws://127.0.0.1:${LOCAL_PORTS.supabase}`],
  ["https://<project-ref>.supabase.co", MOCK_SUPABASE],
  ["https://<main-host>", SITE_ORIGIN],
  ["https://<console-host>", SITE_ORIGIN],
  // Real production values (owner, 2026-12-09, guide Step 6c): local runs still point them at the mocks.
  ["wss://nttnkhjisccuyvqohcej.supabase.co", `ws://127.0.0.1:${LOCAL_PORTS.supabase}`],
  ["https://nttnkhjisccuyvqohcej.supabase.co", MOCK_SUPABASE],
  ["https://hearthlist.netlify.app", SITE_ORIGIN],
];
const PLACEHOLDER = /<project-ref>|<[a-z-]+-host>/;

function fail(msg, code = 1) { console.error(`run.mjs: ${msg}`); process.exitCode = code; throw Object.assign(new Error(msg), { handled: true }); }

// ---------- helpers ----------
const withLoopback = (v) => [...new Set([...(v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []), "127.0.0.1", "localhost", "::1"])].join(",");
const inside = (child, parent) => { const r = path.relative(parent, child); return r !== "" && !r.startsWith("..") && !path.isAbsolute(r); };

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

function findNetlify() {
  const candidates = [process.env.NETLIFY_BIN, path.join(REPO, "node_modules", ".bin", "netlify")].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null;
}

function copyRepo() {
  if (!inside(COPY, SCRATCH) || inside(COPY, REPO) || COPY === REPO || !path.basename(COPY).startsWith("local-")) fail(`refusing to use ${COPY} as scratch copy`);
  fs.rmSync(COPY, { recursive: true, force: true });
  fs.mkdirSync(COPY, { recursive: true });
  const skip = new Set([".git", ".netlify", "node_modules", "tests"]);
  fs.cpSync(REPO, COPY, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(REPO, src);
      if (rel === "") return true;
      const top = rel.split(path.sep)[0];
      const base = path.basename(src);
      return !(skip.has(top) || base.startsWith(".env") || base === ".netlify");
    },
  });
  // Functions import packages: share the repo's node_modules (read-only use) instead of copying it.
  if (fs.existsSync(path.join(REPO, "node_modules"))) fs.symlinkSync(path.join(REPO, "node_modules"), path.join(COPY, "node_modules"), "dir");
  // The console site's config is a subfolder file with base-relative paths; netlify dev reads the root file.
  if (site === "console") fs.copyFileSync(path.join(REPO, "console-site", "netlify.toml"), path.join(COPY, "netlify.toml"));
}

function swapPlaceholders() {
  const publishDir = site === "console" ? "console-site" : "site";
  const targets = [path.join(COPY, "netlify.toml")];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^(_headers|_redirects)$/.test(e.name) || /\.html?$/.test(e.name)) targets.push(p);
    }
  };
  walk(path.join(COPY, publishDir));
  const left = [];
  let swapped = 0;
  for (const f of targets) {
    let text = fs.readFileSync(f, "utf8");
    const before = text;
    for (const [from, to] of SWAPS) text = text.split(from).join(to);
    if (text !== before) { fs.writeFileSync(f, text); swapped++; }
    // Comment lines may name the placeholders in prose; code lines may not.
    text.split("\n").forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (PLACEHOLDER.test(line)) left.push(`${path.relative(COPY, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  if (left.length) fail(`placeholder left after the swap (add it to the table or fix the config):\n  ${left.join("\n  ")}`);
  return swapped;
}

function writeProbe() {
  const dir = site === "console" ? "netlify/functions-console" : "netlify/functions";
  fs.mkdirSync(path.join(COPY, dir), { recursive: true });
  fs.writeFileSync(
    path.join(COPY, dir, "zz-context-probe.mjs"),
    `export default async () => new Response(JSON.stringify({ CONTEXT: process.env.CONTEXT ?? null, URL: process.env.URL ?? null, NETLIFY_DEV: process.env.NETLIFY_DEV ?? null }), { headers: { "content-type": "application/json" } });\nexport const config = { path: "/__context-probe" };\n`,
  );
}

async function waitFor(url, ms) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) {
    try { const r = await fetch(url, { redirect: "manual" }); last = r; if (r.status < 500) return r; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000)); // netlify dev answers 500 until its edge-functions setup is done
  }
  return last;
}

// ---------- main ----------
let mocks, child, started = false, dbHandle = null;
async function cleanup() {
  if (child && child.exitCode === null) { try { process.kill(-child.pid, "SIGTERM"); } catch { /* gone */ } await new Promise((r) => setTimeout(r, 800)); try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }
  if (mocks) await mocks.close().catch(() => {});
  if (dbHandle) await dbHandle.close().catch(() => {});
  if (started && !flag("--keep")) {
    fs.rmSync(COPY, { recursive: true, force: true });
    fs.rmSync(path.join(SCRATCH, `seed-${site}.json`), { force: true }); // holds the run's password (review P1-10)
    fs.rmSync(LOG, { force: true });
  }
}

async function main() {
  fs.mkdirSync(SCRATCH, { recursive: true });
  const netlify = findNetlify();
  for (const [name, port] of [["site", SITE_PORT], ["supabase mock", LOCAL_PORTS.supabase], ["anthropic mock", LOCAL_PORTS.anthropic], ["github mock", LOCAL_PORTS.github], ["google places mock", LOCAL_PORTS.places], ["onesignal mock", LOCAL_PORTS.onesignal]]) {
    if (!(await portFree(port))) fail(`port ${port} (${name}) is already in use; stop the other process (one site at a time, ADR 0003 section 6)`);
  }

  // QA_DB=1 (default for the main site): Supabase mock backed by real Postgres (PGlite) with every file in supabase/migrations.
  // QA_DB=0 forces the v1 in-memory approximation. The console site keeps the approximation unless QA_DB=1.
  const useDb = process.env.QA_DB ? process.env.QA_DB === "1" : site === "main";
  if (useDb) {
    const { createDb } = await import("../db/harness.mjs");
    dbHandle = await createDb();
    console.log(`local: database-backed Supabase mock (PGlite, ${dbHandle.listMigrations().length} migrations)`);
  }
  mocks = await startMocks({ fixedPorts: true, root: REPO, supabase: dbHandle ? { db: dbHandle } : {} });
  const seed = mocks.supabase.seed;
  const dummy = (p) => `${p}-${crypto.randomBytes(12).toString("hex")}`;
  const env = {
    // Whitelist: nothing from the caller's environment (real tokens, NETLIFY_AUTH_TOKEN, ANTHROPIC_*) reaches the run.
    PATH: process.env.PATH, LANG: process.env.LANG ?? "C.UTF-8", TERM: process.env.TERM ?? "dumb", TMPDIR: os.tmpdir(),
    HOME: path.join(SCRATCH, "home"), DO_NOT_TRACK: "1", NETLIFY_DISABLE_UPDATE_CHECK: "1", CI: "",
    // Network plumbing only (proxy and CA settings), so netlify dev can fetch its edge-functions runtime on a proxied machine.
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(https?_proxy|no_proxy|node_extra_ca_certs|ssl_cert_file|curl_ca_bundle|node_use_env_proxy|deno_(cert|tls_ca_store))$/i.test(k))),
    // Node's fetch ignores proxy variables unless told to use them; the edge-functions download needs it behind a proxy.
    ...(process.env.HTTPS_PROXY || process.env.https_proxy ? { NODE_USE_ENV_PROXY: "1" } : {}),
    ...(flag("--probe-context") ? {} : { CONTEXT: "dev" }),
    // Loopback must never go through a proxy (review P1-9), whatever the caller's NO_PROXY says.
    NO_PROXY: withLoopback(process.env.NO_PROXY ?? process.env.no_proxy),
    no_proxy: withLoopback(process.env.NO_PROXY ?? process.env.no_proxy),
    URL: SITE_ORIGIN,
    SUPABASE_URL: MOCK_SUPABASE,
    SUPABASE_PUBLISHABLE_KEY: mocks.supabase.publishableKey,
    DEV_ANTHROPIC_BASE_URL: mocks.anthropic.url,
    DEV_GITHUB_API_URL: mocks.github.url,
    DEV_GOOGLE_PLACES_URL: mocks.places.url,
    DEV_ONESIGNAL_URL: mocks.onesignal.url, // ADR 0007: the OneSignal mock. No ONESIGNAL_APP_ID is set here, so the job-notification feature is NOT live in a default run (flow scenario 1).
    ANTHROPIC_API_KEY: dummy("mock-anthropic"),
    GITHUB_TOKEN: dummy("mock-github"),
    GOOGLE_MAPS_API_KEY: dummy("mock-google"), // a dummy: it only reaches the Places mock (ADR 0006 section 7); never a real key
    // Ask Tim (D39): off in a default run, like the notify app ID. QA_ASK_TIM=1 turns the real /api/tim function on against the Anthropic mock (tests/e2e/main/ask-tim-real.spec.mjs).
    ...(process.env.QA_ASK_TIM === "1" && site === "main" ? { ASK_TIM_ENABLED: "true" } : {}),
    ...(site === "console" ? { CONSOLE_ENABLED: "true", CONSOLE_ADMIN_USER_IDS: seed.users.admin.id } : {}),
  };
  fs.mkdirSync(env.HOME, { recursive: true });
  fs.writeFileSync(path.join(SCRATCH, `seed-${site}.json`), JSON.stringify({ ...seed, site: SITE_ORIGIN, publishableKey: mocks.supabase.publishableKey, mocks: { supabase: MOCK_SUPABASE, anthropic: mocks.anthropic.url, github: mocks.github.url, places: mocks.places.url, onesignal: mocks.onesignal.url } }, null, 2), { mode: 0o600 });

  copyRepo();
  started = true;
  const swapped = swapPlaceholders();
  fs.writeFileSync(path.join(COPY, ".env"), Object.entries(env).filter(([k]) => /^(SUPABASE|DEV_|ANTHROPIC|GITHUB|GOOGLE_MAPS_API_KEY$|CONSOLE|URL$|CONTEXT)/.test(k)).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
  if (flag("--probe-context")) writeProbe();
  console.log(`mocks: supabase ${MOCK_SUPABASE}  anthropic ${mocks.anthropic.url}  github ${mocks.github.url}  places ${mocks.places.url}  onesignal ${mocks.onesignal.url}`);
  console.log(`copy: ${COPY} (${swapped} file(s) had placeholders swapped)`);
  console.log(`seed: ${path.join(SCRATCH, `seed-${site}.json`)}`);

  if (!netlify) {
    console.log("netlify-cli not found: set NETLIFY_BIN or install the pinned netlify-cli; end-to-end start is PENDING (mocks, copy and swap succeeded)");
    process.exitCode = flag("--check") || flag("--probe-context") ? 3 : 0;
    return;
  }

  const out = fs.openSync(LOG, "w", 0o600);
  child = spawn(netlify, ["dev", "--offline", "--no-open", "--skip-gitignore", "--port", String(SITE_PORT), ...(flag("--probe-context") ? ["--functions-port", String(FN_PORT)] : [])], { cwd: COPY, env, stdio: ["ignore", out, out], detached: true });
  child.on("exit", (code) => { if (!flag("--check") && !flag("--probe-context")) { console.error(`netlify dev exited (${code}); see ${LOG}`); process.exit(code || 1); } });
  console.log(`netlify dev started (pid ${child.pid}), log: ${LOG}`);

  if (flag("--probe-context")) {
    // Ask the functions server directly: it does not depend on the edge-functions runtime download.
    const r = await waitFor(`http://127.0.0.1:${FN_PORT}/__context-probe`, 120_000);
    const body = r && r.ok ? await r.json() : { error: `probe answered ${r?.status ?? "nothing"}; see ${LOG}` };
    const rec = { site, passedContextToNetlify: false, seenByFunction: body, checkedAt: new Date().toISOString(), cli: path.basename(netlify) };
    fs.writeFileSync(path.join(SCRATCH, "context-probe.json"), JSON.stringify(rec, null, 2));
    console.log(`CONTEXT as seen by a function when the runner did NOT set it: ${JSON.stringify(body.CONTEXT)} (${JSON.stringify(body)})`);
    process.exitCode = body.CONTEXT === "dev" ? 0 : 4;
    return;
  }
  const res = await waitFor(`http://127.0.0.1:${SITE_PORT}/`, 120_000);
  if (!res) fail(`netlify dev did not answer on ${SITE_PORT} within 120 s; see ${LOG}`);
  console.log(`GET / -> ${res.status}`);
  await res.arrayBuffer().catch(() => {}); // drain, so closing the server later does not trip undici
  if (flag("--check")) {
    process.exitCode = res.status === 200 ? 0 : 5;
    return;
  }
  console.log(`ready: ${SITE_ORIGIN}  (Ctrl-C to stop)`);
  await new Promise((r) => { process.on("SIGINT", r); process.on("SIGTERM", r); });
}

try { await main(); } catch (e) { if (!e.handled) { console.error(e); process.exitCode = 1; } } finally { await cleanup(); }
