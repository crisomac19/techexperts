# 0002 Supabase Auth with the publishable key only, a super_admin role read from the table, and the console on its own origin

Status: accepted
Date: 2026-12-07. Proposed, revised the same day to match the security review, then **accepted by the owner on 2026-12-07** with the answers in "Owner answers" below (console layout Option A, no Google on the console, §9 rows as recommended with row c held). **Amended 2026-12-07 (round 2)** and **2026-12-08 (Amendment 6, D28)**: see "Amendments" at the end; where they differ, the amendments win.
Deciders: owner (accepted), software-architect (author). Reviewed by security-expert: [docs/security/auth-and-console-review.md](../security/auth-and-console-review.md) (rulings A1–A51, vetoes V1–V9, tests §15 and §17.6; final review §17 approved this ADR with the changes now applied: A46, A49, A51, F7a, F7d). Verified by qa-engineer: [docs/qa/auth-design-verification.md](../qa/auth-design-verification.md) (I1, I2 fixed here). Other reviews: data-auth-engineer (schema), supabase-auth-engineer (auth flows and the guard), netlify-engineer (second site, Option A).

Rule numbers in brackets (A3, V1 …) point to the security review. Order of precedence: the owner's decisions, then the security review, then this ADR. A conflict found later is fixed in this file and reported to the orchestrator.

## Context

The owner asked (task T2, 2026-12-07) for:
- sign-up, log in, log out and forgot password with email and password, plus "Continue with Google";
- a `profiles` table with a `role` (default `user`) that users can read but never change;
- only `super_admin` may open the Agents page, chat with agents or Approve;
- **every Netlify Function checks the Supabase access token and the role on every request**;
- **only the project URL and the publishable key, never the secret key**.

Facts that bind the design:

