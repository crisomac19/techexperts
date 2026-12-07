// Browser auth module core: forgot password -> email link -> update-password page -> updateUser, and logout.
// supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: "pkce" } }); it is injected so tests need no project.
// Flow (Supabase password docs, see docs/02):
//   1. resetPasswordForEmail(email, { redirectTo })   - always looks the same to the user (no account enumeration)
//   2. the link returns the user to redirectTo with a recovery session; onAuthStateChange emits PASSWORD_RECOVERY
//   3. updateUser({ password })                      - only valid with that recovery session
export const UPDATE_PASSWORD_PATH = "/app/update-password.html";
export const MIN_PASSWORD_LENGTH = 8; // the project's own minimum in the Supabase dashboard is the real rule; this is only fast feedback

export async function requestPasswordReset({ supabase, email, origin }) {
  const clean = String(email ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return { status: "invalid_email" };
  const { error } = await supabase.auth.resetPasswordForEmail(clean, { redirectTo: `${origin}${UPDATE_PASSWORD_PATH}` });
  // The docs say the call returns without an error even when no account exists, so "sent" must not claim one does.
  return error ? { status: "failed" } : { status: "sent" };
}

// Call once on the update-password page. Returns { ready(), stop() }.
export function watchPasswordRecovery(supabase) {
  let recovery = false;
  const { data } = supabase.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") recovery = true; });
  return { ready: () => recovery, stop: () => data.subscription.unsubscribe() };
}

export async function submitNewPassword({ supabase, recoveryReady, password, confirm }) {
  if (!recoveryReady) return { status: "link_expired" }; // no recovery session: ask for a new email, don't call updateUser
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return { status: "too_short" };
  if (password !== confirm) return { status: "mismatch" };
  const { error } = await supabase.auth.updateUser({ password });
  return error ? { status: "failed" } : { status: "updated" };
}

// signOut defaults to scope "global" (every device). A Log out button means this device: pass scope "local".
export async function logOut({ supabase }) {
  const { error } = await supabase.auth.signOut({ scope: "local" });
  return error ? { status: "signed_out_locally_only" } : { status: "signed_out" };
}
