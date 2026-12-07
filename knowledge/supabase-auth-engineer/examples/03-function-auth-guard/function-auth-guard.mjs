// Netlify Function guard. Four endpoint classes, each with its own wrapper (docs/security/auth-and-console-review.md,
// docs/adr/0002-supabase-auth-and-roles.md):
//   publicRoute(handler)          no token. Origin check on state-changing requests only (landing-page chat).
//   requireUser(handler)          app endpoints: role user OR super_admin.
//   requireConsoleAdmin(h, { approve }) console endpoints, the canonical wrapper form (Vera F7a; requireRole("super_admin", h, opts) is the same guard).
//                                 In this order: 404 unless the request host is this site's own host and CONSOLE_ENABLED === "true" (A46, L4);
//                                 Sec-Fetch-Site and Origin 403 (A54); Bearer token 401; aal2 (403 mfa_required, before the role is read, A49); role super_admin 403;
//                                 the caller's sub must be in CONSOLE_ADMIN_USER_IDS (UUIDs), empty, unset or no valid UUID = 403 (A33, fail closed); no oauth entry in amr and a password entry (403, A53);
//                                 a 12 h limit from the primary password sign-in; a session-liveness RPC (401), on every request. { approve: true } adds a TOTP
//                                 verified at most 5 minutes ago and one getUser() call (Vera A5-A9, A24).
//   publicRoute(h, { console: true }) the one public console route, GET /api/console/config: same 404 gate first.
// Status codes: 401 not signed in, bad token or dead session; 403 signed in but wrong role or aal; 404 console disabled or wrong host.
//   requireMachine(handler)       Supabase -> Netlify hooks: HMAC-SHA256 over timestamp + body, not a user token (Vera section 10).
// Token proof (user and super_admin): Authorization: Bearer, verified with the PUBLISHABLE key only via auth.getClaims
// (local JWKS check; the project must use asymmetric ES256 signing keys, Vera A22), then iss, aud, is_anonymous, exp.
// The role comes from public.profiles on every request, read through a client carrying the caller's token so RLS applies.
// createClient is injected (production: `import { createClient } from "@supabase/supabase-js"`); env is read at call time.
// User routes read only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY; console routes add URL, CONTEXT and CONSOLE_ENABLED (the 404 gate);
// a machine route reads only SUPABASE_HOOK_SECRET (exactly 64 hex characters, A51a; the HMAC key is the 32 decoded bytes). Console routes also read CONSOLE_ADMIN_USER_IDS (A33), after the role.
// G1: every wrapper's return value is marked with GUARD_MARK and registered in a module-private WeakSet; the runtime test T-GUARD-1b
// (check-runtime.mjs) imports each console file and asserts guardInfo(mod.default). A copied symbol is not enough: the WeakSet decides.
import { createHmac, timingSafeEqual } from "node:crypto";

const SAFE = new Set(["GET", "HEAD"]);
export const MAX_SESSION_AGE_S = 12 * 3600; // console: absolute limit from the primary sign-in (amr), A3/A7
export const FRESH_TOTP_S = 5 * 60;         // Approve: newest totp entry in amr, A8
export const HOOK_MAX_SKEW_S = 5 * 60;      // machine hooks: reject older or future-dated signatures
export const GUARD_MARK = Symbol("hearthlist.guard"); // G1: set on every wrapped handler (see guardInfo)
const GUARDED = new WeakSet();                        // module-private: only this file can add to it, so a forged symbol does not count
const mark = (fn, info) => { Object.defineProperty(fn, GUARD_MARK, { value: Object.freeze(info) }); GUARDED.add(fn); return fn; };
// { kind: "public"|"user"|"console"|"machine", console?, approve? } for a handler this module wrapped, else null.
export const guardInfo = (fn) => (typeof fn === "function" && GUARDED.has(fn) ? fn[GUARD_MARK] ?? null : null);
export const isGuarded = (fn, kind) => { const i = guardInfo(fn); return i !== null && (kind === undefined || i.kind === kind); };
export const HOOK_SECRET_RE = /^[0-9a-fA-F]{64}$/; // A51a: exactly 64 hex characters (32 random bytes); anything shorter or other is a 500
export const LIVENESS_RPC = "session_is_live"; // defined by data-auth-engineer in docs/api/data-profiles.md §10 (answers only for auth.uid())

