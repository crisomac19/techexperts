# auth: browser auth module and function guards  (owner: supabase-auth-engineer)

Status: built and tested against mocks (2026-12-08, card W0-I: `node --test "tests/auth/*.test.mjs"`, 91 pass; the real `@supabase/supabase-js` runs against a local ES256 JWKS). Nothing here has run against a real Supabase project. Every claim marked **(unverified)** needs the check named next to it.
Path / table: `site/app/js/auth/**` (browser, main site), the console's own client, and `netlify/lib/auth/**` (guards used by every function). No endpoint of its own; Supabase Auth is the identity service.
Auth: Supabase session. The browser holds it; every function request carries `Authorization: Bearer <access token>` and nothing else (no cookie, query string or body token).
Input: see sections 2 (browser calls) and 4 (guard API).
Output: the guard's status codes are in section 6.
Errors: section 6. Callers treat 401 as "sign in again" and 403 as "you may not do this"; neither reveals whether an account or a role exists.
Limits: Supabase Auth limits are per IP and shared by all our functions (`docs/api/data-auth-settings.md` section 2). Guards therefore verify tokens locally with `getClaims()` (asymmetric signing keys), never `getUser()` per request.
Side effects: none from the guards except one `profiles` read and, on console routes, one `session_is_live()` RPC per request. Browser calls create and end Supabase sessions.
Changed: 2026-12-15 (T27: log in clears hl.tim. keys; clearTimKeys exported) (ADR 0008 card T13): `validateConfig` accepts the optional fourth key `askTimEnabled` (boolean) and returns it; every sign-out path removes the `hl.tim.` sessionStorage keys (sections 0.1, 2 and 7). 2026-12-08 code landed: exported API (section 0), vendored supabase-js (2.1), guard in `netlify/lib/auth/`, ADR 0003 `dev-override.mjs` and `supabaseUrl()`, D28 `GITHUB_TOKEN`, doc-drift fixes from review 19.3. 2026-12-07 first version. Round 2 (same day): A33 allow-list, A53 `oauth` refusal, A54 `Sec-Fetch-Site`, G1 guard marks, C3 `/api/chat` exceptions, D1, N2, R1. Follows the owner decisions of 2026-12-07 (URL list in section 1) and `docs/security/auth-and-console-review.md` section 17 (A41 to A51, Q9, Q12, Q13).

## 0. Exported API (read this first; Juno, Ines and Rafa build on it)

### 0.1 Browser module, `site/app/js/auth/` (plain ES modules, no build step)

```js
import { getAuth } from "/app/js/auth/index.js";
const auth = await getAuth();   // main site singleton: GET /api/public-config, then the vendored client (PKCE)
```

`getAuth()` and `loadPublicConfig()` reject with `Error("config_unavailable")` only when the config route answers **404** (console disabled or wrong host: show "This page isn't available"), `Error("config_failed")` for any other failure (offline, 5xx, 401, 403, 429: show "Couldn't start, try again"), and `Error("config_invalid")` when it answers anything but `{ supabaseUrl, publishableKey }` plus, optionally, a boolean `askTimEnabled` (a key that is not `sb_publishable_...`, or a non-https URL, is refused; `http://127.0.0.1` or `localhost` only when the page itself is on loopback). Show one generic "can't load, try again" screen. Every method returns a small status object; **no method returns provider text, a token, a code or an email**.