- Static PWA on Netlify, Netlify Functions are the only server code, no other servers (D2). Netlify Free plan (D5). Supabase for auth, data and photos (D3). Approve commits straight to `main` (D6).
- D3's practice column said "the service-role key is used only in Netlify Functions". The Agent Console was gated by its own password and HMAC cookie (`docs/04-agent-console.md` §4). The owner's instruction replaces both.
- Keys: the publishable key "only reaches what Row Level Security allows"; the secret key "bypasses Row Level Security". A project needs no secret keys if nothing uses them ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)).
- `getClaims()` verifies a JWT locally against the project's JWKS when the project uses **asymmetric signing keys**. With the legacy shared secret it always calls the Auth server, like `getUser()`. The legacy JWT secret can also **mint** tokens for any role ([Signing keys](https://supabase.com/docs/guides/auth/signing-keys), review §6).
- `/auth/v1/user` (what `getUser()` calls) shares the **per-IP** bucket of 30 requests per 5 minutes. Every Netlify Function calls from Netlify's IPs, so `getUser()` on every request would rate-limit everyone together ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), updated 2026-10-26).
- Sessions: an access token (default 1 hour) plus a single-use refresh token that never expires. **On the Free plan sessions never expire on their own**; time-box and inactivity timeouts are Pro features. Sign-out deletes the session rows, but a locally verified token stays valid until `exp`. To reject a signed-out token, check that its `session_id` still exists in `auth.sessions` ([Sessions](https://supabase.com/docs/guides/auth/sessions), updated 2026-12-02).
- The JWT carries `aal` (`aal1`/`aal2`) and `amr`, a signed list of each sign-in method with its timestamp. `iat` is reset on every refresh, so it says nothing about when the person last proved who they are ([JWT fields](https://supabase.com/docs/guides/auth/jwt-fields), [MFA](https://supabase.com/docs/guides/auth/auth-mfa)).
- supabase-js keeps the session, refresh token included, in `localStorage` by default. Any script on the same origin can read it (review §3).
- The console's allow-list lets agents propose `site/app/**`, `site/assets/**` and `site/index.html` (`docs/04-agent-console.md` §7.2). On one shared origin, one approved diff or one XSS could read or drive the `super_admin` session and commit to `main` (review §3, finding N4).
- PKCE: supabase-js defaults to the implicit flow, so `flowType: 'pkce'` must be set. The code is single-use, valid 5 minutes, and useless without the verifier stored in the starting browser ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)). Email links can use a `token_hash` template with `verifyOtp()`, which works in any browser ([Passwords](https://supabase.com/docs/guides/auth/passwords)).
- Redirect URLs: Supabase recommends exact URLs in production; its Netlify wildcard example would accept any matching preview host ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)). An exact entry fails on a missing trailing slash, and the tempting fix is a wildcard (V5). The Free plan allows 2 projects.
- Email templates that build links from `{{ .SiteURL }}` always point at the Site URL, so a console password reset would open on the main origin (A47).
- Every Netlify deploy keeps a permanent URL that serves that deploy's functions with the env values it was deployed with, so unsetting a variable doesn't silence old deploys (A46).
- On the Free plan every environment variable is visible to the build, and a fork pull request's deploy preview runs the PR's own config and install scripts (A48).
- Auth email: the built-in sender allows 2 emails per hour and only to the team. Production needs custom SMTP ([Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)).
- Roles must not live in `user_metadata` (users can edit it) and a signup trigger must not copy authorization values from it ([Managing user data](https://supabase.com/docs/guides/auth/managing-user-data)).
- Ada's `docs/api/data-profiles.md` defines `public.profiles (id, role in ('user','super_admin'), created_at)` with select-own RLS, no client write grants, a trigger lock on `role`, the guarded promotion block (§4) and the liveness RPC `public.session_is_live()` (§10). Security approved both (review §17.4).

## Decision

**1. Sign-in methods.** We will use Supabase Auth from the browser with supabase-js, created with the project URL, the publishable key and `auth: { flowType: 'pkce' }` on both origins (A34). Supported:
- `signUp`, `signInWithPassword`, `signOut` (`signOut()` ends the Supabase session; no function issues its own session, A2);
- forgot password: `resetPasswordForEmail`, then `updateUser({ password })`;
- **main site only:** `signInWithOAuth({ provider: 'google' })`, scopes `openid email profile` only (A38). **The console has no Google sign-in** (owner, Q10).

Settings (supabase-auth-engineer documents the flows; data-auth-engineer keeps the dashboard checklist in `docs/api/data-auth-settings.md`):
- Email links use the `token_hash` template and `verifyOtp()`. **Every template builds its link from `{{ .RedirectTo }}`, never `{{ .SiteURL }}`**, and every `signUp`, `resetPasswordForEmail` and `signInWithOtp` call passes `emailRedirectTo`/`redirectTo` set to its own origin's exact page from §2, so a console reset lands on the console (A47). Auth email goes through custom SMTP on Resend.
- **Confirm email ON and Confirm phone ON** (the phone provider stays off), so sign-up doesn't reveal existing accounts. Uniform messages for sign-in failure and reset (A38, A40). Secure email change ON.
- Passwords: minimum 12 characters, no composition rules, paste allowed, secure password change and "require current password" ON. Leaked-password protection turns on with the move to Pro (A39, owner decision 8).
- CAPTCHA (hCaptcha or Turnstile) ON for sign-up, sign-in and reset before public launch; its secret lives only in the Supabase dashboard (review §9).
- Callback pages accept a `next` value only if it is a same-origin path (starts with `/`, not `//` or `/\`, no scheme), drop `?code=` and `?token_hash=` with `history.replaceState`, and send `Referrer-Policy: no-referrer` (A36).
- Automatic identity linking by verified email stays on; manual linking stays off (A37).

**2. Projects and exact URLs.** We will run **two Supabase projects** (A35, V5; owner decision 6), and we will use exactly these URLs, always with the trailing slash. This list is the single source; other docs copy it.

Main site `https://<main-host>`:

| Path | Purpose |
|---|---|
| `/app/login/`, `/app/signup/`, `/app/forgot/` | Sign-in screens |
| `/app/auth/callback/` | Google PKCE return (`?code=`) **and** email confirmation (`?token_hash=…&type=email`) |
| `/app/reset/` | Password recovery link (`?token_hash=…&type=recovery`), then set a new password |

There is no `/app/auth/confirm` and no `update-password` page.

Console site `https://<console-host>` (Option A, §6: the console sits at the root of its own host):

| Path | Purpose |
|---|---|
| `/` | The Agents page (static shell) |
| `/login/` | Sign-in document (the only one that may load CAPTCHA, A15) |
| `/forgot/` | Request a reset |
| `/reset/` | Recovery link (`?token_hash=…&type=recovery`), then TOTP, then a new password (Q12: order C2 → C4 → C1c), then `signOut({ scope: "others" })` |
| `/api/console/*` | Console functions, on this host only |

No console OAuth callback and no console Google origin.

Supabase settings:
- **Production project:** Site URL `https://<main-host>/app/`. Redirect allow-list, exact, nothing else: `https://<main-host>/app/auth/callback/`, `https://<main-host>/app/reset/`, `https://<console-host>/reset/`. Anonymous sign-ins disabled.
- **Preview and local project** (test data only, synthetic addresses): `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**`. Console previews are off, so no console pattern.
- **Region:** both projects in the same region as the Netlify Functions; the owner confirms the exact value in both dashboards.
- **Google Cloud OAuth client (production):** authorized JavaScript origin `https://<main-host>` only; redirect URI = the Supabase callback shown in the dashboard. The Google client secret lives only in the Supabase dashboard.

**3. Keys.** We will use only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), in the browser and in Functions.
- The project uses an **asymmetric signing key (ES256)**. A legacy project migrates before G1; then the legacy `anon` and `service_role` keys are disabled and the legacy JWT secret is revoked once old tokens expire (A22).
- No Supabase secret key, legacy `service_role` key, legacy JWT secret or imported signing key exists in the repo, the browser or any Netlify env var. The project has **no secret keys at all**. Local verification against a symmetric secret is forbidden (V4).
- **"Never" means never, anywhere** (owner decision 3): we will not use Supabase Edge Functions, because they are handed the secret key inside Supabase.

**4. Guards in `netlify/lib/auth/`** (owner: supabase-auth-engineer). Every function's default export is the return value of exactly one wrapper. The handler can't run unless the guard passes, so there is no return value to forget (review §17.4, F7a):

```js
export default requireUser(handler);                         // app functions, main site
export default requireConsoleAdmin(handler);                 // console functions
export default requireConsoleAdmin(handler, { approve: true }); // Approve, and the background run where it commits
export default publicRoute(handler);                         // listed public routes only (§8)
```

Each wrapper runs on every request, with no cross-request caching of identity or role. The token comes only from `Authorization: Bearer` (never a cookie, query string or body, A1).

**Status codes, one rule for every guard:**

| Status | When |
|---|---|
| **401** | Not signed in, missing or malformed token, failed verification or claims, dead session (liveness RPC false), failed `getUser` on Approve |
| **403** | Signed in but wrong role or wrong assurance: no `profiles` row, wrong role, a role lookup error (all three look identical), `aal1`, sign-in older than 12 h, stale TOTP on Approve, a foreign `Origin` on a write |
| **404** | Console only: `CONSOLE_ENABLED` is not `"true"`, or the request host is not the console's canonical host |
| **500** | Misconfiguration only (missing `SUPABASE_URL` or key, or a key starting `sb_secret_`); logged by name, never by value |

Bodies are `{"error":"unauthorized"}` and `{"error":"forbidden"}` with `Cache-Control: no-store`; a `code` (`mfa_required`, `session_too_old`, `fresh_mfa_required`) is added only as the guard below allows.

`requireUser(handler)`: **app functions** (A23):
1. Origin check on non-GET requests (403). Plus the `Sec-Fetch-Site` rule on every method (Amendment 3).
2. `getClaims(token)` on a client built from the publishable key. Require `iss === SUPABASE_URL + "/auth/v1"`, `aud === "authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, `exp` in the future, `sub` present (else 401).
3. Build a client that carries the caller's token and **query as the user**, so PostgREST checks the token again and RLS applies to every row. Read `profiles.role` through it (own row only); `user` or `super_admin` passes. No row, wrong role or any lookup error is a single **403**.
4. The handler runs with `{ user: { id, role }, db }` and uses `db`, so RLS keeps applying.

`requireConsoleAdmin(handler, { approve })`: **console functions** (A6–A9, A24, A25, A46, A49), in this order:
1. **Host check:** the request host equals the host of `process.env.URL` (`localhost:8888` only when `CONTEXT=dev`), else 404. Old deploy permalinks are dead (A46, V8).
2. **`CONSOLE_ENABLED === "true"`**, else 404 (A20, L4). Both checks sit inside the guard so no console function can forget them.
3. Origin check on non-GET requests: `Origin` equals the console's own `URL` (403). Plus the `Sec-Fetch-Site` rule on every method (Amendment 3).
4. Token and claims as in `requireUser` step 2 (401).
5. **`aal === "aal2"`**, checked **before** the role, so the server is role-blind until the second factor is proven: any `aal1` caller gets 403 `mfa_required` (A49).
6. Role `super_admin` read from `profiles` as the caller (never from a claim, `user_metadata`, `app_metadata` or the request), else 403.
7. If the owner adopts A33 (see "Owner answers"): the caller's UUID is also in `CONSOLE_ADMIN_USER_IDS`, else 403. **Adopted, fail closed: Amendment 1.**
8. The primary sign-in in `amr` (method `password` or `oauth`, as in the guard example; with Google off only `password` occurs on the console) is **under 12 hours old**, else 403 `session_too_old`. **Amendment 2 (as tightened by review §19.2 a):** no `amr` entry may be `oauth` and one must be `password`, else 403; the 12 h limit runs from the newest `password` entry. This is our absolute session limit, because the Free plan has none (A3, A7).
9. The **session-liveness RPC** `public.session_is_live()` (data-auth-engineer, `docs/api/data-profiles.md` §10) returns true, else 401. Sign-out takes effect on the next request.
10. **Approve only (`{ approve: true }`):** the newest `totp` entry in `amr` is **at most 5 minutes old** (else 403 `fresh_mfa_required`), and `getUser(token)` is called once (else 401). Approve is rare, so the per-IP bucket is safe.

The one unguarded console route is `GET /api/console/config`, wrapped in `publicRoute`: `GET` only (405 otherwise); the same host and `CONSOLE_ENABLED` checks first (404); it reads exactly `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, refuses a key starting `sb_secret_` (500), and returns exactly `{ supabaseUrl, publishableKey }` with `no-store` and no CORS headers. Test T-GUARD-1 allows this one file by name (review §17.4).

A 30-minute idle limit runs as a client-side timer on the console: no pointer, key, scroll or focus event for 30 minutes (polling doesn't count) calls `signOut({ scope: "local" })`, which also ends the session on the server. It is a *should*, not a gate (A4, Q17).

**5. Role source: the table, on every request; no hook claim.** We will read `profiles.role` from Postgres on every protected request and will not add a custom access token hook. A demotion takes effect on the next request; a broken hook would block every sign-in. A role claim may be added later for display only (A25). Cost: one indexed read through the Data API (unlimited on every plan) and one JWKS fetch per cold function instance.

**6. The console runs on its own Netlify site and origin, layout Option A (V1, A45; owner decision 2).** We will deploy the Agent Console as a **second Netlify site** from this repo, on its own `*.netlify.app` host (`<console-host>`, name chosen by the owner when creating the site):
- **Layout:** console pages live in `console-site/` (with its own `console-site/netlify.toml`: no build command, `publish = "console-site"`, `functions = "netlify/functions-console"`); console functions live in `netlify/functions-console/`. The main site keeps `site/` and `netlify/functions/` and **contains no console files at all**, so nothing needs blocking there. `netlify/lib/` stays shared; console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages (A43, T-GUARD-2).
- **URLs:** the console is at the root of its host (`https://<console-host>/`); the full list is in §2. `https://<main-host>/console/` returns 404 because the files don't exist there.
- **Its own env vars** (table in `docs/03-architecture.md` §6). `CONSOLE_ENABLED = "true"` is set **only** on the console site. `CONSOLE_GITHUB_TOKEN` (renamed `GITHUB_TOKEN`: Amendment 6) exists only on the console site. Each site has its own `ANTHROPIC_API_KEY` with its own spend limit. Every secret on both sites has a **Production-context value only**; Deploy Previews and Branch deploys stay unset, and both sites set `NPM_FLAGS=--ignore-scripts` (A48, V9). Console deploy previews are off.
- **A dedicated `super_admin` account**, created by the owner in the Supabase dashboard (no open sign-up on the console) and used only on the console origin. The owner uses a separate ordinary account for the household app, so the admin session never exists in the main origin's storage (A13). The app has no link to the console; the owner bookmarks it.
- **Client storage:** the console's supabase-js client uses `storage: window.sessionStorage`, its own `storageKey` and `flowType: 'pkce'` (A12a). With no Google on the console, the earlier `sessionStorage`-across-OAuth concern (T-OAUTH-3) no longer applies to it.
- **No third-party scripts** after sign-in. supabase-js is vendored and pinned under `console-site/vendor/`. CSP for the console: `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, with the **exact** project host (A14; `data:` is for the TOTP QR code). If CAPTCHA is used, its script loads only on `/login/`; the MFA challenge and everything after it run on `/`, a document whose CSP has no CAPTCHA host (A15).
- **Requests:** non-GET console requests must pass the Origin check (`Origin` equals the console site's own `URL`; `Sec-Fetch-Site: same-origin` checked too when present; widened to every method by Amendment 3). No console or app function sets CORS headers (A16, A18). Every console function response carries `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex` from one helper in `netlify/lib/console/` (A50).
- **Removed:** `POST /api/console/login` and `/logout`, `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, the HMAC cookie and `requireSession` (A1, review §1).
- **Emergency runbook, fastest first** (A21 as reordered in review §17): (1) set `role = 'user'` in the SQL editor (next request is refused); (2) revoke `CONSOLE_GITHUB_TOKEN` (now `GITHUB_TOKEN`: Amendment 6) at GitHub (instant, and covers old deploys); (3) unset `CONSOLE_ENABLED` on the console site and redeploy, then delete or lock old console deploys; (4) if a bad commit shipped, publish the main site's last good deploy, then revert in Git.

**7. MFA is required for `super_admin`** (A5–A11, V2). We will:
- require a verified **TOTP** factor on the `super_admin` account. No phone/SMS factors for it (SIM swap, cost);
- promote the account only **after** it has a confirmed email, has completed one password reset from the console origin (proves the mailbox and that the link lands on `https://<console-host>/reset/`, A47, Q9) and has a verified TOTP factor. Promotion is owner-run SQL in the Supabase dashboard using Ada's guarded block (`docs/api/data-profiles.md` §4), never a migration, seed, function, console proposal or app UI (A10, A32);
- require `aal2` on **every** console request. An `aal1` user is sent to the MFA challenge, not shown an error (A6);
- before the Approve button becomes active, run `mfa.challenge()` + `mfa.verify()` and send the new access token; the server requires a `totp` `amr` entry **≤ 5 minutes old** and re-checks everything itself (A8, A9). If test T-MFA-2 shows that `verify()` on an `aal2` session doesn't refresh the `totp` timestamp, Approve instead requires a fresh primary sign-in (≤ 5 min) followed by TOTP;
- **recovery** (owner decision 7, Q13): a second TOTP authenticator enrolled from an `aal2` session on a separate device, plus the setup key kept offline, **not** in the password manager that holds the console password. Break-glass: the owner removes the factor in the Supabase dashboard, whose own login has 2-step verification. supabase-auth-engineer writes the runbook in `docs/auth/`;
- log every factor enrollment and removal for the `super_admin` account in the console audit log by user ID, and show a banner if the factor list changed since it was last acknowledged (A11, Q14).

**8. Who may call what.**

| Class | Site | Endpoints and pages | Wrapper |
|---|---|---|---|
| Public | main | `GET /api/public-config` (URL, publishable key, other public IDs); `POST /api/chat` (landing helper, the **only** public Claude endpoint, owner decision 5) | `publicRoute`. `/api/chat` gets a per-IP `config.rateLimit`, an Origin check, input caps and its own key with a spend limit (review §11) |
| Public | console | `GET /api/console/config` (exactly two public values) | `publicRoute`, after the host and `CONSOLE_ENABLED` checks (§4) |
| Signed-in user | main | `/app/` data calls, `POST /api/notify`, `POST /api/places-search`, quotes, every future app endpoint | `requireUser(handler)` |
| super_admin | console | `/` and **all** other `/api/console/*`: agents, chat, run, jobs, proposals, Approve, Reject | `requireConsoleAdmin(handler)`; Approve with `{ approve: true }`. The background `console-run` repeats the check when it starts, because its 202 returns before any work |
| Machine | main | Scheduled functions (no URL); `POST /api/stripe-webhook` (Stripe signature); `/api/hooks/*` from Supabase (HMAC, §9) | Each one's own credential (`requireMachine` or the provider's signature), never a user JWT |

The console's `/` is a static shell with no secrets or data. It shows the Agents UI only after `GET /api/console/agents` returns 200. The functions are the gate; hiding links is UX.

**9. Server work with no user JWT.** We will not use the secret key, and we will not recreate it under another name (V4): no legacy `service_role` key, no legacy JWT secret, no imported key used to mint JWTs, no Supabase Edge Function (they are given the secret key), and no general-purpose `security definer` RPC guarded only by a shared secret.

Machine credentials follow the review's §10 conditions and A51:
- **Database → Netlify** (e.g. reminders): Postgres sends **IDs only**, signed with HMAC-SHA256 over the timestamp plus the body. Netlify verifies in constant time and rejects signatures older than 5 minutes. The work is **idempotent by record id** (a reminder replayed within the 5 minutes is not sent twice). The key is 32 random bytes, checked as at least 64 hex or 43 base64url characters, held in Supabase Vault and in one Netlify env var, and can do nothing but call that one endpoint. The **target URL is fixed** in the SQL: `https://<main-host>/api/hooks/reminders`, `https` only, never a deploy permalink or preview host.
- **Netlify → database** (e.g. a webhook writing payment status): a **single-purpose** `security definer` function that does one fixed, validated, idempotent-by-record-ID write. The shared secret (32 random bytes) arrives in a **request header**, read in SQL from `request.headers`, never as an argument. Only its SHA-256 hash is stored, in Vault, and compared as a hash.
- One secret per purpose. Each function and each secret gets security-expert review and allow/deny tests.

The owner accepted the recommendation in every row (owner decision 4):

| # | Feature | Options | Decision |
|---|---|---|---|
| a | **Reminder tick** (due reminders across all households, no user) | (1) Secret key. (2) Supabase Cron runs a `security definer` SQL function (not executable by `anon`/`authenticated`) that claims due reminders (`sending`), then `pg_net` POSTs an HMAC-signed batch of IDs (reminder id, OneSignal `external_id`, template key) to the fixed URL above. A later run reads `net._http_response` (kept 6 h) and retries or fails. (3) OneSignal `send_after` per claim. (4) Email digest only | **(2)**, under the conditions above. (3) checked later with api-integration-expert |
| b | **Notify fan-out** (assigned, done, verify) | (1) Secret key. (2) `security definer` RPC `notify_targets(chore_id, event)` called with the caller's JWT: checks membership, returns other members' UUIDs and a `quiet_now` flag only. (3) Database webhook with HMAC | **(2)** |
| c | **Pro photo access** | (1) Secret key. (2) A `storage.objects` SELECT policy for pros linked by an active `jobs` row. (3) Drop pro photo access | **Held** pending security-expert's review. Vera's three ways to lift it (review §17.4): authenticated `download()` plus the owner's written acceptance, a per-quote copy deleted when the quote ends, or a verified maximum signed-URL lifetime |
| d | **super_admin promotion, support** | (1) Secret key. (2) Owner-run SQL in the Supabase dashboard. (3) super_admin RPC | **(2)**, in the §7 order, with Ada's guarded block |
| e | **Pro phone verified / license checked** | (1) Secret key. (2) Supabase Auth phone verification + a `security definer` RPC that copies `phone_confirmed_at` for `auth.uid()`. (3) Owner-run SQL or super_admin RPC for license/ID | **(2) for phone, (3) for license/ID**, once vetting is decided |
| f | **Stripe webhook** writes payment status | (1) Secret key. (2) Stripe signature check, then the single-purpose RPC pattern above. (3) Poll Stripe | **(2)**, deferred with payments, with Vera's review |
| g | **Delete my account** (privacy rule 6) | (1) Secret key. (2) Client deletes its photos (RLS), then a `security definer` RPC deletes the caller's rows and `auth.users` row. (3) Manual owner-run deletion within 30 days | **(2), proven at G1; else (3) before launch.** Deleting from `auth.users` via an RPC on hosted Supabase is **unverified** |
| h | **Invite a partner** | (1) Secret key (`inviteUserByEmail`). (2) Invite code emailed through Resend by a function; the invitee signs up normally and redeems it via an RPC | **(2)** |

**10. What supersedes what.** This ADR supersedes:
- **D3, practice column:** "the service-role key is used only in Netlify Functions" becomes "no Supabase secret or service-role key exists anywhere; Functions use the publishable key plus the caller's JWT".
- **D5:** "the console uses its own login in functions" becomes "the console uses Supabase sign-in with MFA, on its own Netlify site".
- **D6, last sentence:** "Security relies on the password gate" becomes "relies on a separate console origin, Supabase sign-in, the `super_admin` role read on every request, `aal2` on every request and a fresh TOTP on Approve".
- **D11 and D13 open points:** Edge Functions are never used; the console is Option A at the root of its host with paths `console-site/` and `netlify/functions-console/` (D13's "`/console/`" wording).
- `docs/03-architecture.md` §1, §2, §4, §6, §8, §10 and §11 (rewritten alongside).
- `docs/04-agent-console.md` §2 (login/logout, `requireSession`), §4 (password gate), §6 (content hash, A44), §7 (login rate limit, allow-list per A41–A43) and the env-var checklist.
- The "service-role key in functions", console-password, `{{ .SiteURL }}` template, "Functions scope only" and `(req, …)` guard lines in the skills, knowledge files and docs listed in the review (N1, §17.5) and Quinn's I1–I8. Owners: agent-builder (skills, knowledge), orchestrator (`04`, `decisions.md`, `CLAUDE.md`), netlify-engineer (`deployment-netlify.md`).

## Consequences

- **Positive:**
  - No key that bypasses RLS exists anywhere we deploy, so a leaked Netlify env var or a function bug can't read every household.
  - RLS is the single access model for the browser and Functions; app functions query as the user.
  - The console loses its own password system; a demoted admin loses access on the next request.
  - The `super_admin` session never shares an origin with app code, agent-proposed files or third-party scripts, so one bad diff or one app XSS can't reach it. Under Option A the main site holds no console file at all. A stolen password alone can't reach `aal2`, and a stolen session can't Approve without the authenticator.
  - One wrapper form and one status table: a reviewer can check every function with a static test (T-GUARD-1, T-GUARD-2).
  - One URL list (§2) for the code, the Supabase allow-list and the runbooks.
- **Negative / harder:**
  - **Two Netlify sites** to configure and deploy. An Approve commit to `main` redeploys both if both are Git-linked (and publishes both: Amendment 5). Env vars, Blobs and rate-limit rules are per site. Whether the Free plan's invocation and bandwidth limits are per site or per team is **unverified**.
  - Option A changes the console URL from `/console/` to the root of its own host; docs, CLAUDE.md and the allow-list examples must follow.
  - Secrets have production-only values, so deploy previews can't exercise anything that needs a provider key; previews test static pages and the dev Supabase project only.
  - The owner keeps **two accounts** (admin and household), two authenticators and an offline setup key. Losing every factor locks the owner out of the console until the factor is removed in the Supabase dashboard (recovery path **unverified**; supabase-auth-engineer documents it).
  - Work the secret key did in one line becomes `security definer` RPCs, cron jobs, Vault secrets and HMAC checks. Each definer function is as powerful as the secret key inside its own body, so each needs review and tests.
  - The reminder path spans Postgres (`pg_cron`, `pg_net`, Vault) and a Netlify function: two places to debug.
  - Pro photo access (row c) is blocked until its own review.
- **Cost:** per console request, one role read and one liveness RPC (Data API, unlimited); per Approve, one `getUser` call in the shared per-IP bucket. A second Supabase project (Free allows 2) and a move to Supabase Pro ($25/month) before any real household signs up (owner decision 8). JWKS rotation: allow about 20 minutes for caches.
- **Risks:**
  - A free Supabase project that pauses stops sign-in, every function check and the cron; everything fails closed until resumed. Free also lacks session time-boxing and leaked-password protection, which we partly replace with the 12-hour `amr` limit until the move to Pro.
  - Several behaviours are **unverified** and have tests in the review's §15 and §17.6: whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a refreshed token keeps old `amr` timestamps (T-MFA-3), whether Supabase refuses a second factor enrolled from `aal1` (T-MFA-4), whether `updateUser({ password })` is refused at `aal1` (T-MFA-5), whether a definer function can read `auth.sessions` on hosted Supabase (T-SESS-1), whether `getUser` rejects a signed-out session's token (T-TOK-4), that reset links land on their own origin (T-OAUTH-4), and that old deploy permalinks get 404 (T-KILL-3).
  - Google sign-in with PKCE from an **installed iOS Home Screen app** may return to Safari and fail the exchange. **Unverified;** QA tests it on a real iPhone at G1. Fallback: email and password in the installed app.
  - Console agents could propose changes that weaken auth. The console never accepts proposals touching `console-site/**`, `netlify/functions-console/**`, `supabase/**`, the auth client config, `site/app/auth/**`, `site/app/reset/**`, `netlify/lib/auth/**`, `site/app/js/auth/**`, any `netlify.toml`/`_headers`/`_redirects`, or the owner runbooks and ADRs (V6, A41–A43; the service worker and vendored files too: Amendment 4). Approve commits only a proposal whose hash matches what the page showed (V7, A44). Those changes are made in Claude Code with security review.
- **Follow-ups:**
  - supabase-auth-engineer: the wrappers in `netlify/lib/auth/` in this form and order (host, `CONSOLE_ENABLED`, aal before role), with `docs/api/auth.md`; auth settings; MFA enrollment, challenge and Approve step-up; TOTP recovery runbook; the 64-hex hook-secret check (A51a).
  - data-auth-engineer: the email-template and secure-email-change rows in `data-auth-settings.md`; the redirect list from §2; the second (preview) project; the row a/b/e/g/h RPCs; `not_after` in the liveness RPC after T-SESS-1.
  - netlify-engineer: `console-site/netlify.toml`, the console site, production-only secrets and `NPM_FLAGS=--ignore-scripts` on both sites, the `/api/chat` rate limit, removal of the old console vars and the console Google origin.
  - agent-console-engineer: move pages to `console-site/` and functions to `netlify/functions-console/`; swap `requireSession` for `requireConsoleAdmin(handler, …)`; `GET /api/console/config`; the A50 header helper; the deny-list and content hash (V6, V7).
  - ux-designer-apple-hig: MFA enrollment, challenge, step-up and console reset screens at the §2 paths; no Agents link in the app.
  - security-expert: review every `security definer` function and secret, and row c.
  - qa-engineer: the §15 and §17.6 tests.

## Alternatives

- **One origin with a `sessionStorage` console client** (this ADR's first draft). Cheaper: one site, one deploy. **Rejected (V1):** a same-origin script can `window.open('/console/')` and drive that window, the owner's app session is one storage key away, and every future script on `/` or `/app/` becomes a console risk. The `sessionStorage` client is kept as defence in depth on the console origin.
- **Option B: keep `site/console/` and block it on the main site with a 404 rule.** Keeps the `/console/` path. **Not chosen (A45):** the main site would still ship the console's sign-in page, so a mistake or a phishing link could sign the admin in on the main origin unless an unverified 404 rule works. Reconsider only with `curl` proof of the 404 on every console path.
- **Google sign-in on the console.** Not chosen (Q10): it adds an OAuth callback, a Google origin and the PKCE-in-`sessionStorage` question for no gain on a one-person console.
- **A backend-for-frontend on the console site** (refresh token in an `__Host-` HttpOnly cookie, refreshed server-side). Not adopted: it brings back cookie CSRF and a refresh race in the most sensitive code. Revisit if more than one person ever uses the console.
- **The `(req, opts)` guard form** that returns a response or `null`. Rejected (F7a): a function that forgets to return the guard's response runs unguarded; the wrapper form makes that impossible.
- **Step-up with `reauthenticate()` or token `iat`.** Rejected: the reauthenticate nonce is consumed inside `updateUser()` and can't be checked by our function; `iat` resets on every refresh.
- **SMS as the second factor.** Rejected for `super_admin`: SIM-swap risk and cost. Passkeys may be added later if Supabase supports them on our plan (unverified).
- **Role as a JWT claim via the custom access token hook.** Saves one read per request. Rejected: a demotion lags by up to an hour and a failing hook blocks every sign-in. Reconsider only if the per-request read is measured as too slow, and keep the table as the source of truth.
- **`getUser(jwt)` on every request.** Authoritative, but it would exhaust the per-IP bucket of 30 per 5 minutes for every user, since all functions share Netlify's IPs. Used only on Approve.
- **Verifying with `jose` against the JWKS.** Equivalent to `getClaims()`; `getClaims()` keeps one library and handles key rotation.
- **Keep the secret key for a few server jobs** (the D3 design). Fewer moving parts, but the owner ruled it out. It remains option (1) in each row of §9 only if the owner grants a narrow exception for a named function.
- **Supabase Edge Functions for cron and webhooks.** Rejected (owner decision 3): they are given the secret key inside Supabase, and they add a second place for server code (D2).
- **Keep the console password beside Supabase login.** Two credentials and two lockout paths, with nothing gained once MFA is required.

## Owner answers (2026-12-07)

The open questions of the proposed ADR, resolved. The orchestrator records them in `docs/decisions.md`.

1. **Public exceptions** (§8): `GET /api/public-config` and `POST /api/chat` stay public; `/api/chat` with a rate limit, Origin check and caps, and it is the only public Claude endpoint. On the console, `GET /api/console/config` is the one public route.
2. **§9 rows a–h:** the recommendation in every row; row c stays held pending security review.
3. **Edge Functions and "the secret key":** never, anywhere.
4. **`CONSOLE_ADMIN_USER_IDS` (A33):** not named in the owner's recorded answers. The owner answered "yes" to the recommended options and this was recommended, so §4 step 7 is written ready to switch on. **Still to confirm** by the orchestrator with the owner; until then netlify-engineer doesn't set it and the guard treats an unset list as "not adopted". **Superseded by Amendment 1:** adopted; an unset list now fails closed.
5. **Console origin name:** a `*.netlify.app` host chosen by the owner when creating the site (`<console-host>`).
6. **Supabase Pro:** before any real household signs up.
7. **Supabase region:** the same region as the Netlify Functions; the owner confirms the value in both dashboards.

Also decided: Option A layout (§6); no Google and no open sign-up on the console, with the recovery set-up in §7; a second Supabase project for previews and local work (§2); `CONSOLE_GITHUB_TOKEN` is the only name for the GitHub token (**superseded by Amendment 6:** the only name is now `GITHUB_TOKEN`).

## Amendments (2026-12-07, round 2)

Source: the owner's round-2 answers ("approved", 2026-12-07; owner decisions 9 and 10) and the security review §18 (A52–A54, tests T-PATH-3, T-OAUTH-5, T-FETCH-1). The accepted text above is unchanged apart from cross-references; where it and an amendment differ, the amendment wins. Each amendment states what we will do, why, and what it costs.

**Amendment 1: A33 adopted, `CONSOLE_ADMIN_USER_IDS`, fail closed** (D22). Replaces §4 step 7 and "Owner answers" item 4.
- We will require **both** `profiles.role = 'super_admin'` **and** the caller's `sub` in `CONSOLE_ADMIN_USER_IDS` on every console function except the `publicRoute` config. The check runs right **after the role** (step 6), so the console order is now: host, `CONSOLE_ENABLED` (404); Origin and `Sec-Fetch-Site` (403); token and claims (401); `aal2` (403 `mfa_required`); role `super_admin` (403); **UUID in `CONSOLE_ADMIN_USER_IDS` (403, no `code`)**; primary sign-in is `password` (`oauth` or none: 403, no `code`) and under 12 h (403 `session_too_old`); session liveness (401); Approve only: `totp` ≤ 5 min (403 `fresh_mfa_required`) and `getUser` once (401). This is the same order, check for check, as `docs/api/auth.md` §4.2 (steps 1–13, final), which is the build spec.
- The variable: console site only, **Production context only**, a comma-separated list of `super_admin` UUIDs. The guard splits on commas, trims each entry and compares it to `sub` in lower case (`docs/api/auth.md` §4.2 step 8). It is read on every request, never cached. Not secret, but integrity matters: only the owner sets it, in the Netlify UI. It never appears in the repo, so no console proposal can change it.
- **Fail closed, not "not adopted":** unset, empty, or holding no valid UUID means no caller passes this step, so no console handler runs. The guard does not read the list earlier than this step (§4 step 7 here, `docs/api/auth.md` §4.2 step 8), so the status rule in §4 still holds: a wrong host or a disabled console stays 404, a missing or bad token stays 401, and a signed-in `aal2` `super_admin` gets 403. "Every console function returns 403 when the list is unset" is true for every caller who gets that far; nobody gets further.
- Why: a bad migration, a mistaken SQL edit or a database-only compromise that sets someone's role to `super_admin` no longer opens the console by itself; Netlify and Supabase both have to agree (review A33).
- Cost: a change to the list needs a redeploy of the console site (functions read env vars at deploy time), so removing a UUID is **not** the fastest stop. The emergency order in §6 is unchanged: demote in SQL first (next request refused). Adding a second admin later means two edits (SQL promotion, then this list) and a redeploy.
- Tests (qa-engineer, with T-GUARD tests): list unset, empty, `" , "`, not a UUID, or holding another UUID → 403 for an otherwise valid `aal2` `super_admin`; the caller's UUID with surrounding spaces → passes; a `user` whose UUID is listed → 403 at the role step; the config route still answers with the list unset.

**Amendment 2: the console refuses OAuth-started sessions; the console account is never a Google account** (review A53, V1). Replaces the parenthesis in §4 step 8.
- We will refuse any session whose `amr` has an `oauth` entry and require a `password` entry (review §19.2 a). **An `oauth` entry, or no `password` entry: 403, no `code`.** Then the newest `password` entry (never `iat`) must be under 12 hours old, else 403 `session_too_old`. This is `docs/api/auth.md` §4.2 step 9.
- Why: Google is configured per Supabase project, not per site, and automatic linking by verified email is on (A37). If the console account's address were a Google account and the owner ever pressed "Continue with Google" in the app, Google would be linked to the `super_admin` account and a session of it would exist on the main origin. `aal2` already stops that session from using the console; this closes it as defence in depth.
- Two further controls, owned elsewhere: (1) data-auth-engineer's guarded promotion block refuses an account with any identity other than `email`, and the owner re-runs the block (or its check query) after any factor or identity change; (2) supabase-auth-engineer's runbook `docs/auth/console-account.md` says the console account's address is not a Google account and is never used with Google sign-in.
- Cost: a session that started from a console recovery link may carry no `password` entry in `amr` (the method recorded for a recovery sign-in is **unverified**), so after a reset the owner may have to sign in with the new password once. Acceptable: one extra sign-in on a rare path, and it fails closed.
- Test: T-OAUTH-5.

**Amendment 3: the `Sec-Fetch-Site` rule** (review A54). Widens §4 `requireUser` step 1, `requireConsoleAdmin` step 3 and the §6 "Requests" bullet.
- We will check `Sec-Fetch-Site` on every **public, user and `super_admin` function, on every method**, in the same step as the Origin check (so a wrong host or a disabled console is still 404 first): if the header is present, `same-origin` passes; `none` passes for `GET` and `HEAD` only; `same-site`, `cross-site` and any other value get 403. If the header is absent, the Origin rule decides alone.
- It is an **addition** to the Origin check, never a replacement (OWASP: the Origin fallback is mandatory for browsers that don't send fetch metadata).
- It applies to `publicRoute` (`/api/public-config`, `GET /api/console/config`) and to `/api/chat`, which has its own checks rather than `publicRoute` (review §18 C3): there the rule sits beside the existing exact-Origin check, and a missing `Origin` stays allowed (review §18.2 ruling 1).
- **Never** on machine routes (`/api/hooks/*`, `stripe-webhook`, scheduled functions): Stripe, `pg_net` and the scheduler send no fetch metadata, and their proof is the signature. **Never** on static pages: email links arrive as `cross-site` navigations to `/reset/` and `/app/auth/…`, and must keep working.
- Cost: almost none at runtime. Risk: an embedded browser or extension that sends an unusual value is refused; acceptable for our routes, all of which are called by our own pages.
- Test: T-FETCH-1.

**Amendment 4: the service worker and vendored files are never console-writable** (review A52, V6). Adds to the never-accepted paths listed under Risks.
- We will never accept a console proposal that touches `site/app/sw.js` or any `vendor/` folder at any depth under `site/` (`site/**/vendor/**`). The app's only `navigator.serviceWorker.register(...)` call lives in a never-writable file (location: mobile-pwa-expert's call, `site/app/js/auth/**` or a new denied `site/app/js/core/**`). The console's content check refuses any proposed file under `site/` that contains `serviceWorker.register` or `importScripts(`. False positives are acceptable.
- Why: a service worker controls every request from every page in its scope, including the denied auth pages `/app/auth/**` and `/app/reset/**`, and it outlives a revert until the browser's next update check. A vendored library is the auth client itself, and a minified diff can't be reviewed. Since any app script could register a different worker file with `scope: "/app/"`, denying `sw.js` alone would not be enough.
- `site/app/manifest.webmanifest` stays writable (its `start_url` and `scope` must stay same-origin). The rules live in `docs/04-agent-console.md` §7.2–7.3 and `policy.mjs`; test T-PATH-3.

**Amendment 5: Approve auto-publishes both sites** (D23). Replaces the "Negative" bullet's "redeploys both if both are Git-linked".
- We will keep **"Stop auto publishing" OFF on both sites**. An Approve commit to `main` builds and goes live on the main site and the console site with no further click: Approve is the owner's publish action (D6).
- Why: a second manual publish step would be a second approval of the same diff, after the owner has already read it and confirmed a fresh TOTP.
- Cost: no staging pause. A bad commit is live as soon as the deploy finishes, so the controls that matter are before Approve: the full-diff review, the deny-list (Amendment 4), the content checks and the hash match (V6, V7). Rollback stays §6 step 4: publish the last good deploy, then revert in Git; until the revert lands, the next Approve auto-publishes again. Console code can't change through Approve (it is never console-writable), so a console redeploy from an Approve commit ships the same console files.

**Amendment 6 (2026-12-08): the console's GitHub token is named `GITHUB_TOKEN`** (D28, owner overrule of D16's name). Replaces every `CONSOLE_GITHUB_TOKEN` above (§6 "Its own env vars", §6 emergency runbook step 2, "Owner answers"); those mentions are kept and marked.
- We will name the console's GitHub token `GITHUB_TOKEN`. Code reads `GITHUB_TOKEN` only, never both names.
- Unchanged from D7 and §6: a fine-grained personal access token for `crisomac19/techexperts` only, Contents read and write, expiry 90 days or less; set on the **console site only**, with a value in the **Production** context only (Deploy Previews, Branch deploys and Local development unset, A48). It never exists on the main site. Local runs use a dummy value ([ADR 0003](0003-v1-scope-local-mocks.md) §4).
- Why: the owner's explicit words for v1 ("keep ANTHROPIC_API_KEY and GITHUB_TOKEN only in Netlify environment variables") win over D16.
- Cost: `GITHUB_TOKEN` is a generic name that some tools and packages read without being asked. On the console site every variable is visible to the build (A48), so `NPM_FLAGS=--ignore-scripts`, Production-only values and no build plugins there matter more ([ADR 0003](0003-v1-scope-local-mocks.md) "Consequences").

## Sources

Fetched 2026-12-07 from the Supabase docs (rendered pages or the `supabase/supabase` docs source), plus the security review's table S1–S18, which has each page's "Updated" date:
- API keys: https://supabase.com/docs/guides/getting-started/api-keys
- JWTs and verification: https://supabase.com/docs/guides/auth/jwts
- JWT fields (`aal`, `amr`, `session_id`, `is_anonymous`): https://supabase.com/docs/guides/auth/jwt-fields
- Signing keys, JWKS caching, rotation: https://supabase.com/docs/guides/auth/signing-keys
- Sessions, expiry, sign-out and `session_id`: https://supabase.com/docs/guides/auth/sessions
- MFA (TOTP, `aal`, challenge and verify): https://supabase.com/docs/guides/auth/auth-mfa
- PKCE flow: https://supabase.com/docs/guides/auth/sessions/pkce-flow
- Passwords, `token_hash` email templates, password security: https://supabase.com/docs/guides/auth/passwords, https://supabase.com/docs/guides/auth/password-security
- Google: https://supabase.com/docs/guides/auth/social-login/auth-google
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Auth rate limits: https://supabase.com/docs/guides/auth/rate-limits
- CAPTCHA: https://supabase.com/docs/guides/auth/auth-captcha
- Custom access token hook: https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
- Managing user data: https://supabase.com/docs/guides/auth/managing-user-data
- Database functions (`security definer`, `search_path`, privileges): https://supabase.com/docs/guides/database/functions
- Database webhooks, Vault, Cron, pg_net: https://supabase.com/docs/guides/database/webhooks, https://supabase.com/docs/guides/cron, https://supabase.com/docs/guides/database/extensions/pg_net
- supabase-js `getClaims`/`getUser`/`flowType` default: https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/src/GoTrueClient.ts
- Pricing (unlimited API requests, 50,000 MAU and 2 projects on Free): https://supabase.com/pricing (search excerpt; re-check before launch)
- Netlify deploy permalinks, deploy previews, env var contexts: as cited in `docs/deployment-netlify.md` and review §17 (A46, A48); not re-fetched for this revision.

**Not verified:**
- the MFA and session behaviours listed under Risks (T-MFA-2 to T-MFA-5, T-SESS-1, T-TOK-4, T-OAUTH-4, T-KILL-3);
- whether `pg_cron`/`pg_net` behave the same on Free, and whether cron runs prevent pausing;
- whether a `security definer` function can delete from `auth.users` on hosted Supabase;
- how two Netlify sites deploy from one repo with no build step (package directory `console-site/`), and whether Free plan limits are per site or per team;
- the TOTP recovery path in the Supabase dashboard;
- the Google/PKCE round trip in an installed iOS app;
- OneSignal `send_after` and cancel (row a3);
- the default Netlify Functions region;
- the exact supabase-js version and `getClaims` return shape (check at build time).