const body = (status, error, code) => new Response(JSON.stringify(code ? { error, code } : { error }), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" }, // A50
});
// One body per status. Extra `code` only after the caller proved a valid super_admin identity, so it leaks nothing to others.
const UNAUTHORIZED = () => body(401, "unauthorized");
const FORBIDDEN = (code) => body(403, "forbidden", code);
const NOT_FOUND = () => body(404, "not_found");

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
  // A54: Sec-Fetch-Site (a header the browser sets; page scripts cannot change it). same-origin passes to the Origin rule; none (typed URL, bookmark)
  // only on GET and HEAD; same-site, cross-site and any unknown value are refused; absent (curl, older browsers) lets the Origin rule decide alone.
  const fetchSiteOk = (req) => {
    const v = req.headers.get("sec-fetch-site");
    if (v === null || v === "same-origin") return true;
    return v === "none" && SAFE.has(req.method);
  };
  const requestOk = (req) => fetchSiteOk(req) && originOk(req);
  // A33: comma-separated super_admin ids in CONSOLE_ADMIN_USER_IDS (Production context). Unset, empty or only commas = nobody (fail closed).
  // Entries that are not UUIDs are ignored, so a typo cannot widen access; no valid entry = nobody (docs/api/auth.md §4.2 step 8).
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const adminIds = () => new Set(String(env.CONSOLE_ADMIN_USER_IDS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => UUID.test(x)));
  const mk = (url, key, jwt) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(jwt ? { global: { headers: { Authorization: `Bearer ${jwt}` } } } : {}),
  });
  const latest = (amr, methods) => Math.max(0, ...(Array.isArray(amr) ? amr : [])
    .filter((e) => methods.includes(e?.method) && Number.isFinite(e?.timestamp)).map((e) => e.timestamp));

  // A46 and L4: on the console site only, and before anything else. The request host must equal the host of this deploy's own URL
  // (old deploy permalinks keep the env they were built with), and CONSOLE_ENABLED must be exactly "true". Both answer 404.
  const consoleOpen = (req) => {
    let host;
    try { host = new URL(req.url).host; } catch { return false; }
    const own = [];
    if (env.URL) { try { own.push(new URL(env.URL).host); } catch { /* ignore a bad URL: nothing matches */ } }
    if (env.CONTEXT === "dev") own.push("localhost:8888");
    return env.CONSOLE_ENABLED === "true" && own.includes(host);
  };

  function userRoute(allowedRoles, handler, { console: isConsole = false, approve = false } = {}) {
    const guarded = async function guarded(req, context) {
      if (isConsole && !consoleOpen(req)) return NOT_FOUND();
      if (!requestOk(req)) return FORBIDDEN();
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

        // A49: any aal1 caller on a console route gets mfa_required before the role is read, so the answer says nothing about the account.
        if (isConsole && c.aal !== "aal2") return FORBIDDEN("mfa_required");

        const db = mk(url, publishableKey, jwt); // acts as the caller: RLS still applies to everything the handler reads
        const { data: profile, error: profileError } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (profileError || !allowedRoles.includes(profile?.role)) return FORBIDDEN();

        // A33: after the role, so a caller without it learns nothing about the list. Both the role and this list must say yes; no list = 403.
        if (isConsole) {
          const ids = adminIds();
          if (ids.size === 0) log("console admin list is empty or has no valid UUID"); // one line, no values (Vera §19 d)
          if (!ids.has(String(userId).toLowerCase())) return FORBIDDEN();
        }

        if (isConsole) {
          // A53 (Vera §19 a): no amr entry may be oauth, whatever its age or timestamp, and one must be password: otherwise a plain 403.
          // A3/A7: the 12 h limit runs from the newest password entry (session_too_old).
          const pw = latest(c.amr, ["password"]);
          if (pw === 0 || (Array.isArray(c.amr) ? c.amr : []).some((e) => e?.method === "oauth")) return FORBIDDEN();
          if (now() - pw > MAX_SESSION_AGE_S) return FORBIDDEN("session_too_old");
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
    return mark(guarded, { kind: isConsole ? "console" : "user", approve });
  }

  const g = {
    publicRoute(handler, { console: isConsole = false } = {}) {
      return mark(async (req, context) => {
        if (isConsole && !consoleOpen(req)) return NOT_FOUND(); // the config endpoint: same gate as every console function
        return requestOk(req) ? handler(req, context) : FORBIDDEN();
      }, { kind: "public", console: isConsole });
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
      // A54 does not apply here: Supabase and Netlify call this route server to server, with no browser headers.
      return mark(async (req, context) => {
        const secret = env.SUPABASE_HOOK_SECRET;
        if (typeof secret !== "string" || !HOOK_SECRET_RE.test(secret)) { log("hook secret missing or not 64 hex characters"); return body(500, "server_error"); } // A51a
        const raw = await req.text();
        const ts = Number(req.headers.get("x-hearthlist-timestamp"));
        const sig = req.headers.get("x-hearthlist-signature") ?? "";
        if (!Number.isFinite(ts) || Math.abs(now() - ts) > HOOK_MAX_SKEW_S || !/^[0-9a-f]{64}$/.test(sig)) return UNAUTHORIZED();
        const want = createHmac("sha256", Buffer.from(secret, "hex")).update(`${ts}.${raw}`).digest();
        if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) return UNAUTHORIZED();
        return handler(req, { ...context, rawBody: raw });
      }, { kind: "machine" });
    },
  };
  // The canonical console wrapper (handler first, so the handler cannot run unless the guard passes); identical to requireRole("super_admin", handler, { approve }).
  g.requireConsoleAdmin = (handler, opts) => g.requireRole("super_admin", handler, opts);
  return g;
}
