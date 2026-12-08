// Function guard core (ported from knowledge/supabase-auth-engineer/examples/03-function-auth-guard). Functions import ./index.mjs, never this file:
// createGuard accepts an injected createClient, so only the tests and index.mjs may use it. See docs/api/auth.md section 4.
// Four classes: publicRoute, requireUser, requireConsoleAdmin(handler, { approve }), requireMachine. Browser and functions use only SUPABASE_URL and the
// publishable key; no secret key, legacy admin key or JWT secret is read anywhere in this folder.
import { createHmac, timingSafeEqual } from "node:crypto";
import { createDevOverride } from "./dev-override.mjs";

const SAFE = new Set(["GET", "HEAD"]);
export const MAX_SESSION_AGE_S = 12 * 3600;
export const FRESH_TOTP_S = 5 * 60;
export const HOOK_MAX_SKEW_S = 5 * 60;
export const GUARD_MARK = Symbol("hearthlist.guard");
const GUARDED = new WeakSet(); // module-private: only this file adds to it, so a copied symbol proves nothing
const mark = (fn, info) => { Object.defineProperty(fn, GUARD_MARK, { value: Object.freeze(info) }); GUARDED.add(fn); return fn; };
export const guardInfo = (fn) => (typeof fn === "function" && GUARDED.has(fn) ? fn[GUARD_MARK] ?? null : null);
export const isGuarded = (fn, kind) => { const i = guardInfo(fn); return i !== null && (kind === undefined || i.kind === kind); };
export const HOOK_SECRET_RE = /^[0-9a-fA-F]{64}$/; // A51a
export const LIVENESS_RPC = "session_is_live";
export const PUBLISHABLE_KEY_RE = /^sb_publishable_[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A50: every guard response, 404 and 403 included, carries these three headers.
const body = (status, error, code) => new Response(JSON.stringify(code ? { error, code } : { error }), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" },
});
const UNAUTHORIZED = () => body(401, "unauthorized");
const FORBIDDEN = (code) => body(403, "forbidden", code);
const NOT_FOUND = () => body(404, "not_found");

const originOf = (v) => { try { return new URL(v).origin; } catch { return null; } };
// Per-site origin list: this deploy's own URL; localhost:8888 only when Netlify says CONTEXT=dev.
export function originsFor(env) {
  const list = [];
  const own = env.URL ? originOf(env.URL) : null;
  if (own) list.push(own);
  if (env.CONTEXT === "dev") list.push("http://localhost:8888");
  return list;
}

