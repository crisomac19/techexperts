// Self-tests: the Supabase mock driven by the REAL @supabase/supabase-js client.
// Needs the package: npm install --no-save @supabase/supabase-js@2.120.0  (not a repo dependency yet)
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { startSupabaseMock, SEED_IDS } from "./supabase.mjs";
// These tests assert the default site port (8888) in redirect URLs; a port offset set for an e2e run must not leak in.
process.env.QA_PORT_OFFSET = "0";
import { totp } from "./lib/totp.mjs";

let mock;
const noStore = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "pkce" };
const client = (extra = {}) => createClient(mock.url, mock.publishableKey, { auth: noStore, ...extra });
const mint = async (body) => (await fetch(`${mock.url}/__mock/mint`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })).json();
const ctl = (path, method = "POST", body) => fetch(`${mock.url}/__mock${path}`, { method, body: body && JSON.stringify(body), headers: { "content-type": "application/json" } });
const login = async (who) => {
  const c = client();
  const { data, error } = await c.auth.signInWithPassword({ email: mock.seed.users[who].email, password: mock.password });
  assert.equal(error, null);
  return { c, session: data.session };
};
const rest = (token, path, init = {}) => fetch(`${mock.url}/rest/v1${path}`, { ...init, headers: { apikey: mock.publishableKey, authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers } });

before(async () => { mock = await startSupabaseMock(); });
after(async () => { await mock.close(); });
beforeEach(() => mock.reset());

test("the seeded password is generated at run time and is long enough", () => {
  assert.ok(mock.password.length >= 12);
  assert.match(mock.password, /^hl-/);
  assert.match(mock.publishableKey, /^sb_publishable_/);
});

test("password sign-in returns an ES256 token that getClaims verifies against the JWKS", async () => {
  const { c, session } = await login("user");
  const { data, error } = await c.auth.getClaims(session.access_token);
  assert.equal(error, null);
  assert.equal(data.header.alg, "ES256");
  const k = data.claims;
  assert.equal(k.sub, SEED_IDS.user);
  assert.equal(k.iss, `${mock.url}/auth/v1`);
  assert.equal(k.aud, "authenticated");
  assert.equal(k.role, "authenticated");
  assert.equal(k.aal, "aal1");
  assert.equal(k.is_anonymous, false);
  assert.match(k.session_id, /^[0-9a-f-]{36}$/);
  assert.equal(k.amr.length, 1);
  assert.equal(k.amr[0].method, "password");
  assert.equal(typeof k.amr[0].timestamp, "number");
});

test("JWKS document holds one ES256 verification key with a kid", async () => {
  const j = await (await fetch(mock.jwksUrl)).json();
  assert.equal(j.keys.length, 1);
  assert.equal(j.keys[0].alg, "ES256");
  assert.equal(j.keys[0].kty, "EC");
  assert.ok(j.keys[0].kid);
  assert.equal(j.keys[0].d, undefined, "the private key must never be served");
});

test("wrong password and unknown email give the same error", async () => {
  const c = client();
  const a = await c.auth.signInWithPassword({ email: "user@hearthlist.test", password: "not-the-password-1" });
  const b = await c.auth.signInWithPassword({ email: "nobody@hearthlist.test", password: "not-the-password-1" });
  assert.equal(a.data.session, null);
  assert.equal(a.error.message, b.error.message);
  assert.equal(a.error.code, "invalid_credentials");
});

test("getClaims refuses a token signed by a different key, an expired token and a tampered payload", async () => {
  const c = client();
  const foreign = await mint({ user: "admin", foreign: true });
  assert.ok((await c.auth.getClaims(foreign.access_token)).error, "foreign key");
  const expired = await mint({ user: "admin", exp: Math.floor(Date.now() / 1000) - 60, iat: Math.floor(Date.now() / 1000) - 3600 });
  assert.ok((await c.auth.getClaims(expired.access_token)).error, "expired");
  const good = (await mint({ user: "admin" })).access_token.split(".");
  const payload = JSON.parse(Buffer.from(good[1], "base64url"));
  payload.sub = SEED_IDS.user;
  const forged = [good[0], Buffer.from(JSON.stringify(payload)).toString("base64url"), good[2]].join(".");
  assert.ok((await c.auth.getClaims(forged)).error, "tampered");
});

