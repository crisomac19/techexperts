import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createGuard, originsFor, LIVENESS_RPC, GUARD_MARK, guardInfo, isGuarded } from "./function-auth-guard.mjs";

// The secret-key dummies are built at run time so no literal "sb_secret_" value stays in the repo (L1).
const SECRET_PREFIX = ["sb", "secret"].join("_") + "_";
const URL_ = "https://abc.supabase.co", PUB = "sb_publishable_dummy_for_tests", SECRET = `${SECRET_PREFIX}dummy_must_never_be_read`;
const ORIGIN = "https://console.hearthlist.example";
const NOW = 1_800_000_000;
const HOOK = "ab12".repeat(16); // 64 hex characters (A51a)
const ADMIN = "11111111-1111-4111-8111-111111111111", USER = "22222222-2222-4222-8222-222222222222";
const base = { iss: `${URL_}/auth/v1`, aud: "authenticated", role: "authenticated", is_anonymous: false, exp: NOW + 3000, aal: "aal2", session_id: "s-1" };
const amr = (password = NOW - 600, totp = NOW - 60) => [{ method: "totp", timestamp: totp }, { method: "password", timestamp: password }];
const TOKENS = { // token -> claims, standing in for the project's signing keys
  "tok-admin-aaaaaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", amr: amr() },
  "tok-user-aaaaaaaaa": { ...base, sub: "22222222-2222-4222-8222-222222222222", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  "tok-noprofile-aaaa": { ...base, sub: "33333333-3333-4333-8333-333333333333" },
  "tok-anon-aaaaaaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", role: "anon" },
  "tok-anonuser-aaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", is_anonymous: true },
  "tok-wrongiss-aaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", iss: "https://evil.supabase.co/auth/v1" },
  "tok-wrongaud-aaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", aud: "other" },
  "tok-expired-aaaaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", exp: NOW - 1 },
  "tok-aal1-admin-aaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  "tok-old-admin-aaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", amr: amr(NOW - 13 * 3600, NOW - 60) },
  "tok-oauth-admin-aa": { ...base, sub: "11111111-1111-4111-8111-111111111111", amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 100 }] },
  "tok-oauth-mixed-aa": { ...base, sub: "11111111-1111-4111-8111-111111111111", amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 5000 }, { method: "password", timestamp: NOW - 100 }] },
  "tok-legacy-id-aaaa": { ...base, sub: "legacy-id", amr: amr() }, // a super_admin whose id is not a UUID
  "tok-oauth-nots-aaaa": { ...base, sub: ADMIN, amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth" }, { method: "password", timestamp: NOW - 100 }] },
  "tok-oauth-tie-aaaa": { ...base, sub: ADMIN, amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 100 }, { method: "password", timestamp: NOW - 100 }] },
  "tok-totp-only-aaaa": { ...base, sub: ADMIN, amr: [{ method: "totp", timestamp: NOW - 30 }] },
  "tok-oauth-user-aaa": { ...base, sub: "22222222-2222-4222-8222-222222222222", amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 100 }] },
  "tok-stale-totp-aaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", amr: amr(NOW - 600, NOW - 6 * 60) },
  "tok-signedout-aaaa": { ...base, sub: "11111111-1111-4111-8111-111111111111", session_id: "s-dead", amr: amr() },
  "tok-userasuser-aaa": { ...base, sub: "44444444-4444-4444-8444-444444444444", aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  "tok-user-aal2-aaaa": { ...base, sub: "22222222-2222-4222-8222-222222222222", amr: amr() }, // a plain user who somehow holds an aal2 token
};
const PROFILES = { "legacy-id": "super_admin", "11111111-1111-4111-8111-111111111111": "super_admin", "22222222-2222-4222-8222-222222222222": "user", "44444444-4444-4444-8444-444444444444": "super_admin" };