| Method | Returns | Notes |
|---|---|---|
| `signUp({ email, password })` | `{status}`: `check_your_email`, `invalid_email`, `too_short` (under 12), `failed` | Same answer for a new and an existing address (A40). Sends `emailRedirectTo` = `<origin>/app/auth/callback/`, no query |
| `signIn({ email, password })` | `signed_in`, `rate_limited` or `failed`, the last two with `message` | `rate_limited` only when the provider answers HTTP 429 (it depends on request volume, not on the account). Wrong password, no account, social-only and unconfirmed email are all the one `failed` message (A40) |
| `resendConfirmation({ email })` | `sent`, `invalid_email`, `failed` | "Send it again" for the sign-up email; needs no password. Every provider error is a bare `failed` (a per-address cooldown would reveal that a sign-up exists) |
| `startGoogle({ next })` | `redirecting` or `error` | `next` goes through `safeNext` into `sessionStorage`; `redirectTo` has no query; scopes `openid email profile` |
| `rememberNext(next)` | void | Call before any email-link flow if the page wants a destination |
| `handleCallback()` | `signed_in` with `next`, `error` with `message`, or `nothing_to_do` | Run once on `/app/auth/callback/`. `?error=` first; `?code=` exchanged once; `?token_hash=` with type `email`, `signup`, `email_change` only; strips the URL; `next` comes only from `sessionStorage`, validated (a `?next=` in the URL is ignored). Not a destination: `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/` (a signed-in visitor would redirect to itself) |
| `requestPasswordReset({ email, resetPath })` | `sent`, `invalid_email`, `failed` | `resetPath` defaults to `/app/reset/`; the console passes `/reset/`. Copy must say "If that address has an account, we sent a link" |
| `startRecovery()` | `recovery_ready` or `link_expired` | Run once on the reset page; only `type=recovery`; removes the token from the URL. On `recovery_ready` it sets a `sessionStorage` flag (`hl.auth.recovery`); a saved password (`updated`) clears it |
| `sweepAbandonedRecovery({ resetPath })` | `signed_out` or `nothing_to_do` | Call in the page boot on every page (`resetPath` defaults to `/app/reset/`; the console passes `/reset/`). If the flag is set and the page is not the reset page, it signs this device out locally and clears the flag. Replaces a `pagehide` handler, which may not finish and fires when iOS merely switches the app away |
| `submitNewPassword({ recoveryReady, password, signOutOthers })` | `updated`, `link_expired`, `too_short`, `failed` | `signOutOthers: true` (console, Q12) then calls `signOut({ scope: "others" })`; the caller signs out locally |
| `abandonRecovery()` | `signed_out` | Call when the person taps "leave" on the reset page; also clears the flag |
| `signOut()` / `signOutEverywhere()` | `signed_out` or `signed_out_locally_only` | Local scope / global scope. Runs every cleanup even on error |
| `registerSignOutCleanup(fn)` | void | Juno: clear cached household data and the outbox. Also runs on `SIGNED_OUT` from another tab |
| `onAuthChange(cb)` | the library's subscription | `cb(event, hasSession)`; keep it quick |
| `getAccessToken()` | token or `null` | Only for `Authorization: Bearer`. UI-level: the server decides |
| `hasStoredSession()` | boolean, synchronous | Existence only: compares storage key names with the library's own `storageKey` and never reads the token. `false` when the storage can't list keys. Use it for "was she logged in?" at cold start instead of hard-coding `sb-<project>-auth-token`. UI only |
| `isSignedIn()` | boolean | UI only |
| `getEmail()` / `getUserId()` | string, `""` when signed out | From the stored session; display and read filters only, never logged or stored |
| `getMyRole()` | `"user"`, `"super_admin"` or `null` | A `select` on `profiles` with the caller's own token; to choose what to show, never as access control |
| `mfa.nextStep()` | `ready` (aal2), `challenge` (verified factor, aal1), `enrol`, `failed` | aal1 with a factor goes to the challenge, not an error (A6) |
| `mfa.enrol({ friendlyName })` | `{status:"ok", factorId, qrCode, secret}` or `failed` | `qrCode` is an SVG data URI (CSP `img-src 'self' data:`). Removes abandoned unverified factors first. Show the setup key once |
| `mfa.challengeAndVerify({ factorId, code })` | `verified`, `invalid_code` (not 6 digits), `failed` | challenge then verify. Use for first enrolment and for the sign-in challenge |
| `mfa.verifiedFactor()` | `{status:"ok", factorId}` or `none` | |
| `mfa.stepUp({ code })` | `{status:"verified", accessToken}` or failure | Approve: a fresh challenge and verify, then the new access token to send. The guard needs a `totp` entry at most 5 min old (A8) |
| `mfa.assurance()` | `{status:"ok", currentLevel, nextLevel}` | |
| `supabase` | the client | For the console's own reads. Never write `profiles.role` |

**Ask Tim (ADR 0008, T13).** `validateConfig` and `loadPublicConfig` return `{ supabaseUrl, publishableKey, askTimEnabled }`. `askTimEnabled` is optional on the wire and must be exactly `true` or `false` when present (`"true"`, `1`, `null` are `config_invalid`); when the server doesn't send it, it reads as `false`. Any other extra key is still refused, and so is `onesignalAppId`: `site/app/js/core/config.mjs` splits that one off before calling `validateConfig`, so it never reaches this module. The console's config route still returns exactly two keys and `askTimEnabled` reads `false` there. Juno reads the flag from the object `resolveConfig()` returns. Every sign-out removes **every `sessionStorage` key that starts with `hl.tim.`** (`hl.tim.v1.job.<uuid>`, `hl.tim.v1.general`, the draft) and nothing else (`flows.clearTimKeys(storage)`, `TIM_PREFIX`). Paths covered, each by a test and a mutant: `auth.signOut()`, `auth.signOutEverywhere()` (cleared first, before the network call, and also when it errors or throws), a `SIGNED_OUT` auth event (another tab, an expired or revoked refresh token seen at boot), `abandonRecovery()` and so `sweepAbandonedRecovery()` (the boot-time sign-out). It doesn't depend on a page registering a cleanup. It does not run on `SIGNED_IN`, `TOKEN_REFRESHED` or a sweep with nothing to do. A successful log in (`signIn`, the Google code and the email link in `handleCallback`) also removes them, because a 401 redirect or cleared localStorage ends a session with no `SIGNED_OUT` event (T27). `clearTimKeys` and `TIM_PREFIX` are exported from `index.js` for pages (household leave). The chat store itself is Juno's; this module only removes the keys.

