// Self-test for tests/live/notify-live-check.mjs: part A passes against a faithful stand-in for the site (real signIdentityToken), FAILS when the site
// misbehaves (each way), never prints a token or password, and the script refuses to run in CI. Part B lists every point the security review asked for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.NOTIFY_LIVE_CHECK_IMPORTED = "1";
const { partA, POINTS } = await import("../live/notify-live-check.mjs");
const { signIdentityToken } = await import("../../netlify/lib/onesignal.mjs");
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../live/notify-live-check.mjs");

const SITE = "https://hearthlist.example", SB = "https://project.supabase.example";
const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ME = "11111111-1111-4111-8111-111111111111";
const PUB = ["sb_publishable_", "x".repeat(20)].join("");
const PASSWORD = `pw-${Math.random().toString(36).slice(2)}-secret`;
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const js = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A stand-in for the deployed site. `flaw` names one thing it gets wrong. */
function site(flaw = null) {
  return async (url, init = {}) => {
    const u = new URL(url), p = u.pathname, authed = /^Bearer /.test(init.headers?.authorization ?? "");
    if (u.origin === SB) return init.body && JSON.parse(init.body).password === PASSWORD ? js(200, { access_token: "sess-token", user: { id: ME } }) : js(400, {});
    if (p === "/api/public-config") return js(200, flaw === "config_extra" ? { supabaseUrl: SB, publishableKey: PUB, onesignalAppId: APP, extra: 1 } : { supabaseUrl: SB, publishableKey: PUB, onesignalAppId: flaw === "kill" ? null : APP });
    if (p === "/api/notify/token") {
      if (!authed) return js(flaw === "open" ? 200 : 401, {});
      let { token } = signIdentityToken({ appId: APP, externalId: flaw === "trusts_body" ? JSON.parse(init.body).external_id : ME, key: privateKey });
      if (flaw === "long_exp") { const [h, c, s] = token.split("."); const cl = JSON.parse(Buffer.from(c, "base64url")); cl.exp = cl.iat + 7200; token = `${h}.${Buffer.from(JSON.stringify(cl)).toString("base64url")}.${s}`; }
      if (flaw === "alg") { const [, c, s] = token.split("."); token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${c}.${s}`; }
      if (flaw === "no_key") return js(500, { error: "server_error", reason: "not_configured" });
      return js(200, { token, expires_in: 3540 });
    }
    if (p === "/api/notify") {
      if (!authed) return js(init.method === "GET" ? 405 : 401, {});
      if (init.headers?.origin !== SITE) return js(flaw === "csrf" ? 200 : 403, {});
      return js(flaw === "leaky_404" ? 200 : 404, { error: "not_found" });
    }
    return js(404, {});
  };
}
const run = (flaw, creds = true) => { const lines = []; return partA({ site: SITE, ...(creds ? { email: "test@hearthlist.test", password: PASSWORD } : {}), fetchImpl: site(flaw), out: (l) => lines.push(l) }).then((r) => ({ ...r, lines })); };

test("against a faithful site every automatic check passes, and a token or the password is never printed", async () => {
  const r = await run(null);
  assert.equal(r.failed, 0, r.lines.join("\n"));
  assert.ok(r.results.filter((x) => x.level === "PASS").length >= 15);
  const all = r.lines.join("\n");
  assert.ok(!all.includes(PASSWORD) && !/eyJ/.test(all) && !all.includes("sess-token") && !all.includes(ME), "no secret, token or id in the output");
});

test("without LIVE_EMAIL and LIVE_PASSWORD the signed-in checks are reported as NOT RUN, not passed", async () => {
  const r = await run(null, false);
  assert.equal(r.failed, 0);
  assert.ok(r.results.some((x) => x.level === "INFO" && /A3 signed-in token checks NOT RUN/.test(x.name)));
  assert.ok(!r.results.some((x) => /^A3 token/.test(x.name)));
});

test("it FAILS for each flaw: feature off, extra config key, open token route, token naming the body's id, a 2 hour token, a wrong alg, no signing key, an open CSRF door, a 200 for a stranger's job", async () => {
  const expect = { kill: /onesignalAppId is a UUID/, config_extra: /exactly supabaseUrl/, open: /\/api\/notify\/token with no token is 401/, trusts_body: /external_id is the signed-in account's own id/,
    long_exp: /exp - iat is at most 3600/, alg: /header is exactly/, no_key: /answers 200 with a token/, csrf: /foreign Origin is 403/, leaky_404: /not yours is 404/ };
  for (const [flaw, re] of Object.entries(expect)) {
    const r = await run(flaw);
    assert.ok(r.results.some((x) => x.level === "FAIL" && re.test(x.name)), `${flaw} must fail ${re}: ${r.lines.filter((l) => l.startsWith("FAIL")).join(" | ")}`);
  }
});

test("a wrong password is a FAIL for the sign-in, with no password in the output", async () => {
  const lines = [];
  const r = await partA({ site: SITE, email: "x@hearthlist.test", password: "wrong-password-1", fetchImpl: site(), out: (l) => lines.push(l) });
  assert.ok(r.results.some((x) => x.level === "FAIL" && /A3 sign in/.test(x.name)));
  assert.ok(!lines.join("\n").includes("wrong-password-1"));
});

test("part B holds every point the reviews asked for: the iPhone six, Android, two-device send, the shared phone, the spoof test, the eyJ check, no-slash pages, externalId, the kill switch, screen readers", () => {
  const ids = POINTS.map((p) => p.id);
  for (const id of ["B1", "B2", "B3", "B4", "B5", "B6", "B6a", "B6b", "B7", "B8", "B9", "B10", "B11", "B12"]) assert.ok(ids.includes(id), id);
  const text = JSON.stringify(POINTS);
  assert.match(text, /OneSignal\.login\('<account B id>'\)/, "the NT-SEC-6 (f) spoof test");
  assert.match(text, /starts with eyJ/);
  assert.match(text, /\/app\/start\/ and \/app\/login \(typed without the slash\)/);
  assert.match(text, /OneSignal\.User\.externalId/);
  assert.match(text, /\/push\/onesignal\/ registration is gone/);
  assert.match(text, /fallback order starts at step 1 \(nested scope\)/);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(POINTS.every((p) => p.steps.length >= 1 && p.title.length > 10));
});

test("it refuses to run in CI, refuses a placeholder or http site, and --list needs no network", () => {
  const env = { PATH: process.env.PATH };
  assert.equal(spawnSync(process.execPath, [SCRIPT, "--list"], { env: { ...env, CI: "1" }, encoding: "utf8" }).status, 2);
  for (const site of ["http://hearthlist.example", "https://<main-host>", ""]) assert.equal(spawnSync(process.execPath, [SCRIPT], { env: { ...env, SITE: site }, encoding: "utf8" }).status, 2, site);
  const l = spawnSync(process.execPath, [SCRIPT, "--list"], { env, encoding: "utf8" });
  assert.equal(l.status, 0); assert.equal(l.stdout.trim().split("\n").length, POINTS.length);
});
