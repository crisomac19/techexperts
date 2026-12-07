import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startGoogleSignIn, handleAuthCallback, safeNext, _resetForTests, DEFAULT_NEXT, CALLBACK_PATH } from "./pkce-callback.mjs";

beforeEach(_resetForTests);
const make = (result = { error: null }) => {
  const calls = { oauth: [], exchange: [], verify: [], replace: [] };
  return {
    calls,
    supabase: { auth: {
      signInWithOAuth: async (a) => { calls.oauth.push(a); return { data: {}, error: null }; },
      exchangeCodeForSession: async (c) => { calls.exchange.push(c); await new Promise((r) => setTimeout(r, 5)); return result; },
      verifyOtp: async (a) => { calls.verify.push(a); await new Promise((r) => setTimeout(r, 5)); return result; },
    } },
    history: { replaceState: (...a) => calls.replace.push(a) },
  };
};
const at = (href) => ({ href });
const CB = "https://h.example/app/auth/callback/";

test("the callback lives at /app/auth/callback/ (Wren's /app/auth/callback, as a directory index file)", () => {
  assert.equal(CALLBACK_PATH, "/app/auth/callback/");
});

test("Continue with Google asks for provider google and a callback on our own origin", async () => {
  const { supabase, calls } = make();
  const r = await startGoogleSignIn({ supabase, origin: "https://hearthlist.example", next: "/app/jobs" });
  assert.equal(r.status, "redirecting");
  assert.equal(calls.oauth[0].provider, "google");
  assert.equal(calls.oauth[0].options.redirectTo, "https://hearthlist.example/app/auth/callback/?next=%2Fapp%2Fjobs");
});

test("the console origin can use its own callback path and home prefix", async () => {
  const { supabase, calls } = make();
  await startGoogleSignIn({ supabase, origin: "https://console.example", next: "/console/x", callbackPath: "/console/auth/callback/", nextPrefix: "/console/" });
  assert.equal(calls.oauth[0].options.redirectTo, "https://console.example/console/auth/callback/?next=%2Fconsole%2Fx");
  await startGoogleSignIn({ supabase, origin: "https://console.example", next: "/app/jobs", callbackPath: "/console/auth/callback/", nextPrefix: "/console/" });
  assert.equal(calls.oauth[1].options.redirectTo, "https://console.example/console/auth/callback/?next=%2Fconsole%2F");
});

test("a Google code is exchanged once, the URL is cleaned, and next is honoured", async () => {
  const { supabase, history, calls } = make();
  const r = await handleAuthCallback({ supabase, history, location: at(`${CB}?code=abc&next=%2Fapp%2Fjobs`) });
  assert.deepEqual(r, { status: "signed_in", next: "/app/jobs" });
  assert.deepEqual(calls.exchange, ["abc"]);
  assert.equal(calls.verify.length, 0);
  assert.equal(calls.replace[0][2], "/app/auth/callback/");
});

test("an email confirmation link (token_hash + type) is verified with verifyOtp, with no code exchange and no stored verifier", async () => {
  const { supabase, history, calls } = make();
  const r = await handleAuthCallback({ supabase, history, location: at(`${CB}?token_hash=hash123&type=email&next=%2Fapp%2F`) });
  assert.deepEqual(r, { status: "signed_in", next: "/app/" });
  assert.deepEqual(calls.verify, [{ token_hash: "hash123", type: "email" }]);
  assert.equal(calls.exchange.length, 0);
  assert.equal(calls.replace.length, 1);
});

test("only email-confirmation types are accepted here: recovery, unknown or missing types never reach verifyOtp", async () => {
  for (const q of ["type=recovery", "type=magiclink", "type=admin", "type=", ""]) {
    _resetForTests();
    const { supabase, history, calls } = make();
    const r = await handleAuthCallback({ supabase, history, location: at(`${CB}?token_hash=h&${q}`) });
    assert.equal(r.status, "error", q);
    assert.equal(calls.verify.length, 0, q);
  }
});

test("a second call while the first is running does not spend the single-use code again", async () => {
  const { supabase, history, calls } = make();
  const loc = at(`${CB}?code=abc`);
  const [a, b] = await Promise.all([handleAuthCallback({ supabase, history, location: loc }), handleAuthCallback({ supabase, history, location: loc })]);
  assert.equal(calls.exchange.length, 1);
  assert.deepEqual(a, b);
  _resetForTests();
  const t = at(`${CB}?token_hash=h&type=email`);
  await Promise.all([handleAuthCallback({ supabase, history, location: t }), handleAuthCallback({ supabase, history, location: t })]);
  assert.equal(calls.verify.length, 1);
});

test("a failure (exchange or verify) shows one generic message (no provider detail) and still cleans the URL", async () => {
  for (const q of ["code=old", "token_hash=old&type=email"]) {
    _resetForTests();
    const { supabase, history, calls } = make({ error: { message: "invalid flow state, no valid flow state found" } });
    const r = await handleAuthCallback({ supabase, history, location: at(`${CB}?${q}`) });
    assert.equal(r.status, "error");
    assert.ok(!/flow state/.test(r.message));
    assert.equal(calls.replace.length, 1);
  }
});

test("an error returned in the query or the fragment never reaches the exchange", async () => {
  for (const href of [`${CB}?error=access_denied`, `${CB}#error=access_denied&error_code=403`, `${CB}?error=access_denied&code=abc`]) {
    _resetForTests();
    const { supabase, history, calls } = make();
    const r = await handleAuthCallback({ supabase, history, location: at(href) });
    assert.equal(r.status, "error");
    assert.equal(calls.exchange.length + calls.verify.length, 0);
  }
});

test("no code, no token and no error: nothing is exchanged or verified", async () => {
  const { supabase, history, calls } = make();
  assert.deepEqual(await handleAuthCallback({ supabase, history, location: at(CB) }), { status: "nothing_to_do" });
  assert.equal(calls.exchange.length + calls.verify.length, 0);
});

test("next can only be a plain path under /app/ (no open redirect): T-OAUTH-1", () => {
  assert.equal(safeNext("/app/jobs"), "/app/jobs");
  for (const bad of ["https://evil.example", "//evil.example", "/app//evil.example", "/app/\\evil", "/\\evil.example", "/other", "javascript:alert(1)", null, undefined, "/app/\n", "/app/%2F%2Fevil.example", "/app/%5Cevil"]) {
    assert.equal(safeNext(bad), DEFAULT_NEXT, String(bad));
  }
});