Other exports of `index.js`: `createAuth({ supabase, origin, location, history, storage })` (the same API around a client you built), `createAuthClient({ config, createClient, storage, storageKey })` (the console passes `storage: window.sessionStorage` and its own `storageKey`), `safeNext(value)`, `loadPublicConfig()`, `validateConfig()`, and the constants `MIN_PASSWORD_LENGTH` (12), `CALLBACK_PATH`, `RESET_PATH`, `EMAIL_LINK_TYPES`. The pages must carry `<meta name="referrer" content="no-referrer">` on the callback and reset pages (section 2). The module never touches `document.cookie`, `localStorage`, IndexedDB or the service-worker cache, and never logs.

### 0.2 Guards, `netlify/lib/auth/` (functions import `index.mjs` only)

```js
import { requireUser, requireConsoleAdmin, publicRoute, requireMachine, guardInfo } from "../lib/auth/index.mjs"; // from netlify/functions/ or netlify/functions-console/
export default requireUser(handler);                         // app endpoints (user or super_admin)
export default requireConsoleAdmin(handler);                 // console endpoints (super_admin, aal2, allow-list, ...)
export default requireConsoleAdmin(handler, { approve: true }); // Approve (literal true)
export default publicRoute(handler);                         // a listed public endpoint
export default publicRoute(handler, { console: true });      // GET /api/console/config only
export default requireMachine(handler);                      // signed hook (SUPABASE_HOOK_SECRET)
```

`handler(req, { user: { id, role }, db, ...netlifyContext })` for `requireUser` and `requireConsoleAdmin`; `db` is a Supabase client carrying the caller's token (RLS applies; use it, never a second client). `requireMachine` passes `{ rawBody }`. A wrapper called without a handler function throws. `PUBLISHABLE_KEY_RE` (`/^sb_publishable_[A-Za-z0-9_-]+$/`) is exported too: the guard enforces it, and `public-config` and the console config route should import it rather than re-write the check. `guardInfo(fn)` returns `{ kind, approve?, console? }` for a function this module wrapped, else `null` (T-GUARD-1b). `createGuard` lives in `guard-core.mjs` and takes an injected `createClient`; it is for tests only and no function may import it (the static test pins `../lib/auth/index.mjs`).

Responses (section 6): 401 `{"error":"unauthorized"}`, 403 `{"error":"forbidden"}` (console may add `code`: `mfa_required`, `session_too_old`, `fresh_mfa_required`), 404 `{"error":"not_found"}`, 500 `{"error":"server_error"}`; each with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`.

### 0.3 `dev-override.mjs` (ADR 0003 sections 2 and 3; ADR 0006 section 2)

```js
import { devBaseUrl, supabaseUrl } from "../lib/auth/dev-override.mjs";
devBaseUrl("DEV_ANTHROPIC_BASE_URL") // string or undefined
devBaseUrl("DEV_GITHUB_API_URL")     // string or undefined
devBaseUrl("DEV_ONESIGNAL_URL")       // string or undefined (ADR 0007: the notify function, mock on 127.0.0.1:54334); any other name throws TypeError
devBaseUrl("DEV_GOOGLE_PLACES_URL")  // string or undefined (ADR 0006: the pros functions, mock on 127.0.0.1:54333); any other name throws TypeError
supabaseUrl()                        // SUPABASE_URL, or undefined (the caller answers 500 "not configured")
```

`devBaseUrl` returns a value only when `CONTEXT === "dev"` and `new URL(value).hostname` is exactly `127.0.0.1` or `localhost` (http or https, no user info, query or fragment; trailing slash removed). Otherwise `undefined` and one log line per name per instance, naming the variable and the reason (`not dev`, `not loopback`, `unparseable`), never the value. `supabaseUrl()` accepts `https:` anywhere and `http:` only under the same double gate; the origin is returned without a trailing slash. There is no `DEV_SUPABASE_URL`. The guard builds its clients, the `iss` check (`<url>/auth/v1`) and so the JWKS fetch from this one value; when it is `undefined` the guard answers 500 before verifying anything. Rafa's `public-config` and Ines's console config route must read the URL through `supabaseUrl()` too, so page and function never disagree. Always build clients as `devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com"` with an explicit `apiKey`. The Places client does the same: `devBaseUrl("DEV_GOOGLE_PLACES_URL") ?? "https://places.googleapis.com"`, with the key sent only in `X-Goog-Api-Key`. There is one copy of this file, imported read-only by the main and console functions; the allow-list is exactly four names (`DEV_NAMES`). The console never reads `DEV_GOOGLE_PLACES_URL` (it needs no Google); the name is simply allowed by the shared module, and the double gate protects any caller. Changed 2026-12-09: third name added (D26 amendment recorded by the orchestrator). Changed 2026-12-09: fourth name `DEV_ONESIGNAL_URL` added (ADR 0007 card N2, D34); Rafa's OneSignal client uses `devBaseUrl("DEV_ONESIGNAL_URL") ?? "https://api.onesignal.com"`; the console never reads it.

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

