---
name: function-auth-guard
description: "How every Hearthlist Netlify Function proves who is calling: four endpoint classes (public, user, super_admin, machine), Bearer token verified with the Supabase publishable key only (getClaims, asymmetric ES256 keys), iss/aud/is_anonymous checks, role read from profiles on every request so RLS applies, and for the console aal2, a 12 h limit, a session-liveness RPC and a fresh TOTP on Approve. Never the secret key. Use when writing or reviewing any function, especially console functions that only super_admin may use."
metadata:
  roster-id: S34
---

# Function auth guard

Owner: **supabase-auth-engineer**. Code: `netlify/lib/auth/**` (agent-console-engineer imports it read-only). Run-tested model: `knowledge/supabase-auth-engineer/examples/03-function-auth-guard/` (26 tests). Rules come from `docs/security/auth-and-console-review.md` (Vera, A1 to A40, V1 to V6) and `docs/adr/0002-supabase-auth-and-roles.md`; if they differ from this file, they win. Role rows and RLS: **data-auth-engineer**.

## Four classes. Every function is exactly one; unlisted means guarded
| Class | Examples | Wrapper |
|---|---|---|
| public | `GET /api/public-config`, `POST /api/chat` (landing helper) | `publicRoute`: no token; Origin check on writes; per-IP `config.rateLimit`; reads no secrets |
| user | app data calls, notify, places-search, quotes | `requireUser`: role `user` **or** `super_admin` |
| super_admin | every `/api/console/*`, agent chat, run, proposals, Approve | `requireConsoleAdmin(req, { approve })` with the console steps below (the example's wrapper form: `requireConsoleAdmin(handler, { approve })`) |
| machine | scheduled functions, `/api/stripe-webhook`, `/api/hooks/*` from Supabase | `requireMachine` or the provider's own signature; never a user JWT |

The public list lives in `docs/api/auth.md` with a reason each. A guard that isn't wired is a bug the static test finds.

## Every user and super_admin request (no cross-request caching of identity or role)
1. **Origin** (non-GET): must equal this site's own origin. Lists are **per site**: the console site accepts only its own `URL`; production accepts `localhost:8888` only when `CONTEXT=dev`. No previews on the production list. Never `Access-Control-Allow-Origin: *`; no function sets CORS headers (A16, A18).
2. **Token** only from `Authorization: Bearer <access token>`. Cookie, query string or body: 401 (A1). Missing or malformed: 401.
3. **Verify** with a client from `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`: `auth.getClaims(jwt)`. The project must use **asymmetric (ES256) signing keys**, so this checks the cached public JWKS locally (A22). A legacy shared-secret project is not allowed: it would call `/auth/v1/user` on every request, which is limited to **30 requests per 5 min per IP**, shared by every function (Netlify's IPs). Never verify against the legacy JWT secret (V4); never `getSession()` or a bare decode on a server.
4. **Claims:** `iss === SUPABASE_URL + "/auth/v1"`, `aud === "authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, `exp` in the future, `sub` present. Else 401. Anonymous sign-ins stay disabled in the project (A23).
5. **Role** from `profiles` where `id = sub`, through a client carrying `Authorization: Bearer <jwt>` so RLS applies (A25). Never from a JWT claim, `user_metadata`, `app_metadata`, a header or the body. No row, wrong role or any error: 403. App endpoints accept `user` or `super_admin`; console endpoints accept `super_admin` only.
6. **Handler** runs last with `{ user: { id, role }, db }`; use `db` for data so RLS keeps applying.

## Console endpoints add, on every request (A3 to A9, A24; V2)
- `aal === "aal2"`, else 403 with code `mfa_required` (the page sends the person to the MFA challenge).
- The primary sign-in, the newest `amr` entry with method `password` or `oauth`, is **under 12 h old** (not `iat`, which resets on every refresh), else 403 `session_too_old`.
- **Session-liveness RPC** (a `security definer` function from Ada; it takes no argument and answers only for `auth.uid()`; placeholder name `session_is_live`) returns true, else 401. Sign-out then bites on the next request.
- **Approve only:** the newest `totp` entry in `amr` is **at most 5 min old**, else 403 `fresh_mfa_required`; and `getUser(jwt)` is called **once**. Never `getUser` on ordinary console requests (the 30 per 5 min bucket; the console polls every 3 s).
- The background `console-run` repeats the whole check when it starts: its 202 returns before any work.
- If the owner adopts A33, the caller's id must also be in `CONSOLE_ADMIN_USER_IDS`.
- `CONSOLE_ENABLED` (404 when not `"true"`) is checked in addition, first (A20).

## Machine endpoints (review §10)
Database to Netlify hooks carry IDs only, signed HMAC-SHA256 over `timestamp.body` with a secret of at least 32 random bytes (`SUPABASE_HOOK_SECRET`, name to confirm). Reject signatures older than 5 min, compare in constant time, and make the work idempotent by record id. That secret can do nothing but reach that one endpoint.

## Responses
One 401 body and one 403 body (`{"error":"unauthorized"}`, `{"error":"forbidden"}`), `Cache-Control: no-store`. "No profile", "wrong role" and "lookup failed" look identical. The extra `code` appears only after a valid `super_admin` identity is proven. Misconfiguration is 500 `server_error`, logged without values. Log status and request id, never tokens, headers, codes or emails.

## Never
- Read or pass `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, any `sb_secret_` value, the legacy JWT secret or an imported signing key in `netlify/lib/auth/**` or any function. The test records every env read.
- A general-purpose `security definer` RPC guarded only by a shared secret (V4).
- Rely on the browser hiding a link. A 401/403 flood is cheap: rate limit per IP in code (`netlify-functions`).

## Done when (`node --test`, mocks)
Deny paths first: no token, malformed, cookie-only, expired, wrong `iss` or `aud`, anon role, anonymous user, no profile (same 403 as wrong role), foreign Origin, aal1, sign-in older than 12 h, signed-out session, stale TOTP, failed `getUser`; then allow. Handler never runs on a deny; user routes read only the two public variables. A static test: every `netlify/functions/console*` file is wrapped with `requireConsoleAdmin` (T-GUARD-1). Ask **qa-engineer** for the two-user RLS case with Ada's migration, and the unverified Supabase behaviours in review §15 (T-MFA-2/3/4, T-SESS-1, T-TOK-4).
