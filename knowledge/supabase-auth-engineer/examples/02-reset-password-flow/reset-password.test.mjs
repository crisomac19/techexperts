import { test } from "node:test";
import assert from "node:assert/strict";
import { requestPasswordReset, startRecovery, submitNewPassword, abandonRecovery, logOut, RESET_PATH, MIN_PASSWORD_LENGTH } from "./reset-password.mjs";

// A tiny fake of the parts of supabase.auth the module uses.
function fakeAuth({ resetError = null, verifyError = null, updateError = null, signOutError = null } = {}) {
  const calls = { reset: [], verify: [], update: [], signOut: [], replace: [] };
  return {
    calls,
    history: { replaceState: (...a) => calls.replace.push(a) },
    supabase: { auth: {
      resetPasswordForEmail: async (...a) => { calls.reset.push(a); return { data: {}, error: resetError }; },
      verifyOtp: async (a) => { calls.verify.push(a); return { data: {}, error: verifyError }; },
      updateUser: async (a) => { calls.update.push(a); return { data: {}, error: updateError }; },
      signOut: async (o) => { calls.signOut.push(o); return { error: signOutError }; },
    } },
  };
}
const LINK = "https://h.example/app/reset/?token_hash=abc123&type=recovery";
const GOOD = "a long enough password";

test("the reset page is /app/reset/ (canonical URL, trailing slash)", () => {
  assert.equal(RESET_PATH, "/app/reset/");
});

test("forgot password asks Supabase to email a link back to this origin's exact reset URL (the template uses {{ .RedirectTo }}, A47)", async () => {
  const f = fakeAuth();
  const r = await requestPasswordReset({ supabase: f.supabase, email: "  jess@example.com ", origin: "https://h.example" });
  assert.equal(r.status, "sent");
  assert.deepEqual(f.calls.reset, [["jess@example.com", { redirectTo: "https://h.example/app/reset/" }]]);
});

test("the console asks for its own host and /reset/, never the main origin (T-OAUTH-4)", async () => {
  const f = fakeAuth();
  await requestPasswordReset({ supabase: f.supabase, email: "owner@example.com", origin: "https://console.example", resetPath: "/reset/" });
  assert.deepEqual(f.calls.reset, [["owner@example.com", { redirectTo: "https://console.example/reset/" }]]);
});

test("the answer is the same for any address, so it can't be used to find accounts", async () => {
  const a = await requestPasswordReset({ supabase: fakeAuth().supabase, email: "known@example.com", origin: "https://h.example" });
  const b = await requestPasswordReset({ supabase: fakeAuth().supabase, email: "nobody@example.com", origin: "https://h.example" });
  assert.deepEqual(a, b);
});

test("a malformed address never calls Supabase", async () => {
  const f = fakeAuth();
  assert.equal((await requestPasswordReset({ supabase: f.supabase, email: "not-an-email" })).status, "invalid_email");
  assert.equal(f.calls.reset.length, 0);
});

test("opening the link verifies the token_hash as a recovery token and removes it from the address bar", async () => {
  const f = fakeAuth();
  const r = await startRecovery({ supabase: f.supabase, history: f.history, location: { href: LINK } });
  assert.deepEqual(r, { status: "recovery_ready" });
  assert.deepEqual(f.calls.verify, [{ token_hash: "abc123", type: "recovery" }]);
  assert.equal(f.calls.replace[0][2], "/app/reset/");
});

test("an expired or used link, a missing token, or the wrong type shows link_expired and never recovery_ready", async () => {
  const bad = fakeAuth({ verifyError: { message: "Email link is invalid or has expired" } });
  assert.deepEqual(await startRecovery({ supabase: bad.supabase, history: bad.history, location: { href: LINK } }), { status: "link_expired" });
  for (const href of ["https://h.example/app/reset/", "https://h.example/app/reset/?token_hash=x", "https://h.example/app/reset/?token_hash=x&type=email", "https://h.example/app/reset/?type=recovery"]) {
    const f = fakeAuth();
    assert.deepEqual(await startRecovery({ supabase: f.supabase, history: f.history, location: { href } }), { status: "link_expired" }, href);
    assert.equal(f.calls.verify.length, 0, href);
  }
});

test("updateUser runs only after a successful recovery verify, never on an ordinary signed-in session", async () => {
  const f = fakeAuth();
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: false, password: GOOD })).status, "link_expired");
  assert.equal(f.calls.update.length, 0);
  const rec = await startRecovery({ supabase: f.supabase, history: f.history, location: { href: LINK } });
  const r = await submitNewPassword({ supabase: f.supabase, recoveryReady: rec.status === "recovery_ready", password: GOOD });
  assert.equal(r.status, "updated");
  assert.deepEqual(f.calls.update, [{ password: GOOD }]);
});

test("a password shorter than 12 is caught before any request (Vera A39)", async () => {
  const f = fakeAuth();
  assert.equal(MIN_PASSWORD_LENGTH, 12);
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: "elevenchars" })).status, "too_short");
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: "twelve chars" })).status, "updated");
  assert.equal(f.calls.update.length, 1);
});

test("a server error from updateUser is reported without echoing its text", async () => {
  const f = fakeAuth({ updateError: { message: "New password should be different from the old password." } });
  assert.deepEqual(await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: GOOD }), { status: "failed" });
});

test("leaving the reset page without saving logs this device out", async () => {
  const f = fakeAuth();
  assert.deepEqual(await abandonRecovery({ supabase: f.supabase }), { status: "signed_out" });
  assert.deepEqual(f.calls.signOut, [{ scope: "local" }]);
});

test("Log out signs out this device only (scope local), not every device", async () => {
  const f = fakeAuth();
  assert.equal((await logOut({ supabase: f.supabase })).status, "signed_out");
  assert.deepEqual(f.calls.signOut, [{ scope: "local" }]);
  const g = fakeAuth({ signOutError: { message: "network" } });
  assert.equal((await logOut({ supabase: g.supabase })).status, "signed_out_locally_only");
});