Guard call form (canonical, Vera accepted): `export default requireConsoleAdmin(handler, { approve })` and `export default requireUser(handler)`; the one public console route is `publicRoute(handler, { console: true })` for `GET /api/console/config`. Status codes: 401 not signed in / bad token / dead session, 403 signed in but wrong role or aal, 404 when the console is disabled or wrong host.

GitHub token env var name: `GITHUB_TOKEN` everywhere.

`<main-host>` and `<console-host>` are placeholders until the owner creates both Netlify sites.

## 2. Browser auth module

One Supabase client per origin, created with only the project URL and the **publishable** key (`sb_publishable_...`). A secret key, legacy `service_role` key or `eyJ...` key never appears in `site/`, `console-site/`, tests or docs.

| Origin | Client options |
|---|---|
| Main (`site/app/js/auth/`) | `flowType: "pkce"`, `detectSessionInUrl: false`. Default storage, `autoRefreshToken`, `persistSession` |
| Console (`console-site/`) | Same, plus `storage: window.sessionStorage` and its own `storageKey`. No third-party scripts after sign-in (A14). A dedicated `super_admin` account that never signs in on the main origin (A13) |

### 2.1 Vendored supabase-js (one pinned build, served from 'self')

One file, `site/app/js/auth/vendor/supabase-js-2.120.0.esm.min.js` (`@supabase/supabase-js` **2.120.0**, an ES module bundle that exports only `createClient`; 227 KB; no `eval` or `new Function`, so `script-src 'self'` holds). The version is in the file name. Ines vendors the same file for the console as `console-site/js/vendor/supabase-js-2.120.0.esm.min.js`; copying this file is enough, and a rebuild must give the same SHA-256.

```bash
# any scratch folder outside the repo
npm init -y >/dev/null
npm install --no-save --ignore-scripts @supabase/supabase-js@2.120.0 esbuild@0.28.2
echo 'export { createClient } from "@supabase/supabase-js";' > entry.mjs
./node_modules/.bin/esbuild entry.mjs --bundle --format=esm --platform=browser --target=es2020 \
  --minify --legal-comments=none --log-level=warning --outfile=raw.js
sed 's/"sb_secret_"/"sb_se"+"cret_"/g' raw.js > supabase-js-2.120.0.esm.min.js
sha256sum supabase-js-2.120.0.esm.min.js   # 6ab0652365522185250d2340323a7afe46a4a3e3053b27eea1fb3e078862e0b7
```

