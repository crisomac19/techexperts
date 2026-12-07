# auth: browser auth module and function guards  (owner: supabase-auth-engineer)

Status: design contract, written before any auth code exists. Nothing here is built or tested against a real Supabase project. Every claim marked **(unverified)** needs the check named next to it.
Path / table: `site/app/js/auth/**` (browser, main site), the console's own client, and `netlify/lib/auth/**` (guards used by every function). No endpoint of its own; Supabase Auth is the identity service.
Auth: Supabase session. The browser holds it; every function request carries `Authorization: Bearer <access token>` and nothing else (no cookie, query string or body token).
Input: see sections 2 (browser calls) and 4 (guard API).
Output: the guard's status codes are in section 6.
Errors: section 6. Callers treat 401 as "sign in again" and 403 as "you may not do this"; neither reveals whether an account or a role exists.
Limits: Supabase Auth limits are per IP and shared by all our functions (`docs/api/data-auth-settings.md` section 2). Guards therefore verify tokens locally with `getClaims()` (asymmetric signing keys), never `getUser()` per request.
Side effects: none from the guards except one `profiles` read and, on console routes, one `session_is_live()` RPC per request. Browser calls create and end Supabase sessions.
Changed: 2026-12-07 first version. Follows the owner decisions of 2026-12-07 (URL list in section 1) and `docs/security/auth-and-console-review.md` section 17 (A41 to A51, Q9, Q12, Q13).

Where things come from (they win over this note if they differ): `docs/adr/0002-supabase-auth-and-roles.md`, `docs/security/auth-and-console-review.md`, the owner decisions. Dashboard settings are **not** repeated here: they live in Ada's `docs/api/data-auth-settings.md` (the single checklist). Owner runbooks are in `docs/auth/README.md`.

## 1. Canonical URL list (single source: link here, do not copy)

Copied exactly from the owner decisions of 2026-12-07. Trailing slash always. Exact-match redirect URLs fail on a missing slash, and the tempting fix (a wildcard) is vetoed (V5).

Main site `https://<main-host>`:
- `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`
- `/app/auth/callback/`: Google PKCE return (`?code=`) AND email confirmation (`?token_hash=…&type=email`)
- `/app/reset/`: password recovery link (`?token_hash=…&type=recovery`), then set new password
- There is NO `/app/auth/confirm` and NO `update-password` page.

Console site `https://<console-host>` (Option A: console at the root of its own host):
- `/` (the Agents page), `/login/`, `/forgot/`, `/reset/` (recovery link `?token_hash=…&type=recovery`, then TOTP, then new password, per Vera Q12)
- No Google on the console, so NO console OAuth callback and no console Google origin.
- Console functions: `/api/console/*` on `<console-host>` only.

Supabase production project:
- Site URL: `https://<main-host>/app/`
- Redirect allow-list (exact, nothing else): `https://<main-host>/app/auth/callback/`, `https://<main-host>/app/reset/`, `https://<console-host>/reset/`
- Email templates build links from `{{ .RedirectTo }}` with `token_hash` (never `{{ .SiteURL }}`), so a console reset lands on the console.

Supabase dev/preview project: `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**`.

Google Cloud (production client): JavaScript origin `https://<main-host>` only; redirect URI = the Supabase callback shown in the dashboard.

Guard call form (canonical, Vera accepted): `export default requireConsoleAdmin(handler, { approve })` and `export default requireUser(handler)`; the one public console route is `publicRoute(handler)` for `GET /api/console/config`. Status codes: 401 not signed in / bad token / dead session, 403 signed in but wrong role or aal, 404 when the console is disabled or wrong host.

GitHub token env var name: `CONSOLE_GITHUB_TOKEN` everywhere.

Other documents that still show older URLs and must be corrected to link here (not mine to edit): `docs/deployment-netlify.md` section 4.1 (`/app/auth/confirm`, `/auth/callback` on the console, console host as a Google origin, `{{ .SiteURL }}` in step 16); `docs/design/flows/auth.md` section 11.1 (`/console/...` paths and a console callback); `.claude/skills/supabase-auth-flows` (`/console/auth/callback/`, `{{ .SiteURL }}` templates, `/app/auth/callback/` carrying the recovery link). `<main-host>` and `<console-host>` are placeholders until the owner creates both Netlify sites.