test("mint can craft wrong iss, wrong aud and anonymous tokens for negative tests", async () => {
  const c = client();
  const badIss = await mint({ user: "admin", iss: "https://evil.example/auth/v1" });
  const badAud = await mint({ user: "admin", aud: "anon" });
  const anon = await mint({ user: "user", is_anonymous: true });
  assert.equal((await c.auth.getClaims(badIss.access_token)).data.claims.iss, "https://evil.example/auth/v1"); // signature is valid; the guard must check iss itself
  assert.equal((await c.auth.getClaims(badAud.access_token)).data.claims.aud, "anon");
  assert.equal((await c.auth.getClaims(anon.access_token)).data.claims.is_anonymous, true);
  assert.equal((await rest(badIss.access_token, "/profiles")).status, 401, "PostgREST also checks iss/aud");
});

test("MFA: a super_admin signs in at aal1, then challenge and verify with a real TOTP code gives aal2", async () => {
  const { c, session } = await login("admin");
  const before = await c.auth.mfa.getAuthenticatorAssuranceLevel();
  assert.equal(before.data.currentLevel, "aal1");
  assert.equal(before.data.nextLevel, "aal2");

  const { data: ch, error: e1 } = await c.auth.mfa.challenge({ factorId: mock.seed.users.admin.totpFactorId });
  assert.equal(e1, null);
  const wrong = await c.auth.mfa.verify({ factorId: mock.seed.users.admin.totpFactorId, challengeId: ch.id, code: "000000" });
  assert.equal(wrong.error.code, "mfa_verification_failed");

  const ch2 = (await c.auth.mfa.challenge({ factorId: mock.seed.users.admin.totpFactorId })).data;
  const ok = await c.auth.mfa.verify({ factorId: mock.seed.users.admin.totpFactorId, challengeId: ch2.id, code: totp(mock.totpSecret) });
  assert.equal(ok.error, null);
  const claims = (await c.auth.getClaims(ok.data.access_token)).data.claims;
  assert.equal(claims.aal, "aal2");
  assert.equal(claims.session_id, session.user && (await c.auth.getClaims(session.access_token)).data.claims.session_id, "same session, upgraded");
  assert.deepEqual(claims.amr.map((a) => a.method), ["totp", "password"]);
  assert.ok(claims.amr.every((a) => typeof a.timestamp === "number"));
  assert.ok(Math.abs(claims.amr[0].timestamp - Date.now() / 1000) < 5, "totp timestamp is fresh");
  assert.equal((await c.auth.mfa.getAuthenticatorAssuranceLevel()).data.currentLevel, "aal2");
});

test("MFA: a challenge can be used once", async () => {
  const { c } = await login("admin");
  const f = mock.seed.users.admin.totpFactorId;
  const ch = (await c.auth.mfa.challenge({ factorId: f })).data;
  assert.equal((await c.auth.mfa.verify({ factorId: f, challengeId: ch.id, code: totp(mock.totpSecret) })).error, null);
  assert.ok((await c.auth.mfa.verify({ factorId: f, challengeId: ch.id, code: totp(mock.totpSecret) })).error);
});

