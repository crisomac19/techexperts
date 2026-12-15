// Browser auth module for Hearthlist. Public API: docs/api/auth.md section 2 (top of the file).
//   import { getAuth } from "/app/js/auth/index.js";  const auth = await getAuth();  await auth.signIn({ email, password });
// getAuth() builds the main-site singleton from GET /api/public-config. The console builds its own: createAuth({ supabase: await createAuthClient({ storage: window.sessionStorage, storageKey: "..." }), ... }).
import { createAuthClient } from "./client.js";
import * as flows from "./flows.js";
import * as mfa from "./mfa.js";
import { safeNext, DEFAULT_NEXT } from "./safe-next.js";

export { safeNext, DEFAULT_NEXT, createAuthClient };
export { loadPublicConfig, validateConfig } from "./config.js";
export { clearTimKeys, TIM_PREFIX } from "./flows.js";
export { MIN_PASSWORD_LENGTH, CALLBACK_PATH, RESET_PATH, EMAIL_LINK_TYPES } from "./flows.js";

export function createAuth({ supabase, origin = globalThis.location?.origin, location = globalThis.location, history = globalThis.history, storage = globalThis.sessionStorage } = {}) {
  if (!supabase) throw new TypeError("createAuth needs a Supabase client");
  const cleanups = [];
  const runCleanups = () => Promise.allSettled(cleanups.map((fn) => fn()));
  supabase.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") { flows.clearTimKeys(storage); runCleanups(); } }); // keep it quick; other tabs' sign-outs land here too
  return {
    supabase, // for the console's own helpers; never use it to write profiles.role
    signUp: ({ email, password }) => flows.signUp({ supabase, origin, email, password }),
    signIn: ({ email, password }) => flows.signIn({ supabase, email, password, storage }),
    startGoogle: ({ next } = {}) => flows.startGoogle({ supabase, origin, storage, next }),
    handleCallback: () => flows.handleCallback({ supabase, location, history, storage }),
    rememberNext: (next) => flows.rememberNext(storage, next),
    requestPasswordReset: ({ email, resetPath }) => flows.requestPasswordReset({ supabase, origin, email, resetPath }),
    startRecovery: () => flows.startRecovery({ supabase, location, history, storage }),
    submitNewPassword: ({ recoveryReady, password, signOutOthers }) => flows.submitNewPassword({ supabase, recoveryReady, password, signOutOthers, storage }),
    abandonRecovery: () => flows.abandonRecovery({ supabase, storage }),
    sweepAbandonedRecovery: ({ resetPath } = {}) => flows.sweepAbandonedRecovery({ supabase, storage, pathname: location?.pathname, resetPath }),
    resendConfirmation: ({ email }) => flows.resendConfirmation({ supabase, origin, email }),
    signOut: () => flows.signOut({ supabase, scope: "local", cleanups, storage }),
    signOutEverywhere: () => flows.signOut({ supabase, scope: "global", cleanups, storage }),
    registerSignOutCleanup: (fn) => { cleanups.push(fn); }, // Juno: clear cached household data and the outbox
    onAuthChange: (cb) => supabase.auth.onAuthStateChange((event, session) => cb(event, Boolean(session))), // events only, no session object leaves
    getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null, // for Authorization: Bearer only; UI-level, the server decides
    // For display and for filtering reads by id (UI only; the server decides). Never log or store them.
    getEmail: async () => (await supabase.auth.getSession()).data.session?.user?.email ?? "",
    getUserId: async () => (await supabase.auth.getSession()).data.session?.user?.id ?? "",
    // Sync, existence only: is there a stored login for this client? Compares key NAMES with the library's own storage key; never reads the token.
    // False when the storage can't list its keys (the library's in-memory fallback). UI only: the server decides.
    hasStoredSession: () => {
      try {
        const st = supabase.auth.storage, key = supabase.auth.storageKey;
        if (!st || !key || typeof st.key !== "function" || !Number.isInteger(st.length)) return false;
        for (let i = 0; i < st.length; i += 1) if (st.key(i) === key) return true;
        return false;
      } catch { return false; }
    },
    isSignedIn: async () => Boolean((await supabase.auth.getSession()).data.session), // UI only
    // The caller's own role, read with their own token. For choosing what to show; a hidden button is not access control.
    getMyRole: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return null;
      const { data, error } = await supabase.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
      return error ? null : data?.role ?? null;
    },
    mfa: {
      nextStep: () => mfa.nextMfaStep({ supabase }),
      assurance: () => mfa.assurance({ supabase }),
      enrol: (opts) => mfa.enrolTotp({ supabase, ...opts }),
      challengeAndVerify: ({ factorId, code }) => mfa.challengeAndVerify({ supabase, factorId, code }),
      verifiedFactor: () => mfa.verifiedTotpFactor({ supabase }),
      stepUp: ({ code }) => mfa.stepUp({ supabase, code }),
    },
  };
}

let main;
export function getAuth(opts = {}) { // main site only: one client per page load
  main ??= createAuthClient(opts).then((supabase) => createAuth({ supabase }));
  main.catch(() => { main = undefined; });
  return main;
}
