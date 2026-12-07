// Browser auth module core: Continue with Google and the PKCE callback. Dependencies are passed in so
// the logic is testable without a browser or a Supabase project. In production:
//   supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: "pkce", detectSessionInUrl: false } })
//   location = window.location, history = window.history
// detectSessionInUrl is false so exactly one place (handleAuthCallback) exchanges the code: it is valid
// for 5 minutes and can be exchanged once (Supabase PKCE docs, see docs/04).
export const CALLBACK_PATH = "/app/auth/callback.html";
export const DEFAULT_NEXT = "/app/";
const GENERIC_ERROR = "That sign-in link has expired or was already used. Please start again.";

export async function startGoogleSignIn({ supabase, origin, next = DEFAULT_NEXT }) {
  const redirectTo = `${origin}${CALLBACK_PATH}?next=${encodeURIComponent(safeNext(next))}`;
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  // In a browser signInWithOAuth redirects the page itself; we only see an error if it couldn't start.
  return error ? { status: "error", message: "Google sign-in couldn't start. Please try again." } : { status: "redirecting" };
}

// Only same-site paths under /app/ are allowed as a post-login destination (no open redirect).
export function safeNext(value) {
  if (typeof value !== "string" || !value.startsWith("/app/")) return DEFAULT_NEXT;
  if (value.includes("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return DEFAULT_NEXT;
  return value;
}

let inFlight = null; // a second call (double render, re-run) must not spend the single-use code again
export function handleAuthCallback({ supabase, location, history }) {
  if (!inFlight) inFlight = run({ supabase, location, history }).finally(() => { inFlight = null; });
  return inFlight;
}
export const _resetForTests = () => { inFlight = null; };

async function run({ supabase, location, history }) {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  // Failed sign-ins still redirect back, with the error in the query string or the fragment.
  if (url.searchParams.get("error") || hash.get("error")) {
    history.replaceState(null, "", url.pathname);
    return { status: "error", message: GENERIC_ERROR };
  }
  const code = url.searchParams.get("code");
  if (!code) return { status: "no_code" };
  const next = safeNext(url.searchParams.get("next"));
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  history.replaceState(null, "", url.pathname); // drop ?code= so a refresh or a shared URL can't reuse it
  return error ? { status: "error", message: GENERIC_ERROR } : { status: "signed_in", next };
}
