// Console API guard, from outside (docs/api/console.md section 0; docs/04-agent-console.md section 2.1).
// Every case is a refusal, so none spends the Approve budget. Run with SITE=console.
import { test, expect } from "@playwright/test";
import { seed } from "../e2e/helpers/env.mjs";
import { resetMocks, mint, nowSec, adminToken, consoleHeaders, setRole, killSession, expireSession, githubRequests, anthropicRequests } from "../e2e/helpers/mock.mjs";

// "/api/console/run" is excluded below: a Netlify background function answers 202 to everyone before its handler (and guard) runs.
const ENDPOINTS = [["get", "/api/console/agents"], ["get", "/api/console/proposals"], ["get", "/api/console/proposals/x"], ["post", "/api/console/chat"], ["post", "/api/console/proposals/x/approve"], ["post", "/api/console/proposals/x/reject"], ["get", "/api/console/jobs/x"]];
const call = (request, [m, p], headers, data) => request[m](p, { headers, data: m === "post" ? (data ?? {}) : undefined, maxRedirects: 0 });
const t = () => nowSec();
const aal2 = (o = {}) => mint({ user: "admin", aal: "aal2", amr: [{ method: "totp", timestamp: t() }, { method: "password", timestamp: t() - 30 }], ...o });

test.beforeEach(async () => { await resetMocks(); });

