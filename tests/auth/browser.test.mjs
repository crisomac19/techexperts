import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { safeNext } from "../../site/app/js/auth/safe-next.js";
import { validateConfig, loadPublicConfig } from "../../site/app/js/auth/config.js";
import { createAuthClient, VENDOR_FILE } from "../../site/app/js/auth/client.js";
import * as flows from "../../site/app/js/auth/flows.js";
import * as mfa from "../../site/app/js/auth/mfa.js";
import { createAuth } from "../../site/app/js/auth/index.js";

const ORIGIN = "https://hearthlist.example";
const PUB = "sb_publishable_dummy_for_tests";
// A fake supabase.auth that records calls; each method can be told to fail.
function fake({ fail = {}, factors = { totp: [], all: [] }, aal = { currentLevel: "aal1", nextLevel: "aal1" }, session = null } = {}) {
  const calls = [];
  const res = (name, data = {}) => async (...a) => { calls.push([name, ...a]); return fail[name] ? { data: null, error: { message: "provider text", status: fail[name] > 1 ? fail[name] : 400 } } : { data, error: null }; };
  const listeners = [];
  const supabase = {
    calls,
    auth: {
      signUp: res("signUp", { user: {}, session: null }), resend: res("resend"), signInWithPassword: res("signInWithPassword"), signInWithOAuth: res("signInWithOAuth"),
      exchangeCodeForSession: res("exchangeCodeForSession"), verifyOtp: res("verifyOtp"), resetPasswordForEmail: res("resetPasswordForEmail"),
      updateUser: res("updateUser"), signOut: res("signOut"), getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb) => { listeners.push(cb); return { data: { subscription: {} } }; },
      mfa: {
        getAuthenticatorAssuranceLevel: res("aal", aal), listFactors: res("listFactors", factors), unenroll: res("unenroll"),
        enroll: res("enroll", { id: "f-new", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "SETUPKEY" } }),
        challenge: res("challenge", { id: "ch-1" }), verify: res("verify"),
      },
    },
    from: (t) => ({ select: (c) => ({ eq: (k, v) => ({ maybeSingle: async () => { calls.push(["from", t, c, k, v]); return { data: { role: "user" }, error: null }; } }) }) }),
    emit: (ev) => listeners.forEach((l) => l(ev, null)),
  };
  return supabase;
}
const names = (s) => s.calls.map((c) => c[0]);
const loc = (href) => ({ href });
const hist = () => { const h = { urls: [], replaceState: (_a, _b, u) => h.urls.push(u) }; return h; };
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, m }; };

// ---- safeNext ---------------------------------------------------------------------------------------------------
test("T-OAUTH-1: safeNext keeps plain /app/ paths and sends everything else to /app/", () => {
  for (const ok of ["/app/", "/app/home", "/app/jobs/42?tab=a"]) assert.equal(safeNext(ok), ok);
  for (const bad of ["//evil.example", "https://evil.example", "/\\evil", "/app//evil", "/app/\\evil", "/app/%2fevil", "/app/%2Fevil", "/app/%5cevil", "/app/%00", "/app/\nx", "/app/../x", "/app/%2e%2e/x",
    "/appx/", "/other", "javascript:alert(1)", "", null, undefined, 5, "/app", "/APP/x"]) assert.equal(safeNext(bad), "/app/", String(bad));
});
test("safeNext: the v2 destinations pass; the sign-in screens themselves never do (a signed-in visitor would redirect to itself forever)", () => {
  const id = "0b3c1c1e-1111-4222-8333-444455556666";
  for (const ok of ["/app/start/", "/app/start/?join=1", "/app/join/", "/app/household/", `/app/job/?id=${id}`, "/app/account/"]) assert.equal(safeNext(ok), ok);
  for (const bad of ["/app/login/", "/app/signup/", "/app/forgot/", "/app/reset/", "/app/auth/callback/", "/app/login/?next=/app/", "/app/auth/callback/#x",
    "/app/job/?id=//x", "/app/job/?next=https://evil.example", "/app/start/?join=1\\x"]) assert.equal(safeNext(bad), "/app/", bad);
});

