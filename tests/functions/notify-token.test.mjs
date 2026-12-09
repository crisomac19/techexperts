// POST /api/notify/token through the REAL guard (requireUser): a OneSignal Identity Verification JWT for the caller's own id. ADR 0007 section 2.
// The key pair is generated here; the token is verified with the matching PUBLIC key. No network: any fetch other than the Supabase stand-in fails the test.
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, verify } from "node:crypto";
import { startMockSupabase } from "../auth/helpers/mock-supabase.mjs";

const { default: tokenFn, config } = await import("../../netlify/functions/notify-token.mjs");
const { guardInfo } = await import("../../netlify/lib/auth/index.mjs");
const { parseIdentityKey } = await import("../../netlify/lib/onesignal.mjs");

const SITE = "https://hearthlist.example";
const PUB = "sb_publishable_testkey123";
const APP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const sb = await startMockSupabase({ roles: { [UID]: "user" } });
after(() => sb.close());
const bearer = () => sb.mint({ sub: UID, exp: Math.floor(Date.now() / 1000) + 3600 });

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" });
const sec1 = privateKey.export({ type: "sec1", format: "pem" });
const b64 = (s) => Buffer.from(s).toString("base64");

let logs, realFetch, outbound;
const realConsole = { log: console.log, error: console.error, warn: console.warn };
beforeEach(() => {
  for (const k of ["NOTIFY_ENABLED", "DEV_ONESIGNAL_URL"]) delete process.env[k];
  process.env.URL = SITE;
  process.env.CONTEXT = "dev";
  process.env.SUPABASE_URL = sb.url;
  process.env.SUPABASE_PUBLISHABLE_KEY = PUB;
  process.env.ONESIGNAL_APP_ID = APP_ID;
  process.env.ONESIGNAL_IDV_PRIVATE_KEY = b64(pkcs8);
  delete process.env.ONESIGNAL_REST_API_KEY;
  logs = []; outbound = [];
  for (const k of ["log", "error", "warn"]) console[k] = (...a) => { logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    if (url.origin !== sb.url) outbound.push(url.href);
    return realFetch(input, init);
  };
});
afterEach(() => { globalThis.fetch = realFetch; Object.assign(console, realConsole); });

const call = (body, { method = "POST", auth = true, headers = {}, raw, query = "" } = {}) => tokenFn(new Request(`${SITE}/api/notify/token${query}`, {
  method, headers: { "Content-Type": "application/json", Origin: SITE, "Sec-Fetch-Site": "same-origin", ...(auth ? { Authorization: `Bearer ${bearer()}` } : {}), ...headers },
  ...(method === "GET" ? {} : { body: raw ?? JSON.stringify(body ?? {}) }),
}), { requestId: "req-01abc" });
const json = async (res) => JSON.parse(await res.text());
const parts = (t) => t.split(".");
const claims = (t) => JSON.parse(Buffer.from(parts(t)[1], "base64url"));

test("user route with the right path and no rateLimit rule", () => {
  assert.equal(guardInfo(tokenFn)?.kind, "user");
  assert.equal(config.path, "/api/notify/token");
  assert.equal(config.rateLimit, undefined);
});

test("401 without a token or with a cookie only; cross-site 403; 405 for a wrong method", async () => {
  assert.equal((await call({}, { auth: false })).status, 401);
  assert.equal((await call({}, { auth: false, headers: { Cookie: `sb-access-token=${bearer()}` } })).status, 401);
  assert.equal((await call({}, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  const res = await call(null, { method: "GET" });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "POST");
});

test("200: an ES256 token that verifies with the matching public key; claims are exactly iss, iat, exp and identity.external_id = the caller", async () => {
  const before = Math.floor(Date.now() / 1000);
  const res = await call({});
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.deepEqual(Object.keys(body).sort(), ["expires_in", "token"]);
  const t = body.token;
  const [h, p, s] = parts(t);
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", typ: "JWT" });
  assert.equal(Buffer.from(s, "base64url").length, 64, "raw r||s (IEEE P1363), not DER");
  assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), "signature verifies");
  const c = claims(t);
  assert.deepEqual(Object.keys(c).sort(), ["exp", "iat", "identity", "iss"]);
  assert.equal(c.iss, APP_ID);
  assert.deepEqual(c.identity, { external_id: UID });
  assert.ok(Number.isInteger(c.exp) && c.exp < 1e11, "exp is in SECONDS");
  assert.ok(c.exp <= Math.floor(Date.now() / 1000) + 3600, "never more than 1 hour ahead");
  assert.ok(c.exp > before + 3000, "close to the hour: long enough to be useful");
  assert.equal(body.expires_in, c.exp - c.iat);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(outbound, [], "no call to OneSignal or anyone else");
});

test("the external id is the guard's verified user: a body, query or header naming someone else changes nothing, and the body is not even read", async () => {
  for (const res of [
    await call({ external_id: OTHER, user_id: OTHER, sub: OTHER, identity: { external_id: OTHER } }),
    await call(null, { raw: "{{{ not json", query: `?external_id=${OTHER}&user_id=${OTHER}`, headers: { "X-User-Id": OTHER, "X-External-Id": OTHER } }),
  ]) {
    assert.equal(res.status, 200);
    assert.deepEqual(claims((await json(res)).token).identity, { external_id: UID });
  }
});

