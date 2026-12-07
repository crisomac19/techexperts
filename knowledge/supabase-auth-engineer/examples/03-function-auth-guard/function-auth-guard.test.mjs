import { test } from "node:test";
import assert from "node:assert/strict";
import { createGuard } from "./function-auth-guard.mjs";

const URL_ = "https://abc.supabase.co", PUB = "sb_publishable_dummy_for_tests", SECRET = "sb_secret_dummy_must_never_be_read";
const ORIGIN = "https://hearthlist.example";
const TOKENS = { // token -> claims, standing in for the project's signing keys
  "tok-admin-aaaaaaaa": { sub: "u-admin", role: "authenticated" },
  "tok-user-aaaaaaaaa": { sub: "u-user", role: "authenticated" },
  "tok-noprofile-aaaa": { sub: "u-ghost", role: "authenticated" },
  "tok-anon-aaaaaaaaa": { sub: "u-admin", role: "anon" },
};
const PROFILES = { "u-admin": "super_admin", "u-user": "user" };

function harness({ envExtra = {}, publishable = PUB, getClaimsThrows = false, log } = {}) {
  const reads = new Set(), clients = [], handlerCalls = [];
  const env = new Proxy({ SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: SECRET, ...envExtra }, {
    get: (t, k) => { reads.add(String(k)); return t[k]; },
    ownKeys: (t) => { reads.add("<enumerated>"); return Reflect.ownKeys(t); },
  });
  const createClient = (url, key, opts) => {
    const bearer = opts?.global?.headers?.Authorization?.replace("Bearer ", "") ?? null;
    const c = { url, key, opts, bearer, queries: [], claimsCalls: [] };
    c.auth = { getClaims: async (jwt) => {
      c.claimsCalls.push(jwt);
      if (getClaimsThrows) throw new Error(`boom ${jwt}`);
      const claims = TOKENS[jwt];
      return claims ? { data: { claims }, error: null } : { data: null, error: { message: "invalid JWT" } };
    } };
    // Fake RLS: the profiles select only returns the caller's own row, and only when a caller token is attached.
    c.from = (table) => ({ select: () => ({ eq: (col, val) => ({ maybeSingle: async () => {
      c.queries.push([table, col, val]);
      const own = bearer && TOKENS[bearer]?.sub === val;
      return { data: own && PROFILES[val] ? { role: PROFILES[val] } : null, error: null };
    } }) }) });
    clients.push(c);
    return c;
  };
  const guard = createGuard({ env, createClient, allowedOrigins: [ORIGIN], log });
  const route = guard("super_admin", async (_req, ctx) => { handlerCalls.push(ctx.user); return Response.json({ ok: true, user: ctx.user }); });
  return { route, reads, clients, handlerCalls };
}
const req = (headers = {}, method = "POST") => new Request("https://hearthlist.example/api/agents", { method, headers: { origin: ORIGIN, ...headers } });
const bearer = (t) => ({ authorization: `Bearer ${t}` });
const json = async (r) => ({ status: r.status, body: await r.json() });

test("missing token -> 401, handler never runs, Supabase never called", async () => {
  const h = harness();
  const r = await json(await h.route(req()));
  assert.deepEqual(r, { status: 401, body: { error: "unauthorized" } });
  assert.equal(h.handlerCalls.length, 0);
  assert.equal(h.clients.length, 0);
});

test("malformed Authorization headers -> 401", async () => {
  const h = harness();
  for (const authorization of ["Basic dXNlcjpwYXNz", "Bearer", "Bearer ", "bearer tok-admin-aaaaaaaa", "Bearer a b"]) {
    assert.equal((await h.route(req({ authorization }))).status, 401, authorization);
  }
});

test("bad or expired token -> 401, and the profile table is never queried", async () => {
  const h = harness();
  const r = await json(await h.route(req(bearer("not-a-real-token-xx"))));
  assert.deepEqual(r, { status: 401, body: { error: "unauthorized" } });
  assert.equal(h.clients.flatMap((c) => c.queries).length, 0);
});