// ---- config -----------------------------------------------------------------------------------------------------
test("config: exactly { supabaseUrl, publishableKey }; refuses secret keys, legacy keys, http, extra fields", () => {
  const okc = { supabaseUrl: "https://abc.supabase.co", publishableKey: PUB };
  assert.deepEqual(validateConfig(okc, "hearthlist.example"), { ...okc, askTimEnabled: false }, "absent (old server during a rollout) reads as false");
  const secret = ["sb", "secret"].join("_") + "_dummy";
  for (const bad of [{ ...okc, publishableKey: secret }, { ...okc, publishableKey: "eyJhbGciOiJIUzI1NiJ9.e30.x" }, { ...okc, supabaseUrl: "http://abc.supabase.co" },
    { ...okc, extra: 1 }, { supabaseUrl: okc.supabaseUrl }, null, "x", { supabaseUrl: 5, publishableKey: PUB }]) assert.throws(() => validateConfig(bad, "hearthlist.example"), /config_invalid/);
  assert.equal(validateConfig({ supabaseUrl: "http://127.0.0.1:54321", publishableKey: PUB }, "localhost").supabaseUrl, "http://127.0.0.1:54321");
  assert.throws(() => validateConfig({ supabaseUrl: "http://127.0.0.1:54321", publishableKey: PUB }, "hearthlist.example"), /config_invalid/, "loopback http only when the page is on loopback");
});
test("config (ADR 0008 T13): askTimEnabled is an optional fourth key, exactly a boolean, and is exposed", () => {
  const okc = { supabaseUrl: "https://abc.supabase.co", publishableKey: PUB };
  assert.deepEqual(validateConfig({ ...okc, askTimEnabled: true }, "hearthlist.example"), { ...okc, askTimEnabled: true });
  assert.deepEqual(validateConfig({ ...okc, askTimEnabled: false }, "hearthlist.example"), { ...okc, askTimEnabled: false });
  for (const bad of ["true", "false", 1, 0, null, undefined, {}, []]) assert.throws(() => validateConfig({ ...okc, askTimEnabled: bad }, "hearthlist.example"), /config_invalid/, String(bad));
  assert.throws(() => validateConfig({ ...okc, askTimEnabled: true, extra: 1 }, "hearthlist.example"), /config_invalid/, "other extra keys are still refused");
  assert.throws(() => validateConfig({ ...okc, askTimEnabled: true, onesignalAppId: null }, "hearthlist.example"), /config_invalid/, "onesignalAppId is split off by core/config.mjs, not accepted here");
  assert.throws(() => validateConfig({ supabaseUrl: okc.supabaseUrl, askTimEnabled: true }, "hearthlist.example"), /config_invalid/, "the two base keys stay required");
  assert.throws(() => validateConfig({ ...okc, publishableKey: "eyJhbGciOiJIUzI1NiJ9.e30.x", askTimEnabled: true }, "hearthlist.example"), /config_invalid/, "key rules unchanged");
});
test("loadPublicConfig: passes askTimEnabled through from the server answer", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ supabaseUrl: "https://abc.supabase.co", publishableKey: PUB, askTimEnabled: true }) });
  assert.equal((await loadPublicConfig({ fetchImpl, pageHostname: "x" })).askTimEnabled, true);
  const bad = async () => ({ ok: true, json: async () => ({ supabaseUrl: "https://abc.supabase.co", publishableKey: PUB, askTimEnabled: "yes" }) });
  await assert.rejects(loadPublicConfig({ fetchImpl: bad, pageHostname: "x" }), /config_invalid/);
});
test("loadPublicConfig: GET, no cookies, errors become one generic code", async () => {
  let seen;
  const good = async (u, o) => { seen = [u, o]; return { ok: true, json: async () => ({ supabaseUrl: "https://abc.supabase.co", publishableKey: PUB }) }; };
  assert.equal((await loadPublicConfig({ fetchImpl: good, pageHostname: "x" })).publishableKey, PUB);
  assert.equal(seen[0], "/api/public-config"); assert.equal(seen[1].credentials, "omit"); assert.equal(seen[1].cache, "no-store");
  const code = (fetchImpl) => loadPublicConfig({ fetchImpl, pageHostname: "x" }).then(() => null, (e) => e.message);
  assert.equal(await code(async () => ({ ok: false, status: 404 })), "config_unavailable", "only a 404 means the page is not available");
  for (const status of [500, 502, 503, 401, 403, 429, undefined]) assert.equal(await code(async () => ({ ok: false, status })), "config_failed", String(status));
  assert.equal(await code(async () => { throw new Error("net"); }), "config_failed", "offline or unreachable");
  assert.equal(await code(async () => ({ ok: true, status: 200, json: async () => { throw new Error("x"); } })), "config_invalid");
  assert.equal(await code(async () => ({ ok: true, status: 200, json: async () => ({ supabaseUrl: "http://x.example", publishableKey: PUB }) })), "config_invalid");
});

// ---- client -----------------------------------------------------------------------------------------------------
test("client: PKCE and detectSessionInUrl=false are set explicitly; console storage options pass through", async () => {
  let args;
  const createClient = (u, k, o) => { args = [u, k, o]; return {}; };
  await createAuthClient({ config: { supabaseUrl: "https://abc.supabase.co", publishableKey: PUB }, createClient });
  assert.deepEqual(args[2], { auth: { flowType: "pkce", detectSessionInUrl: false } });
  const storage = {};
  await createAuthClient({ config: { supabaseUrl: "https://abc.supabase.co", publishableKey: PUB }, createClient, storage, storageKey: "hl-console" });
  assert.equal(args[2].auth.storage, storage); assert.equal(args[2].auth.storageKey, "hl-console");
});
test("client: the vendored, pinned supabase-js builds a client that really runs PKCE", async () => {
  assert.match(VENDOR_FILE, /supabase-js-\d+\.\d+\.\d+\.esm\.min\.js$/);
  const c = await createAuthClient({ config: { supabaseUrl: "https://abc.supabase.co", publishableKey: PUB } });
  assert.equal(c.auth.flowType, "pkce");
  assert.equal(c.auth.detectSessionInUrl, false);
  await c.auth.stopAutoRefresh?.();
});