test("one key format only: base64 of the PEM (PKCS8 or SEC1 EC). A raw PEM, one with literal \\n, or a base64 value with a stray space is 500 not_configured", async () => {
  for (const f of [b64(pkcs8), b64(sec1), `  ${b64(pkcs8)}\n`]) {
    process.env.ONESIGNAL_IDV_PRIVATE_KEY = f;
    const res = await call({});
    assert.equal(res.status, 200, f.slice(0, 30));
    const [h, p, s] = parts((await json(res)).token);
    assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
  }
  for (const f of [pkcs8, sec1, pkcs8.replace(/\n/g, "\\n"), `${b64(pkcs8).slice(0, 40)} ${b64(pkcs8).slice(40)}`]) {
    process.env.ONESIGNAL_IDV_PRIVATE_KEY = f;
    assert.equal((await call({})).status, 500, f.slice(0, 30));
  }
});

test("kill switch: only the exact value false turns it off, before the key is read", async () => {
  process.env.NOTIFY_ENABLED = "false";
  delete process.env.ONESIGNAL_IDV_PRIVATE_KEY;
  const res = await call({});
  assert.equal(res.status, 503);
  assert.deepEqual(await json(res), { error: "unavailable" });
  process.env.ONESIGNAL_IDV_PRIVATE_KEY = b64(pkcs8);
  for (const v of ["", "FALSE", "0", "true"]) { process.env.NOTIFY_ENABLED = v; assert.equal((await call({})).status, 200, v); }
});

test("fail closed: a missing, garbage, wrong-curve or public-only key, or a bad App ID, gives 500 not_configured with the NAME logged and no token", async () => {
  const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" });
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
  const pubOnly = publicKey.export({ type: "spki", format: "pem" });
  const keyCases = [undefined, "", "   ", "not a key", b64("not a key"), b64(p384), p384, b64(rsa), pubOnly, b64(pubOnly), pkcs8.slice(0, 120), b64(pkcs8.slice(0, 120))];
  for (const k of keyCases) {
    logs.length = 0;
    if (k === undefined) delete process.env.ONESIGNAL_IDV_PRIVATE_KEY; else process.env.ONESIGNAL_IDV_PRIVATE_KEY = k;
    const res = await call({});
    const text = await res.text();
    assert.equal(res.status, 500, String(k).slice(0, 30));
    assert.deepEqual(JSON.parse(text), { error: "server_error", reason: "not_configured" });
    assert.ok(logs.some((l) => l.includes("ONESIGNAL_IDV_PRIVATE_KEY")));
    assert.ok(!text.includes("BEGIN") && !logs.join("\n").includes("BEGIN"));
  }
  process.env.ONESIGNAL_IDV_PRIVATE_KEY = b64(pkcs8);
  for (const bad of [undefined, "nope", ""]) {
    logs.length = 0;
    if (bad === undefined) delete process.env.ONESIGNAL_APP_ID; else process.env.ONESIGNAL_APP_ID = bad;
    assert.equal((await call({})).status, 500);
    assert.ok(logs.some((l) => l.includes("ONESIGNAL_APP_ID")));
  }
  assert.equal(parseIdentityKey(undefined), null);
  assert.equal(parseIdentityKey(b64(pkcs8))?.asymmetricKeyType, "ec");
});

test("logs carry no token, key material, user id or App ID", async () => {
  const res = await call({});
  const t = (await json(res)).token;
  await call({}, { headers: { "Sec-Fetch-Site": "same-origin" } });
  process.env.ONESIGNAL_IDV_PRIVATE_KEY = "garbage";
  await call({});
  const text = logs.join("\n");
  for (const m of [t, parts(t)[1], "eyJ", "os_v2_", "Key ", UID, APP_ID, b64(pkcs8).slice(0, 40), "BEGIN", "LS0tLS1C" + "RUdJTi"]) assert.ok(!text.includes(m), `log contains ${m.slice(0, 20)}`);
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text));
  for (const line of text.split("\n").filter((l) => l.startsWith("{"))) assert.ok(Object.keys(JSON.parse(line)).every((k) => ["fn", "rid", "status", "ms", "reason"].includes(k)), line);
  for (const line of text.split("\n").filter((l) => !l.startsWith("{"))) assert.match(line, /^notify-token: ONESIGNAL_IDV_PRIVATE_KEY not set or not valid/); // the name, never the value
});

test("this function reads only its listed env vars and never the REST key; the other function never reads the IDV key", () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const names = (src) => [...new Set([...src.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(names(read("netlify/functions/notify-token.mjs")), ["NOTIFY_ENABLED", "ONESIGNAL_APP_ID", "ONESIGNAL_IDV_PRIVATE_KEY"]);
  assert.ok(!read("netlify/functions/notify-token.mjs").includes("ONESIGNAL_REST_API_KEY"));
  assert.ok(!read("netlify/functions/notify.mjs").includes("IDV") && !read("netlify/lib/notify-common.mjs").includes("IDV"));
  assert.deepEqual(names(read("netlify/lib/onesignal.mjs")), [], "the provider module reads no env var: callers pass the values in");
});