function harness({ envExtra = {}, publishable = PUB, getClaimsThrows = false, log, roleRows = PROFILES } = {}) {
  const reads = new Set(), clients = [], handlerCalls = [];
  const env = new Proxy({ SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: SECRET, SUPABASE_HOOK_SECRET: HOOK,
    URL: ORIGIN, CONSOLE_ENABLED: "true", CONSOLE_ADMIN_USER_IDS: "11111111-1111-4111-8111-111111111111", ...envExtra }, {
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
    route: guard.requireConsoleAdmin(ok), // a console endpoint
    approve: guard.requireConsoleAdmin(ok, { approve: true }),
    app: guard.requireUser(ok),
    pub: guard.publicRoute(ok),
    config: guard.publicRoute(ok, { console: true }),
    machine: guard.requireMachine(async (_r, ctx) => Response.json({ ok: true, raw: ctx.rawBody })),
  };
}
const req = (headers = {}, method = "POST") => new Request(`${ORIGIN}/api/console/agents`, { method, headers: { origin: ORIGIN, ...headers } });
const bearer = (t) => ({ authorization: `Bearer ${t}` });
const json = async (r) => ({ status: r.status, body: await r.json() });
const sign = (raw, ts = NOW, secret = HOOK) => ({ "x-hearthlist-timestamp": String(ts), "x-hearthlist-signature": createHmac("sha256", Buffer.from(secret, "hex")).update(`${ts}.${raw}`).digest("hex") });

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
  const wrong = await json(await h.route(req(bearer("tok-user-aal2-aaaa"))));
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

test("A50: every guard response (401, 403, 404, 500) carries no-store, nosniff and noindex", async () => {
  const h = harness();
  const rs = [await h.route(req()), await h.route(req(bearer("tok-aal1-admin-aaa"))), await harness({ envExtra: { CONSOLE_ENABLED: "no" } }).route(req()),
    await harness({ publishable: `${SECRET_PREFIX}x` }).route(req(bearer("tok-admin-aaaaaaaa")))];
  assert.deepEqual(rs.map((r) => r.status), [401, 403, 404, 500]);
  for (const r of rs) {
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-robots-tag"), "noindex");
  }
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
test("console: role user (at aal2) -> 403; super_admin at aal2 -> 200 with the user and a db client for the handler", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-user-aal2-aaaa")))), { status: 403, body: { error: "forbidden" } });
  assert.equal(h.handlerCalls.length, 0);
  const ok = await json(await h.route(req(bearer("tok-admin-aaaaaaaa"))));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.user, { id: "11111111-1111-4111-8111-111111111111", role: "super_admin" });
});

test("console: aal is checked before the role (A49): every aal1 caller gets the same 403 mfa_required, and profiles is never read", async () => {
  const h = harness();
  const admin = await json(await h.route(req(bearer("tok-aal1-admin-aaa"))));
  const user = await json(await h.route(req(bearer("tok-user-aaaaaaaaa"))));
  const ghost = await json(await h.route(req(bearer("tok-userasuser-aaa"))));
  assert.deepEqual(admin, { status: 403, body: { error: "forbidden", code: "mfa_required" } });
  assert.deepEqual(user, admin, "an aal1 non-admin cannot tell it is not an admin");
  assert.deepEqual(ghost, admin);
  assert.equal(h.clients.flatMap((c) => c.queries).length, 0, "the role is read only after aal2");
  assert.equal(h.handlerCalls.length, 0);
});

test("console gate (A46, L4): 404 when CONSOLE_ENABLED is not exactly \"true\", or the host is not this site's own; before any token work", async () => {
  for (const envExtra of [{ CONSOLE_ENABLED: undefined }, { CONSOLE_ENABLED: "false" }, { CONSOLE_ENABLED: "TRUE" }, { URL: undefined }, { URL: "https://other.example" }]) {
    const h = harness({ envExtra });
    for (const r of [h.route, h.approve, h.config]) {
      assert.deepEqual(await json(await r(req(bearer("tok-admin-aaaaaaaa")))), { status: 404, body: { error: "not_found" } }, JSON.stringify(envExtra));
    }
    assert.equal(h.clients.length, 0);
    assert.equal(h.handlerCalls.length, 0);
  }
  // an old deploy permalink: a different host than env.URL
  const h = harness();
  const permalink = new Request("https://6543abc--console.netlify.app/api/console/agents", { method: "POST", headers: { origin: ORIGIN, ...bearer("tok-admin-aaaaaaaa") } });
  assert.equal((await h.route(permalink)).status, 404);
  // localhost:8888 only under netlify dev
  const local = () => new Request("http://localhost:8888/api/console/agents", { method: "GET", headers: bearer("tok-admin-aaaaaaaa") });
  assert.equal((await harness().route(local())).status, 404);
  assert.equal((await harness({ envExtra: { CONTEXT: "dev" } }).route(local())).status, 200, "under netlify dev the local host passes the gate");
});

test("the config route (publicRoute with { console: true }) needs no token but has the same 404 gate; app routes ignore the console gate", async () => {
  const h = harness();
  const get = new Request(`${ORIGIN}/api/console/config`, { method: "GET" });
  assert.equal((await h.config(get)).status, 200);
  assert.equal(h.clients.length, 0);
  assert.equal((await harness({ envExtra: { CONSOLE_ENABLED: undefined } }).app(req(bearer("tok-user-aaaaaaaaa")))).status, 200, "the main site never sets CONSOLE_ENABLED");
});

test("console: the primary password sign-in must be under 12 hours old; a refreshed token does not reset it", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-old-admin-aaaa")))), { status: 403, body: { error: "forbidden", code: "session_too_old" } });
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
});