// ---- sign up, sign in, Google ---------------------------------------------------------------------------------------
test("sign up: validates first, passes the exact callback without a query string, and answers the same for every address", async () => {
  const s = fake();
  assert.equal((await flows.signUp({ supabase: s, origin: ORIGIN, email: "nope", password: "x".repeat(12) })).status, "invalid_email");
  assert.equal((await flows.signUp({ supabase: s, origin: ORIGIN, email: "a@b.co", password: "short" })).status, "too_short");
  assert.equal(s.calls.length, 0);
  assert.equal((await flows.signUp({ supabase: s, origin: ORIGIN, email: " a@b.co ", password: "x".repeat(12) })).status, "check_your_email");
  assert.deepEqual(s.calls[0][1].options, { emailRedirectTo: `${ORIGIN}/app/auth/callback/` });
  assert.equal(s.calls[0][1].email, "a@b.co");
  assert.equal((await flows.signUp({ supabase: fake({ fail: { signUp: 1 } }), origin: ORIGIN, email: "a@b.co", password: "x".repeat(12) })).status, "failed");
});
test("sign in: one message whatever went wrong, and no provider text", async () => {
  const bad = await flows.signIn({ supabase: fake({ fail: { signInWithPassword: 1 } }), email: "a@b.co", password: "pw" });
  const none = await flows.signIn({ supabase: fake(), email: "", password: "" });
  assert.deepEqual(bad, none);
  assert.ok(!JSON.stringify(bad).includes("provider text"));
  assert.deepEqual(await flows.signIn({ supabase: fake(), email: "a@b.co", password: "pw" }), { status: "signed_in" });
});
test("Google: redirectTo is the exact callback (no query), scopes are the three defaults, next is kept in sessionStorage after safeNext", async () => {
  const s = fake(), st = store();
  assert.equal((await flows.startGoogle({ supabase: s, origin: ORIGIN, storage: st, next: "/app/jobs" })).status, "redirecting");
  assert.deepEqual(s.calls[0][1], { provider: "google", options: { redirectTo: `${ORIGIN}/app/auth/callback/`, scopes: "openid email profile" } });
  assert.equal(st.m.get(flows.NEXT_KEY), "/app/jobs");
  await flows.startGoogle({ supabase: s, origin: ORIGIN, storage: st, next: "//evil.example" });
  assert.equal(st.m.get(flows.NEXT_KEY), "/app/");
  assert.equal((await flows.startGoogle({ supabase: fake({ fail: { signInWithOAuth: 1 } }), origin: ORIGIN, storage: st })).status, "error");
});

// ---- the callback page -----------------------------------------------------------------------------------------------
const CB = `${ORIGIN}/app/auth/callback/`;
test("callback: ?error= (query or fragment) is handled first, nothing is exchanged, the URL is cleaned", async () => {
  for (const href of [`${CB}?error=access_denied&code=abc`, `${CB}#error=access_denied`, `${CB}?error=x&token_hash=t&type=email`]) {
    const s = fake(), h = hist();
    const r = await flows.handleCallback({ supabase: s, location: loc(href), history: h, storage: store() });
    assert.equal(r.status, "error"); assert.equal(s.calls.length, 0); assert.deepEqual(h.urls, ["/app/auth/callback/"]);
  }
});
test("callback: a Google code is exchanged exactly once even if the page runs twice; ?next= in the URL is ignored; stored next is validated", async () => {
  const s = fake(), h = hist(), st = store({ [flows.NEXT_KEY]: "/app/jobs" });
  const args = { supabase: s, location: loc(`${CB}?code=abc123&next=https://evil.example`), history: h, storage: st };
  const [a, b] = await Promise.all([flows.handleCallback(args), flows.handleCallback(args)]);
  assert.deepEqual(a, { status: "signed_in", next: "/app/jobs" }); assert.equal(a, b);
  assert.deepEqual(names(s), ["exchangeCodeForSession"]);
  assert.equal(st.m.has(flows.NEXT_KEY), false, "the stored next is used once");
  const poisoned = await flows.handleCallback({ supabase: fake(), location: loc(`${CB}?code=abc`), history: hist(), storage: store({ [flows.NEXT_KEY]: "https://evil.example" }) });
  assert.equal(poisoned.next, "/app/");
  assert.equal((await flows.handleCallback({ supabase: fake({ fail: { exchangeCodeForSession: 1 } }), location: loc(`${CB}?code=abc`), history: hist(), storage: store() })).status, "error");
});
test("callback: token_hash with type email, signup or email_change goes to verifyOtp; recovery and unknown types never do", async () => {
  for (const type of ["email", "signup", "email_change"]) {
    const s = fake(), h = hist();
    assert.equal((await flows.handleCallback({ supabase: s, location: loc(`${CB}?token_hash=th&type=${type}`), history: h, storage: store() })).status, "signed_in");
    assert.deepEqual(s.calls[0], ["verifyOtp", { token_hash: "th", type }]); assert.deepEqual(h.urls, ["/app/auth/callback/"]);
  }
  for (const type of ["recovery", "magiclink", "invite", ""]) {
    const s = fake();
    assert.equal((await flows.handleCallback({ supabase: s, location: loc(`${CB}?token_hash=th&type=${type}`), history: hist(), storage: store() })).status, "error");
    assert.equal(s.calls.length, 0, type);
  }
  assert.equal((await flows.handleCallback({ supabase: fake({ fail: { verifyOtp: 1 } }), location: loc(`${CB}?token_hash=th&type=email`), history: hist(), storage: store() })).message, flows.GENERIC_LINK_ERROR);
  assert.equal((await flows.handleCallback({ supabase: fake(), location: loc(CB), history: hist(), storage: store() })).status, "nothing_to_do");
});