export function createGuard({ env, createClient, allowedOrigins, now = () => Math.floor(Date.now() / 1000), log = () => {} }) {
  const origins = () => allowedOrigins ?? originsFor(env);
  const { supabaseUrl } = createDevOverride({ env, log: (m) => log(m) }); // the one reader of SUPABASE_URL (ADR 0003 section 2)
  const originOk = (req) => {
    const origin = req.headers.get("origin");
    return origin ? origins().includes(origin) : SAFE.has(req.method);
  };
  // A54: same-origin passes to the Origin rule; none only on GET/HEAD; everything else refused; absent lets the Origin rule decide alone.
  const fetchSiteOk = (req) => {
    const raw = req.headers.get("sec-fetch-site");
    if (raw === null) return true;
    const v = raw.trim().toLowerCase();
    return v === "same-origin" || (v === "none" && SAFE.has(req.method));
  };
  const requestOk = (req) => fetchSiteOk(req) && originOk(req);
  // A33: unset, empty or no valid UUID = nobody (fail closed). Read on every request.
  const adminIds = () => new Set(String(env.CONSOLE_ADMIN_USER_IDS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => UUID.test(x)));
  const mk = (url, key, jwt) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(jwt ? { global: { headers: { Authorization: `Bearer ${jwt}` } } } : {}),
  });
  const latest = (amr, methods) => Math.max(0, ...(Array.isArray(amr) ? amr : [])
    .filter((e) => methods.includes(e?.method) && Number.isFinite(e?.timestamp)).map((e) => e.timestamp));

  // A46: request host must equal this deploy's own URL host AND CONSOLE_ENABLED === "true"; else 404, before anything else.
  const consoleOpen = (req) => {
    let host;
    try { host = new URL(req.url).host; } catch { return false; }
    const own = [];
    if (env.URL) { try { own.push(new URL(env.URL).host); } catch { /* nothing matches */ } }
    if (env.CONTEXT === "dev") own.push("localhost:8888");
    return env.CONSOLE_ENABLED === "true" && own.includes(host);
  };

  function userRoute(allowedRoles, handler, { console: isConsole = false, approve = false } = {}) {
    if (typeof handler !== "function") throw new TypeError("the guard wrappers take the handler as the first argument");
    const guarded = async function guarded(req, context) {
      if (isConsole && !consoleOpen(req)) return NOT_FOUND();
      if (!requestOk(req)) return FORBIDDEN();
      const m = /^Bearer ([A-Za-z0-9._~+/=-]{10,4096})$/.exec(req.headers.get("authorization") ?? "");
      if (!m) return UNAUTHORIZED(); // identity only from this header (A1)
      const jwt = m[1];
      const url = supabaseUrl(), publishableKey = env.SUPABASE_PUBLISHABLE_KEY; // https, or http only in CONTEXT=dev on loopback
      if (!url || !PUBLISHABLE_KEY_RE.test(String(publishableKey ?? ""))) { // P1-1: only sb_publishable_...; a legacy or JWT-shaped key (anon, admin) fails closed
        log("auth guard misconfigured: check SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY"); // names only, never the values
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

        if (isConsole && c.aal !== "aal2") return FORBIDDEN("mfa_required"); // A49: before the role is read

        const db = mk(url, publishableKey, jwt); // acts as the caller: RLS applies
        const { data: profile, error: profileError } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (profileError || !allowedRoles.includes(profile?.role)) return FORBIDDEN();

        if (isConsole) {
          const ids = adminIds();
          if (ids.size === 0) log("console allow-list empty or invalid"); // one line, no values
          if (!ids.has(String(userId).toLowerCase())) return FORBIDDEN();

          const list = Array.isArray(c.amr) ? c.amr : [];
          const pw = latest(list, ["password"]);
          if (pw === 0 || list.some((e) => e?.method === "oauth")) return FORBIDDEN(); // A53
          if (now() - pw > MAX_SESSION_AGE_S) return FORBIDDEN("session_too_old");
          const { data: live, error: liveError } = await db.rpc(LIVENESS_RPC);
          if (liveError || live !== true) return UNAUTHORIZED();
          if (approve) {
            if (now() - latest(list, ["totp"]) > FRESH_TOTP_S) return FORBIDDEN("fresh_mfa_required");
            const { data: u, error: uErr } = await authClient.auth.getUser(jwt); // once, Approve only
            if (uErr || u?.user?.id !== userId) return UNAUTHORIZED();
          }
        }
        return await handler(req, { ...context, user: { id: userId, role: profile.role }, db });
      } catch (err) {
        log(`auth guard error: ${err?.name ?? "Error"}`); // never the message: it may hold a token
        return userId ? FORBIDDEN() : UNAUTHORIZED();
      }
    };
    return mark(guarded, { kind: isConsole ? "console" : "user", approve });
  }

  const g = {
    publicRoute(handler, { console: isConsole = false } = {}) {
      if (typeof handler !== "function") throw new TypeError("the guard wrappers take the handler as the first argument");
      return mark(async (req, context) => {
        if (isConsole && !consoleOpen(req)) return NOT_FOUND();
        return requestOk(req) ? handler(req, context) : FORBIDDEN();
      }, { kind: "public", console: isConsole });
    },
    requireUser: (handler) => userRoute(["user", "super_admin"], handler),
    requireConsoleAdmin: (handler, opts = {}) => userRoute(["super_admin"], handler, { console: true, approve: opts?.approve === true }),
    requireMachine(handler) {
      if (typeof handler !== "function") throw new TypeError("the guard wrappers take the handler as the first argument");
      return mark(async (req, context) => {
        const secret = env.SUPABASE_HOOK_SECRET;
        if (typeof secret !== "string" || !HOOK_SECRET_RE.test(secret)) { log("hook secret missing or not 64 hex characters"); return body(500, "server_error"); }
        const raw = await req.text();
        const ts = Number(req.headers.get("x-hearthlist-timestamp"));
        const sig = req.headers.get("x-hearthlist-signature") ?? "";
        if (!Number.isFinite(ts) || Math.abs(now() - ts) > HOOK_MAX_SKEW_S || !/^[0-9a-f]{64}$/.test(sig)) return UNAUTHORIZED();
        const want = createHmac("sha256", Buffer.from(secret, "hex")).update(`${ts}.${raw}`).digest(); // 32 decoded bytes (review 19.2 b)
        if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) return UNAUTHORIZED();
        return handler(req, { ...context, rawBody: raw });
      }, { kind: "machine" });
    },
  };
  return g;
}
