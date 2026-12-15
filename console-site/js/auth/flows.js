// Sign up, log in, log out, Google, the one callback page, forgot and reset. Every function takes the Supabase client (and, where needed, the page's
// location, history and storage) as arguments, so the main site and the console reuse them and tests need no browser or project.
// Rules: one message for wrong password, no account and social-only (A40); never show provider text, tokens, codes or emails; the role is never written here.
import { safeNext, DEFAULT_NEXT } from "./safe-next.js";

export const CALLBACK_PATH = "/app/auth/callback/";
export const RESET_PATH = "/app/reset/";
export const EMAIL_LINK_TYPES = ["email", "signup", "email_change"]; // the callback never accepts "recovery"
export const MIN_PASSWORD_LENGTH = 12; // A39. Fast feedback only: the project's own minimum is the rule
export const RECOVERY_KEY = "hl.auth.recovery"; // sessionStorage: set when a recovery link signed this tab in, cleared when the new password is saved or the session is dropped
export const NEXT_KEY = "hl.auth.next"; // sessionStorage: the page that starts a flow keeps ?next= here; email links carry no query string
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const GENERIC_LINK_ERROR = "That link has expired or was already used. Please start again.";
export const RATE_LIMITED_MESSAGE = "Too many attempts. Wait a minute and try again.";
export const GENERIC_SIGN_IN_ERROR = "We couldn't sign you in with those details. Check them and try again.";

export const rememberNext = (storage, next) => { try { storage?.setItem(NEXT_KEY, safeNext(next)); } catch { /* storage unavailable: the default applies */ } };
const takeNext = (storage) => { try { const v = storage?.getItem(NEXT_KEY); storage?.removeItem(NEXT_KEY); return safeNext(v); } catch { return DEFAULT_NEXT; } };

export async function signUp({ supabase, origin, email, password }) {
  const e = String(email ?? "").trim();
  if (!EMAIL_RE.test(e)) return { status: "invalid_email" };
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return { status: "too_short" };
  // emailRedirectTo is this origin's exact callback, with no query string: the template appends ?token_hash=...&type=email (A47).
  const { error } = await supabase.auth.signUp({ email: e, password, options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } });
  return error ? { status: "failed" } : { status: "check_your_email" }; // same answer for a new and an existing address (A40)
}

export async function signIn({ supabase, email, password, storage }) {
  const e = String(email ?? "").trim();
  if (!EMAIL_RE.test(e) || typeof password !== "string" || password === "") return { status: "failed", message: GENERIC_SIGN_IN_ERROR };
  const { error } = await supabase.auth.signInWithPassword({ email: e, password });
  // 429 depends on request volume, not on the account, so it can be told apart without leaking anything (A40). Every other error is one message.
  if (error?.status === 429) return { status: "rate_limited", message: RATE_LIMITED_MESSAGE };
  if (error) return { status: "failed", message: GENERIC_SIGN_IN_ERROR };
  clearTimKeys(storage); // a new login starts with no Ask Tim chats, even when the last session ended without a SIGNED_OUT (401 redirect, storage cleared)
  return { status: "signed_in" };
}

// "Send it again" for the confirmation email. No password is needed. Every error is one bare "failed" (a per-address cooldown would reveal that a sign-up exists).
export async function resendConfirmation({ supabase, origin, email }) {
  const e = String(email ?? "").trim();
  if (!EMAIL_RE.test(e)) return { status: "invalid_email" };
  const { error } = await supabase.auth.resend({ type: "signup", email: e, options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } });
  return error ? { status: "failed" } : { status: "sent" };
}