// ---- forgot and reset ------------------------------------------------------------------------------------------------
test("forgot: redirectTo is this origin's reset page with no query; the console passes its own path", async () => {
  const s = fake();
  assert.equal((await flows.requestPasswordReset({ supabase: s, origin: ORIGIN, email: "a@b.co" })).status, "sent");
  assert.deepEqual(s.calls[0], ["resetPasswordForEmail", "a@b.co", { redirectTo: `${ORIGIN}/app/reset/` }]);
  await flows.requestPasswordReset({ supabase: s, origin: "https://console.example", email: "a@b.co", resetPath: "/reset/" });
  assert.equal(s.calls[1][2].redirectTo, "https://console.example/reset/");
  assert.equal((await flows.requestPasswordReset({ supabase: s, origin: ORIGIN, email: "x" })).status, "invalid_email");
});
test("reset: only type=recovery is verified; the token leaves the address bar; updateUser needs that state and 12 characters", async () => {
  const R = `${ORIGIN}/app/reset/`;
  const s = fake(), h = hist();
  assert.equal((await flows.startRecovery({ supabase: s, location: loc(`${R}?token_hash=th&type=recovery`), history: h })).status, "recovery_ready");
  assert.deepEqual(s.calls[0], ["verifyOtp", { token_hash: "th", type: "recovery" }]); assert.deepEqual(h.urls, ["/app/reset/"]);
  for (const href of [`${R}?token_hash=th&type=email`, `${R}?type=recovery`, R]) {
    const s2 = fake();
    assert.equal((await flows.startRecovery({ supabase: s2, location: loc(href), history: hist() })).status, "link_expired"); assert.equal(s2.calls.length, 0);
  }
  assert.equal((await flows.startRecovery({ supabase: fake({ fail: { verifyOtp: 1 } }), location: loc(`${R}?token_hash=th&type=recovery`), history: hist() })).status, "link_expired");
  const u = fake();
  assert.equal((await flows.submitNewPassword({ supabase: u, recoveryReady: false, password: "x".repeat(20) })).status, "link_expired");
  assert.equal((await flows.submitNewPassword({ supabase: u, recoveryReady: true, password: "x".repeat(11) })).status, "too_short");
  assert.equal(u.calls.length, 0);
  assert.equal((await flows.submitNewPassword({ supabase: u, recoveryReady: true, password: "x".repeat(12) })).status, "updated");
  assert.deepEqual(names(u), ["updateUser"]);
  const o = fake();
  await flows.submitNewPassword({ supabase: o, recoveryReady: true, password: "x".repeat(12), signOutOthers: true });
  assert.deepEqual(o.calls.map((c) => [c[0], c[1]?.scope]), [["updateUser", undefined], ["signOut", "others"]]);
  assert.equal((await flows.submitNewPassword({ supabase: fake({ fail: { updateUser: 1 } }), recoveryReady: true, password: "x".repeat(12) })).status, "failed");
  const a = fake(); await flows.abandonRecovery({ supabase: a }); assert.deepEqual(a.calls[0], ["signOut", { scope: "local" }]);
});

// ---- sign out ---------------------------------------------------------------------------------------------------------
test("sign out: local by default, cleanups always run, a failing global falls back to local", async () => {
  const ran = [];
  const s = fake({ fail: { signOut: 1 } });
  const r = await flows.signOut({ supabase: s, cleanups: [() => ran.push("outbox"), () => { throw new Error("x"); }, () => ran.push("cache")] });
  assert.equal(r.status, "signed_out_locally_only"); assert.deepEqual(ran, ["outbox", "cache"]);
  assert.deepEqual((await (async () => { const g = fake({ fail: { signOut: 1 } }); await flows.signOut({ supabase: g, scope: "global" }); return g.calls.map((c) => c[1].scope); })()), ["global", "local"]);
  const ok = fake(); assert.equal((await flows.signOut({ supabase: ok })).status, "signed_out"); assert.deepEqual(ok.calls[0], ["signOut", { scope: "local" }]);
});

// ---- MFA ---------------------------------------------------------------------------------------------------------------
test("MFA nextStep: aal2 is ready, a verified factor at aal1 goes to the challenge (not an error), none goes to enrol", async () => {
  assert.equal((await mfa.nextMfaStep({ supabase: fake({ aal: { currentLevel: "aal2", nextLevel: "aal2" } }) })).status, "ready");
  assert.equal((await mfa.nextMfaStep({ supabase: fake({ aal: { currentLevel: "aal1", nextLevel: "aal2" } }) })).status, "challenge");
  assert.equal((await mfa.nextMfaStep({ supabase: fake({ aal: { currentLevel: "aal1", nextLevel: "aal1" } }) })).status, "enrol");
  assert.equal((await mfa.nextMfaStep({ supabase: fake({ fail: { aal: 1 } }) })).status, "failed");
});
test("MFA enrol: clears abandoned unverified factors, returns the QR and key; TOTP only", async () => {
  const s = fake({ factors: { totp: [], all: [{ id: "old", factor_type: "totp", status: "unverified" }, { id: "keep", factor_type: "totp", status: "verified" }] } });
  const r = await mfa.enrolTotp({ supabase: s });
  assert.deepEqual(r, { status: "ok", factorId: "f-new", qrCode: "data:image/svg+xml;utf-8,<svg/>", secret: "SETUPKEY" });
  assert.deepEqual(s.calls.filter((c) => c[0] === "unenroll").map((c) => c[1].factorId), ["old"]);
  assert.equal(s.calls.find((c) => c[0] === "enroll")[1].factorType, "totp");
  assert.equal((await mfa.enrolTotp({ supabase: fake({ fail: { enroll: 1 } }) })).status, "failed");
});
test("MFA challengeAndVerify: six digits only, challenge then verify, one generic failure", async () => {
  const s = fake();
  assert.equal((await mfa.challengeAndVerify({ supabase: s, factorId: "f", code: "12345" })).status, "invalid_code");
  assert.equal((await mfa.challengeAndVerify({ supabase: s, factorId: "f", code: "abcdef" })).status, "invalid_code");
  assert.equal(s.calls.length, 0);
  assert.equal((await mfa.challengeAndVerify({ supabase: s, factorId: "f", code: "123 456" })).status, "verified");
  assert.deepEqual(s.calls.map((c) => c[0]), ["challenge", "verify"]);
  assert.deepEqual(s.calls[1][1], { factorId: "f", challengeId: "ch-1", code: "123456" });
  const bad = await mfa.challengeAndVerify({ supabase: fake({ fail: { verify: 1 } }), factorId: "f", code: "123456" });
  assert.equal(bad.status, "failed"); assert.ok(!JSON.stringify(bad).includes("provider text"));
});
test("MFA stepUp (Approve): a fresh challenge and verify every time, then the new access token", async () => {
  const s = fake({ factors: { totp: [{ id: "f1", status: "verified" }], all: [] }, session: { access_token: "new.access.token", user: { id: "u" } } });
  assert.deepEqual(await mfa.stepUp({ supabase: s, code: "123456" }), { status: "verified", accessToken: "new.access.token" });
  assert.deepEqual(s.calls.map((c) => c[0]).filter((n) => n === "challenge" || n === "verify"), ["challenge", "verify"]);
  assert.equal((await mfa.stepUp({ supabase: fake(), code: "123456" })).status, "failed", "no verified factor");
  assert.equal((await mfa.stepUp({ supabase: s, code: "1" })).status, "invalid_code");
});

