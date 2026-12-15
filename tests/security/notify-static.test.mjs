// v2.3 Job notifications: static checks from the security review (docs/security/v2.3-review-notifications.md section 8: T-NT-11, T-NT-12, T-NT-13,
// and the static half of T-NT-10), plus the front-end secret and CDN rules (NT-SEC-11, NT-SEC-1). No server needed. The effective HEADERS on the
// deployed site are checked by tests/security/post-deploy-headers.mjs; here the committed config is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { SECRET_SHAPES, ONESIGNAL_SECRET_SHAPES } from "../e2e/helpers/secrets.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");
const rel = (p) => path.relative(ROOT, p);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === ".git" || n === ".netlify") continue;
    const p = path.join(dir, n);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- T-NT-11: where cdn.onesignal.com may appear
test("T-NT-11: under site/ the string cdn.onesignal.com is in js/core/push.mjs and the worker file only (outside netlify.toml and vendored code)", () => {
  const files = walk(path.join(ROOT, "site")).filter((f) => !f.split(path.sep).includes("vendor") && /\.(m?js|html?|css|json|webmanifest|svg|txt|toml)$/i.test(f));
  assert.ok(files.length > 30, "walked the site");
  const hits = files.filter((f) => /cdn\.onesignal\.com/i.test(readFileSync(f, "utf8"))).map(rel).sort();
  assert.deepEqual(hits, ["site/app/js/core/push.mjs", "site/push/onesignal/OneSignalSDKWorker.js"]);
});
test("T-NT-11: the front end never names api.onesignal.com or a OneSignal key name; only functions talk to OneSignal's API", () => {
  const bad = walk(path.join(ROOT, "site")).filter((f) => /\.(m?js|html?)$/i.test(f) && !f.split(path.sep).includes("vendor"))
    .filter((f) => /api\.onesignal\.com|ONESIGNAL_REST|ONESIGNAL_IDV|REST_API_KEY|IDV_PRIVATE/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(bad, []);
});
test("T-NT-11: exactly one script element is created for a third party, with a constant src, in core/push.mjs (NT-SEC-1 b)", () => {
  const offenders = walk(path.join(ROOT, "site/app")).filter((f) => /\.m?js$/.test(f) && !f.split(path.sep).includes("vendor"))
    .flatMap((f) => (/createElement\(\s*["'`]script["'`]\s*\)/.test(stripComments(readFileSync(f, "utf8"))) ? [rel(f)] : []));
  assert.deepEqual(offenders, ["site/app/js/core/push.mjs"], "only the push loader creates a script element");
  const src = stripComments(read("site/app/js/core/push.mjs"));
  assert.equal((src.match(/createElement\(\s*["'`]script["'`]\s*\)/g) ?? []).length, 1);
  assert.match(src, /s\.src = SDK_URL/);
  assert.match(read("site/app/js/core/push.mjs"), /export const SDK_URL = "https:\/\/cdn\.onesignal\.com\/sdks\/web\/v16\/OneSignalSDK\.page\.js";/);
});
test("T-NT-11: the worker file is exactly one line, the v16 importScripts, and nothing else lives under site/push/", () => {
  assert.equal(read("site/push/onesignal/OneSignalSDKWorker.js").trim(), 'importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");');
  assert.equal(read("site/push/onesignal/OneSignalSDKWorker.js").trim().split("\n").length, 1);
  assert.deepEqual(walk(path.join(ROOT, "site/push")).map(rel), ["site/push/onesignal/OneSignalSDKWorker.js"]);
});

// ---------------------------------------------------------------- netlify.toml (static half of T-NT-10 and T-NT-11)
function headerBlocks(toml) {
  const lines = toml.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  return lines.split(/\[\[headers\]\]/).slice(1).map((b) => ({ for: (/for\s*=\s*"([^"]*)"/.exec(b) ?? [])[1], csp: (/Content-Security-Policy\s*=\s*"([^"]*)"/.exec(b) ?? [])[1], text: b }));
}
const sources = (csp, dir) => new Set((csp.split(";").map((d) => d.trim().split(/\s+/)).find(([n]) => n === dir) ?? []).slice(1));
const toml = read("netlify.toml");
const blocks = headerBlocks(toml);

test("T-NT-11: no script-src in any netlify.toml has 'unsafe-inline', 'unsafe-eval', 'strict-dynamic', https: or *", () => {
  const withCsp = blocks.filter((b) => b.csp);
  assert.ok(withCsp.length >= 10);
  for (const b of withCsp) for (const s of sources(b.csp, "script-src")) assert.ok(s === "'self'" || /^https:\/\/cdn\.onesignal\.com\/sdks\/web\/v16\/$/.test(s), `${b.for}: script-src ${s}`);
  for (const f of ["netlify.toml", "console-site/netlify.toml"]) assert.doesNotMatch(read(f).split("\n").filter((l) => /script-src/.test(l) && !l.trim().startsWith("#")).join("\n"), /unsafe-inline|unsafe-eval|strict-dynamic|script-src[^;"]*(https:\s|\*)/);
});
test("T-NT-10 (static): /app/* names the path-scoped CDN source and the API host; the worker block is the NT-SEC-2 policy with no-cache; no Service-Worker-Allowed anywhere", () => {
  const app = blocks.find((b) => b.for === "/app/*");
  assert.ok(sources(app.csp, "script-src").has("https://cdn.onesignal.com/sdks/web/v16/"));
  assert.ok(sources(app.csp, "connect-src").has("https://api.onesignal.com"));
  assert.deepEqual([...sources(app.csp, "img-src")].sort(), ["'self'", "blob:", "data:"].sort());
  const w = blocks.find((b) => b.for === "/push/onesignal/*");
  assert.equal(w.csp, "default-src 'none'; script-src https://cdn.onesignal.com/sdks/web/v16/; connect-src https://api.onesignal.com");
  assert.match(w.text, /Cache-Control\s*=\s*"no-cache"/);
  assert.doesNotMatch(toml.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n"), /Service-Worker-Allowed/i);
});
const SW_ONLY = /^\/app\/(login|signup|forgot|reset|join|start|auth|tim)(\/|$)/;
test("T-NT-10 (static): worker-src is full URLs, never path-only or a wildcard: the two URLs in /*, /app/* and the worker block; only /app/sw.js on sign-in, join and start pages (orchestrator ruling)", () => {
  const ws = blocks.filter((b) => b.csp && /worker-src/.test(b.csp));
  assert.ok(ws.length >= 10);
  const two = /worker-src https:\/\/[a-z0-9.<>-]+\/app\/sw\.js https:\/\/[a-z0-9.<>-]+\/push\/onesignal\/OneSignalSDKWorker\.js(;|$)/;
  const one = /worker-src https:\/\/[a-z0-9.<>-]+\/app\/sw\.js(;|$)/;
  for (const b of ws) assert.match(b.csp, SW_ONLY.test(b.for) ? one : two, b.for);
  assert.equal(new Set(ws.filter((b) => !SW_ONLY.test(b.for)).map((b) => /worker-src [^;]*/.exec(b.csp)[0])).size, 1, "one two-URL value in the non-sign-in blocks");
  assert.equal(new Set(ws.filter((b) => SW_ONLY.test(b.for)).map((b) => /worker-src [^;]*/.exec(b.csp)[0])).size, 1, "one sw.js-only value in the sign-in blocks");
});
const NO_SDK = ["login", "signup", "forgot", "reset", "join", "start", "auth", "tim"];
test("T-NT-10 (static): every sign-in, join and start page has its own CSP block (with and without /*) with no OneSignal source, each a subset of /app/*", () => {
  const app = blocks.find((b) => b.for === "/app/*");
  for (const n of NO_SDK) {
    const wanted = n === "auth" ? ["/app/auth/*"] : [`/app/${n}/`, `/app/${n}/*`];
    for (const f of wanted) {
      const b = blocks.find((x) => x.for === f && x.csp);
      assert.ok(b, `a CSP block for ${f} (security review N9-1: /app/start/ included)`);
      assert.doesNotMatch(b.csp, /onesignal/i, f);
      for (const dir of b.csp.split(";").map((d) => d.trim().split(/\s+/)[0])) for (const s of sources(b.csp, dir)) assert.ok(sources(app.csp, dir).has(s) || dir === "script-src" && s === "'self'", `${f}: ${dir} ${s} is not in /app/*`);
      assert.ok(sources(b.csp, "script-src").has("'self'") && sources(b.csp, "script-src").size === 1, `${f}: script-src 'self' only`);
    }
  }
});
test("T-NT-10 (static) scanner can fail: a block that names OneSignal, or a missing /app/start/ block, is caught", () => {
  const fake = headerBlocks('[[headers]]\n  for = "/app/login/"\n  [headers.values]\n    Content-Security-Policy = "default-src \'self\'; script-src \'self\' https://cdn.onesignal.com/sdks/web/v16/"\n');
  assert.match(fake[0].csp, /onesignal/i);
  assert.equal(headerBlocks(toml.replace(/\[\[headers\]\]\n\s*for = "\/app\/start\/"[\s\S]*?(?=\[\[headers\]\])/, "")).find((x) => x.for === "/app/start/"), undefined);
});

// ---------------------------------------------------------------- T-NT-12: environment reads per file
const envNames = (file) => { const s = stripComments(read(file)); return new Set([...s.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]).concat([...s.matchAll(/devBaseUrl\(\s*["']([A-Z0-9_]+)["']/g)].map((m) => m[1]), [...s.matchAll(/DEV_BASE_URL_NAME\s*=\s*"([A-Z0-9_]+)"/g)].map((m) => m[1]))); };
test("T-NT-12: notify.mjs and its modules read only ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY, NOTIFY_ENABLED, URL (and the dev name) and never the identity key", () => {
  const got = new Set(["netlify/functions/notify.mjs", "netlify/lib/notify-common.mjs", "netlify/lib/notify-text.mjs"].flatMap((f) => [...envNames(f)]));
  assert.deepEqual([...got].sort(), ["NOTIFY_ENABLED", "ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY", "URL"]);
  assert.ok(!envNames("netlify/lib/onesignal.mjs").has("ONESIGNAL_IDV_PRIVATE_KEY"), "the shared client never reads a key from the environment itself");
  assert.deepEqual([...envNames("netlify/lib/onesignal.mjs")], ["DEV_ONESIGNAL_URL"]);
});
test("T-NT-12: notify-token.mjs reads only the App ID, the identity key and NOTIFY_ENABLED, and never the REST key", () => {
  assert.deepEqual([...envNames("netlify/functions/notify-token.mjs")].sort(), ["NOTIFY_ENABLED", "ONESIGNAL_APP_ID", "ONESIGNAL_IDV_PRIVATE_KEY"]);
});
test("T-NT-12: public-config reads exactly four names (plus ASK_TIM_ENABLED, ADR 0008), never the REST key or the identity key", () => {
  const src = stripComments(read("netlify/functions/public-config.mjs"));
  assert.deepEqual([...envNames("netlify/functions/public-config.mjs")].sort(), ["ASK_TIM_ENABLED", "NOTIFY_ENABLED", "ONESIGNAL_APP_ID", "SUPABASE_PUBLISHABLE_KEY"]); // SUPABASE_URL goes through supabaseUrl()
  assert.match(src, /supabaseUrl\(\)/);
  assert.doesNotMatch(src, /REST_API_KEY|IDV_PRIVATE/);
});
test("T-NT-12 / F-8: tim.mjs and its libraries read only ASK_TIM_ENABLED, ANTHROPIC_API_KEY, ASK_TIM_MODEL and the dev base URL (through devBaseUrl), never a Supabase secret or the OneSignal keys", () => {
  const files = ["netlify/functions/tim.mjs", "netlify/lib/tim-common.mjs", "netlify/lib/tim-prompt.mjs", "netlify/lib/anthropic-client.mjs"];
  const got = new Set(files.flatMap((f) => [...envNames(f)]));
  const allowed = new Set(["ASK_TIM_ENABLED", "ANTHROPIC_API_KEY", "ASK_TIM_MODEL", "DEV_ANTHROPIC_BASE_URL"]);
  assert.deepEqual([...got].filter((n) => !allowed.has(n)), [], "a new environment name in Ask Tim's files is a review item");
  for (const n of ["ASK_TIM_ENABLED", "ANTHROPIC_API_KEY"]) assert.ok(got.has(n), n);
  const src = files.map((f) => stripComments(read(f))).join("\n");
  assert.doesNotMatch(src, /SUPABASE_SECRET|sb_secret_|service_role|ONESIGNAL|NOTIFY_ENABLED|GITHUB_TOKEN/);
});
test("T-NT-12 / F-8: the env-name scan can fail (a fake tim.mjs with an extra name is caught)", () => {
  const fake = stripComments('const a = process.env.ASK_TIM_ENABLED; const b = process.env.SUPABASE_SECRET_KEY;');
  assert.deepEqual([...fake.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]), ["ASK_TIM_ENABLED", "SUPABASE_SECRET_KEY"]);
});
test("T-NT-12: no console function, console library, console config or console-site file names a OneSignal or notify variable (D13, D16)", () => {
  const files = [...walk(path.join(ROOT, "netlify/functions-console")), ...walk(path.join(ROOT, "netlify/lib/console")), ...walk(path.join(ROOT, "console-site"))].filter((f) => /\.(m?js|html?|toml|json)$/.test(f));
  assert.ok(files.length > 10);
  assert.deepEqual(files.filter((f) => /ONESIGNAL_|NOTIFY_ENABLED|DEV_ONESIGNAL|onesignal\.com/.test(readFileSync(f, "utf8"))).map(rel), []);
});
test("T-NT-12: the OneSignal secrets are named only by the functions that need them (a new reader is a review item)", () => {
  const readers = (re) => walk(path.join(ROOT, "netlify")).filter((f) => /\.m?js$/.test(f) && re.test(stripComments(readFileSync(f, "utf8")))).map(rel).sort();
  assert.deepEqual(readers(/ONESIGNAL_REST_API_KEY/), ["netlify/functions/notify.mjs".replace("functions/notify.mjs", "lib/notify-common.mjs")]);
  assert.deepEqual(readers(/ONESIGNAL_IDV_PRIVATE_KEY/), ["netlify/functions/notify-token.mjs"]);
});

// ---------------------------------------------------------------- T-NT-13: the secret scan knows the OneSignal shapes
const part = (...p) => p.join("");
test("T-NT-13: the secret scan flags an App API key (os_v2_app_) and an Organization key (os_v2_org_), built at run time", () => {
  assert.match(`Authorization: Key ${part("os_v2_", "app_")}${"a1b2".repeat(8)}`, ONESIGNAL_SECRET_SHAPES);
  assert.match(part("os_v2_", "org_") + "x".repeat(24), ONESIGNAL_SECRET_SHAPES);
  assert.match(part("os_v2_", "app_") + "x".repeat(24), SECRET_SHAPES, "the shared scan includes them");
});
test("T-NT-13: it flags a base64-encoded PEM (the identity-verification env value) and the plain PEM header, and not ordinary text or an App ID", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const pem = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" });
  const b64 = Buffer.from(pem).toString("base64");
  assert.ok(b64.startsWith(part("LS0tLS1C", "RUdJTi")), "the fixture is what OneSignal's PEM looks like in an env var");
  assert.match(b64, SECRET_SHAPES);
  assert.match(pem, SECRET_SHAPES);
  for (const ok of ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "os_v2 is a prefix", "Key rotation", "LS0tLS1 is not enough", "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"]) assert.doesNotMatch(ok, SECRET_SHAPES, ok);
});
test("T-NT-13: nothing under site/, console-site/, netlify/ or the committed docs holds an OneSignal secret shape (a dummy key must be built at run time)", () => {
  const hits = ["site", "console-site", "netlify", "docs/api", "docs/runbooks", "docs/adr", "tests/functions", "tests/e2e", "tests/live", "tests/unit", "supabase"].flatMap((d) => walk(path.join(ROOT, d)))
    .filter((f) => /\.(m?js|html?|json|md|toml|css|svg)$/.test(f) && !f.endsWith("post-deploy-headers.mjs"))
    .flatMap((f) => (ONESIGNAL_SECRET_SHAPES.test(readFileSync(f, "utf8")) ? [rel(f)] : []));
  assert.deepEqual(hits, [], "a literal os_v2_ key or base64 PEM in a committed file (security review N9-8: build fixtures from parts)");
});
