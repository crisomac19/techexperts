import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startGoogleSignIn, handleAuthCallback, safeNext, _resetForTests, DEFAULT_NEXT } from "./pkce-callback.mjs";

beforeEach(_resetForTests);
const make = (exchangeResult = { error: null }) => {
  const calls = { oauth: [], exchange: [], replace: [] };
  return {
    calls,
    supabase: { auth: {
      signInWithOAuth: async (a) => { calls.oauth.push(a); return { data: {}, error: null }; },
      exchangeCodeForSession: async (c) => { calls.exchange.push(c); await new Promise((r) => setTimeout(r, 5)); return exchangeResult; },
    } },
    history: { replaceState: (...a) => calls.replace.push(a) },
  };
};
const at = (href) => ({ href });

test("Continue with Google asks for provider google and a callback on our own origin", async () => {
  const { supabase, calls } = make();
  const r = await startGoogleSignIn({ supabase, origin: "https://hearthlist.example", next: "/app/jobs" });
  assert.equal(r.status, "redirecting");
  assert.equal(calls.oauth[0].provider, "google");
  assert.equal(calls.oauth[0].options.redirectTo, "https://hearthlist.example/app/auth/callback.html?next=%2Fapp%2Fjobs");
});

test("a code in the URL is exchanged once, the URL is cleaned, and next is honoured", async () => {
  const { supabase, history, calls } = make();
  const r = await handleAuthCallback({ supabase, history, location: at("https://h.example/app/auth/callback.html?code=abc&next=%2Fapp%2Fjobs") });
  assert.deepEqual(r, { status: "signed_in", next: "/app/jobs" });
  assert.deepEqual(calls.exchange, ["abc"]);
  assert.equal(calls.replace[0][2], "/app/auth/callback.html");
});

test("a second call while the first is running does not spend the single-use code again", async () => {
  const { supabase, history, calls } = make();
  const loc = at("https://h.example/app/auth/callback.html?code=abc");
  const [a, b] = await Promise.all([handleAuthCallback({ supabase, history, location: loc }), handleAuthCallback({ supabase, history, location: loc })]);
  assert.equal(calls.exchange.length, 1);
  assert.deepEqual(a, b);
});

test("an exchange failure shows one generic message (no provider detail) and still cleans the URL", async () => {
  const { supabase, history, calls } = make({ error: { message: "invalid flow state, no valid flow state found" } });
  const r = await handleAuthCallback({ supabase, history, location: at("https://h.example/app/auth/callback.html?code=old") });
  assert.equal(r.status, "error");
  assert.ok(!/flow state/.test(r.message));
  assert.equal(calls.replace.length, 1);
});

test("an error returned in the query or the fragment never reaches the exchange", async () => {
  for (const href of ["https://h.example/app/auth/callback.html?error=access_denied", "https://h.example/app/auth/callback.html#error=access_denied&error_code=403"]) {
    _resetForTests();
    const { supabase, history, calls } = make();
    const r = await handleAuthCallback({ supabase, history, location: at(href) });
    assert.equal(r.status, "error");
    assert.equal(calls.exchange.length, 0);
  }
});

test("no code and no error: nothing is exchanged", async () => {
  const { supabase, history, calls } = make();
  assert.deepEqual(await handleAuthCallback({ supabase, history, location: at("https://h.example/app/auth/callback.html") }), { status: "no_code" });
  assert.equal(calls.exchange.length, 0);
});

test("next can only be a plain path under /app/ (no open redirect)", () => {
  assert.equal(safeNext("/app/jobs"), "/app/jobs");
  for (const bad of ["https://evil.example", "//evil.example", "/app//evil.example", "/app/\\evil", "/other", "javascript:alert(1)", null, undefined, "/app/\n"]) {
    assert.equal(safeNext(bad), DEFAULT_NEXT, String(bad));
  }
});