// ---- the facade ---------------------------------------------------------------------------------------------------------
test("createAuth: SIGNED_OUT runs the registered cleanups; reads the role with a select only; token and signed-in helpers", async () => {
  const s = fake({ session: { access_token: "tok.tok.tok", user: { id: "u-1" } } });
  const auth = createAuth({ supabase: s, origin: ORIGIN, location: loc(CB), history: hist(), storage: store() });
  let cleaned = 0; auth.registerSignOutCleanup(() => { cleaned += 1; });
  s.emit("SIGNED_IN"); await new Promise((r) => setImmediate(r)); assert.equal(cleaned, 0);
  s.emit("SIGNED_OUT"); await new Promise((r) => setImmediate(r)); assert.equal(cleaned, 1);
  assert.equal(await auth.getMyRole(), "user");
  assert.deepEqual(s.calls.at(-1), ["from", "profiles", "role", "id", "u-1"]);
  assert.equal(await auth.getAccessToken(), "tok.tok.tok"); assert.equal(await auth.isSignedIn(), true);
  assert.equal(await createAuth({ supabase: fake(), origin: ORIGIN }).getMyRole(), null);
  assert.throws(() => createAuth({}), /client/);
});

// ---- static rules for the browser folder ---------------------------------------------------------------------------------
test("browser folder: no profiles writes, no cookie or localStorage, no console output, no innerHTML, no secret vocabulary", async () => {
  const dir = path.resolve(import.meta.dirname, "../../site/app/js/auth");
  const files = (await readdir(dir)).filter((n) => n.endsWith(".js"));
  assert.ok(files.length >= 6);
  for (const n of files) {
    const text = await readFile(path.join(dir, n), "utf8");
    for (const [re, why] of [[/\.from\([^)]*\)\s*\.(update|insert|upsert|delete)\b|\.rpc\s*\(/, "a profiles write or an RPC (the role is never written from the browser)"], [/document\.cookie|localStorage|indexedDB|caches\./, "token storage outside the library"],
      [/console\.\w+/, "console output"], [/innerHTML|outerHTML|insertAdjacentHTML|document\.write/, "HTML injection"], [/user_metadata|app_metadata/, "role from metadata"]]) assert.ok(!re.test(text), `${n}: ${why}`);
  }
});

// ---- review P1-3 and P1-4 ---------------------------------------------------------------------------------------------
test("P1-3: history.replaceState runs before exchangeCodeForSession and verifyOtp, and the URL kept holds no code or token", async () => {
  for (const [href, call] of [[`${CB}?code=abc123&x=1`, "exchangeCodeForSession"], [`${CB}?token_hash=th9&type=email`, "verifyOtp"]]) {
    const order = [], urls = [];
    const s = fake();
    const inner = s.auth[call];
    s.auth[call] = async (...a) => { order.push(call); return inner(...a); };
    const h = { replaceState: (_a, _b, u) => { order.push("replaceState"); urls.push(u); } };
    const r = await flows.handleCallback({ supabase: s, location: loc(href), history: h, storage: store() });
    assert.equal(r.status, "signed_in");
    assert.deepEqual(order, ["replaceState", call], call);
    assert.deepEqual(urls, ["/app/auth/callback/"]);
    assert.ok(!/code|token_hash|abc123|th9|\?/.test(urls[0]), urls[0]);
  }
});
test("P1-4: signUp, signIn and requestPasswordReset return no provider text, and a known and an unknown address look the same", async () => {
  const err = (message, code, status) => ({ message, code, status, name: "AuthApiError" });
  const stub = (method, result) => ({ auth: { [method]: async () => result } });
  const leaks = (v) => /already registered|user_already_exists|invalid login|invalid_credentials|not found|no user|rate limit|422|400|AuthApiError|provider text|@/i.test(JSON.stringify(v));
  const pw = "x".repeat(12);
  // signUp: confirm-email on returns the same success shape for a known address; a thrown provider error must not surface either
  const knownUp = await flows.signUp({ supabase: stub("signUp", { data: { user: { identities: [] }, session: null }, error: null }), origin: ORIGIN, email: "known@b.co", password: pw });
  const newUp = await flows.signUp({ supabase: stub("signUp", { data: { user: { identities: [{}] }, session: null }, error: null }), origin: ORIGIN, email: "new@b.co", password: pw });
  assert.deepEqual(knownUp, newUp);
  for (const e of [err("User already registered", "user_already_exists", 422), err("Signups not allowed", "signup_disabled", 400)]) {
    const r = await flows.signUp({ supabase: stub("signUp", { data: null, error: e }), origin: ORIGIN, email: "known@b.co", password: pw });
    assert.deepEqual(r, { status: "failed" }); assert.ok(!leaks(r));
  }
  // signIn: wrong password, no account and social-only are one result
  const results = [];
  for (const e of [err("Invalid login credentials", "invalid_credentials", 400), err("User not found", "user_not_found", 400), err("Email not confirmed", "email_not_confirmed", 400)])
    results.push(await flows.signIn({ supabase: stub("signInWithPassword", { data: null, error: e }), email: "known@b.co", password: "pw" }));
  assert.deepEqual(results[0], results[1]); assert.deepEqual(results[1], results[2]);
  assert.ok(!leaks(results[0]), JSON.stringify(results[0]));
  // forgot: success for a known and an unknown address is the same; an error is a bare failed
  const knownReset = await flows.requestPasswordReset({ supabase: stub("resetPasswordForEmail", { data: {}, error: null }), origin: ORIGIN, email: "known@b.co" });
  const unknownReset = await flows.requestPasswordReset({ supabase: stub("resetPasswordForEmail", { data: {}, error: null }), origin: ORIGIN, email: "nobody@b.co" });
  assert.deepEqual(knownReset, unknownReset); assert.deepEqual(knownReset, { status: "sent" });
  const bad = await flows.requestPasswordReset({ supabase: stub("resetPasswordForEmail", { data: null, error: err("User not found", "user_not_found", 400) }), origin: ORIGIN, email: "nobody@b.co" });
  assert.deepEqual(bad, { status: "failed" }); assert.ok(!leaks(bad));
  assert.ok(!JSON.stringify([knownUp, newUp, knownReset]).includes("@"), "no email echoed");
});

