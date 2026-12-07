import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createGuard, originsFor, LIVENESS_RPC } from "./function-auth-guard.mjs";

const URL_ = "https://abc.supabase.co", PUB = "sb_publishable_dummy_for_tests", SECRET = "sb_secret_dummy_must_never_be_read";
const ORIGIN = "https://console.hearthlist.example";
const NOW = 1_800_000_000;
const HOOK = "h".repeat(40);
const base = { iss: `${URL_}/auth/v1`, aud: "authenticated", role: "authenticated", is_anonymous: false, exp: NOW + 3000, aal: "aal2", session_id: "s-1" };
const amr = (password = NOW - 600, totp = NOW - 60) => [{ method: "totp", timestamp: totp }, { method: "password", timestamp: password }];
const TOKENS = { // token -> claims, standing in for the project's signing keys
  "tok-admin-aaaaaaaa": { ...base, sub: "u-admin", amr: amr() },
  "tok-user-aaaaaaaaa": { ...base, sub: "u-user", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  "tok-noprofile-aaaa": { ...base, sub: "u-ghost" },
  "tok-anon-aaaaaaaaa": { ...base, sub: "u-admin", role: "anon" },
  "tok-anonuser-aaaaa": { ...base, sub: "u-admin", is_anonymous: true },
  "tok-wrongiss-aaaaa": { ...base, sub: "u-admin", iss: "https://evil.supabase.co/auth/v1" },
  "tok-wrongaud-aaaaa": { ...base, sub: "u-admin", aud: "other" },
  "tok-expired-aaaaaa": { ...base, sub: "u-admin", exp: NOW - 1 },
  "tok-aal1-admin-aaa": { ...base, sub: "u-admin", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  "tok-old-admin-aaaa": { ...base, sub: "u-admin", amr: amr(NOW - 13 * 3600, NOW - 60) },
  "tok-oauth-admin-aa": { ...base, sub: "u-admin", amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 100 }] },
  "tok-stale-totp-aaa": { ...base, sub: "u-admin", amr: amr(NOW - 600, NOW - 6 * 60) },
  "tok-signedout-aaaa": { ...base, sub: "u-admin", session_id: "s-dead", amr: amr() },
  "tok-userasuser-aaa": { ...base, sub: "u-super2", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
};
const PROFILES = { "u-admin": "super_admin", "u-user": "user", "u-super2": "super_admin" };

function harness({ envExtra = {}, publishable = PUB, getClaimsThrows = false, log, roleRows = PROFILES } = {}) {
  const reads = new Set(), clients = [], handlerCalls = [];
  const env = new Proxy({ SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: SECRET, SUPABASE_HOOK_SECRET: HOOK, ...envExtra }, {
    get: (t, k) => { reads.add(String(k)); return t[k]; },
    ownKeys: (t) => { reads.add("<enumerated>"); return Reflect.ownKeys(t); },
  });
  const createClient = (url, key, opts) => {
    const bearer = opts?.global?.headers?.Authorization?.replace("Bearer ", "") ?? null;
    const c = { url, key, opts, bearer, queries: [], claimsCalls: [], userCalls: [], rpcCalls: [] };
    c.auth = {
      getClaims: async (jwt) => {
        c.claimsCalls.push(jwt);
        if (getClaimsThrows) throw new Error(`boom ${jwt}`);
        const claims = TOKENS[jwt];
        return claims ? { data: { claims }, error: null } : { data: null, error: { message: "invalid JWT" } };
      },
      getUser: async (jwt) => {
        c.userCalls.push(jwt);
        const claims = TOKENS[jwt];
        return claims && claims.session_id !== "s-dead" ? { data: { user: { id: claims.sub } }, error: null } : { data: null, error: { message: "session_not_found" } };
      },
    };
    // Fake RLS: the profiles select only returns the caller's own row, and only when a caller token is attached.
    c.from = (table) => ({ select: () => ({ eq: (col, val) => ({ maybeSingle: async () => {
      c.queries.push([table, col, val]);
      const own = bearer && TOKENS[bearer]?.sub === val;
      return { data: own && roleRows[val] ? { role: roleRows[val] } : null, error: null };
    } }) }) });
    // Fake liveness RPC: no arguments, answers only for the caller's own session.
    c.rpc = async (name, args) => {
      c.rpcCalls.push([name, args]);
      if (name !== LIVENESS_RPC || !bearer) return { data: null, error: { message: "not allowed" } };
      return { data: TOKENS[bearer]?.session_id !== "s-dead", error: null };
    };
    clients.push(c);
    return c;
  };
  const guard = createGuard({ env, createClient, allowedOrigins: [ORIGIN], now: () => NOW, log });
  const ok = async (_req, ctx) => { handlerCalls.push(ctx?.user ?? "no-user"); return Response.json({ ok: true, user: ctx?.user }); };
  return {
    guard, reads, clients, handlerCalls,
    route: guard.requireRole("super_admin", ok), // a console endpoint
    approve: guard.requireRole("super_admin", ok, { approve: true }),
    app: guard.requireUser(ok),
    pub: guard.publicRoute(ok),
    machine: guard.requireMachine(async (_r, ctx) => Response.json({ ok: true, raw: ctx.rawBody })),
  };
}
const req = (headers = {}, method = "POST") => new Request(`${ORIGIN}/api/console/agents`, { method, headers: { origin: ORIGIN, ...headers } });
const bearer = (t) => ({ authorization: `Bearer ${t}` });
const json = async (r) => ({ status: r.status, body: await r.json() });
const sign = (raw, ts = NOW, secret = HOOK) => ({ "x-hearthlist-timestamp": String(ts), "x-hearthlist-signature": createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex") });

// ---- the deny paths first ----------------------------------------------------------------------------------------
test("missing token -> 401, handler never runs, Supabase never called", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req())), { status: 401, body: { error: "unauthorized" } });
  assert.equal(h.handlerCalls.length, 0);
  assert.equal(h.clients.length, 0);
});

