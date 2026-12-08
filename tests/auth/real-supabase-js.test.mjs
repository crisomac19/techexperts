// The guard with the REAL @supabase/supabase-js (getClaims against a local ES256 JWKS), through netlify/lib/auth/index.mjs.
// Mocked: the Supabase server. Not verified here: a real project (amr shape, mfa.verify refresh, session_is_live on hosted Supabase).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { startMockSupabase } from "./helpers/mock-supabase.mjs";

const ADMIN = "11111111-1111-4111-8111-111111111111", USER = "22222222-2222-4222-8222-222222222222";
const NOW = Math.floor(Date.now() / 1000);
let mock, auth;
const saved = { ...process.env };
const envFor = (extra = {}) => Object.assign(process.env, {
  CONTEXT: "dev", URL: "http://localhost:8888", SUPABASE_URL: mock.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_dummy_for_tests",
  CONSOLE_ENABLED: "true", CONSOLE_ADMIN_USER_IDS: ADMIN }, extra);
const claims = (sub, over = {}) => ({ sub, exp: NOW + 3000, aal: "aal2", session_id: `s-${sub}`,
  amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "password", timestamp: NOW - 300 }], ...over });
const call = (route, token, { path = "/api/x", method = "GET", headers = {} } = {}) =>
  route(new Request(`http://localhost:8888${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } }));

before(async () => {
  mock = await startMockSupabase({ roles: { [ADMIN]: "super_admin", [USER]: "user" } });
  auth = await import("../../netlify/lib/auth/index.mjs");
});
after(async () => { await mock.close(); for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); });

const okHandler = async (_r, ctx) => Response.json({ user: ctx.user });

test("real supabase-js: a valid ES256 token for a user passes requireUser and the profile read carries the caller's token", async () => {
  envFor();
  const res = await call(auth.requireUser(okHandler), mock.mint(claims(USER, { aal: "aal1" })));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).user, { id: USER, role: "user" });
  const rest = mock.requests.filter((r) => r.path === "/rest/v1/profiles").at(-1);
  assert.match(rest.auth, /^Bearer ey/);
  assert.equal(rest.apikey, "sb_publishable_dummy_for_tests");
});

test("real supabase-js: token signed by another key, tampered payload, expired and wrong-iss tokens are 401", async () => {
  envFor();
  const route = auth.requireUser(okHandler);
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  const good = mock.mint(claims(USER));
  const [h, p, s] = good.split(".");
  const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url")), sub: ADMIN })).toString("base64url");
  for (const t of [mock.mint(claims(USER), { key: other }), `${h}.${forgedPayload}.${s}`, mock.mint(claims(USER, { exp: NOW - 10 })),
    mock.mint(claims(USER, { iss: "https://evil.supabase.co/auth/v1" })), mock.mint(claims(USER, { role: "anon" })), mock.mint(claims(USER, { is_anonymous: true }))]) {
    assert.equal((await call(route, t)).status, 401);
  }
});

test("real supabase-js: console happy path 200, then each console deny", async () => {
  envFor();
  const route = auth.requireConsoleAdmin(okHandler);
  assert.equal((await call(route, mock.mint(claims(ADMIN)))).status, 200);
  assert.equal((await call(route, mock.mint(claims(ADMIN, { aal: "aal1" })))).status, 403);
  assert.equal((await call(route, mock.mint(claims(USER)))).status, 403, "role user at aal2");
  assert.equal((await call(route, mock.mint(claims(ADMIN, { amr: [{ method: "oauth", timestamp: NOW - 5 }, { method: "password", timestamp: NOW - 5 }, { method: "totp", timestamp: NOW }] })))).status, 403);
  assert.equal((await call(route, mock.mint(claims(ADMIN, { amr: [{ method: "password", timestamp: NOW - 13 * 3600 }] })))).status, 403);
});

test("real supabase-js: Approve calls getUser once, after a fresh totp; stale totp is 403", async () => {
  envFor();
  const route = auth.requireConsoleAdmin(okHandler, { approve: true });
  assert.equal((await call(route, mock.mint(claims(ADMIN, { amr: [{ method: "password", timestamp: NOW - 100 }, { method: "totp", timestamp: NOW - 600 }] })))).status, 403);
  const before = mock.requests.filter((r) => r.path === "/auth/v1/user").length;
  assert.equal((await call(route, mock.mint(claims(ADMIN)))).status, 200);
  assert.equal(mock.requests.filter((r) => r.path === "/auth/v1/user").length - before, 1);
});

test("real supabase-js: SUPABASE_URL over http is a 500 outside CONTEXT=dev, and a non-loopback http host is a 500 in dev", async () => {
  const route = auth.requireUser(okHandler);
  const t = mock.mint(claims(USER));
  envFor({ CONTEXT: "production" });
  assert.equal((await call(route, t)).status, 500);
  envFor({ CONTEXT: "dev", SUPABASE_URL: "http://example.com" });
  assert.equal((await call(route, t)).status, 500);
  envFor();
  assert.equal((await call(route, t)).status, 200);
});
