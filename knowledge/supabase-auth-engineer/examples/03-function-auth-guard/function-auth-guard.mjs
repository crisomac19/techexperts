// Netlify Function guard. Four endpoint classes, each with its own wrapper (docs/security/auth-and-console-review.md,
// docs/adr/0002-supabase-auth-and-roles.md):
//   publicRoute(handler)          no token. Origin check on state-changing requests only (landing-page chat).
//   requireUser(handler)          app endpoints: role user OR super_admin.
//   requireConsoleAdmin(h, { approve }) console endpoints (ADR 0002 §4 name; requireRole("super_admin", h, opts) is the same guard):
//                                 role super_admin PLUS aal2, a 12 h limit from the primary sign-in,
//                                 and a session-liveness RPC, on every request. { approve: true } adds a TOTP verified
//                                 at most 5 minutes ago and one getUser() call (Vera A5-A9, A24).
//   requireMachine(handler)       Supabase -> Netlify hooks: HMAC-SHA256 over timestamp + body, not a user token (Vera section 10).
// Token proof (user and super_admin): Authorization: Bearer, verified with the PUBLISHABLE key only via auth.getClaims
// (local JWKS check; the project must use asymmetric ES256 signing keys, Vera A22), then iss, aud, is_anonymous, exp.
// The role comes from public.profiles on every request, read through a client carrying the caller's token so RLS applies.
// createClient is injected (production: `import { createClient } from "@supabase/supabase-js"`); env is read at call time.
// User and super_admin routes read only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY; a machine route reads only SUPABASE_HOOK_SECRET.
import { createHmac, timingSafeEqual } from "node:crypto";

const SAFE = new Set(["GET", "HEAD"]);
export const MAX_SESSION_AGE_S = 12 * 3600; // console: absolute limit from the primary sign-in (amr), A3/A7
export const FRESH_TOTP_S = 5 * 60;         // Approve: newest totp entry in amr, A8
export const HOOK_MAX_SKEW_S = 5 * 60;      // machine hooks: reject older or future-dated signatures
export const LIVENESS_RPC = "session_is_live"; // placeholder name; data-auth-engineer defines it (answers only for auth.uid())

const body = (status, error, code) => new Response(JSON.stringify(code ? { error, code } : { error }), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});
// One body per status. Extra `code` only after the caller proved a valid super_admin identity, so it leaks nothing to others.
const UNAUTHORIZED = () => body(401, "unauthorized");
const FORBIDDEN = (code) => body(403, "forbidden", code);

// Per-site origin list: production URL always; localhost only when Netlify says CONTEXT=dev (netlify dev).
export function originsFor(env) {
  const list = [];
  if (env.URL) list.push(env.URL);
  if (env.CONTEXT === "dev") list.push("http://localhost:8888");
  return list;
}

export function createGuard({ env, createClient, allowedOrigins, now = () => Math.floor(Date.now() / 1000), log = () => {} }) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) throw new Error("allowedOrigins is required");

  const originOk = (req) => {
    const origin = req.headers.get("origin");
    return origin ? allowedOrigins.includes(origin) : SAFE.has(req.method);
  };
  const mk = (url, key, jwt) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(jwt ? { global: { headers: { Authorization: `Bearer ${jwt}` } } } : {}),
  });
  const latest = (amr, methods) => Math.max(0, ...(Array.isArray(amr) ? amr : [])
    .filter((e) => methods.includes(e?.method) && Number.isFinite(e?.timestamp)).map((e) => e.timestamp));

  function userRoute(allowedRoles, handler, { console: isConsole = false, approve = false } = {}) {
    return async function guarded(req, context) {
      if (!originOk(req)) return FORBIDDEN();
      const m = /^Bearer ([A-Za-z0-9._~+/=-]{10,4096})$/.exec(req.headers.get("authorization") ?? "");
      if (!m) return UNAUTHORIZED(); // identity comes only from this header: never a cookie, query string or body (A1)
      const jwt = m[1];
      const url = env.SUPABASE_URL, publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !publishableKey || publishableKey.startsWith("sb_secret_")) {
        log("auth guard misconfigured: need SUPABASE_URL and a publishable key"); // never log the key
        return body(500, "server_error");
      }
      let userId = null;
      try {
        const authClient = mk(url, publishableKey);
        const { data, error } = await authClient.auth.getClaims(jwt);
        const c = data?.claims;
        if (error || !c?.sub || c.role !== "authenticated" || c.aud !== "authenticated"
          || c.iss !== `${url}/auth/v1` || c.is_anonymous === true || !(c.exp > now())) return UNAUTHORIZED();
        userId = c.sub;

        const db = mk(url, publishableKey, jwt); // acts as the caller: RLS still applies to everything the handler reads
        const { data: profile, error: profileError } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (profileError || !allowedRoles.includes(profile?.role)) return FORBIDDEN();

        if (isConsole) {
          if (c.aal !== "aal2") return FORBIDDEN("mfa_required");                                   // A6
          if (now() - latest(c.amr, ["password", "oauth"]) > MAX_SESSION_AGE_S) return FORBIDDEN("session_too_old"); // A3, A7
          const { data: live, error: liveError } = await db.rpc(LIVENESS_RPC);                      // A24, every request
          if (liveError || live !== true) return UNAUTHORIZED();                                    // signed out or unknown
          if (approve) {
            if (now() - latest(c.amr, ["totp"]) > FRESH_TOTP_S) return FORBIDDEN("fresh_mfa_required"); // A8
            const { data: u, error: uErr } = await authClient.auth.getUser(jwt); // once, on Approve only: 30/5 min per IP bucket
            if (uErr || u?.user?.id !== userId) return UNAUTHORIZED();
          }
        }
        return await handler(req, { ...context, user: { id: userId, role: profile.role }, db });
      } catch (err) {
        log(`auth guard error: ${err?.name ?? "Error"}`); // no message: it may contain a token
        return userId ? FORBIDDEN() : UNAUTHORIZED();
      }
    };
  }

  const g = {
    publicRoute(handler) {
      return async (req, context) => (originOk(req) ? handler(req, context) : FORBIDDEN());
    },
    requireUser(handler) {
      return userRoute(["user", "super_admin"], handler);
    },
    requireRole(requiredRole, handler, opts = {}) {
      if (requiredRole !== "super_admin" && requiredRole !== "user") throw new Error("requiredRole is required (deny by default)");
      return requiredRole === "user"
        ? userRoute(["user"], handler)
        : userRoute(["super_admin"], handler, { console: true, approve: opts.approve === true });
    },
    requireMachine(handler) {
      return async (req, context) => {
        const secret = env.SUPABASE_HOOK_SECRET;
        if (!secret || secret.length < 32) { log("hook secret missing or short"); return body(500, "server_error"); }
        const raw = await req.text();
        const ts = Number(req.headers.get("x-hearthlist-timestamp"));
        const sig = req.headers.get("x-hearthlist-signature") ?? "";
        if (!Number.isFinite(ts) || Math.abs(now() - ts) > HOOK_MAX_SKEW_S || !/^[0-9a-f]{64}$/.test(sig)) return UNAUTHORIZED();
        const want = createHmac("sha256", secret).update(`${ts}.${raw}`).digest();
        if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) return UNAUTHORIZED();
        return handler(req, { ...context, rawBody: raw });
      };
    },
  };
  // The name ADR 0002 §4 uses for the console wrapper (wrapper form: the handler comes first); identical to requireRole("super_admin", handler, { approve }).
  g.requireConsoleAdmin = (handler, opts) => g.requireRole("super_admin", handler, opts);
  return g;
}