test("malformed Authorization headers -> 401", async () => {
  const h = harness();
  for (const authorization of ["Basic dXNlcjpwYXNz", "Bearer", "Bearer ", "bearer tok-admin-aaaaaaaa", "Bearer a b"]) {
    assert.equal((await h.route(req({ authorization }))).status, 401, authorization);
  }
});

test("a token in a cookie, query string or body only -> 401 (identity comes only from Authorization)", async () => {
  const h = harness();
  const url = `${ORIGIN}/api/console/agents?access_token=tok-admin-aaaaaaaa`;
  assert.equal((await h.route(new Request(url, { method: "POST", headers: { origin: ORIGIN, cookie: "sb-access-token=tok-admin-aaaaaaaa" }, body: '{"access_token":"tok-admin-aaaaaaaa"}' }))).status, 401);
  assert.equal(h.handlerCalls.length, 0);
});

test("bad, expired, wrong-iss, wrong-aud, non-authenticated and anonymous-user tokens -> 401, and profiles is never queried", async () => {
  const h = harness();
  for (const t of ["not-a-real-token-xx", "tok-expired-aaaaaa", "tok-wrongiss-aaaaa", "tok-wrongaud-aaaaa", "tok-anon-aaaaaaaaa", "tok-anonuser-aaaaa"]) {
    assert.deepEqual(await json(await h.route(req(bearer(t)))), { status: 401, body: { error: "unauthorized" } }, t);
    assert.deepEqual(await json(await h.app(req(bearer(t)))), { status: 401, body: { error: "unauthorized" } }, t);
  }
  assert.equal(h.clients.flatMap((c) => c.queries).length, 0);
  assert.equal(h.handlerCalls.length, 0);
});

test("a valid token with no profile row gets the same 403 as the wrong role", async () => {
  const h = harness();
  const ghost = await json(await h.app(req(bearer("tok-noprofile-aaaa"))));
  const wrong = await json(await h.route(req(bearer("tok-user-aaaaaaaaa"))));
  assert.deepEqual(ghost, wrong);
  assert.deepEqual(wrong, { status: 403, body: { error: "forbidden" } });
});

test("Origin: foreign or missing on a POST -> 403 before any token work; GET without Origin is allowed through", async () => {
  const h = harness();
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), origin: "https://evil.example" }))).status, 403);
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), origin: "https://app.hearthlist.example" }))).status, 403, "the main site is not the console origin");
  const noOrigin = new Request(`${ORIGIN}/api/console/agents`, { method: "POST", headers: bearer("tok-admin-aaaaaaaa") });
  assert.equal((await h.route(noOrigin)).status, 403);
  assert.equal(h.clients.length, 0);
  const get = new Request(`${ORIGIN}/api/console/agents`, { method: "GET", headers: bearer("tok-admin-aaaaaaaa") });
  assert.equal((await h.route(get)).status, 200);
});

