// Browser auth module core for the MAIN site: sign up, Continue with Google and the one callback page, /app/auth/callback/ (file:
// site/app/auth/callback/index.html). The console site has no Google and no callback (D25); it is not covered here. Dependencies are passed in so the logic is testable without a browser or a Supabase
// project. In production:
//   supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: "pkce", detectSessionInUrl: false } })
//   location = window.location, history = window.history
// Two things arrive on the callback page and this is the only code that handles either:
//   ?code=...                       Google (PKCE). Valid 5 minutes, single use, and only in the browser that started it.
//   ?token_hash=...&type=email|...  email confirmation link; the template is {{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email (A47). verifyOtp has no same-browser limit, so a link opened in Safari
//                                   from Mail works even when the sign-up started in the installed app (Wren's requirement).
// The recovery link does not come here: it opens /app/reset/ (see reset-password.mjs).
export const CALLBACK_PATH = "/app/auth/callback/"; // directory index file; the allow-list entry is this exact URL (see README)
export const DEFAULT_NEXT = "/app/";
export const NEXT_KEY = "hl.auth.next"; // sessionStorage: where to go after sign-in. NOT in redirectTo: a Google redirectTo carries no query string (it must match the allow-list exactly)
export const EMAIL_LINK_TYPES = ["email", "signup", "email_change"]; // "recovery" goes to the reset page, never here
const GENERIC_ERROR = "That link has expired or was already used. Please start again.";

// Sign up: the confirmation link must come back to this origin's callback, so emailRedirectTo is always passed (A47). It carries no
// query string: the email template appends ?token_hash=...&type=email to {{ .RedirectTo }}, and the allow-list entry is this exact URL.
export async function startSignUp({ supabase, origin, email, password }) {
  const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } });
  return error ? { status: "failed" } : { status: "check_your_email" }; // same answer for new and existing addresses (A40)
}

export async function startGoogleSignIn({ supabase, origin, storage, next = DEFAULT_NEXT }) {
  try { storage?.setItem(NEXT_KEY, safeNext(next)); } catch { /* storage unavailable: the default applies */ }
  const redirectTo = `${origin}${CALLBACK_PATH}`; // exact allow-list URL, no query string
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  // In a browser signInWithOAuth redirects the page itself; we only see an error if it couldn't start.
  return error ? { status: "error", message: "Google sign-in couldn't start. Please try again." } : { status: "redirecting" };
}

// Only same-site paths under the prefix are allowed as a post-login destination (no open redirect, Vera A36).
export function safeNext(value, prefix = DEFAULT_NEXT) {
  if (typeof value !== "string" || !value.startsWith(prefix)) return prefix;
  if (value.includes("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return prefix;
  if (/%(2f|5c|0[0-9a-f])/i.test(value)) return prefix; // encoded slash, backslash or control character
  return value;
}

let inFlight = null; // a second call (double render, re-run) must not spend the single-use code or token again
export function handleAuthCallback({ supabase, location, history, storage }) {
  if (!inFlight) inFlight = run({ supabase, location, history, storage }).finally(() => { inFlight = null; });
  return inFlight;
}
export const _resetForTests = () => { inFlight = null; };

function takeNext(storage) { try { const v = storage?.getItem(NEXT_KEY); storage?.removeItem(NEXT_KEY); return safeNext(v); } catch { return DEFAULT_NEXT; } }

async function run({ supabase, location, history, storage }) {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  const clean = () => history.replaceState(null, "", url.pathname); // drop ?code= / ?token_hash= so a refresh or shared URL can't reuse it
  // Failed sign-ins still redirect back, with the error in the query string or the fragment.
  if (url.searchParams.get("error") || hash.get("error")) { clean(); return { status: "error", message: GENERIC_ERROR }; }

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    clean();
    return error ? { status: "error", message: GENERIC_ERROR } : { status: "signed_in", next: takeNext(storage) };
  }
  if (tokenHash) {
    const type = url.searchParams.get("type");
    if (!EMAIL_LINK_TYPES.includes(type)) { clean(); return { status: "error", message: GENERIC_ERROR }; }
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    clean();
    return error ? { status: "error", message: GENERIC_ERROR } : { status: "signed_in", next: takeNext(storage) };
  }
  return { status: "nothing_to_do" };
}