test("A53: no oauth entry in amr and a password entry: otherwise a plain 403 (same body as a wrong role), also with a fresh TOTP; an app route still accepts it", async () => {
  const h = harness();
  const refused = { status: 403, body: { error: "forbidden" } };
  assert.deepEqual(await json(await h.route(req(bearer("tok-oauth-admin-aa")))), refused);
  assert.deepEqual(await json(await h.approve(req(bearer("tok-oauth-admin-aa")))), refused);
  assert.deepEqual(await json(await h.route(req(bearer("tok-oauth-tie-aaaa")))), refused, "a tie goes to the refusal");
  assert.deepEqual(await json(await h.route(req(bearer("tok-totp-only-aaaa")))), refused, "no password or oauth entry at all");
  assert.equal(h.handlerCalls.length, 0);
  assert.equal((await h.app(req(bearer("tok-oauth-admin-aa")))).status, 200, "Google sign-in is for the main site");
});

test("A53 (Vera §19 a): any oauth entry refuses, even an old one with a newer password entry after it", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-oauth-mixed-aa")))), { status: 403, body: { error: "forbidden" } });
  assert.deepEqual(await json(await h.route(req(bearer("tok-oauth-nots-aaaa")))), { status: 403, body: { error: "forbidden" } }, "an oauth entry without a timestamp still refuses");
  assert.equal(h.handlerCalls.length, 0);
});

test("A53: the check comes after the role and the allow-list: a non-admin with oauth in amr learns nothing", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-oauth-user-aaa")))), { status: 403, body: { error: "forbidden" } });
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
  rows["11111111-1111-4111-8111-111111111111"] = "user";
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
  assert.deepEqual(dbClient.queries, [["profiles", "id", "11111111-1111-4111-8111-111111111111"]]);
});

test("publishable key only: user routes read exactly two variables; console routes add only the gate's URL, CONTEXT and CONSOLE_ENABLED, plus CONSOLE_ADMIN_USER_IDS (A33); never a secret", async () => {
  const h = harness();
  await h.app(req(bearer("tok-user-aaaaaaaaa")));
  assert.deepEqual([...h.reads].sort(), ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"]);
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  await h.approve(req(bearer("tok-admin-aaaaaaaa")));
  assert.deepEqual([...h.reads].sort(), ["CONSOLE_ADMIN_USER_IDS", "CONSOLE_ENABLED", "CONTEXT", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL", "URL"]);
  assert.ok(h.clients.length >= 2 && h.clients.every((c) => c.key === PUB && c.url === URL_));
  assert.ok(!JSON.stringify(h.clients.map((c) => [c.key, c.opts])).includes(SECRET));
});

test("a secret key configured in the publishable slot is refused (500) before any client exists", async () => {
  const h = harness({ publishable: `${SECRET_PREFIX}oops_wrong_slot` });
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

test("A51a: the hook secret must be exactly 64 hex characters; a missing, short, long, non-hex or 32 to 40 character secret is a 500, never an open door", async () => {
  const raw = "{}";
  const bad = [undefined, "", "short", "h".repeat(40), "a".repeat(32), "a".repeat(63), "a".repeat(65), "g".repeat(64), `${"a".repeat(63)}-`, "A-Za-z0-9_-".repeat(4).slice(0, 43)];
  for (const secret of bad) {
    const h = harness({ envExtra: { SUPABASE_HOOK_SECRET: secret } });
    const r = await h.machine(new Request("https://x.example/h", { method: "POST", headers: sign(raw, NOW, secret ?? ""), body: raw }));
    assert.equal(r.status, 500, JSON.stringify(secret));
  }
  const ok = harness({ envExtra: { SUPABASE_HOOK_SECRET: "AbCdEf0123456789".repeat(4) } }); // upper-case hex is still 64 hex characters
  assert.equal((await ok.machine(new Request("https://x.example/h", { method: "POST", headers: sign(raw, NOW, "AbCdEf0123456789".repeat(4)), body: raw }))).status, 200);
});

test("requireRole('super_admin') is the same guard as requireConsoleAdmin", async () => {
  const h = harness();
  const route = h.guard.requireRole("super_admin", async () => Response.json({ ok: true }), { approve: true });
  assert.equal((await route(req(bearer("tok-stale-totp-aaa")))).status, 403);
  assert.equal((await route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
});

// ---- A33: CONSOLE_ADMIN_USER_IDS --------------------------------------------------------------------------------
test("A33: the console needs the role AND the caller's sub in CONSOLE_ADMIN_USER_IDS; unset, empty, commas only or no valid UUID -> 403 on every console function, fail closed", async () => {
  for (const ids of [undefined, "", "   ", ",,", " , ", "u-admin", "not-a-uuid", "55555555-5555-4555-8555-555555555555", `${ADMIN}0`, ADMIN.slice(0, -1)]) {
    const h = harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: ids } });
    for (const r of [h.route, h.approve]) assert.deepEqual(await json(await r(req(bearer("tok-admin-aaaaaaaa")))), { status: 403, body: { error: "forbidden" } }, JSON.stringify(ids));
    assert.equal(h.handlerCalls.length, 0, JSON.stringify(ids));
  }
});

test("A33: an entry that is not a UUID never matches, even when the token's sub equals it", async () => {
  assert.equal((await harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: "legacy-id" } }).route(req(bearer("tok-legacy-id-aaaa")))).status, 403);
});

test("A33: the list is comma-separated, trimmed and case-insensitive, and entries that are not UUIDs are ignored; an id in the list without the super_admin role is still 403", async () => {
  assert.equal((await harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: `oops, ${ADMIN.toUpperCase()} ,55555555-5555-4555-8555-555555555555` } }).route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
  assert.equal((await harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: `${USER},${ADMIN}` } }).route(req(bearer("tok-user-aal2-aaaa")))).status, 403, "both conditions are needed");
});