test("origins are per site: localhost only when CONTEXT=dev", () => {
  assert.deepEqual(originsFor({ URL: "https://a.example" }), ["https://a.example"]);
  assert.deepEqual(originsFor({ URL: "https://a.example", CONTEXT: "production" }), ["https://a.example"]);
  assert.deepEqual(originsFor({ URL: "https://a.example", CONTEXT: "dev" }), ["https://a.example", "http://localhost:8888"]);
});

// ---- app endpoints: user or super_admin --------------------------------------------------------------------------
test("app endpoint: role user -> 200 and super_admin -> 200 (no MFA needed); no liveness or getUser call", async () => {
  const h = harness();
  assert.equal((await h.app(req(bearer("tok-user-aaaaaaaaa")))).status, 200);
  assert.equal((await h.app(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
  assert.equal(h.clients.flatMap((c) => c.rpcCalls).length + h.clients.flatMap((c) => c.userCalls).length, 0);
});

// ---- console endpoints: super_admin plus aal2, age, liveness -----------------------------------------------------
test("console: role user -> 403; super_admin at aal2 -> 200 with the user and a db client for the handler", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-user-aaaaaaaaa")))), { status: 403, body: { error: "forbidden" } });
  assert.equal(h.handlerCalls.length, 0);
  const ok = await json(await h.route(req(bearer("tok-admin-aaaaaaaa"))));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.user, { id: "u-admin", role: "super_admin" });
});

test("console: super_admin at aal1 -> 403 mfa_required, only after the role check passed", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-aal1-admin-aaa")))), { status: 403, body: { error: "forbidden", code: "mfa_required" } });
  assert.deepEqual(await json(await h.route(req(bearer("tok-user-aaaaaaaaa")))), { status: 403, body: { error: "forbidden" } }, "a plain user learns nothing about MFA");
  assert.equal(h.handlerCalls.length, 0);
});

test("console: the primary sign-in (amr password or oauth) must be under 12 hours old; a refreshed token does not reset it", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-old-admin-aaaa")))), { status: 403, body: { error: "forbidden", code: "session_too_old" } });
  assert.equal((await h.route(req(bearer("tok-oauth-admin-aa")))).status, 200, "Google sign-in counts as the primary method");
});

test("console: the session-liveness RPC runs on every request; a signed-out session -> 401", async () => {
  const h = harness();
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  const rpcs = h.clients.flatMap((c) => c.rpcCalls);
  assert.deepEqual(rpcs, [[LIVENESS_RPC, undefined], [LIVENESS_RPC, undefined]]); // no caller-supplied argument, no caching
  assert.deepEqual(await json(await h.route(req(bearer("tok-signedout-aaaa")))), { status: 401, body: { error: "unauthorized" } });
});

test("console: role removed in SQL -> the very next request is 403 (nothing is cached)", async () => {
  const rows = { ...PROFILES };
  const h = harness({ roleRows: rows });
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
  rows["u-admin"] = "user";
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 403);
});

test("console routes do NOT call getUser (rate limit: 30 requests per 5 min per IP); only Approve does, once", async () => {
  const h = harness();
  for (let i = 0; i < 5; i++) await h.route(req(bearer("tok-admin-aaaaaaaa")));
  assert.equal(h.clients.flatMap((c) => c.userCalls).length, 0);
  const ok = await h.approve(req(bearer("tok-admin-aaaaaaaa")));
  assert.equal(ok.status, 200);
  assert.deepEqual(h.clients.flatMap((c) => c.userCalls), ["tok-admin-aaaaaaaa"]);
});