export async function startGoogle({ supabase, origin, storage, next = DEFAULT_NEXT }) {
  rememberNext(storage, next);
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin}${CALLBACK_PATH}`, scopes: "openid email profile" } });
  return error ? { status: "error", message: "Google sign-in couldn't start. Please try again." } : { status: "redirecting" };
}

// Ask Tim keeps its chats in sessionStorage under hl.tim.v1.job.<uuid> and hl.tim.v1.general (ADR 0008). Every sign-out path removes every key that starts with "hl.tim.".
export const TIM_PREFIX = "hl.tim.";
export function clearTimKeys(storage) {
  try {
    if (!storage || typeof storage.key !== "function" || !Number.isInteger(storage.length)) return;
    const found = [];
    for (let i = 0; i < storage.length; i += 1) { const k = storage.key(i); if (typeof k === "string" && k.startsWith(TIM_PREFIX)) found.push(k); } // collect first: removing while indexing skips keys
    for (const k of found) storage.removeItem(k);
  } catch { /* storage blocked: nothing we can do, and a sign-out must never fail because of it */ }
}

// "Log out" ends this device only; "Sign out everywhere" is a separate button (global). Local state is cleared even when the call errors.
export async function signOut({ supabase, scope = "local", cleanups = [], storage }) {
  clearTimKeys(storage); // first, so a slow or failing network call can't leave Tim's chats behind
  let failed = false;
  try { const { error } = await supabase.auth.signOut({ scope }); failed = Boolean(error); } catch { failed = true; }
  if (failed && scope !== "local") { try { await supabase.auth.signOut({ scope: "local" }); } catch { /* nothing more to do */ } }
  for (const fn of cleanups) { try { await fn(); } catch { /* one failing cleanup must not stop the others */ } }
  return { status: failed ? "signed_out_locally_only" : "signed_out" };
}

const inFlight = new WeakMap(); // a second call (double render) must not spend the single-use code or token again
export function handleCallback({ supabase, location, history, storage }) {
  if (!inFlight.has(supabase)) inFlight.set(supabase, runCallback({ supabase, location, history, storage }).finally(() => inFlight.delete(supabase)));
  return inFlight.get(supabase);
}
async function runCallback({ supabase, location, history, storage }) {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  const clean = () => history.replaceState(null, "", url.pathname); // the value must not stay in history, a reload or a later Referer (R1)
  const fail = () => ({ status: "error", message: GENERIC_LINK_ERROR });
  if (url.searchParams.get("error") || hash.get("error")) { clean(); return fail(); } // checked first
  const code = url.searchParams.get("code"), tokenHash = url.searchParams.get("token_hash");
  if (code) {
    clean();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail();
    clearTimKeys(storage); // same rule as signIn: Google and email-link logins start with no Ask Tim chats
    return { status: "signed_in", next: takeNext(storage) };
  }
  if (tokenHash) {
    const type = url.searchParams.get("type");
    clean();
    if (!EMAIL_LINK_TYPES.includes(type)) return fail();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) return fail();
    clearTimKeys(storage); // same rule as signIn: Google and email-link logins start with no Ask Tim chats
    return { status: "signed_in", next: takeNext(storage) };
  }
  return { status: "nothing_to_do" };
}

export async function requestPasswordReset({ supabase, origin, email, resetPath = RESET_PATH }) {
  const e = String(email ?? "").trim();
  if (!EMAIL_RE.test(e)) return { status: "invalid_email" };
  const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo: `${origin}${resetPath}` });
  return error ? { status: "failed" } : { status: "sent" }; // "If that address has an account, we sent a link": never claims it exists
}

// Run once on /app/reset/ (console: /reset/). Returns { status: "recovery_ready" | "link_expired" }. Only type=recovery is accepted.
export async function startRecovery({ supabase, location, history, storage }) {
  const url = new URL(location.href);
  const tokenHash = url.searchParams.get("token_hash"), type = url.searchParams.get("type");
  history.replaceState(null, "", url.pathname);
  if (!tokenHash || type !== "recovery") return { status: "link_expired" };
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
  if (error) return { status: "link_expired" };
  try { storage?.setItem(RECOVERY_KEY, "1"); } catch { /* storage blocked: the sweep just has nothing to find */ }
  return { status: "recovery_ready" };
}

// signOutOthers: the console passes true (Q12): after the password changes, end every other session. The caller then signs out locally.
export async function submitNewPassword({ supabase, recoveryReady, password, signOutOthers = false, storage }) {
  if (!recoveryReady) return { status: "link_expired" };
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return { status: "too_short" };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { status: "failed" };
  try { storage?.removeItem(RECOVERY_KEY); } catch { /* nothing */ }
  if (signOutOthers) { try { await supabase.auth.signOut({ scope: "others" }); } catch { /* the password is already changed */ } }
  return { status: "updated" };
}

export async function abandonRecovery({ supabase, storage }) {
  try { storage?.removeItem(RECOVERY_KEY); } catch { /* nothing */ }
  clearTimKeys(storage);
  try { await supabase.auth.signOut({ scope: "local" }); } catch { /* local state is cleared by the library regardless */ }
  return { status: "signed_out" };
}

// Call in the page boot on every page. If a recovery link signed this tab in and the new password was never saved, and we are no longer on the reset page,
// end that session on this device. Safer than doing it in pagehide, where the async call may not finish and iOS fires pagehide when the app is merely switched away.
export async function sweepAbandonedRecovery({ supabase, storage, pathname, resetPath = RESET_PATH }) {
  let flagged = false;
  try { flagged = storage?.getItem(RECOVERY_KEY) === "1"; } catch { /* blocked */ }
  if (!flagged || pathname === resetPath) return { status: "nothing_to_do" };
  return abandonRecovery({ supabase, storage });
}