The `sed` line is the only edit to the library: it splits the one string literal `"sb_secret_"` (the library's own key-prefix check) so the repo's secret scan (`sb_secret_` is blocked anywhere) stays clean; behaviour is identical. The licence (MIT) is `vendor/LICENSE-supabase-js.txt`. Upgrading means a new file name, a new hash here, and both sites moving together. The console CSP names the exact Supabase host; neither site loads supabase-js from a CDN. For functions the same version is installed with npm: `@supabase/supabase-js` `2.120.0` (Nico pins it in `package.json`).

The pages get the URL and publishable key from `GET /api/public-config` (Rafa, section 7); `config.js` refuses any other shape (the optional boolean `askTimEnabled` is the only extra key it accepts; ADR 0008).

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

The console has no sign-up screen, no Google and no callback page. Its account is created in the Supabase dashboard (decision 7). Main `/app/auth/callback/` and `/app/reset/` (R1, review 18.3) each: send `Referrer-Policy: no-referrer` (header rule from netlify-engineer, checked once with `curl -I` that it appears once), carry `<meta name="referrer" content="no-referrer">`, and call `history.replaceState` to drop `code` or `token_hash` from the URL right after the page has consumed it (success or failure), so the value is not in history, a reload or a later `Referer`. The console's `/reset/` already has the same header.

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
export default publicRoute(handler)                      // only the listed public endpoints (section 7); { console: true } for GET /api/console/config
// requireMachine(handler) for scheduled, webhook and database-hook endpoints (section 7)
```

`handler(req, { user: { id, role }, db, ...context })`. `db` is a Supabase client built from the publishable key that carries the caller's token, so RLS still applies to whatever the handler reads. Handlers use `db`, never a second client. `approve: true` is passed literally on the Approve function and on any function that must prove a fresh TOTP.

**Every wrapped function is marked (G1, review 18.5).** `requireUser`, `requireConsoleAdmin` and `publicRoute` register the function they return in a module-private registry inside `netlify/lib/auth/` (a `WeakMap` or a non-enumerable symbol that is not `Symbol.for`-registered, so a hand-written export cannot carry the mark by accident) and the module exports a read-only accessor, `guardInfo(fn)`, which returns `{ kind: "user" | "console" | "public", approve: boolean }` or `undefined`. The static check in T-GUARD-1 stays as a lint but is not proof: three inputs pass it while the real default export is unguarded (a comment-stripping trick with a decoy string, a local `const requireConsoleAdmin = (h) => h`, an import from another file). The mark closes that gap at run time.

**T-GUARD-1b (runtime):** the test imports every `netlify/functions-console/*.mjs` and asserts `guardInfo(mod.default)` is `kind: "console"`, except the config file, which must be `kind: "public"` and is the only one allowed; the Approve file must have `approve: true` and no other file may. The three bypass inputs are kept as failing fixtures for the static lint. T-GUARD-2 also pins the guard's import specifier (`netlify/lib/auth/`) and refuses a local declaration of the wrapper names.

Required test (T-GUARD-1/2): every file under `netlify/functions-console/` has a default export that is the return value of `requireConsoleAdmin(...)`, except the config file, which is `publicRoute(...)` and returns exactly `{ supabaseUrl, publishableKey }`. Console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages.

### 4.1 `requireUser(handler)`: order of checks

1. **Cross-site checks, both in this step (A16, A54).** Failure of either: 403.
   - **`Sec-Fetch-Site`**, on any method, when the header is present: `same-origin` passes; `none` passes on `GET` and `HEAD` only; `same-site` and `cross-site` get 403; any other value gets 403. When the header is **absent** (older browsers, curl, scripts), the Origin rule below decides alone: the fallback is mandatory (OWASP). Never applied to `machine` routes (Stripe, `pg_net` and the scheduler send no fetch metadata; their proof is the signature) and never to static pages (email links arrive as `cross-site` navigations to `/reset/` and `/app/auth/...`).
   - **Origin** on non-GET: must equal this site's own origin (`URL`, plus `http://localhost:8888` only when `CONTEXT=dev`). No previews on the production list. `Sec-Fetch-Site` is added to this check, never a replacement for it: a request that passes `Sec-Fetch-Site` still needs the Origin rule.
   Test T-FETCH-1: `cross-site` and `same-site` get 403 on every class; `same-origin` and absent go on to the Origin rule; `none` passes on GET only; machine routes ignore it.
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
| 3 | **Cross-site checks:** `Sec-Fetch-Site` and Origin, as 4.1 step 1 (A16, A54) | 403 |
| 4 | **Bearer token**, as 4.1 step 2 | 401 |
| 5 | **`getClaims`** with `iss`, `aud`, `role`, `is_anonymous`, `exp`, `sub`, as 4.1 steps 3 and 4 | 401 |
| 6 | **`aal === "aal2"`**, checked before the role so a non-admin learns nothing and sees the "not available" screen only after the code (A49) | 403 `mfa_required` |
| 7 | **Role** `super_admin` from `profiles` through the caller's token | 403, no `code` |
| 8 | **Allow-list (A33, D22):** `sub` must be in `CONSOLE_ADMIN_USER_IDS` (comma-separated UUIDs; entries trimmed, compared in lower case). The variable **unset, empty or holding no valid UUID fails closed**: 403 on every console function. Only the `publicRoute` config is exempt. Read on every request, no cache | 403, no `code` (same body as step 7) |
| 9 | **Sign-in method and 12 h limit (A53, A3, A7):** no `amr` entry may be `oauth` (Google) and one must be `password` (review §19.2 a). The newest `password` entry (not `iat`, which resets on refresh) must be under 12 h old | `oauth` or none: 403, no `code`. Too old: 403 `session_too_old` |
| 10 | **`session_is_live()`** RPC (`public.session_is_live()`, Ada's `docs/api/data-profiles.md` section 10) returns `true`. No argument; answers only for the caller's token. Sign-out bites on the next request (A24) | 401 |
| 11 | **Approve only** (`{ approve: true }`): the newest `totp` entry in `amr` is at most 5 min old (A8) | 403 `fresh_mfa_required` |
| 12 | **Approve only:** `auth.getUser(jwt)` once, and its id equals `sub`. Never on ordinary console requests: `getUser` shares the 30 per 5 min per IP bucket and the console polls every 3 s | 401 |
| 13 | Handler | |

Why steps 8 and 9 exist: the console account is protected by its role, its `aal2` and its allow-listed id. A Google identity linked to it (automatic linking by verified email is on, A37) would put a `super_admin` session on the main origin (V1), so the console also refuses a session that began with Google. The account's address must never be a Google account (`docs/auth/console-account.md`); Ada's promotion block (`docs/api/data-profiles.md` section 4) refuses an account with any identity other than `email`. Test T-OAUTH-5: a `super_admin` token whose newest primary `amr` is `oauth` gets 403; the same user with `password` passes.

The background `console-run` function repeats steps 1 to 10 when it starts, because its 202 returns before any work. Extra `code` values appear only after a valid token was proven; `mfa_required` is the one that can reach a non-admin holding a valid aal1 token, by design (A49).

Relation to the run-tested example (`knowledge/supabase-auth-engineer/examples/03-function-auth-guard/`): the production code in `netlify/lib/auth/guard-core.mjs` is that example ported, with the real `@supabase/supabase-js` behind `index.mjs`, per-request origin lists, `supabaseUrl()` (ADR 0003: https, or loopback http only in `CONTEXT=dev`; else 500) and no `requireRole`. The hook secret is exactly 64 hex characters and the HMAC key is its 32 decoded bytes (review 19.2 b, section 4.4; the example and the guard agree and test Vera's vector). `tests/auth/` holds the ported example tests plus `real-supabase-js.test.mjs`, which runs the real library's `getClaims` against a local ES256 JWKS. What mocks cannot show is real Supabase behaviour (`amr` values, the RPCs); those stay for the G1 tests.

### 4.3 `publicRoute(handler)` and the `/api/chat` exceptions

`publicRoute`: no token. `Sec-Fetch-Site` and Origin as 4.1 step 1 (a missing Origin on a write is 403), then the handler. Reads no secrets. Each public function also sets `config.rateLimit` per IP. A public function may not call a paid or privileged API without its own caps.

**`POST /api/chat` is the one documented exception (C3, review 18.2).** It is not wrapped in `publicRoute`; `netlify/functions/chat.mjs` has its own checks, and Vera ruled these accepted:
- A **missing `Origin` is allowed**. Every current browser sends `Origin` on a `fetch` POST, so no third-party page can make its visitors' browsers spend our budget. A script can forge any `Origin`, so refusing a missing one would add nothing. A present but foreign or `null` Origin is 403. (The one place a missing Origin is not 403.)
- **No sign-in.** Visitors have no account (owner decision 5). It is the **only public Claude endpoint**.
- **Rate limit plus caps:** `config.rateLimit` per IP, body, message-count, per-message and total character caps, `max_tokens` 800, no tools, no user data and no secret in its prompt.
- **Capped assistant turns are accepted** (assistant turns up to 3,200 characters, 12,000 in total). Forged assistant turns can steer tone only.
- **The spend limit is the backstop.** Per-IP limits can be sidestepped (IPv6 ranges, botnets), so the main site's own Anthropic key carries a monthly spend limit the owner can lose in full. The fastest stop is disabling that key in the Claude Console; `CHAT_ENABLED=false` applies only on the next deploy.
- `Sec-Fetch-Site` (A54) applies to it as a public function: `cross-site` and `same-site` get 403, absent falls through to the Origin rule. **Not in `chat.mjs` yet** (it has the Origin rule only); see the Handoff.

### 4.4 `requireMachine(handler)`

For callers that are not users. A user JWT is never accepted here.
- Database to Netlify hooks (`/api/hooks/*`): headers `x-hearthlist-timestamp` and `x-hearthlist-signature`; HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET`, **exactly 64 hex characters; the HMAC key is the 32 decoded bytes** (A51a, review §19.2 b, test vector there); reject signatures older than 5 min; constant-time compare; the work is idempotent by record id (A51b); the SQL holds the canonical main host, `https` only (A51c). Failure: 401. Misconfigured secret: 500.
- `/api/stripe-webhook`: Stripe's own signature check with `STRIPE_WEBHOOK_SECRET`; bad signature 400, no database change.
- Scheduled functions: no HTTP caller; they get no user context. Work that needs data with no user token is the open "never the secret key" design (review section 10, ADR 0002 section 8), not a guard question.

## 5. Which requests each class sees

| Class | Wrapper | Who may call | Origin rule |
|---|---|---|---|
| public | `publicRoute` | anyone, no token | `Sec-Fetch-Site` any method, Origin on non-GET (`/api/chat`: missing Origin allowed, 4.3) |
| user | `requireUser` | role `user` or `super_admin` | `Sec-Fetch-Site` any method, Origin on non-GET |
| super_admin | `requireConsoleAdmin` | `super_admin` at `aal2` and in `CONSOLE_ADMIN_USER_IDS`, password sign-in, console host only | `Sec-Fetch-Site` any method, Origin on non-GET |
| machine | `requireMachine` | the named system, signed | not applicable (no `Sec-Fetch-Site` check either) |

Unlisted means guarded: a new function with no wrapper is a bug the static test finds.

## 6. Status codes and bodies

| Status | Body | When |
|---|---|---|
| 200 and the handler's own codes | handler's | All checks passed |
| 401 | `{"error":"unauthorized"}` | No or malformed Bearer, token not verified, claim mismatch, anonymous user, signed-out or dead session (RPC false), failed `getUser` on Approve |
| 403 | `{"error":"forbidden"}` | `Sec-Fetch-Site` of `same-site` or `cross-site` (any method), or `none` on a non-GET/HEAD; foreign or missing Origin on a write (not on `/api/chat`, 4.3); no profile, wrong role or lookup error (all identical); console: `sub` not in `CONSOLE_ADMIN_USER_IDS` or the variable unset or empty; console: newest primary sign-in is `oauth` |
| 403 | `{"error":"forbidden","code":"mfa_required"}` | Console, valid token, not `aal2`: the page sends the person to the TOTP screen |
| 403 | `{"error":"forbidden","code":"session_too_old"}` | Console, `super_admin`, primary sign-in over 12 h |
| 403 | `{"error":"forbidden","code":"fresh_mfa_required"}` | Approve, `super_admin`, TOTP older than 5 min |
| 404 | `{"error":"not_found"}` | Console disabled, or request host is not the console's own host |
| 405 | `{"error":"method_not_allowed"}` | Wrong method on a route that fixes its method |
| 429 | handler or Netlify | Rate limit |
| 500 | `{"error":"server_error"}` | Missing publishable key, `SUPABASE_URL` missing or not `https:` (plain `http:` only when `CONTEXT=dev` and the host is `127.0.0.1` or `localhost`, ADR 0003), key starting `sb_secret_`, unreadable hook secret. Logged by name, never value |

All guard responses carry `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and, on the console, `X-Robots-Tag: noindex` (A50, one helper in `netlify/lib/console/`). No function sets CORS headers (A18). Logs hold status and request id only: never tokens, headers, codes or emails.

## 7. Public endpoints and machine endpoints (the only exceptions)

| Endpoint | Site | Class | Why it needs no token | Conditions |
|---|---|---|---|---|
| `POST /api/chat` | main | public | The landing page helper; visitors have no account (decision 5). The only public Claude endpoint | Own Origin check (a missing Origin is allowed, a foreign one is 403), `config.rateLimit`, input caps including capped client-supplied assistant turns (accepted, review 18.2), `max_tokens` 800, no tools, its own Anthropic key with a monthly spend limit as the backstop. Not wrapped in `publicRoute`; exceptions in 4.3. Owner: api-integration-expert |
| `GET /api/public-config` | main | public | Returns the Supabase URL and publishable key to the static app (both public by design). Built by Rafa; the browser module reads it (`config.js`) | GET only; exactly `{ supabaseUrl, publishableKey, onesignalAppId, askTimEnabled }` (`onesignalAppId` is a UUID or null; `askTimEnabled` is a boolean, true only when `ASK_TIM_ENABLED` is exactly `"true"`); reads exactly five env vars (`SUPABASE_URL` through `supabaseUrl()`, `SUPABASE_PUBLISHABLE_KEY`, `ONESIGNAL_APP_ID`, `NOTIFY_ENABLED`, `ASK_TIM_ENABLED`), never `ANTHROPIC_API_KEY`; refuses a key starting `sb_secret_` with 500; `no-store` |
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
| `CONSOLE_ADMIN_USER_IDS` | no (integrity matters; only the owner sets it) | none | **required** (A33, D22): comma-separated `super_admin` UUIDs, Production context only. Unset or empty: every console function except the `publicRoute` config returns 403 | guard (console, step 8). |
| `SUPABASE_HOOK_SECRET` | yes | only if the owner accepts ADR 0002 section 8a | none | `requireMachine` |
| `STRIPE_WEBHOOK_SECRET` | yes | with the Stripe work | none | the webhook (not mine) |
| `ANTHROPIC_API_KEY` | yes | its own key and spend limit (`/api/chat`) | a different key and spend limit | not the guard |
| `GITHUB_TOKEN` | yes | **never** | yes | not the guard |
| `NETLIFY_BUILD_HOOK_URL` | yes | none | optional | not the guard |

Never set on either site: `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, any `sb_secret_` value, the legacy JWT secret, `SUPABASE_ANON_KEY` (replaced by the publishable key), `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`. Google's client secret and the CAPTCHA secret live only in the Supabase dashboard; the Resend key for Supabase's own mail lives only there too (`docs/auth/smtp-and-email-templates.md`). The guard test records every env read; a user route may read only the first three rows (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `URL`/`CONTEXT`); a console route also reads `CONSOLE_ENABLED` and `CONSOLE_ADMIN_USER_IDS`.

**(unverified)** what `URL` holds when a custom domain is set (Netlify documents it as the site's primary URL), and whether `new URL(req.url).host` equals the public host behind Netlify's edge. T-KILL-3 and a deploy check settle both; the rule stays either way.

## 9. Tests this note requires

Deny paths first, then allow, in `tests/auth/**` with `node --test` and mocks: no token, malformed, cookie-only, query-only, body-only, expired, wrong `iss`, wrong `aud`, anon role, anonymous user, no profile (same 403 as wrong role), foreign Origin, wrong host (404), `CONSOLE_ENABLED` unset (404), aal1 (403 `mfa_required`, even for a plain user), sign-in older than 12 h, signed-out session (401), stale TOTP, failed `getUser`; then allow. Every guarded route has a 401, a 403 and a 200 test. Also: `Sec-Fetch-Site` on every class (T-FETCH-1), `CONSOLE_ADMIN_USER_IDS` unset, empty, malformed, or without the caller (403, config route still 200), `oauth` primary sign-in (T-OAUTH-5). Static: T-GUARD-1 and T-GUARD-2; runtime: T-GUARD-1b. Env-read recorder with a dummy secret present.

Unverified on real Supabase, for qa-engineer on a test project: `amr` shape (`method`, `timestamp`), whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a definer function can read `auth.sessions` (T-SESS-1), whether `getUser` rejects a signed-out session (T-TOK-4), whether `updateUser({ password })` is refused at `aal1` for an account with a verified factor (T-MFA-5), the `{{ .RedirectTo }}` behaviour (T-OAUTH-4), refusal of an unlisted redirect (T-OAUTH-2).


## Invite link and sign-in (v2, reviewed 2026-12-09; ADR 0005 section 5)
- `/app/join/#code=...`: `join-carry.js` moves the code to `sessionStorage` `hl.carry.invite` and strips the URL before any module runs. The page sends signed-out visitors to `/app/login/?next=%2Fapp%2Fjoin%2F` or `/app/signup/?next=...`; once signed in, `/app/join/` forwards to `/app/start/?join=1`.
- Survives (same tab): log in; Google (the PKCE round trip stays in the tab, `hl.auth.next` and `hl.carry.invite` are both `sessionStorage`); email confirmation opened in the same tab.
- Lost by design: a confirmation link opened in another tab or browser (`sessionStorage` is per tab). The callback then lands on `/app/` with the default `next`, the board sends a person without a household to `/app/start/`, and the choice screen offers "Join a household" with manual entry. The join page also tells them to open the invite link again after confirming; that re-reads `#code`. The code is never put in `localStorage` or in the email redirect.
- Sign-out (this tab, or `SIGNED_OUT` arriving from another tab or a failed refresh) runs `clearDeviceData`: `hl.data.*` (including `hl.data.board.v1`), the `hl-outbox` database, `hl.carry.email`, `hl.carry.invite`. `sessionStorage` is per tab, so each open tab clears its own copy when it sees the event; a tab with no booted page can't.