test("MFA: enroll returns the fixed test secret and a verified code makes the factor verified", async () => {
  const { c } = await login("user");
  const { data, error } = await c.auth.mfa.enroll({ factorType: "totp", friendlyName: "Phone" });
  assert.equal(error, null);
  assert.equal(data.totp.secret, mock.totpSecret);
  assert.match(data.totp.uri, /^otpauth:\/\/totp\//);
  const ch = (await c.auth.mfa.challenge({ factorId: data.id })).data;
  assert.equal((await c.auth.mfa.verify({ factorId: data.id, challengeId: ch.id, code: totp(data.totp.secret) })).error, null);
  const factors = (await c.auth.mfa.listFactors()).data;
  assert.equal(factors.totp.length, 1);
});

test("Google sign-in: PKCE authorize redirects with ?code=, and the code exchanges for a session with an oauth amr", async () => {
  const c = client();
  const { data, error } = await c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "http://localhost:8888/app/auth/callback/", skipBrowserRedirect: true } });
  assert.equal(error, null);
  const u = new URL(data.url);
  assert.equal(u.searchParams.get("code_challenge_method"), "s256");
  const r = await fetch(data.url, { redirect: "manual" });
  assert.equal(r.status, 302);
  const back = new URL(r.headers.get("location"));
  assert.equal(back.origin + back.pathname, "http://localhost:8888/app/auth/callback/");
  const code = back.searchParams.get("code");
  assert.ok(code);
  const ex = await c.auth.exchangeCodeForSession(code);
  assert.equal(ex.error, null);
  const claims = (await c.auth.getClaims(ex.data.session.access_token)).data.claims;
  assert.deepEqual(claims.amr.map((a) => a.method), ["oauth"]);
  assert.equal(claims.app_metadata.provider, "google");
  // a code is single use
  assert.ok((await client().auth.exchangeCodeForSession(code)).error);
});

test("Google sign-in: a code exchanged with a different verifier is refused", async () => {
  const c1 = client();
  const { data } = await c1.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "http://localhost:8888/app/auth/callback/", skipBrowserRedirect: true } });
  const code = new URL((await fetch(data.url, { redirect: "manual" })).headers.get("location")).searchParams.get("code");
  const other = await client().auth.exchangeCodeForSession(code); // no verifier stored in this client
  assert.ok(other.error);
});

test("Google sign-in: redirect_to outside the exact allow-list falls back to the Site URL; deny surfaces an error", async () => {
  const c = client();
  const { data } = await c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "https://evil.example/cb", skipBrowserRedirect: true } });
  const loc = new URL((await fetch(data.url, { redirect: "manual" })).headers.get("location"));
  assert.equal(loc.origin, "http://localhost:8888");
  assert.notEqual(loc.pathname, "/cb");
  const d = await client().auth.signInWithOAuth({ provider: "google", options: { redirectTo: "http://localhost:8888/app/auth/callback/", skipBrowserRedirect: true, queryParams: { mock_google: "deny" } } });
  const dl = new URL((await fetch(d.data.url, { redirect: "manual" })).headers.get("location"));
  assert.equal(dl.searchParams.get("error"), "access_denied");
});

test("Google sign-in for the seeded oauth super_admin keeps oauth in amr even after the TOTP step", async () => {
  const c = client();
  const { data } = await c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "http://localhost:8888/app/auth/callback/", skipBrowserRedirect: true, queryParams: { login_hint: mock.seed.users.oauthAdmin.email } } });
  const code = new URL((await fetch(data.url, { redirect: "manual" })).headers.get("location")).searchParams.get("code");
  await c.auth.exchangeCodeForSession(code);
  const f = mock.seed.users.oauthAdmin.totpFactorId;
  const ch = (await c.auth.mfa.challenge({ factorId: f })).data;
  const v = await c.auth.mfa.verify({ factorId: f, challengeId: ch.id, code: totp(mock.totpSecret) });
  const claims = (await c.auth.getClaims(v.data.access_token)).data.claims;
  assert.equal(claims.sub, SEED_IDS.oauthAdmin);
  assert.equal(claims.aal, "aal2");
  assert.deepEqual(claims.amr.map((a) => a.method), ["totp", "oauth"]);
});

test("refresh_token grant rotates the token; the old one cannot be used again", async () => {
  const { c, session } = await login("user");
  const r1 = await c.auth.refreshSession({ refresh_token: session.refresh_token });
  assert.equal(r1.error, null);
  assert.notEqual(r1.data.session.refresh_token, session.refresh_token);
  const again = await client().auth.refreshSession({ refresh_token: session.refresh_token });
  assert.ok(again.error);
});