test("A33: the allow-list step is after the role (a wrong role never reads it, an aal1 caller never reaches it), and the config route and app routes ignore it", async () => {
  const h = harness();
  await h.route(req(bearer("tok-aal1-admin-aaa")));
  await h.route(req(bearer("tok-user-aal2-aaaa")));
  assert.ok(!h.reads.has("CONSOLE_ADMIN_USER_IDS"), "not read before the role check passes");
  const none = harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: undefined } });
  assert.equal((await none.config(new Request(`${ORIGIN}/api/console/config`, { method: "GET" }))).status, 200, "the public config route still answers");
  assert.equal((await none.app(req(bearer("tok-user-aaaaaaaaa")))).status, 200, "app routes on the main site do not use the list");
  const same = await json(await none.route(req(bearer("tok-admin-aaaaaaaa"))));
  assert.deepEqual(same, await json(await none.route(req(bearer("tok-user-aal2-aaaa")))), "not-in-list looks the same as wrong role");
});

// ---- A54: Sec-Fetch-Site ------------------------------------------------------------------------------------------
test("A54: Sec-Fetch-Site same-site and cross-site -> 403 before any token work, on every class except machine; unknown values too", async () => {
  for (const v of ["cross-site", "same-site", "Cross-Site-ish", ""]) {
    const h = harness();
    const get = (m) => req({ ...bearer("tok-admin-aaaaaaaa"), "sec-fetch-site": v }, m);
    for (const [name, r] of [["console", h.route], ["approve", h.approve], ["user", h.app], ["public", h.pub], ["config", h.config]]) {
      assert.equal((await r(get("POST"))).status, 403, `${name} ${v}`);
      assert.equal((await r(get("GET"))).status, 403, `${name} GET ${v}`);
    }
    assert.equal(h.clients.length, 0);
    assert.equal(h.handlerCalls.length, 0);
  }
});

test("A54: same-origin passes to the Origin rule (still refused on a foreign Origin); absent lets the Origin rule decide alone", async () => {
  const h = harness();
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), "sec-fetch-site": "same-origin" }))).status, 200);
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), "sec-fetch-site": "same-origin", origin: "https://evil.example" }))).status, 403);
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa") }))).status, 200, "absent header, good Origin");
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), origin: "https://evil.example" }))).status, 403, "absent header, bad Origin");
});