## 2. Browser auth module

One Supabase client per origin, created with only the project URL and the **publishable** key (`sb_publishable_...`). A secret key, legacy `service_role` key or `eyJ...` key never appears in `site/`, `console-site/`, tests or docs.

| Origin | Client options |
|---|---|
| Main (`site/app/js/auth/`) | `flowType: "pkce"`, `detectSessionInUrl: false`. Default storage, `autoRefreshToken`, `persistSession` |
| Console (`console-site/`) | Same, plus `storage: window.sessionStorage` and its own `storageKey`. No third-party scripts after sign-in (A14). A dedicated `super_admin` account that never signs in on the main origin (A13) |

How the pages get the URL and publishable key (a committed config file or `/api/public-config`) is the architect's call; both are listed in section 7.

Flows and their `redirect` values. Every email-sending call passes its own origin's exact page (A47), **with no query string** so the template can append `?token_hash=` safely. `?next=` is therefore not carried in the email link: the page that starts a flow keeps it in `sessionStorage`, and the callback validates it with `safeNext` (plain path under `/app/`, no scheme, no `//`, no backslash, no encoded slash; A36, T-OAUTH-1). **(unverified)** whether Supabase matches an allow-listed URL when `redirectTo` carries a query string; the no-query rule makes the question moot, and T-OAUTH-2 on the dev project confirms refusal of anything else.

| Flow | Call | `redirectTo` / `emailRedirectTo` | Landing page does |
|---|---|---|---|
| Sign up (main) | `signUp({ email, password, options: { emailRedirectTo } })` | `https://<main-host>/app/auth/callback/` | `verifyOtp({ token_hash, type })`, `type` in `email`, `signup`, `email_change` only |
| Log in | `signInWithPassword` | none | none |
| Google (main only) | `signInWithOAuth({ provider: "google", options: { redirectTo } })`, scopes `openid email profile` | `https://<main-host>/app/auth/callback/` | `?error=` first, then `exchangeCodeForSession` once, strip `?code=` |
| Forgot (main) | `resetPasswordForEmail(email, { redirectTo })` | `https://<main-host>/app/reset/` | `verifyOtp({ token_hash, type: "recovery" })`, then `updateUser({ password })` (12 characters minimum, A39) |
| Forgot (console) | same call from the console client | `https://<console-host>/reset/` | `verifyOtp` recovery, then TOTP challenge, then `updateUser({ password })`, then `signOut({ scope: "others" })`, then local sign-out (Q12; owner steps in `docs/auth/console-password-reset.md`) |
| Log out | `signOut({ scope: "local" })`; "Sign out everywhere" is a separate button | n/a | clears cached household data and the outbox (main) |
| MFA, console only | `mfa.enroll({ factorType: "totp" })`, `mfa.challenge`, `mfa.verify`; Approve runs challenge and verify again and sends the new token | n/a | TOTP only, no SMS (A5) |

The console has no sign-up screen, no Google and no callback page. Its account is created in the Supabase dashboard (decision 7). The callback page on the main origin sends `Referrer-Policy: no-referrer` and carries `<meta name="referrer" content="no-referrer">`.

Browser rules that do not change: the role is read from `profiles` with the user's own session and never written; no tokens in cookies, IndexedDB or the service-worker cache; no tokens, codes or emails in logs; show signed-in state from `onAuthStateChange` and treat `getSession()` as UI-only (the server decides).

## 3. Email template link shapes

Each Supabase email template builds its link from `{{ .RedirectTo }}`, never `{{ .SiteURL }}` (A47), so the link opens the page of the origin that asked. Owner steps: `docs/auth/smtp-and-email-templates.md`.