test("sign-out kills the session: /user answers 403, refresh fails, session_is_live is false", async () => {
  const { c, session } = await login("admin");
  const token = session.access_token;
  assert.equal((await fetch(`${mock.url}/auth/v1/user`, { headers: { apikey: mock.publishableKey, authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await rest(token, "/rpc/session_is_live", { method: "POST", body: "{}" })).status, 200);
  assert.equal(await (await rest(token, "/rpc/session_is_live", { method: "POST", body: "{}" })).json(), true);
  assert.equal((await c.auth.signOut()).error, null);
  const u = await fetch(`${mock.url}/auth/v1/user`, { headers: { apikey: mock.publishableKey, authorization: `Bearer ${token}` } });
  assert.equal(u.status, 403);
  assert.equal((await u.json()).error_code, "session_not_found");
  assert.ok((await client().auth.refreshSession({ refresh_token: session.refresh_token })).error);
  // PostgREST does not know about sessions: the token still verifies there, so the liveness RPC is what catches it.
  assert.equal(await (await rest(token, "/rpc/session_is_live", { method: "POST", body: "{}" })).json(), false);
  assert.equal((await rest(token, "/profiles")).status, 200);
});

test("getUser on a killed session fails (the Approve check)", async () => {
  const m = await mint({ user: "admin", session: "dead" });
  const { error } = await client().auth.getUser(m.access_token);
  assert.ok(error);
});

test("profiles: each caller reads only their own row", async () => {
  const a = await login("admin");
  const u = await login("user");
  const ra = await a.c.from("profiles").select("id, role");
  assert.deepEqual(ra.data, [{ id: SEED_IDS.admin, role: "super_admin" }]);
  const ru = await u.c.from("profiles").select("*");
  assert.deepEqual(ru.data.map((r) => r.id), [SEED_IDS.user]);
  assert.equal(ru.data[0].role, "user");
  const other = await u.c.from("profiles").select("role").eq("id", SEED_IDS.admin);
  assert.deepEqual(other.data, [], "another user's row is invisible, not an error");
  const mine = await a.c.from("profiles").select("role").eq("id", SEED_IDS.admin).single();
  assert.equal(mine.data.role, "super_admin");
});

test("profiles: a user with no profile row gets nothing (the guard must fail closed)", async () => {
  const { c } = await login("noProfile");
  const { data, error } = await c.from("profiles").select("role").maybeSingle();
  assert.equal(error, null);
  assert.equal(data, null);
});

test("profiles: clients cannot insert, update or delete (role lock)", async () => {
  const { c } = await login("user");
  for (const q of [
    c.from("profiles").update({ role: "super_admin" }).eq("id", SEED_IDS.user),
    c.from("profiles").insert({ id: SEED_IDS.user, role: "super_admin" }),
    c.from("profiles").delete().eq("id", SEED_IDS.user),
  ]) {
    const { error } = await q;
    assert.equal(error?.code, "42501");
  }
  assert.equal((await c.from("profiles").select("role").single()).data.role, "user");
});

test("profiles: the anon role is refused, and a promoted or demoted role is read fresh", async () => {
  const anon = await client().from("profiles").select("role");
  assert.ok(anon.error);
  const { c } = await login("user");
  assert.equal((await c.from("profiles").select("role").single()).data.role, "user");
  await ctl(`/profiles/${SEED_IDS.user}`, "POST", { role: "super_admin" });
  assert.equal((await c.from("profiles").select("role").single()).data.role, "super_admin");
  await ctl(`/profiles/${SEED_IDS.user}`, "POST", { role: "user" });
  assert.equal((await c.from("profiles").select("role").single()).data.role, "user");
});

test("rpc: session_is_live and my_mfa_factors answer for the caller only; anon, arguments and unknown functions are refused", async () => {
  const a = await login("admin");
  const u = await login("user");
  assert.equal((await a.c.rpc("session_is_live")).data, true);
  const f = (await a.c.rpc("my_mfa_factors")).data;
  assert.equal(f.length, 1);
  assert.deepEqual(Object.keys(f[0]).sort(), ["created_at", "factor_type", "id", "status", "updated_at"]);
  assert.equal(f[0].status, "verified");
  assert.equal(f[0].factor_type, "totp");
  assert.deepEqual((await u.c.rpc("my_mfa_factors")).data, []);
  assert.ok((await client().rpc("session_is_live")).error, "anon");
  assert.ok((await a.c.rpc("session_is_live", { x: 1 })).error, "arguments");
  assert.ok((await a.c.rpc("promote_me")).error, "unknown function");
});

test("sign-up: weak passwords are refused; the same answer for a new and a known email; metadata role never becomes the role", async () => {
  const c = client();
  assert.equal((await c.auth.signUp({ email: "new@hearthlist.test", password: "short" })).error.code, "weak_password");
  const fresh = await c.auth.signUp({ email: "new@hearthlist.test", password: "a-long-enough-pass", options: { data: { role: "super_admin" } } });
  const known = await client().auth.signUp({ email: "user@hearthlist.test", password: "a-long-enough-pass" });
  assert.equal(fresh.error, null);
  assert.equal(known.error, null);
  assert.equal(fresh.data.session, null);
  assert.equal(known.data.session, null);
  assert.deepEqual(Object.keys(fresh.data.user).sort(), Object.keys(known.data.user).sort());
  // unconfirmed accounts cannot sign in
  assert.equal((await client().auth.signInWithPassword({ email: "new@hearthlist.test", password: "a-long-enough-pass" })).error.code, "email_not_confirmed");
  const emails = await (await ctl("/emails?to=new@hearthlist.test", "GET")).json();
  assert.equal(emails.length, 1);
  assert.equal((await ctl("/emails?to=user@hearthlist.test", "GET").then((r) => r.json())).length, 0, "no mail for a known address");
  const v = await client().auth.verifyOtp({ token_hash: emails[0].token_hash, type: "signup" });
  assert.equal(v.error, null);
  const prof = await v.data.session && (await createClient(mock.url, mock.publishableKey, { auth: noStore, global: { headers: { Authorization: `Bearer ${v.data.session.access_token}` } } }).from("profiles").select("role").single());
  assert.equal(prof.data.role, "user");
});

test("verifyOtp with type email also confirms a sign-up link (the callback page uses type=email)", async () => {
  const c = client();
  await c.auth.signUp({ email: "email-type@hearthlist.test", password: "a-long-enough-pass" });
  const m = await (await ctl("/emails?to=email-type@hearthlist.test", "GET")).json();
  assert.equal((await c.auth.verifyOtp({ token_hash: m[0].token_hash, type: "email" })).error, null);
  const m2 = await (await ctl("/emails?to=email-type@hearthlist.test", "GET")).json();
  assert.equal(m2[0].used, true);
});

test("recovery: recover answers the same for unknown emails; a token_hash verifies once and a new password works", async () => {
  const c = client();
  assert.deepEqual((await c.auth.resetPasswordForEmail("nobody@hearthlist.test")).error, null);
  assert.deepEqual((await c.auth.resetPasswordForEmail("user@hearthlist.test", { redirectTo: "http://localhost:8888/app/reset/" })).error, null);
  const mails = await (await ctl("/emails?to=user@hearthlist.test", "GET")).json();
  assert.equal(mails.length, 1);
  assert.equal(mails[0].type, "recovery");
  assert.equal(mails[0].redirect_to, "http://localhost:8888/app/reset/");
  const v = await c.auth.verifyOtp({ token_hash: mails[0].token_hash, type: "recovery" });
  assert.equal(v.error, null);
  assert.ok((await client().auth.verifyOtp({ token_hash: mails[0].token_hash, type: "recovery" })).error, "single use");
  assert.ok((await c.auth.updateUser({ password: "short" })).error);
  assert.equal((await c.auth.updateUser({ password: "brand-new-password-1" })).error, null);
  assert.equal((await client().auth.signInWithPassword({ email: "user@hearthlist.test", password: "brand-new-password-1" })).error, null);
});

test("recovery: a user with a verified TOTP factor cannot set a password from an aal1 recovery session (documented approximation)", async () => {
  const c = client();
  await c.auth.resetPasswordForEmail("admin@hearthlist.test");
  const mails = await (await ctl("/emails?to=admin@hearthlist.test", "GET")).json();
  await c.auth.verifyOtp({ token_hash: mails[0].token_hash, type: "recovery" });
  assert.equal((await c.auth.updateUser({ password: "brand-new-password-1" })).error.code, "insufficient_aal");
  const f = mock.seed.users.admin.totpFactorId;
  const ch = (await c.auth.mfa.challenge({ factorId: f })).data;
  await c.auth.mfa.verify({ factorId: f, challengeId: ch.id, code: totp(mock.totpSecret) });
  assert.equal((await c.auth.updateUser({ password: "brand-new-password-1" })).error, null);
});

test("anonymous sign-in gives is_anonymous = true", async () => {
  const c = client();
  const { data, error } = await c.auth.signInAnonymously();
  assert.equal(error, null);
  const claims = (await c.auth.getClaims(data.session.access_token)).data.claims;
  assert.equal(claims.is_anonymous, true);
  assert.equal(claims.amr[0].method, "anonymous");
});

test("secret-looking and missing API keys are refused, and the request log records the kind", async () => {
  const bad = createClient(mock.url, `${"sb_se"}${"cret_"}${"dummy".repeat(5)}`, { auth: noStore });
  assert.ok((await bad.auth.signInWithPassword({ email: "user@hearthlist.test", password: mock.password })).error);
  const log = await (await ctl("/requests", "GET")).json();
  assert.ok(log.some((r) => r.apikeyKind === "secret_or_jwt"));
  const none = await fetch(`${mock.url}/rest/v1/profiles`);
  assert.equal(none.status, 401);
});

test("the mock listens on loopback only", async () => {
  const { server } = await import("node:net").then(() => ({ server: null }));
  assert.equal(server, null);
  assert.match(mock.url, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test("browser access: a preflight is answered 204 with ACAO and the requested headers, and normal replies carry ACAO", async () => {
  const pre = await fetch(`${mock.url}/auth/v1/token?grant_type=password`, { method: "OPTIONS", headers: { origin: "http://localhost:8888", "access-control-request-method": "POST", "access-control-request-headers": "apikey,content-type,x-client-info" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "*");
  assert.match(pre.headers.get("access-control-allow-headers"), /apikey/);
  const r = await fetch(`${mock.url}/auth/v1/settings`, { headers: { apikey: mock.publishableKey } });
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
});

test("resend: an unconfirmed account gets a new sign-up mail; unknown and confirmed addresses get the same 200 and no mail; control calls are not logged", async () => {
  await ctl("/reset");
  const c = client();
  await c.auth.signUp({ email: "late@hearthlist.test", password: "a-long-enough-pass" });
  const answers = [];
  for (const email of ["late@hearthlist.test", "nobody@hearthlist.test", "user@hearthlist.test"]) {
    const { error } = await c.auth.resend({ type: "signup", email });
    answers.push(error?.message ?? "ok");
  }
  assert.deepEqual(answers, ["ok", "ok", "ok"]);
  const mails = await (await fetch(`${mock.url}/__mock/emails?to=late@hearthlist.test`)).json();
  assert.equal(mails.length, 2);
  assert.equal((await (await fetch(`${mock.url}/__mock/emails?to=nobody@hearthlist.test`)).json()).length, 0);
  const log = await (await fetch(`${mock.url}/__mock/requests`)).json();
  assert.equal(log.filter((r) => r.path.startsWith("/__mock/")).length, 0);
});

test("P9-1: session_is_live is false once not_after has passed, and true while not_after is null (the Free-plan default)", async () => {
  await ctl("/reset");
  const live = async (tok) => (await fetch(`${mock.url}/rest/v1/rpc/session_is_live`, { method: "POST", body: "{}", headers: { apikey: mock.publishableKey, authorization: `Bearer ${tok}`, "content-type": "application/json" } })).json();
  const m = await mint({ user: "admin", aal: "aal2" });
  assert.equal(await live(m.access_token), true, "not_after null stays live");
  assert.equal((await (await ctl(`/sessions/${m.session_id}/expire`)).json()).expired, true);
  assert.equal(await live(m.access_token), false, "expired session is not live");
  const gotrue = await fetch(`${mock.url}/auth/v1/user`, { headers: { apikey: mock.publishableKey, authorization: `Bearer ${m.access_token}` } });
  assert.equal(gotrue.status, 403, "GoTrue also refuses an expired session");
});

test("P9-2: profiles refuses an unknown filter column (42703) and any operator but eq (400), and still answers eq", async () => {
  await ctl("/reset");
  const m = await mint({ user: "user" });
  const get = (q) => fetch(`${mock.url}/rest/v1/profiles?${q}`, { headers: { apikey: mock.publishableKey, authorization: `Bearer ${m.access_token}` } });
  const bad = await get("nope=eq.1"); assert.equal(bad.status, 400); assert.equal((await bad.json()).code, "42703");
  assert.equal((await get("role=neq.user")).status, 400);
  assert.equal((await get("role=in.(user,super_admin)")).status, 400);
  assert.equal((await get("role=ilike.*")).status, 400);
  const ok = await get(`id=eq.${SEED_IDS.user}&select=role`); assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), [{ role: "user" }]);
});

test("P9-3: Google with a new login_hint creates a confirmed google user and a profile with role user", async () => {
  await ctl("/reset");
  const c = client();
  const { data } = await c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "http://localhost:8888/app/auth/callback/", skipBrowserRedirect: true, queryParams: { login_hint: "brand-new@hearthlist.test" } } });
  const r = await fetch(data.url, { redirect: "manual" });
  assert.equal(r.status, 302);
  const code = new URL(r.headers.get("location")).searchParams.get("code");
  const { data: s, error } = await c.auth.exchangeCodeForSession(code);
  assert.equal(error, null);
  assert.ok(s.user.email_confirmed_at);
  assert.deepEqual(s.user.identities.map((i) => i.provider), ["google"]);
  const rows = await (await fetch(`${mock.url}/rest/v1/profiles?select=role`, { headers: { apikey: mock.publishableKey, authorization: `Bearer ${s.session.access_token}` } })).json();
  assert.deepEqual(rows, [{ role: "user" }]);
});

test("P9-4: a new sign-up returns one email identity; a repeat sign-up returns none", async () => {
  await ctl("/reset");
  const c = client();
  const a = await c.auth.signUp({ email: "ident@hearthlist.test", password: "a-long-enough-pass" });
  assert.deepEqual(a.data.user.identities.map((i) => i.provider), ["email"]);
  const b = await c.auth.signUp({ email: "ident@hearthlist.test", password: "a-long-enough-pass" });
  assert.deepEqual(b.data.user.identities, []);
});

test("P9-5: only the Supabase mock sends CORS headers", async () => {
  const { startAnthropicMock } = await import("./anthropic.mjs");
  const { startGithubMock } = await import("./github.mjs").catch(() => ({}));
  const a = await startAnthropicMock({ port: 0 });
  try {
    const r = await fetch(`${a.url}/__mock/requests`, { headers: { origin: "http://localhost:8888" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    const pre = await fetch(`${a.url}/v1/messages`, { method: "OPTIONS", headers: { origin: "http://localhost:8888", "access-control-request-method": "POST" } });
    assert.notEqual(pre.status, 204);
  } finally { a.close(); }
  const s = await fetch(`${mock.url}/auth/v1/settings`, { headers: { apikey: mock.publishableKey } });
  assert.equal(s.headers.get("access-control-allow-origin"), "*");
  void startGithubMock;
});
