---
name: function-auth-guard
description: "How every Hearthlist Netlify Function proves who is calling: four endpoint classes (public, user, super_admin, machine), Bearer token verified with the Supabase publishable key only (getClaims, asymmetric ES256 keys), iss/aud/is_anonymous checks, role read from profiles on every request so RLS applies, and for the console aal2, a 12 h limit, a session-liveness RPC and a fresh TOTP on Approve. Never the secret key. Use when writing or reviewing any function, especially console functions that only super_admin may use."
metadata:
  roster-id: S34
---

# Function auth guard

Owner: **supabase-auth-engineer**. Code: `netlify/lib/auth/**` (agent-console-engineer imports it read-only). Run-tested model: `knowledge/supabase-auth-engineer/examples/03-function-auth-guard/` (55 tests incl. the T-GUARD-1 static tripwire and the T-GUARD-1b runtime check). Rules come from `docs/security/auth-and-console-review.md` (Vera, A1 to A51, V1 to V9) and `docs/adr/0002-supabase-auth-and-roles.md`; if they differ from this file, they win. Role rows and RLS: **data-auth-engineer**.

## Four classes. Every function is exactly one; unlisted means guarded
| Class | Examples | Wrapper |
|---|---|---|
| public | `GET /api/public-config`, `POST /api/chat` (landing helper) | `publicRoute`: no token; `Sec-Fetch-Site` and Origin checks; per-IP `config.rateLimit`; reads no secrets |
| user | app data calls, notify, places-search, quotes | `requireUser`: role `user` **or** `super_admin` |
| super_admin | every `/api/console/*`, agent chat, run, proposals, Approve | `requireConsoleAdmin(handler, { approve })` with the console steps below |
| machine | scheduled functions, `/api/stripe-webhook`, `/api/hooks/*` from Supabase | `requireMachine` or the provider's own signature; never a user JWT |

**One call form, canonical (Vera F7a):** the file's default export is the wrapper's return value, so the handler can't run unless the guard passes: `export default requireUser(handler)`, `export default requireConsoleAdmin(handler, { approve })`, and for the one public console route `export default publicRoute(handler, { console: true })` (`GET /api/console/config`, only the Supabase URL and publishable key; `GET` only, two env reads, `no-store`, refuses to start on an `sb_secret_` key). Never `requireX(req)`.

**Status codes:** 401 not signed in, bad token or dead session; 403 signed in but wrong role or aal; 404 console disabled or wrong host.

The public list lives in `docs/api/auth.md` with a reason each. A guard that isn't wired is a bug the static test finds.