test("createAuth: getEmail and getUserId read the stored session, and are empty strings when signed out or when the session has no such field", async () => {
  const signedIn = createAuth({ supabase: fake({ session: { access_token: "a.b.c", user: { id: "u-9", email: "a@b.co" } } }), origin: ORIGIN });
  assert.equal(await signedIn.getEmail(), "a@b.co"); assert.equal(await signedIn.getUserId(), "u-9");
  const out = createAuth({ supabase: fake(), origin: ORIGIN });
  assert.equal(await out.getEmail(), ""); assert.equal(await out.getUserId(), "");
  const phoneOnly = createAuth({ supabase: fake({ session: { access_token: "a.b.c", user: { id: "u-2" } } }), origin: ORIGIN });
  assert.equal(await phoneOnly.getEmail(), ""); assert.equal(await phoneOnly.getUserId(), "u-2");
});

// ---- recovery sweep, resend, rate limit ----------------------------------------------------------------------------------
test("recovery flag: set only when the link verified, cleared when the password is saved, kept when it is not", async () => {
  const R = `${ORIGIN}/app/reset/?token_hash=th&type=recovery`;
  const st = store();
  await flows.startRecovery({ supabase: fake({ fail: { verifyOtp: 1 } }), location: loc(R), history: hist(), storage: st });
  assert.equal(st.m.has(flows.RECOVERY_KEY), false, "an expired link sets nothing");
  await flows.startRecovery({ supabase: fake(), location: loc(`${ORIGIN}/app/reset/?token_hash=th&type=email`), history: hist(), storage: st });
  assert.equal(st.m.has(flows.RECOVERY_KEY), false, "wrong type sets nothing");
  assert.equal((await flows.startRecovery({ supabase: fake(), location: loc(R), history: hist(), storage: st })).status, "recovery_ready");
  assert.equal(st.m.get(flows.RECOVERY_KEY), "1");
  for (const [supabase, password] of [[fake({ fail: { updateUser: 1 } }), "x".repeat(12)], [fake(), "short"]]) {
    await flows.submitNewPassword({ supabase, recoveryReady: true, password, storage: st });
    assert.equal(st.m.get(flows.RECOVERY_KEY), "1", "a failed or too-short save keeps the flag");
  }
  assert.equal((await flows.submitNewPassword({ supabase: fake(), recoveryReady: true, password: "x".repeat(12), storage: st })).status, "updated");
  assert.equal(st.m.has(flows.RECOVERY_KEY), false);
});
test("sweepAbandonedRecovery: signs this device out only when the flag is set and we are off the reset page", async () => {
  const flagged = () => store({ [flows.RECOVERY_KEY]: "1" });
  let st = flagged(), s = fake();
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: s, storage: st, pathname: "/app/" })).status, "signed_out");
  assert.deepEqual(s.calls, [["signOut", { scope: "local" }]]); assert.equal(st.m.has(flows.RECOVERY_KEY), false);
  st = flagged(); s = fake();
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: s, storage: st, pathname: "/app/reset/" })).status, "nothing_to_do");
  assert.equal(s.calls.length, 0); assert.equal(st.m.get(flows.RECOVERY_KEY), "1", "still on the reset page: keep it");
  st = flagged(); s = fake();
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: s, storage: st, pathname: "/reset/", resetPath: "/reset/" })).status, "nothing_to_do");
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: s = fake(), storage: store(), pathname: "/app/" })).status, "nothing_to_do");
  assert.equal(s.calls.length, 0, "no flag: no call");
  st = flagged(); s = fake(); s.auth.signOut = async () => { throw new Error("offline"); };
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: s, storage: st, pathname: "/app/" })).status, "signed_out");
  assert.equal(st.m.has(flows.RECOVERY_KEY), false, "the flag goes even if the call throws");
  const a = flagged(); await flows.abandonRecovery({ supabase: fake(), storage: a }); assert.equal(a.m.has(flows.RECOVERY_KEY), false);
});
test("createAuth wires the storage into the recovery flag and exposes sweepAbandonedRecovery and resendConfirmation", async () => {
  const st = store({ [flows.RECOVERY_KEY]: "1" }), s = fake();
  const auth = createAuth({ supabase: s, origin: ORIGIN, location: { href: `${ORIGIN}/app/`, pathname: "/app/" }, history: hist(), storage: st });
  assert.equal((await auth.sweepAbandonedRecovery()).status, "signed_out");
  assert.equal((await auth.resendConfirmation({ email: "a@b.co" })).status, "sent");
});
test("resendConfirmation: exact redirect, no password, every error is a bare failed", async () => {
  const s = fake();
  assert.equal((await flows.resendConfirmation({ supabase: s, origin: ORIGIN, email: "nope" })).status, "invalid_email"); assert.equal(s.calls.length, 0);
  assert.deepEqual(await flows.resendConfirmation({ supabase: s, origin: ORIGIN, email: " a@b.co " }), { status: "sent" });
  assert.deepEqual(s.calls[0], ["resend", { type: "signup", email: "a@b.co", options: { emailRedirectTo: `${ORIGIN}/app/auth/callback/` } }]);
  for (const f of [1, 429, 500]) {
    const r = await flows.resendConfirmation({ supabase: fake({ fail: { resend: f } }), origin: ORIGIN, email: "a@b.co" });
    assert.deepEqual(r, { status: "failed" });
  }
});
test("signIn: only HTTP 429 is told apart (rate_limited); every other failure is the one generic message, with no provider text", async () => {
  const limited = await flows.signIn({ supabase: fake({ fail: { signInWithPassword: 429 } }), email: "a@b.co", password: "pw" });
  assert.deepEqual(limited, { status: "rate_limited", message: flows.RATE_LIMITED_MESSAGE });
  assert.ok(!JSON.stringify(limited).includes("provider text"));
  const generic = await flows.signIn({ supabase: fake({ fail: { signInWithPassword: 1 } }), email: "a@b.co", password: "pw" });
  for (const code of [400, 401, 422, 500]) assert.deepEqual(await flows.signIn({ supabase: fake({ fail: { signInWithPassword: code } }), email: "x@b.co", password: "pw" }), generic, String(code));
  const noStatus = fake(); noStatus.auth.signInWithPassword = async () => ({ data: null, error: { message: "Email not confirmed", code: "email_not_confirmed" } });
  assert.deepEqual(await flows.signIn({ supabase: noStatus, email: "a@b.co", password: "pw" }), generic, "unconfirmed looks like any other failure");
});

