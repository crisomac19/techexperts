// Browser auth module core: forgot password (/app/forgot/) -> email link -> set new password (/app/reset/) -> updateUser, and log out.
// Files: site/app/forgot/index.html and site/app/reset/index.html. Wren's URLs are /app/forgot and /app/reset (flow spec S5, S6).
// supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: "pkce", detectSessionInUrl: false } }); injected so tests need no project.
// Flow, using the token_hash email template (Supabase password docs, see docs/02) so the link works in any browser:
//   1. resetPasswordForEmail(email)       always looks the same to the user (no account enumeration, Vera A40)
//   2. the email links to {{ .SiteURL }}/app/reset/?token_hash={{ .TokenHash }}&type=recovery
//   3. verifyOtp({ token_hash, type: "recovery" }) on /app/reset/ creates the recovery session; we remember that ourselves
//      (whether verifyOtp also fires PASSWORD_RECOVERY is not documented, so we do not wait for that event)
//   4. updateUser({ password }) only in that state; leaving without saving logs the user out (Wren S6)
export const RESET_PATH = "/app/reset/";
export const MIN_PASSWORD_LENGTH = 12; // Vera A39. The project's own minimum in the Supabase dashboard is the real rule; this is fast feedback

export async function requestPasswordReset({ supabase, email }) {
  const clean = String(email ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return { status: "invalid_email" };
  // No redirectTo: the email template builds the link from the Site URL and a fixed path, so no extra redirect-list entry is needed.
  const { error } = await supabase.auth.resetPasswordForEmail(clean);
  // The docs say the call returns without an error even when no account exists, so "sent" must not claim one does.
  return error ? { status: "failed" } : { status: "sent" };
}

// Run once on /app/reset/. Returns { status: "recovery_ready" | "link_expired" }.
export async function startRecovery({ supabase, location, history }) {
  const url = new URL(location.href);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  history.replaceState(null, "", url.pathname); // the single-use token must not stay in the address bar
  if (!tokenHash || type !== "recovery") return { status: "link_expired" };
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
  return error ? { status: "link_expired" } : { status: "recovery_ready" };
}

export async function submitNewPassword({ supabase, recoveryReady, password }) {
  if (!recoveryReady) return { status: "link_expired" }; // no recovery session: ask for a new email, don't call updateUser
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return { status: "too_short" };
  const { error } = await supabase.auth.updateUser({ password });
  return error ? { status: "failed" } : { status: "updated" };
}

// The recovery session is a real session. If the person leaves /app/reset/ without saving, end it on this device.
export async function abandonRecovery({ supabase }) {
  await supabase.auth.signOut({ scope: "local" });
  return { status: "signed_out" };
}

// signOut defaults to scope "global" (every device). A Log out button means this device: pass scope "local".
export async function logOut({ supabase }) {
  const { error } = await supabase.auth.signOut({ scope: "local" });
  return error ? { status: "signed_out_locally_only" } : { status: "signed_out" };
}