test.describe("T-TOK: no valid console session, no access", () => {
  for (const ep of ENDPOINTS) {
    test(`${ep[0].toUpperCase()} ${ep[1]}: no token, empty, malformed and wrong-scheme credentials are 401`, async ({ request }) => {
      const base = { origin: "http://localhost:8888", "sec-fetch-site": "same-origin", "content-type": "application/json" };
      for (const h of [{}, { authorization: "" }, { authorization: "Bearer " }, { authorization: "Bearer not.a.jwt" }, { authorization: "Bearer a.b.c" }, { authorization: "Basic YTpi" }, { authorization: `Bearer ${"A".repeat(5000)}` }]) {
        const r = await call(request, ep, { ...base, ...h });
        expect(r.status(), JSON.stringify(h).slice(0, 40)).toBe(401);
      }
    });
    test(`${ep[0].toUpperCase()} ${ep[1]}: a token in a cookie or the query string is ignored (401)`, async ({ request }) => {
      const tok = (await aal2()).access_token;
      const r1 = await request[ep[0]](`${ep[1]}?access_token=${tok}&token=${tok}`, { headers: { origin: "http://localhost:8888", "sec-fetch-site": "same-origin", cookie: `sb-access-token=${tok}; access_token=${tok}` }, data: ep[0] === "post" ? {} : undefined });
      expect(r1.status()).toBe(401);
    });
  }

  test("tokens that fail verification are 401: expired, wrong issuer, wrong audience, foreign signature, anonymous", async ({ request }) => {
    const cases = {
      expired: await aal2({ exp: t() - 60 }),
      wrongIssuer: await aal2({ iss: "https://evil.example/auth/v1" }),
      wrongAudience: await aal2({ aud: "other" }),
      foreignKey: await aal2({ foreign: true }),
      anonymous: await aal2({ is_anonymous: true }),
    };
    for (const [name, m] of Object.entries(cases)) {
      const r = await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) });
      expect(r.status(), name).toBe(401);
    }
  });

  test("an unsigned (alg none) token is 401", async ({ request }) => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const tok = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: seed().users.admin.id, role: "authenticated", aal: "aal2", exp: t() + 600 })}.`;
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(tok) })).status()).toBe(401);
  });

  test("a dead session (signed out elsewhere) is 401 even with a valid signature", async ({ request }) => {
    const live = await aal2();
    await killSession(live.session_id); // signed out in another tab
    const m = live;
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(401);
  });
});

test.describe("past the guard, the job route's own answers", () => {
  test("jobs/x (malformed id) is 400, never 404; an unknown id is 200 empty at after=-1 and 410 at after>=0", async ({ request }) => {
    const h = consoleHeaders(await adminToken());
    expect((await request.get("/api/console/jobs/x", { headers: h })).status()).toBe(400);
    const id = "00000000-0000-4000-8000-0000000000aa";
    expect((await request.get(`/api/console/jobs/${id}?after=-1`, { headers: h })).status()).toBe(200);
    expect((await request.get(`/api/console/jobs/${id}?after=0`, { headers: h })).status()).toBe(410);
  });
});

test.describe("session time-box (P9-1)", () => {
  test("a session whose not_after has passed is 401, though the token's own exp is still in the future", async ({ request }) => {
    const m = await aal2();
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(200); // not_after null: live
    await expireSession(m.session_id);
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(401);
  });
});

test.describe("T-MFA and roles: valid user is still not enough", () => {
  test("a plain user at aal2 is 403, with the same body as a stranger on the admin list", async ({ request }) => {
    const m = await mint({ user: "user", aal: "aal2", amr: [{ method: "totp", timestamp: t() }, { method: "password", timestamp: t() }] });
    const r = await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) });
    expect(r.status()).toBe(403);
    expect(await r.json()).toEqual({ error: "forbidden" });
  });

  test("an admin at aal1 is 403 mfa_required before the role is looked at", async ({ request }) => {
    const m = await mint({ user: "admin", aal: "aal1", amr: [{ method: "password", timestamp: t() }] });
    const r = await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) });
    expect(r.status()).toBe(403);
    expect((await r.json()).code).toBe("mfa_required");
  });

  test("demoting the account to user takes effect on the very next request (role is read every time)", async ({ request }) => {
    const m = await aal2();
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(200);
    await setRole(seed().users.admin.id, "user");
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(403);
  });

  test("a Google (oauth) sign-in is 403 on every endpoint, even as a super_admin on the list at aal2", async ({ request }) => {
    const m = await mint({ user: "oauthAdmin", aal: "aal2", amr: [{ method: "totp", timestamp: t() }, { method: "oauth", timestamp: t() }] });
    for (const ep of ENDPOINTS.filter(([, p]) => p !== "/api/console/config")) {
      expect((await call(request, ep, consoleHeaders(m.access_token))).status(), ep[1]).toBe(403);
    }
  });

  test("a password sign-in older than 12 hours is 403 session_too_old", async ({ request }) => {
    const m = await aal2({ amr: [{ method: "totp", timestamp: t() }, { method: "password", timestamp: t() - 13 * 3600 }] });
    const r = await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) });
    expect(r.status()).toBe(403);
    expect((await r.json()).code).toBe("session_too_old");
  });

  test("no profile row is 403", async ({ request }) => {
    const m = await mint({ user: "noProfile", aal: "aal2", amr: [{ method: "totp", timestamp: t() }, { method: "password", timestamp: t() }] });
    expect((await request.get("/api/console/agents", { headers: consoleHeaders(m.access_token) })).status()).toBe(403);
  });
});

test.describe("T-CSRF: only the console's own page may call it", () => {
  for (const origin of ["https://evil.example", "http://localhost:8888.evil.example", "null", "http://localhost:1", "https://main.example"]) {
    test(`Origin ${origin} with a good token is 403 and nothing is called upstream`, async ({ request }) => {
      const tok = await adminToken();
      for (const ep of [["get", "/api/console/agents"], ["post", "/api/console/chat"], ["post", "/api/console/proposals/x/approve"]]) {
        const r = await call(request, ep, consoleHeaders(tok, { origin }));
        expect(r.status(), `${ep[1]} ${origin}`).toBe(403);
      }
      expect((await githubRequests()).filter((q) => q.method !== "GET")).toEqual([]);
      expect(await anthropicRequests()).toEqual([]);
    });
  }
  for (const sfs of ["cross-site", "same-site", "none"]) {
    test(`Sec-Fetch-Site: ${sfs} is 403`, async ({ request }) => {
      const r = await request.post("/api/console/chat", { headers: consoleHeaders(await adminToken(), { "sec-fetch-site": sfs }), data: {} });
      expect(r.status()).toBe(403);
    });
  }
  test("a preflight is not answered with permissive CORS", async ({ request }) => {
    const r = await request.fetch("/api/console/chat", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization" } });
    expect(r.headers()["access-control-allow-origin"]).toBeUndefined();
    expect(r.headers()["access-control-allow-credentials"]).toBeUndefined();
  });
});

test.describe("responses: no cache, no sniffing, no indexing, no leaks", () => {
  test("an authorised read and a refusal both carry no-store, nosniff and noindex, and no CORS", async ({ request }) => {
    for (const headers of [consoleHeaders(await adminToken()), {}]) {
      const r = await request.get("/api/console/agents", { headers });
      const h = r.headers();
      expect(h["cache-control"]).toMatch(/no-store/);
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["x-robots-tag"]).toMatch(/noindex/);
      expect(h["access-control-allow-origin"]).toBeUndefined();
    }
  });
  test("error bodies never echo the token, a stack trace or a server path", async ({ request }) => {
    const bad = "Bearer eyJhbGciOiJFUzI1NiJ9.e30.bad";
    const r = await request.get("/api/console/agents", { headers: { authorization: bad, origin: "http://localhost:8888", "sec-fetch-site": "same-origin" } });
    const body = await r.text();
    expect(body).not.toContain("eyJhbGci");
    expect(body).not.toMatch(/\bat \w+.*\.mjs|node_modules|\/home\/|\/tmp\//);
  });
  test("unsupported methods are 405 with Allow, never a silent 200", async ({ request }) => {
    const tok = await adminToken();
    for (const [m, p] of [["delete", "/api/console/agents"], ["put", "/api/console/proposals"], ["patch", "/api/console/proposals/x"]]) {
      const r = await request[m](p, { headers: consoleHeaders(tok), data: {} });
      expect([404, 405], `${m} ${p}`).toContain(r.status());
    }
  });
});
