// Netlify Function guard: every request proves who it is and which role it has before any handler code runs.
//   1. Origin check (state-changing requests must come from one of our own origins)
//   2. Authorization: Bearer <access token>, verified with the PUBLISHABLE key only (auth.getClaims)
//   3. role read from public.profiles through a client that carries the caller's token, so RLS applies
//   4. deny by default: any missing, unexpected or failing step ends in 401 or 403 with a fixed body
// createClient is injected (in production: `import { createClient } from "@supabase/supabase-js"`), and env
// is read at call time, never at import time. Only two variables are read: SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.
const SAFE = new Set(["GET", "HEAD"]);
const body = (status, error) => new Response(JSON.stringify({ error }), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});
// One body per status, so a caller can't tell "no such token" from "bad token", or "wrong role" from "no profile".
const UNAUTHORIZED = () => body(401, "unauthorized");
const FORBIDDEN = () => body(403, "forbidden");

export function createGuard({ env, createClient, allowedOrigins, log = () => {} }) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) throw new Error("allowedOrigins is required");

  return function requireRole(requiredRole, handler) {
    if (typeof requiredRole !== "string" || !requiredRole) throw new Error("requiredRole is required (deny by default)");

    return async function guarded(req, context) {
      // 1. Origin. A state-changing request with no Origin, or a foreign one, is refused before any token work.
      const origin = req.headers.get("origin");
      if (origin ? !allowedOrigins.includes(origin) : !SAFE.has(req.method)) return FORBIDDEN();

      // 2. Bearer token.
      const m = /^Bearer ([A-Za-z0-9._~+/=-]{10,4096})$/.exec(req.headers.get("authorization") ?? "");
      if (!m) return UNAUTHORIZED();
      const jwt = m[1];

      const url = env.SUPABASE_URL, publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !publishableKey || publishableKey.startsWith("sb_secret_")) {
        log("auth guard misconfigured: need SUPABASE_URL and a publishable key"); // never log the key
        return body(500, "server_error");
      }

      let userId = null;
      try {
        const authClient = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data, error } = await authClient.auth.getClaims(jwt);
        const claims = data?.claims;
        if (error || !claims?.sub || claims.role !== "authenticated") return UNAUTHORIZED();
        userId = claims.sub;

        // 3. Role, read AS the caller: RLS on profiles lets them see only their own row.
        const db = createClient(url, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${jwt}` } },
        });
        const { data: profile, error: profileError } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (profileError || profile?.role !== requiredRole) return FORBIDDEN();

        return await handler(req, { ...context, user: { id: userId, role: profile.role }, db });
      } catch (err) {
        log(`auth guard error: ${err?.name ?? "Error"}`); // no message: it may contain a token
        return userId ? FORBIDDEN() : UNAUTHORIZED();
      }
    };
  };
}