test("a token whose role claim is not 'authenticated' (for example anon) -> 401", async () => {
  assert.equal((await harness().route(req(bearer("tok-anon-aaaaaaaaa")))).status, 401);
});

test("role user -> 403; role super_admin -> 200", async () => {
  const h = harness();
  assert.deepEqual(await json(await h.route(req(bearer("tok-user-aaaaaaaaa")))), { status: 403, body: { error: "forbidden" } });
  assert.equal(h.handlerCalls.length, 0);
  const ok = await json(await h.route(req(bearer("tok-admin-aaaaaaaa"))));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.user, { id: "u-admin", role: "super_admin" });
});

test("a valid token with no profile row gets the same 403 as the wrong role", async () => {
  const h = harness();
  const ghost = await json(await h.route(req(bearer("tok-noprofile-aaaa"))));
  const user = await json(await h.route(req(bearer("tok-user-aaaaaaaaa"))));
  assert.deepEqual(ghost, user);
});

test("the role is read through a client that carries the caller's token (so RLS applies), not the verifying client", async () => {
  const h = harness();
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  const [authClient, dbClient] = h.clients;
  assert.equal(authClient.bearer, null);
  assert.equal(dbClient.bearer, "tok-admin-aaaaaaaa");
  assert.deepEqual(dbClient.queries, [["profiles", "id", "u-admin"]]);
});

test("publishable key only: no secret-key variable is read, and every client gets the publishable key", async () => {
  const h = harness();
  await h.route(req(bearer("tok-admin-aaaaaaaa")));
  await h.route(req(bearer("tok-user-aaaaaaaaa")));
  assert.deepEqual([...h.reads].sort(), ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"]);
  assert.ok(![...h.reads].some((k) => /secret|service_role|<enumerated>/i.test(k)));
  assert.ok(h.clients.length >= 2 && h.clients.every((c) => c.key === PUB && c.url === URL_));
  assert.ok(!JSON.stringify(h.clients.map((c) => [c.key, c.opts])).includes(SECRET));
});

test("a secret key configured in the publishable slot is refused (500) before any client exists", async () => {
  const h = harness({ publishable: "sb_secret_oops_wrong_slot" });
  assert.equal((await h.route(req(bearer("tok-admin-aaaaaaaa")))).status, 500);
  assert.equal(h.clients.length, 0);
});

test("Origin: foreign or missing on a POST -> 403 before any token work; GET without Origin is allowed through", async () => {
  const h = harness();
  assert.equal((await h.route(req({ ...bearer("tok-admin-aaaaaaaa"), origin: "https://evil.example" }))).status, 403);
  const noOrigin = new Request("https://hearthlist.example/api/agents", { method: "POST", headers: bearer("tok-admin-aaaaaaaa") });
  assert.equal((await h.route(noOrigin)).status, 403);
  assert.equal(h.clients.length, 0);
  const get = new Request("https://hearthlist.example/api/agents", { method: "GET", headers: bearer("tok-admin-aaaaaaaa") });
  assert.equal((await h.route(get)).status, 200);
});

test("a failure while verifying is a 401, not a crash, and the token is not logged", async () => {
  const logs = [];
  const h = harness({ getClaimsThrows: true, log: (m) => logs.push(m) });
  const r = await h.route(req(bearer("tok-admin-aaaaaaaa")));
  assert.equal(r.status, 401);
  assert.equal(h.handlerCalls.length, 0);
  assert.ok(logs.length === 1 && !logs[0].includes("tok-admin"));
});

test("deny by default: the guard cannot be built without a required role or an origin list", () => {
  const g = createGuard({ env: {}, createClient: () => {}, allowedOrigins: [ORIGIN] });
  assert.throws(() => g(undefined, async () => {}), /requiredRole/);
  assert.throws(() => createGuard({ env: {}, createClient: () => {}, allowedOrigins: [] }), /allowedOrigins/);
});