test("hasStoredSession: sync, existence only (key names, never getItem), uses the library's own storage key and storage", async () => {
  const mem = new Map(); let reads = 0;
  const st = { get length() { return mem.size; }, key: (i) => [...mem.keys()][i] ?? null, getItem: (k) => { reads += 1; return mem.get(k) ?? null; }, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  for (const storageKey of [undefined, "hl-console"]) {
    mem.clear();
    const client = await createAuthClient({ config: { supabaseUrl: "https://abcd.supabase.co", publishableKey: PUB }, storage: st, storageKey });
    const auth = createAuth({ supabase: client, origin: ORIGIN });
    assert.equal(auth.hasStoredSession(), false);
    mem.set("sb-other-auth-token", "x"); mem.set("hl.flash", "x");
    assert.equal(auth.hasStoredSession(), false, "another key, even one that looks like a login, does not count");
    mem.set(client.auth.storageKey, "SECRET-TOKEN-VALUE");
    await new Promise((r) => setTimeout(r, 20)); // let the library's own start-up reads finish first
    const before = reads;
    const r = auth.hasStoredSession();
    assert.equal(r, true); assert.equal(typeof r, "boolean");
    assert.equal(reads - before, 0, "the value is never read");
    mem.delete(client.auth.storageKey);
    assert.equal(auth.hasStoredSession(), false);
    await client.auth.stopAutoRefresh();
  }
  assert.equal(client0().hasStoredSession(), false, "storage without key() and length: false, no throw");
  function client0() { return createAuth({ supabase: { auth: { storageKey: "k", storage: { getItem: () => "x" }, onAuthStateChange() {} } }, origin: ORIGIN }); }
  const throwing = createAuth({ supabase: { auth: { storageKey: "k", get storage() { throw new Error("blocked"); }, onAuthStateChange() {} } }, origin: ORIGIN });
  assert.equal(throwing.hasStoredSession(), false);
});

// ---- Ask Tim (ADR 0008 T13): log out removes every hl.tim. sessionStorage key, on every sign-out path ------------------------------------
const TIM = () => store({ "hl.tim.v1.job.0b3c1c1e-1111-4222-8333-444455556666": "[]", "hl.tim.v1.job.aaaaaaaa-1111-4222-8333-444455556666": "[]", "hl.tim.v1.general": "[]", "hl.tim.v1.draft": "x",
  "hl.tim.": "bare prefix", "hl.auth.next": "/app/", "hl.carry.email": "keep-me-for-other-cleanups", "hl.timx": "not tim", "other.hl.tim.v1": "not tim", "HL.TIM.v1.general": "case differs" });
const left = (st) => [...st.m.keys()].sort();
const KEEP = ["HL.TIM.v1.general", "hl.auth.next", "hl.carry.email", "hl.timx", "other.hl.tim.v1"];
test("clearTimKeys: removes every key that starts with hl.tim. and nothing else, including a run of adjacent keys", () => {
  const st = TIM(); flows.clearTimKeys(st); assert.deepEqual(left(st), KEEP);
  flows.clearTimKeys(st); assert.deepEqual(left(st), KEEP, "idempotent");
  for (const bad of [undefined, null, {}, { key() { throw new Error("blocked"); }, length: 1 }, { length: 1, key: () => "hl.tim.x", removeItem() { throw new Error("blocked"); } }]) assert.doesNotThrow(() => flows.clearTimKeys(bad));
});
test("signOut (local, global): removes the hl.tim. keys, also when the call errors or throws, and before the network call", async () => {
  for (const scope of ["local", "global"]) for (const fail of [{}, { signOut: 1 }, { signOut: 500 }]) {
    const st = TIM(), s = fake({ fail });
    const r = await flows.signOut({ supabase: s, scope, storage: st });
    assert.deepEqual(left(st), KEEP, `${scope} ${JSON.stringify(fail)}`); assert.ok(r.status.startsWith("signed_out"));
  }
  const st = TIM(), s = fake(); s.auth.signOut = async () => { throw new Error("offline"); };
  assert.equal((await flows.signOut({ supabase: s, scope: "local", storage: st })).status, "signed_out_locally_only"); assert.deepEqual(left(st), KEEP);
  const seen = TIM(), t = fake(); let during; t.auth.signOut = async () => { during = left(seen); return { error: null }; };
  await flows.signOut({ supabase: t, scope: "local", storage: seen }); assert.deepEqual(during, KEEP, "cleared before signOut is called, so a hung request can't leave chats behind");
  const c = TIM(); let ran = 0;
  await flows.signOut({ supabase: fake(), storage: c, cleanups: [() => { throw new Error("x"); }, () => { ran += 1; }] }); assert.equal(ran, 1); assert.deepEqual(left(c), KEEP, "a failing cleanup doesn't matter");
});
test("createAuth: signOut, signOutEverywhere and a SIGNED_OUT event (another tab, expired refresh token) each remove the hl.tim. keys", async () => {
  const run = async (act) => { const st = TIM(), s = fake(); const auth = createAuth({ supabase: s, origin: ORIGIN, location: loc(CB), history: hist(), storage: st }); await act(auth, s); await new Promise((r) => setImmediate(r)); return left(st); };
  assert.deepEqual(await run((a) => a.signOut()), KEEP);
  assert.deepEqual(await run((a) => a.signOutEverywhere()), KEEP);
  assert.deepEqual(await run((a, s) => s.emit("SIGNED_OUT")), KEEP);
  assert.deepEqual(await run((a, s) => s.emit("SIGNED_IN")), left(TIM()), "SIGNED_IN (fires on every tab refocus) removes nothing");
  assert.deepEqual(await run((a, s) => s.emit("TOKEN_REFRESHED")), left(TIM()));
});
test("recovery sweep and abandonRecovery (the boot-time sign-out) remove the hl.tim. keys; a sweep with nothing to do keeps them", async () => {
  let st = TIM(); st.setItem(flows.RECOVERY_KEY, "1");
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: fake(), storage: st, pathname: "/app/" })).status, "signed_out"); assert.deepEqual(left(st), KEEP);
  st = TIM(); st.setItem(flows.RECOVERY_KEY, "1");
  assert.equal((await flows.sweepAbandonedRecovery({ supabase: fake(), storage: st, pathname: "/app/reset/" })).status, "nothing_to_do"); assert.ok(left(st).includes("hl.tim.v1.general"), "still on the reset page: nothing signed out");
  st = TIM(); await flows.abandonRecovery({ supabase: fake(), storage: st }); assert.deepEqual(left(st), KEEP);
  st = TIM(); const s = fake(); s.auth.signOut = async () => { throw new Error("offline"); }; await flows.abandonRecovery({ supabase: s, storage: st }); assert.deepEqual(left(st), KEEP);
  st = TIM(); const auth = createAuth({ supabase: fake(), origin: ORIGIN, location: { href: `${ORIGIN}/app/`, pathname: "/app/" }, history: hist(), storage: st });
  st.setItem(flows.RECOVERY_KEY, "1"); await auth.sweepAbandonedRecovery(); assert.deepEqual(left(st), KEEP);
});
test("a successful log in (password, Google code, email link) removes the hl.tim. keys; a failed one keeps them (T27: no SIGNED_OUT on a 401 redirect)", async () => {
  let st = TIM(); assert.equal((await flows.signIn({ supabase: fake(), email: "a@b.co", password: "pw", storage: st })).status, "signed_in"); assert.deepEqual(left(st), KEEP);
  st = TIM(); assert.equal((await flows.signIn({ supabase: fake({ fail: { signInWithPassword: 1 } }), email: "a@b.co", password: "pw", storage: st })).status, "failed"); assert.ok(left(st).includes("hl.tim.v1.general"), "a failed log in changes nothing");
  st = TIM(); assert.equal((await flows.handleCallback({ supabase: fake(), location: loc(`${CB}?code=abc`), history: hist(), storage: st })).status, "signed_in"); assert.deepEqual(left(st), KEEP.filter((k) => k !== "hl.auth.next"), "the callback also consumes hl.auth.next");
  st = TIM(); assert.equal((await flows.handleCallback({ supabase: fake(), location: loc(`${CB}?token_hash=h&type=email`), history: hist(), storage: st })).status, "signed_in"); assert.deepEqual(left(st), KEEP.filter((k) => k !== "hl.auth.next"));
  st = TIM(); assert.equal((await flows.handleCallback({ supabase: fake({ fail: { exchangeCodeForSession: 1 } }), location: loc(`${CB}?code=abc`), history: hist(), storage: st })).status, "error"); assert.ok(left(st).includes("hl.tim.v1.general"));
  st = TIM(); const auth = createAuth({ supabase: fake(), origin: ORIGIN, location: loc(CB), history: hist(), storage: st });
  await auth.signIn({ email: "a@b.co", password: "pw" }); assert.deepEqual(left(st), KEEP, "createAuth passes its storage to signIn");
});
test("index.js exports clearTimKeys and TIM_PREFIX for the pages (household leave)", async () => {
  const m = await import("../../site/app/js/auth/index.js"); assert.equal(m.TIM_PREFIX, "hl.tim."); const st = TIM(); m.clearTimKeys(st); assert.deepEqual(left(st), KEEP);
});