test("Approve: a TOTP verified more than 5 minutes ago -> 403 fresh_mfa_required; fresh TOTP -> 200", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.approve(req(bearer("tok-stale-totp-aaa")))), { status: 403, body: { error: "forbidden", code: "fresh_mfa_required" } });
  assert.equal((await h.route(req(bearer("tok-stale-totp-aaa")))).status, 200, "an ordinary console request does not need a fresh TOTP");
  assert.equal((await h.approve(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
});

test("Approve: getUser failing (for example a signed-out session) -> 401 and the handler does not run", async () => {
  const h = harness();
  const before = h.handlerCalls.length;
  assert.equal((await h.approve(req(bearer("tok-signedout-aaaa")))).status, 401);
  assert.equal(h.handlerCalls.length, before);
});

// ---- keys, errors, construction ----------------------------------------------------------------------------------
test("the role is read through a client that carries the caller's token (RLS applies), not the verifying client", async () => {
  const h = harness();
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  const [authClient, dbClient] = h.clients;
  assert.equal(authClient.bearer, null);
  assert.equal(dbClient.bearer, "tok-admin-aaaaaaaa");
  assert.deepEqual(dbClient.queries, [["profiles", "id", "u-admin"]]);
});

test("publishable key only: user and super_admin routes read exactly two variables, never a secret", async () => {
  const h = harness();
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  await h.approve(req(bearer("tok-admin-aaaaaaaa")));
  await h.app(req(bearer("tok-user-aaaaaaaaa")));
  assert.deepEqual([...h.reads].sort(), ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"]);
  assert.ok(h.clients.length >= 2 && h.clients.every((c) => c.key === PUB && c.url === URL_));
  assert.ok(!JSON.stringify(h.clients.map((c) => [c.key, c.opts])).includes(SECRET));
});

test("a secret key configured in the publishable slot is refused (500) before any client exists", async () => {
  const h = harness({ publishable: "sb_secret_oops_wrong_slot" });
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 500);
  assert.equal(h.clients.length, 0);
});

test("a failure while verifying is a 401, not a crash, and the token is not logged", async () => {
  const logs = [];
  const h = harness({ getClaimsThrows: true, log: (m) => logs.push(m) });
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 401);
  assert.equal(h.handlerCalls.length, 0);
  assert.ok(logs.length === 1 && !logs[0].includes("tok-admin"));
});

test("deny by default: no role argument, no unknown role, no empty origin list", () => {
  const g = createGuard({ env: {}, createClient: () => {}, allowedOrigins: [ORIGIN] });
  assert.throws(() => g.requireRole(undefined, async () => {}), /requiredRole/);
  assert.throws(() => g.requireRole("admin", async () => {}), /requiredRole/);
  assert.throws(() => createGuard({ env: {}, createClient: () => {}, allowedOrigins: [] }), /allowedOrigins/);
});

// ---- public and machine classes ----------------------------------------------------------------------------------
test("public route: no token needed, but a foreign Origin on a POST is refused", async () => {
  const h = harness();
  assert.equal((await h.pub(req())).status, 200);
  assert.equal((await h.pub(req({ origin: "https://evil.example" }))).status, 403);
  assert.equal(h.clients.length, 0);
  assert.equal(h.reads.size, 0, "a public route reads no environment variable");
});

test("machine route: valid HMAC over timestamp + body -> 200; reads only the hook secret", async () => {
  const h = harness();
  const raw = JSON.stringify({ reminder_id: "r-1" });
  const r = await h.machine(new Request("https://x.example/api/hooks/reminders", { method: "POST", headers: sign(raw), body: raw }));
  assert.deepEqual(await json(r), { status: 200, body: { ok: true, raw } });
  assert.deepEqual([...h.reads], ["SUPABASE_HOOK_SECRET"]);
});

test("machine route: wrong secret, tampered body, old or future timestamp, a user JWT, or nothing -> 401", async () => {
  const h = harness();
  const raw = JSON.stringify({ reminder_id: "r-1" });
  const post = (headers, b = raw) => h.machine(new Request("https://x.example/api/hooks/reminders", { method: "POST", headers, body: b }));
  assert.equal((await post(sign(raw, NOW, "x".repeat(40)))).status, 401);
  assert.equal((await post(sign(raw), '{"reminder_id":"r-2"}')).status, 401);
  assert.equal((await post(sign(raw, NOW - 301))).status, 401);
  assert.equal((await post(sign(raw, NOW + 301))).status, 401);
  assert.equal((await post(bearer("tok-admin-aaaaaaaa"))).status, 401);
  assert.equal((await post({})).status, 401);
});

test("machine route: a missing or short secret is a 500, never an open door", async () => {
  const h = harness({ envExtra: { SUPABASE_HOOK_SECRET: "short" } });
  const raw = "{}";
  assert.equal((await h.machine(new Request("https://x.example/h", { method: "POST", headers: sign(raw, NOW, "short"), body: raw }))).status, 500);
});

test("requireConsoleAdmin is the same guard as requireRole('super_admin')", async () => {
  const h = harness();
  const route = h.guard.requireConsoleAdmin(async () => Response.json({ ok: true }), { approve: true });
  assert.equal((await route(req(bearer("tok-stale-totp-aaa")))).status, 403);
  assert.equal((await route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
});