test("A54: none (typed URL, bookmark) passes on GET and HEAD only", async () => {
  const h = harness();
  const none = (m) => new Request(`${ORIGIN}/api/console/agents`, { method: m, headers: { ...bearer("tok-admin-aaaaaaaa"), "sec-fetch-site": "none" } });
  assert.equal((await h.route(none("GET"))).status, 200);
  assert.equal((await h.route(none("HEAD"))).status, 200);
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
    const noneWithOrigin = new Request(`${ORIGIN}/api/console/agents`, { method: m, headers: { ...bearer("tok-admin-aaaaaaaa"), "sec-fetch-site": "none", origin: ORIGIN } });
    assert.equal((await h.route(noneWithOrigin)).status, 403, m);
  }
});

test("A54: machine routes ignore Sec-Fetch-Site", async () => {
  const h = harness();
  const raw = "{}";
  for (const v of ["cross-site", "same-site", "none", "same-origin"]) {
    const r = await h.machine(new Request("https://x.example/h", { method: "POST", headers: { ...sign(raw), "sec-fetch-site": v }, body: raw }));
    assert.equal(r.status, 200, v);
  }
});

// ---- G1: every wrapper marks what it returns ---------------------------------------------------------------------
test("G1: every wrapper marks its handler with GUARD_MARK and registers it; plain functions and forged marks are not guarded", () => {
  const h = harness();
  assert.deepEqual({ ...guardInfo(h.route) }, { kind: "console", approve: false });
  assert.deepEqual({ ...guardInfo(h.approve) }, { kind: "console", approve: true });
  assert.deepEqual({ ...guardInfo(h.app) }, { kind: "user", approve: false });
  assert.deepEqual({ ...guardInfo(h.pub) }, { kind: "public", console: false });
  assert.deepEqual({ ...guardInfo(h.config) }, { kind: "public", console: true });
  assert.deepEqual({ ...guardInfo(h.machine) }, { kind: "machine" });
  assert.deepEqual({ ...guardInfo(h.guard.requireRole("user", async () => {})) }, { kind: "user", approve: false });
  assert.ok(h.route[GUARD_MARK], "the symbol is on the function");
  assert.ok(isGuarded(h.route) && isGuarded(h.route, "console") && !isGuarded(h.route, "user"));
  const plain = async () => new Response("x");
  assert.equal(guardInfo(plain), null);
  const forged = async () => new Response("x");
  forged[GUARD_MARK] = { kind: "console", approve: true };
  assert.equal(guardInfo(forged), null, "copying the symbol is not enough: the guard's private registry decides");
  const copy = Object.assign(async () => {}, { [GUARD_MARK]: h.route[GUARD_MARK] });
  assert.equal(isGuarded(copy), false);
  assert.equal(guardInfo(null), null);
  assert.throws(() => { "use strict"; h.route[GUARD_MARK] = { kind: "user" }; }, TypeError, "the mark is read-only");
});

test("A51b (Vera §19 b): the HMAC key is the 32 decoded bytes of the hex secret; Vera's test vector", async () => {
  const key = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
  const raw = '{"id":"00000000-0000-4000-8000-000000000001"}';
  const want = "615af396ae352fa970626ecaa409da717660aa3d1185599e3ff368cce5df2ca9";
  assert.equal(sign(raw, 1700000000, key)["x-hearthlist-signature"], want);
  const h2 = createGuard({ env: { SUPABASE_HOOK_SECRET: key }, createClient: () => {}, allowedOrigins: [ORIGIN], now: () => 1700000000 }).requireMachine(async () => Response.json({ ok: true }));
  const send = (sig) => h2(new Request("https://x.example/h", { method: "POST", headers: { "x-hearthlist-timestamp": "1700000000", "x-hearthlist-signature": sig }, body: raw }));
  assert.equal((await send(want)).status, 200);
  const asText = createHmac("sha256", key).update(`1700000000.${raw}`).digest("hex"); // the old, wrong way: the hex string used as text
  assert.notEqual(asText, want);
  assert.equal((await send(asText)).status, 401, "a signature made with the hex text as the key is refused");
});

test("A33 (Vera §19 d): an empty or invalid list logs one line with no values; a valid list logs nothing", async () => {
  for (const ids of [undefined, "", "not-a-uuid,also-bad"]) {
    const logs = [];
    const h = harness({ envExtra: { CONSOLE_ADMIN_USER_IDS: ids }, log: (m) => logs.push(m) });
    assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 403);
    assert.equal(logs.length, 1);
    assert.ok(!logs[0].includes("not-a-uuid") && !logs[0].includes(ADMIN));
  }
  const logs = [];
  assert.equal((await harness({ log: (m) => logs.push(m) }).route(req(bearer("tok-admin-aaaaaaaa")))).status, 200);
  assert.equal(logs.length, 0);
});
