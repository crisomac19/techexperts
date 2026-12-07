import { test } from "node:test";
import assert from "node:assert/strict";
import { requestPasswordReset, watchPasswordRecovery, submitNewPassword, logOut } from "./reset-password.mjs";

// A tiny fake of the parts of supabase.auth the module uses.
function fakeAuth({ resetError = null, updateError = null, signOutError = null } = {}) {
  const calls = { reset: [], update: [], signOut: [] };
  let listener;
  return {
    calls,
    emit: (event) => listener?.(event, {}),
    unsubscribed: () => calls.unsub === true,
    supabase: { auth: {
      resetPasswordForEmail: async (e, o) => { calls.reset.push([e, o]); return { data: {}, error: resetError }; },
      onAuthStateChange: (cb) => { listener = cb; return { data: { subscription: { unsubscribe: () => { calls.unsub = true; } } } }; },
      updateUser: async (a) => { calls.update.push(a); return { data: {}, error: updateError }; },
      signOut: async (o) => { calls.signOut.push(o); return { error: signOutError }; },
    } },
  };
}

test("forgot password sends the link to our update-password page", async () => {
  const f = fakeAuth();
  const r = await requestPasswordReset({ supabase: f.supabase, email: "  jess@example.com ", origin: "https://h.example" });
  assert.equal(r.status, "sent");
  assert.deepEqual(f.calls.reset[0], ["jess@example.com", { redirectTo: "https://h.example/app/update-password.html" }]);
});

test("the answer is the same for any address, so it can't be used to find accounts", async () => {
  const a = await requestPasswordReset({ supabase: fakeAuth().supabase, email: "known@example.com", origin: "https://h.example" });
  const b = await requestPasswordReset({ supabase: fakeAuth().supabase, email: "nobody@example.com", origin: "https://h.example" });
  assert.deepEqual(a, b);
});

test("a malformed address never calls Supabase", async () => {
  const f = fakeAuth();
  assert.equal((await requestPasswordReset({ supabase: f.supabase, email: "not-an-email", origin: "x" })).status, "invalid_email");
  assert.equal(f.calls.reset.length, 0);
});

test("updateUser runs only after PASSWORD_RECOVERY, and not on an ordinary SIGNED_IN", async () => {
  const f = fakeAuth();
  const w = watchPasswordRecovery(f.supabase);
  f.emit("SIGNED_IN");
  assert.equal(w.ready(), false);
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: w.ready(), password: "correct horse", confirm: "correct horse" })).status, "link_expired");
  assert.equal(f.calls.update.length, 0);
  f.emit("PASSWORD_RECOVERY");
  assert.equal(w.ready(), true);
  const r = await submitNewPassword({ supabase: f.supabase, recoveryReady: w.ready(), password: "correct horse", confirm: "correct horse" });
  assert.equal(r.status, "updated");
  assert.deepEqual(f.calls.update, [{ password: "correct horse" }]);
  w.stop();
  assert.equal(f.unsubscribed(), true);
});

test("short or mismatched passwords are caught before any request", async () => {
  const f = fakeAuth();
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: "short", confirm: "short" })).status, "too_short");
  assert.equal((await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: "long enough 1", confirm: "long enough 2" })).status, "mismatch");
  assert.equal(f.calls.update.length, 0);
});

test("a server error from updateUser is reported without echoing its text", async () => {
  const f = fakeAuth({ updateError: { message: "New password should be different from the old password." } });
  const r = await submitNewPassword({ supabase: f.supabase, recoveryReady: true, password: "long enough 1", confirm: "long enough 1" });
  assert.deepEqual(r, { status: "failed" });
});

test("Log out signs out this device only (scope local), not every device", async () => {
  const f = fakeAuth();
  assert.equal((await logOut({ supabase: f.supabase })).status, "signed_out");
  assert.deepEqual(f.calls.signOut, [{ scope: "local" }]);
  const g = fakeAuth({ signOutError: { message: "network" } });
  assert.equal((await logOut({ supabase: g.supabase })).status, "signed_out_locally_only");
});