## Every user and super_admin request (no cross-request caching of identity or role)
1. **Cross-site checks, both (A16, A54), 403.** `Sec-Fetch-Site` when present: `same-origin` passes; `none` only on GET and HEAD; `same-site`, `cross-site` and anything else 403; absent: the Origin rule decides alone. Not on machine routes, not on static pages. Then **Origin** (non-GET): must equal this site's own origin; a passing `Sec-Fetch-Site` never replaces it. Lists are **per site**: the console site accepts only its own `URL`; production accepts `localhost:8888` only when `CONTEXT=dev`. No previews on the production list. Never `Access-Control-Allow-Origin: *`; no function sets CORS headers (A16, A18).
2. **Token** only from `Authorization: Bearer <access token>`. Cookie, query string or body: 401 (A1). Missing or malformed: 401.
3. **Verify** with a client from `supabaseUrl()` (below; never `process.env.SUPABASE_URL` directly) and `SUPABASE_PUBLISHABLE_KEY`: `auth.getClaims(jwt)`. The project must use **asymmetric (ES256) signing keys**, so this checks the cached public JWKS locally (A22). A legacy shared-secret project is not allowed: it would call `/auth/v1/user` on every request, which is limited to **30 requests per 5 min per IP**, shared by every function (Netlify's IPs). Never verify against the legacy JWT secret (V4); never `getSession()` or a bare decode on a server.
4. **Claims:** `iss === SUPABASE_URL + "/auth/v1"`, `aud === "authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, `exp` in the future, `sub` present. Else 401. Anonymous sign-ins stay disabled in the project (A23).
5. **Role** from `profiles` where `id = sub`, through a client carrying `Authorization: Bearer <jwt>` so RLS applies (A25). Never from a JWT claim, `user_metadata`, `app_metadata`, a header or the body. No row, wrong role or any error: 403. App endpoints accept `user` or `super_admin`; console endpoints accept `super_admin` only.
6. **Handler** runs last with `{ user: { id, role }, db }`; use `db` for data so RLS keeps applying.

## Console endpoints add, on every request (A3 to A9, A24, A46, A49; V2, V8)
- **First, before Origin and token (A46, V8):** 404 unless the request host equals the host of `process.env.URL` (`localhost:8888` only when `CONTEXT=dev`) **and** `CONSOLE_ENABLED === "true"`. Old deploy permalinks keep the env they were built with; the host check kills them. Both checks live inside `requireConsoleAdmin` (and `publicRoute(..., { console: true })`), so no console function can forget them.
- `aal === "aal2"`, else 403 with code `mfa_required`, **checked right after the claims and before the role is read** (A49): every `aal1` caller gets the same answer, so a non-admin learns nothing and sees the setup screen only after the code.
- **Allow-list (A33, adopted):** after the role, the caller's `sub` must be in `CONSOLE_ADMIN_USER_IDS` (comma-separated UUIDs, trimmed, lower-cased, Production context, read on every request). Unset, empty or no valid UUID: 403 on every console function (fail closed), same body as a wrong role. Only the `publicRoute` config is exempt.
- **Primary sign-in (A53, A3, A7):** no `amr` entry may be `oauth` and one must be `password`, else a plain 403, so a Google session never opens the console; the 12 h limit runs from the newest `password` entry (not `iat`, which resets on every refresh), else 403 `session_too_old`.
- **Session-liveness RPC** (`session_is_live()`, defined by Ada in `docs/api/data-profiles.md` §10: `security definer`, no argument, answers only for `auth.uid()`) returns true, else 401. Its behaviour on hosted Supabase is T-SESS-1. Sign-out then bites on the next request.
- **Approve only:** the newest `totp` entry in `amr` is **at most 5 min old**, else 403 `fresh_mfa_required`; and `getUser(jwt)` is called **once**. Never `getUser` on ordinary console requests (the 30 per 5 min bucket; the console polls every 3 s).
- The background `console-run` repeats the whole check when it starts: its 202 returns before any work.

## Machine endpoints (review §10)
Database to Netlify hooks carry IDs only, signed HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET`, which must be **exactly 64 hex characters** (32 random bytes; anything else is a 500, A51a). The HMAC key is the 32 decoded bytes (`Buffer.from(secret, "hex")`). Reject signatures older than 5 min, compare in constant time, and make the work idempotent by record id. That secret can do nothing but reach that one endpoint.

## Responses
One 401 body and one 403 body (`{"error":"unauthorized"}`, `{"error":"forbidden"}`), `Cache-Control: no-store`. "No profile", "wrong role" and "lookup failed" look identical. `mfa_required` goes to every `aal1` caller on a console route (before the role is read, A49); `session_too_old` and `fresh_mfa_required` appear only after a valid `super_admin` identity is proven. Every guard response, 404 included, carries `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex` (A50; netlify headers rules don't reach function responses). Misconfiguration is 500 `server_error`, logged without values. Log status and request id, never tokens, headers, codes or emails.

## Never
- Read or pass `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, any `sb_secret_` value, the legacy JWT secret or an imported signing key in `netlify/lib/auth/**` or any function. The test records every env read.
- A general-purpose `security definer` RPC guarded only by a shared secret (V4).
- Rely on the browser hiding a link. A 401/403 flood is cheap: rate limit per IP in code (`netlify-functions`).

## Done when (`node --test`, mocks)
Deny paths first: no token, malformed, cookie-only, expired, wrong `iss` or `aud`, anon role, anonymous user, no profile (same 403 as wrong role), foreign Origin, aal1, oauth sign-in, no or unlisted `CONSOLE_ADMIN_USER_IDS`, `Sec-Fetch-Site` cross-site or same-site, sign-in older than 12 h, signed-out session, stale TOTP, failed `getUser`; then allow. Handler never runs on a deny; user routes read only the two public variables. T-GUARD-1 (static; `check-wrappers.mjs` in the example): the default export of every file in `netlify/functions-console/` is the return value of `requireConsoleAdmin(...)`, except the config file, which is `publicRoute(...)` and the only one that may be; the Approve file passes a literal `{ approve: true }`. **T-GUARD-1b (runtime, G1):** every wrapper marks what it returns with a symbol and registers it in a module-private `WeakSet`; the test imports each console file and asserts `guardInfo(mod.default)` (kind `console`, `approve: true` for Approve, `public` with `console` for the config file). The static check stays as a tripwire: it is fooled by a string that eats the real export. Plus T-GUARD-2 (qa-engineer): console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages. Console deny tests include the 404 cases (disabled, wrong host, old permalink: T-KILL-3) and `aal1` before the role. Ask **qa-engineer** for the two-user RLS case with Ada's migration, and the unverified Supabase behaviours in review §15 (T-MFA-2/3/4, T-SESS-1, T-TOK-4).

## URL and dev overrides (ADR 0003 §2, D26; `netlify/lib/auth/dev-override.mjs`, Iris)
- `supabaseUrl()` is the one place `SUPABASE_URL` is read (guard, `public-config`, console config route). It returns the URL when it is `https:`, or `http:` only under the double gate: `CONTEXT === "dev"` and the parsed hostname is exactly `127.0.0.1` or `localhost`. Otherwise `undefined`, and the caller answers 500 "not configured". There is **no `DEV_SUPABASE_URL`**: local runs set `SUPABASE_URL` itself, so the page, the `iss` check and the JWKS fetch can't disagree.
- `devBaseUrl(name)` allows exactly **two** names, `DEV_ANTHROPIC_BASE_URL` and `DEV_GITHUB_API_URL`; any other name throws `TypeError`. It applies the same double gate, strips a trailing `/`, and otherwise returns `undefined` and logs one line without the value.