| Template (dashboard name) | Link | Used by |
|---|---|---|
| Confirm sign up | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` | main sign-up, lands on `/app/auth/callback/` |
| Reset password | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` | main on `/app/reset/`, console on `/reset/` |
| Change email address | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email_change` | main, lands on `/app/auth/callback/` |
| Magic link, Invite user | Not used: no passwordless or invite flow. Leave unreachable (nothing calls them) | none |
| Reauthenticate | Sends a code (`{{ .Token }}`), no link | not used by the UI yet |

Rules:
- `type` is fixed in the template; the page allows only the types in its own row. The callback never accepts `recovery`, the reset page accepts only `recovery`.
- One generic message for an expired, used or malformed link, with a way to ask again.
- Open: whether `{{ .RedirectTo }}` is the raw string passed by the client, and what it expands to when a call passes none **(unverified)**; test T-OAUTH-4 sends a reset from each origin to a real mailbox and checks the host. Until then every call passes it.
- Open: whether the "Secure email change" flow sends the old-address message from the "Change email address" template or another **(unverified)**; check both emails on the dev project.

## 4. Guard API (`netlify/lib/auth/`)

Wrapper form: the handler is the first argument, so the handler cannot run unless the guard passes. Each wrapper returns a standard Netlify Function handler `(req, context) => Response`.

```js
export default requireUser(handler)                      // app endpoints
export default requireConsoleAdmin(handler, { approve }) // every /api/console/* except config
export default publicRoute(handler)                      // only the listed public endpoints (section 7)
// requireMachine(handler) for scheduled, webhook and database-hook endpoints (section 7)
```

`handler(req, { user: { id, role }, db, ...context })`. `db` is a Supabase client built from the publishable key that carries the caller's token, so RLS still applies to whatever the handler reads. Handlers use `db`, never a second client. `approve: true` is passed literally on the Approve function and on any function that must prove a fresh TOTP.

Required test (T-GUARD-1/2): every file under `netlify/functions-console/` has a default export that is the return value of `requireConsoleAdmin(...)`, except the config file, which is `publicRoute(...)` and returns exactly `{ supabaseUrl, publishableKey }`. Console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages.

### 4.1 `requireUser(handler)`: order of checks

1. **Origin** on non-GET: must equal this site's own origin (`URL`, plus `http://localhost:8888` only when `CONTEXT=dev`). No previews on the production list. When `Sec-Fetch-Site` is present it must be `same-origin` (A16; not yet in the example guard). Failure: 403.
2. **Bearer token** from `Authorization: Bearer <access token>` only. Missing or malformed: 401.
3. **`auth.getClaims(jwt)`** on a client built from `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. This is a local JWKS check and needs the project on asymmetric (ES256) signing keys (A22; runbook `docs/auth/signing-keys.md`). Never `getSession()`, a bare decode or the legacy JWT secret on a server.
4. **Claims:** `iss === SUPABASE_URL + "/auth/v1"`, `aud === "authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, `exp` in the future, `sub` present. Any miss: 401.
5. **Role** from `profiles` where `id = sub`, read through the caller's own token. `user` or `super_admin` passes. No row, wrong role or any error: 403 with the same body.
6. Handler.

No identity or role is cached between requests.

### 4.2 `requireConsoleAdmin(handler, { approve })`: order of checks

| # | Check | Fail |
|---|---|---|
| 1 | **Host:** `new URL(req.url).host` equals the host of `process.env.URL` (`localhost:8888` only when `CONTEXT=dev`). Kills old deploy permalinks (A46, V8) | 404 |
| 2 | **`CONSOLE_ENABLED === "true"`** (the kill switch, A20) | 404 |
| 3 | **Origin** on non-GET, as 4.1 step 1 (A16) | 403 |
| 4 | **Bearer token**, as 4.1 step 2 | 401 |
| 5 | **`getClaims`** with `iss`, `aud`, `role`, `is_anonymous`, `exp`, `sub`, as 4.1 steps 3 and 4 | 401 |
| 6 | **`aal === "aal2"`**, checked before the role so a non-admin learns nothing and sees the "not available" screen only after the code (A49) | 403 `mfa_required` |
| 7 | **Role** `super_admin` from `profiles` through the caller's token. If A33 is adopted, `sub` must also be in `CONSOLE_ADMIN_USER_IDS` | 403, no `code` |
| 8 | **12 h limit:** the newest `amr` entry with method `password` or `oauth` is under 12 h old (not `iat`, which resets on refresh; A3, A7) | 403 `session_too_old` |
| 9 | **`session_is_live()`** RPC (`public.session_is_live()`, Ada's `docs/api/data-profiles.md` section 10) returns `true`. No argument; answers only for the caller's token. Sign-out bites on the next request (A24) | 401 |
| 10 | **Approve only** (`{ approve: true }`): the newest `totp` entry in `amr` is at most 5 min old (A8) | 403 `fresh_mfa_required` |
| 11 | **Approve only:** `auth.getUser(jwt)` once, and its id equals `sub`. Never on ordinary console requests: `getUser` shares the 30 per 5 min per IP bucket and the console polls every 3 s | 401 |
| 12 | Handler | |

The background `console-run` function repeats steps 1 to 9 when it starts, because its 202 returns before any work. Extra `code` values appear only after a valid token was proven; `mfa_required` is the one that can reach a non-admin holding a valid aal1 token, by design (A49).

Differences between this order and the run-tested example (`knowledge/supabase-auth-engineer/examples/03-function-auth-guard/`): the example has no host check or `CONSOLE_ENABLED`, checks the role before `aal` (A49), has no `Sec-Fetch-Site` check (A16) and accepts a 32-character hook secret (A51a). The example and its tests must be updated by agent-builder; the production code follows this note.

### 4.3 `publicRoute(handler)`

No token. Origin check on non-GET (403 on a foreign or missing Origin), then the handler. Reads no secrets. Each public function also sets `config.rateLimit` per IP. A public function may not call a paid or privileged API without its own caps.

### 4.4 `requireMachine(handler)`

For callers that are not users. A user JWT is never accepted here.
- Database to Netlify hooks (`/api/hooks/*`): headers `x-hearthlist-timestamp` and `x-hearthlist-signature`; HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET` (name to confirm), **64 hex characters or 43+ base64url (32 random bytes), checked by decoded length, not character count** (A51a); reject signatures older than 5 min; constant-time compare; the work is idempotent by record id (A51b); the SQL holds the canonical main host, `https` only (A51c). Failure: 401. Misconfigured secret: 500.
- `/api/stripe-webhook`: Stripe's own signature check with `STRIPE_WEBHOOK_SECRET`; bad signature 400, no database change.
- Scheduled functions: no HTTP caller; they get no user context. Work that needs data with no user token is the open "never the secret key" design (review section 10, ADR 0002 section 8), not a guard question.

## 5. Which requests each class sees

| Class | Wrapper | Who may call | Origin rule |
|---|---|---|---|
| public | `publicRoute` | anyone, no token | non-GET checked |
| user | `requireUser` | role `user` or `super_admin` | non-GET checked |
| super_admin | `requireConsoleAdmin` | `super_admin` at `aal2`, console host only | non-GET checked |
| machine | `requireMachine` | the named system, signed | not applicable |

Unlisted means guarded: a new function with no wrapper is a bug the static test finds.

## 6. Status codes and bodies

| Status | Body | When |
|---|---|---|
| 200 and the handler's own codes | handler's | All checks passed |
| 401 | `{"error":"unauthorized"}` | No or malformed Bearer, token not verified, claim mismatch, anonymous user, signed-out or dead session (RPC false), failed `getUser` on Approve |
| 403 | `{"error":"forbidden"}` | Foreign or missing Origin on a write; no profile, wrong role or lookup error (all identical) |
| 403 | `{"error":"forbidden","code":"mfa_required"}` | Console, valid token, not `aal2`: the page sends the person to the TOTP screen |
| 403 | `{"error":"forbidden","code":"session_too_old"}` | Console, `super_admin`, primary sign-in over 12 h |
| 403 | `{"error":"forbidden","code":"fresh_mfa_required"}` | Approve, `super_admin`, TOTP older than 5 min |
| 404 | `{"error":"not_found"}` | Console disabled, or request host is not the console's own host |
| 405 | `{"error":"method_not_allowed"}` | Wrong method on a route that fixes its method |
| 429 | handler or Netlify | Rate limit |
| 500 | `{"error":"server_error"}` | Missing `SUPABASE_URL` or publishable key, key starting `sb_secret_`, unreadable hook secret. Logged by name, never value |

All guard responses carry `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and, on the console, `X-Robots-Tag: noindex` (A50, one helper in `netlify/lib/console/`). No function sets CORS headers (A18). Logs hold status and request id only: never tokens, headers, codes or emails.

## 7. Public endpoints and machine endpoints (the only exceptions)

| Endpoint | Site | Class | Why it needs no token | Conditions |
|---|---|---|---|---|
| `POST /api/chat` | main | public | The landing page helper; visitors have no account (decision 5). The only public Claude endpoint | Own Origin check, `config.rateLimit`, input caps, no client-supplied assistant turns, its own Anthropic key and spend limit. Owner: api-integration-expert |
| `GET /api/public-config` | main | public | Returns the Supabase URL and publishable key to the static app (both public by design). Skip it if the architect picks a committed config file **(open: does this endpoint exist or is it a file?)** | GET only; exactly `{ supabaseUrl, publishableKey }`; reads exactly two env vars; refuses a key starting `sb_secret_` with 500; `no-store` |
| `GET /api/console/config` | console | public | Same payload for the console page before sign-in | As above, plus 404 unless the host check and `CONSOLE_ENABLED` pass (review 17.4). The CSP's exact `connect-src` host is the backstop |

Machine endpoints (never user tokens):

| Endpoint | Check |
|---|---|
| `POST /api/hooks/*` (Supabase to Netlify) | HMAC (section 4.4) |
| `POST /api/stripe-webhook` | Stripe signature |
| Scheduled functions | Netlify scheduler, no HTTP user |

Every other function is `requireUser` or `requireConsoleAdmin`. Adding to either table needs security-expert's agreement. Spend-capable endpoints that are public (only `/api/chat`) carry limits in code.

## 8. Environment variables per site

The guard reads only the rows marked guard. Full table: review section 16. Everything secret has a **Production-context value only** (A48); set `NPM_FLAGS=--ignore-scripts` on both sites.

| Variable | Secret? | Main | Console | Read by |
|---|---|---|---|---|
| `SUPABASE_URL` | no | yes | yes | guard (user, console, config) |
| `SUPABASE_PUBLISHABLE_KEY` | no, public by design | yes | yes | guard (user, console, config) |
| `URL`, `CONTEXT` | no, set by Netlify | provided | provided | guard (Origin list, host check) |
| `CONSOLE_ENABLED` | no | unset | `"true"` | guard (console, console config) |
| `CONSOLE_ADMIN_USER_IDS` | no (integrity matters) | none | optional, only if the owner adopts A33 | guard (console). Not in the example guard yet |
| `SUPABASE_HOOK_SECRET` (name to confirm) | yes | only if the owner accepts ADR 0002 section 8a | none | `requireMachine` |
| `STRIPE_WEBHOOK_SECRET` | yes | with the Stripe work | none | the webhook (not mine) |
| `ANTHROPIC_API_KEY` | yes | its own key and spend limit (`/api/chat`) | a different key and spend limit | not the guard |
| `CONSOLE_GITHUB_TOKEN` | yes | **never** | yes | not the guard |
| `NETLIFY_BUILD_HOOK_URL` | yes | none | optional | not the guard |

Never set on either site: `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, any `sb_secret_` value, the legacy JWT secret, `SUPABASE_ANON_KEY` (replaced by the publishable key), `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`. Google's client secret and the CAPTCHA secret live only in the Supabase dashboard; the Resend key for Supabase's own mail lives only there too (`docs/auth/smtp-and-email-templates.md`). The guard test records every env read; for user and console routes it must show only the first five rows.

**(unverified)** what `URL` holds when a custom domain is set (Netlify documents it as the site's primary URL), and whether `new URL(req.url).host` equals the public host behind Netlify's edge. T-KILL-3 and a deploy check settle both; the rule stays either way.

## 9. Tests this note requires

Deny paths first, then allow, in `tests/auth/**` with `node --test` and mocks: no token, malformed, cookie-only, query-only, body-only, expired, wrong `iss`, wrong `aud`, anon role, anonymous user, no profile (same 403 as wrong role), foreign Origin, wrong host (404), `CONSOLE_ENABLED` unset (404), aal1 (403 `mfa_required`, even for a plain user), sign-in older than 12 h, signed-out session (401), stale TOTP, failed `getUser`; then allow. Every guarded route has a 401, a 403 and a 200 test. Static: T-GUARD-1 and T-GUARD-2. Env-read recorder with a dummy secret present.

Unverified on real Supabase, for qa-engineer on a test project: `amr` shape (`method`, `timestamp`), whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a definer function can read `auth.sessions` (T-SESS-1), whether `getUser` rejects a signed-out session (T-TOK-4), whether `updateUser({ password })` is refused at `aal1` for an account with a verified factor (T-MFA-5), the `{{ .RedirectTo }}` behaviour (T-OAUTH-4), refusal of an unlisted redirect (T-OAUTH-2).
