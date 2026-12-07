# 0002 Supabase Auth with the publishable key only, a super_admin role read from the table, and the console on its own origin

Status: proposed
Date: 2026-12-07 (revised the same day to match the security review)
Deciders: owner (to accept), software-architect (author). Reviewed by security-expert: [docs/security/auth-and-console-review.md](../security/auth-and-console-review.md) (rulings A1–A40, vetoes V1–V6, tests §15). Other reviews: data-auth-engineer (schema), supabase-auth-engineer (auth flows and the guard), netlify-engineer (second site).

Rule numbers in brackets (A3, V1 …) point to that review. Where this ADR and the review disagree, the review wins until the owner says otherwise.

## Context

The owner asked (task T2, 2026-12-07) for:
- sign-up, log in, log out and forgot password with email and password, plus "Continue with Google";
- a `profiles` table with a `role` (default `user`) that users can read but never change;
- only `super_admin` may open the Agents page, chat with agents or Approve;
- **every Netlify Function checks the Supabase access token and the role on every request**;
- **only the project URL and the publishable key, never the secret key**.

Facts that bind the design:

- Static PWA on Netlify, Netlify Functions are the only server code, no other servers (D2). Netlify Free plan (D5). Supabase for auth, data and photos (D3). Approve commits straight to `main` (D6).
- D3's practice column says "the service-role key is used only in Netlify Functions". The Agent Console was gated by its own password and HMAC cookie (`docs/04-agent-console.md` §4). The owner's instruction replaces both.
- Keys: the publishable key "only reaches what Row Level Security allows"; the secret key "bypasses Row Level Security". A project needs no secret keys if nothing uses them ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)).
- `getClaims()` verifies a JWT locally against the project's JWKS when the project uses **asymmetric signing keys**. With the legacy shared secret it always calls the Auth server, like `getUser()`. The legacy JWT secret can also **mint** tokens for any role ([Signing keys](https://supabase.com/docs/guides/auth/signing-keys), review §6).
- `/auth/v1/user` (what `getUser()` calls) shares the **per-IP** bucket of 30 requests per 5 minutes. Every Netlify Function calls from Netlify's IPs, so `getUser()` on every request would rate-limit everyone together ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), updated 2026-10-26).
- Sessions: an access token (default 1 hour) plus a single-use refresh token that never expires. **On the Free plan sessions never expire on their own**; time-box and inactivity timeouts are Pro features. Sign-out deletes the session rows, but a locally verified token stays valid until `exp`. To reject a signed-out token, check that its `session_id` still exists in `auth.sessions` ([Sessions](https://supabase.com/docs/guides/auth/sessions), updated 2026-12-02).
- The JWT carries `aal` (`aal1`/`aal2`) and `amr`, a signed list of each sign-in method with its timestamp. `iat` is reset on every refresh, so it says nothing about when the person last proved who they are ([JWT fields](https://supabase.com/docs/guides/auth/jwt-fields), [MFA](https://supabase.com/docs/guides/auth/auth-mfa)).
- supabase-js keeps the session, refresh token included, in `localStorage` by default. Any script on the same origin can read it (review §3).
- The console's allow-list lets agents propose `site/app/**`, `site/assets/**` and `site/index.html` (`docs/04-agent-console.md` §7.2). On one shared origin, one approved diff or one XSS could read or drive the `super_admin` session and commit to `main` (review §3, finding N4).
- PKCE: supabase-js defaults to the implicit flow, so `flowType: 'pkce'` must be set. The code is single-use, valid 5 minutes, and useless without the verifier stored in the starting browser ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)). Email links can use a `token_hash` template with `verifyOtp()`, which works in any browser ([Passwords](https://supabase.com/docs/guides/auth/passwords)).
- Redirect URLs: Supabase recommends exact URLs in production; its Netlify wildcard example would accept any matching preview host ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)). The Free plan allows 2 projects.
- Auth email: the built-in sender allows 2 emails per hour and only to the team. Production needs custom SMTP ([Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)).
- Roles must not live in `user_metadata` (users can edit it) and a signup trigger must not copy authorization values from it ([Managing user data](https://supabase.com/docs/guides/auth/managing-user-data)).
- Ada's `docs/api/data-profiles.md` defines `public.profiles (id, role in ('user','super_admin'), created_at)` with select-own RLS, no client write grants and a trigger lock on `role`. Security approved it with two low changes (review §12b).

## Decision

**1. Sign-in methods.** We will use Supabase Auth from the browser with supabase-js, created with the project URL, the publishable key and `auth: { flowType: 'pkce' }` on both origins (A34). Supported:
- `signUp`, `signInWithPassword`, `signOut` (`signOut()` ends the Supabase session; no function issues its own session, A2);
- forgot password: `resetPasswordForEmail`, then `updateUser({ password })`;
- `signInWithOAuth({ provider: 'google' })`, scopes `openid email profile` only (A38).

Settings (supabase-auth-engineer documents them; data-auth-engineer for project config):
- Email links use the `token_hash` template and `verifyOtp()`. Auth email goes through custom SMTP on Resend.
- **Confirm email ON and Confirm phone ON** (the phone provider stays off), so sign-up doesn't reveal existing accounts. Uniform messages for sign-in failure and reset (A38, A40).
- Passwords: minimum 12 characters, no composition rules, paste allowed, secure password change and "require current password" ON. Leaked-password protection is a Pro feature: turn it on when we move to Pro (A39).
- CAPTCHA (hCaptcha or Turnstile) ON for sign-up, sign-in and reset before public launch; its secret lives only in the Supabase dashboard (§9 of the review).
- Callback pages accept a `next` value only if it is a same-origin path (starts with `/`, not `//` or `/\`, no scheme), drop `?code=` with `history.replaceState`, and send `Referrer-Policy: no-referrer` (A36).
- Automatic identity linking by verified email stays on; manual linking stays off (A37).

**2. Projects and redirect URLs.** We will run **two Supabase projects** (A35, V5):
- **Production:** Site URL = the production app URL. Redirect URLs are **exact paths only**: the app callback on the main origin and the console callback on the console origin. No wildcards. Anonymous sign-ins disabled.
- **Preview and local development:** a second project with test data only. Deploy previews and `localhost:8888` point here; wildcards are acceptable here.
- Google Cloud OAuth client for production: authorized JavaScript origins = the two production origins exactly; redirect URI = the Supabase callback only. The Google client secret lives only in the Supabase dashboard.

**3. Keys.** We will use only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), in the browser and in Functions.
- The project uses an **asymmetric signing key (ES256)**. A legacy project migrates before G1; then the legacy `anon` and `service_role` keys are disabled and the legacy JWT secret is revoked once old tokens expire (A22).
- No Supabase secret key, legacy `service_role` key, legacy JWT secret or imported signing key exists in the repo, the browser or any Netlify env var. The project has **no secret keys at all**. Local verification against a symmetric secret is forbidden (V4).

**4. Token verification: two guards in `netlify/lib/auth/`** (owner: supabase-auth-engineer). Both run on every request with no cross-request caching of identity or role. Both read the token only from `Authorization: Bearer` (never a cookie, query string or body, A1), answer **401** for a missing, invalid or expired token and **403** for a valid token without the right role or assurance (A26).

`requireUser(req)`: **app functions** (A23):
1. `getClaims(token)` on a client built from the publishable key.
2. Require `iss === SUPABASE_URL + "/auth/v1"`, `aud === "authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, `exp` in the future.
3. Build a client that carries the caller's token and **query as the user**, so PostgREST checks the token again and RLS applies to every row. Read `profiles.role` through it (own row only). No row or a database error fails closed (403 or 503, never 200).

`requireConsoleAdmin(req, { approve })`: **console functions** (A6–A9, A24, A25):
1. Everything in `requireUser`, with role `super_admin` read from `profiles` (never from a claim, `user_metadata`, `app_metadata` or the request).
2. `aal === "aal2"`.
3. The primary sign-in in `amr` (method `password` or `oauth`) is **under 12 hours old**. This is our absolute session limit, because the Free plan has none (A3, A7).
4. The **session-liveness RPC** returns true: a `security definer` function from data-auth-engineer that answers only "does `auth.jwt()->>'session_id'` exist in `auth.sessions` for `auth.uid()`", ignores arguments and isn't executable by `anon`. Sign-out takes effect on the next request.
5. If the owner adopts A33: the caller's UUID is also in `CONSOLE_ADMIN_USER_IDS`.
6. **Approve only:** the most recent `totp` entry in `amr` is **at most 5 minutes old**, and `getUser(token)` is called once (it proves the user still exists; Approve is rare, so the per-IP bucket is safe).

A 30-minute idle timeout (`last_seen` per `session_id` in the console site's Blobs) is a *should*, not a gate (A4).

**5. Role source: the table, on every request; no hook claim.** We will read `profiles.role` from Postgres on every protected request and will not add a custom access token hook. A demotion takes effect on the next request; a broken hook would block every sign-in. A role claim may be added later for display only (A25). Cost: one indexed read through the Data API (unlimited on every plan) and one JWKS fetch per cold function instance.

**6. The console runs on its own Netlify site and origin (V1).** We will deploy the Agent Console as a **second Netlify site** from this repo, on its own subdomain or `*.netlify.app` name (A12):
- **What it serves:** only `site/console/` and the `netlify/functions/console*` functions. The main site serves the landing page, `/app/` and app functions, and no console functions.
- **Its own env vars** (table in `docs/03-architecture.md` §6). `CONSOLE_ENABLED = "true"` is set **only** on the console site. Every console function returns 404 unless it is set, so console code deployed to the main site by mistake stays inert (A20). `CONSOLE_GITHUB_TOKEN` exists only on the console site. Each site has its own `ANTHROPIC_API_KEY` with its own spend limit.
- **A dedicated `super_admin` account**, used only on the console origin. The owner uses a separate ordinary account for the household app, so the admin session never exists in the main origin's storage (A13). The app has no link to the console; the owner bookmarks it.
- **Client storage:** the console's supabase-js client uses `storage: window.sessionStorage`, its own `storageKey` and `flowType: 'pkce'` (A12a). If the PKCE verifier doesn't survive the Google round trip in `sessionStorage` (test T-OAUTH-3), fall back to `localStorage` on the console origin only.
- **No third-party scripts** after sign-in. supabase-js is vendored and pinned under `site/console/vendor/`. CSP for the console: `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, with the **exact** project host (A14). If CAPTCHA is used, its script loads only on a separate `/console/login/` document; the MFA challenge and everything after it run on `/console/` (A15).
- **Requests:** non-GET console requests must pass the Origin check (`Sec-Fetch-Site: same-origin` when present, `Origin` equals the console site's own `URL`). No console or app function sets CORS headers (A16, A18). The `X-Hearthlist-Console` header is optional (A17).
- **Removed:** `POST /api/console/login` and `/logout`, `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, the HMAC cookie and `requireSession` (A1, §1 of the review).
- **Emergency runbook, fastest first** (A21): set `role = 'user'` in the SQL editor (next request is refused); unset `CONSOLE_ENABLED` on the console site and redeploy; revoke `CONSOLE_GITHUB_TOKEN`.

How two sites deploy from one repo with no build step (per-site base directory and `netlify.toml`, or another documented mechanism), and what a second site costs on the Free plan, is netlify-engineer's to confirm.

**7. MFA is required for `super_admin`** (A5–A11, V2). We will:
- require a verified **TOTP** factor on the `super_admin` account. No phone/SMS factors for it (SIM swap, cost);
- promote the account only **after** it has a verified TOTP factor and a confirmed email. Promotion is owner-run SQL in the Supabase dashboard, never a migration, seed, function, console proposal or app UI (A10, A32);
- require `aal2` on **every** console request. An `aal1` user with a verified factor is sent to the MFA challenge, not shown an error (A6);
- before the Approve button becomes active, run `mfa.challenge()` + `mfa.verify()` and send the new access token; the server requires a `totp` `amr` entry **≤ 5 minutes old** and re-checks everything itself (A8, A9). If test T-MFA-2 shows that `verify()` on an `aal2` session doesn't refresh the `totp` timestamp, Approve instead requires a fresh primary sign-in (≤ 5 min) followed by TOTP;
- log every factor enrollment and removal for the `super_admin` account in the console audit log by user ID, and show a banner if the factor list changed since the last Approve (A11).

**8. Who may call what.**

| Class | Site | Endpoints and pages | Check |
|---|---|---|---|
| Public | main | `GET /api/public-config` (URL, publishable key, other public IDs); `POST /api/chat` (landing helper) | None by design. `/api/chat` gets a per-IP `config.rateLimit`, an Origin check and its own key with a spend limit (review §11). Owner to confirm (open question 1) |
| Signed-in user | main | `/app/` data calls, `POST /api/notify`, `POST /api/places-search`, quotes, every future app endpoint | `requireUser` |
| super_admin | console | `/console/` and **all** `/api/console/*`: agents, chat, run, jobs, proposals, Approve, Reject | `requireConsoleAdmin`; Approve with `{ approve: true }`. The background `console-run` repeats the check when it starts, because its 202 returns before any work |
| Machine | main | Scheduled functions (no URL); `POST /api/stripe-webhook` (Stripe signature); `/api/hooks/*` from Supabase (HMAC, §9) | Each one's own credential, never a user JWT |

`/console/` is a static shell with no secrets or data. It shows the Agents UI only after `GET /api/console/agents` returns 200. The functions are the gate; hiding links is UX.

**9. Server work with no user JWT.** We will not use the secret key, and we will not recreate it under another name (V4): no legacy `service_role` key, no legacy JWT secret, no imported key used to mint JWTs, and no general-purpose `security definer` RPC guarded only by a shared secret.

Machine credentials follow the review's §10 conditions:
- **Database → Netlify** (e.g. reminders): Postgres sends **IDs only**, signed with HMAC-SHA256 over the body plus a timestamp. Netlify verifies in constant time and rejects signatures older than 5 minutes. The key is at least 32 random bytes, held in Supabase Vault and in one Netlify env var, and can do nothing but call that one endpoint.
- **Netlify → database** (e.g. a webhook writing payment status): a **single-purpose** `security definer` function that does one fixed, validated, idempotent-by-record-ID write. The shared secret (at least 32 random bytes) arrives in a **request header**, read in SQL from `request.headers`, never as an argument. Only its SHA-256 hash is stored, in Vault, and compared as a hash.
- One secret per purpose. Each function and each secret gets security-expert review and allow/deny tests.

| # | Feature | Options | Recommendation |
|---|---|---|---|
| a | **Reminder tick** (due reminders across all households, no user) | (1) Secret key. (2) **Supabase Cron runs a `security definer` SQL function (not executable by `anon`/`authenticated`) that claims due reminders (`sending`), then `pg_net` POSTs an HMAC-signed batch of IDs** (reminder id, OneSignal `external_id`, template key) to `/api/hooks/reminders`. A later run reads `net._http_response` (kept 6 h) and retries or fails. (3) OneSignal `send_after` per claim, cancelled on unclaim/done. (4) Email digest only | **(2)**, under the conditions above. Check (3) with api-integration-expert later |
| b | **Notify fan-out** (assigned, done, verify) | (1) Secret key. (2) **`security definer` RPC `notify_targets(chore_id, event)` called with the caller's JWT**: checks membership, returns other members' UUIDs and a `quiet_now` flag only. (3) Database webhook with HMAC | **(2)**. The caller is a member, so the user JWT is the right credential |
| c | **Pro photo access** | (1) Secret key. (2) A `storage.objects` SELECT policy for pros linked by an active `jobs` row; the pro's client signs or downloads. (3) Drop pro photo access | **Held.** Vera did not accept (2): the pro's client picks the signed-URL expiry, so access can outlive the quote (privacy rule 2). Needs a **separate security review** when photos are designed: either a verified maximum signed-URL lifetime, or authenticated `download()` instead of signed URLs |
| d | **super_admin promotion, support** | (1) Secret key. (2) **Owner-run SQL in the Supabase dashboard.** (3) super_admin RPC | **(2)**, with the A32 order (confirmed email, verified TOTP, then promote) |
| e | **Pro phone verified / license checked** | (1) Secret key. (2) **Supabase Auth phone verification + a `security definer` RPC that copies `phone_confirmed_at` for `auth.uid()`.** (3) Owner-run SQL or super_admin RPC for license/ID | **(2) for phone, (3) for license/ID**, once vetting is decided |
| f | **Stripe webhook** writes payment status | (1) Secret key. (2) Stripe signature check, then the single-purpose RPC pattern above (upsert `payments` and `jobs.status` only). (3) Poll Stripe | **Defer** with payments. If they go ahead, (2) under the conditions above, with Vera's review |
| g | **Delete my account** (privacy rule 6) | (1) Secret key. (2) Client deletes its photos (RLS), then a `security definer` RPC deletes the caller's rows and `auth.users` row. (3) Manual owner-run deletion within 30 days | **(2), proven at G1; else (3) before launch.** Deleting from `auth.users` via an RPC on hosted Supabase is **unverified** |
| h | **Invite a partner** | (1) Secret key (`inviteUserByEmail`). (2) **Invite code emailed through Resend by a function; the invitee signs up normally and redeems it via an RPC** | **(2)** |

**10. What supersedes what.** Once accepted, this ADR supersedes:
- **D3, practice column:** "the service-role key is used only in Netlify Functions" becomes "no Supabase secret or service-role key exists anywhere; Functions use the publishable key plus the caller's JWT".
- **D5:** "the console uses its own login in functions" becomes "the console uses Supabase sign-in with MFA, on its own Netlify site".
- **D6, last sentence:** "Security relies on the password gate" becomes "relies on a separate console origin, Supabase sign-in, the `super_admin` role read on every request, `aal2` on every request and a fresh TOTP on Approve".
- `docs/03-architecture.md` §1, §2, §6, §8, §10 and §11 (rewritten alongside).
- `docs/04-agent-console.md` §2 (login/logout, `requireSession`), §4 (password gate), §7 (login rate limit, allow-list) and the env-var checklist.
- The "service-role key in functions" and console-password lines in the skills, knowledge files and docs listed in finding N1 of the review. Owners: agent-builder (skills, knowledge), orchestrator (`04`, `decisions.md`), netlify-engineer (`deployment-netlify.md`).

## Consequences

- **Positive:**
  - No key that bypasses RLS exists anywhere we deploy, so a leaked Netlify env var or a function bug can't read every household.
  - RLS is the single access model for the browser and Functions; app functions query as the user.
  - The console loses its own password system; a demoted admin loses access on the next request.
  - The `super_admin` session never shares an origin with app code, agent-proposed files or third-party scripts, so one bad diff or one app XSS can't reach it. A stolen password or Google account alone can't reach `aal2`, and a stolen session can't Approve without the authenticator.
- **Negative / harder:**
  - **Two Netlify sites** to configure and deploy. An Approve commit to `main` redeploys both if both are Git-linked. Env vars, Blobs and rate-limit rules are per site. Whether the Free plan's invocation and bandwidth limits are per site or per team is **unverified**.
  - The owner keeps **two accounts** (admin and household) and an authenticator app. Losing the TOTP device locks the owner out of the console until the factor is removed in the Supabase dashboard (recovery path **unverified**; supabase-auth-engineer to document it).
  - Work the secret key did in one line becomes `security definer` RPCs, cron jobs, Vault secrets and HMAC checks. Each definer function is as powerful as the secret key inside its own body, so each needs review and tests.
  - The reminder path spans Postgres (`pg_cron`, `pg_net`, Vault) and a Netlify function: two places to debug.
  - Pro photo access (row c) is blocked until its own review.
- **Cost:** per console request, one role read and one liveness RPC (Data API, unlimited); per Approve, one `getUser` call in the shared per-IP bucket. No plan cost. JWKS rotation: allow about 20 minutes for caches.
- **Risks:**
  - A free Supabase project that pauses stops sign-in, every function check and the cron; everything fails closed until resumed. Free also lacks session time-boxing and leaked-password protection, which we partly replace with the 12-hour `amr` limit. Both are reasons for Pro before real households (open question 6).
  - Several behaviours are **unverified** and have tests in the review's §15: whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a refreshed token keeps old `amr` timestamps (T-MFA-3), whether Supabase refuses a second factor enrolled from `aal1` (T-MFA-4), whether a definer function can read `auth.sessions` on hosted Supabase (T-SESS-1), whether `getUser` rejects a signed-out session's token (T-TOK-4), and the PKCE verifier in `sessionStorage` (T-OAUTH-3).
  - Google sign-in with PKCE from an **installed iOS Home Screen app** may return to Safari and fail the exchange. **Unverified;** QA tests it on a real iPhone at G1. Fallback: email and password in the installed app.
  - Console agents could propose changes that weaken auth. The console's content check refuses proposals touching the auth client config, both callback pages, `netlify/lib/auth/**`, `site/app/js/auth/**`, or migrations that touch `profiles`, roles, grants, `security definer`, `search_path` or the `auth` schema (V6, N5). Those changes are made in Claude Code with security review.
- **Follow-ups:**
  - supabase-auth-engineer: both guards in `netlify/lib/auth/` with `docs/api/auth.md`; auth settings; MFA enrollment, challenge and Approve step-up on the console; TOTP recovery runbook.
  - data-auth-engineer: the session-liveness RPC; Ada's two low changes from review §12b; the second (preview) Supabase project; the row a/b/e/g/h RPCs once the owner chooses.
  - netlify-engineer: the console site (deploy mechanism, its env vars, its CSP), the main site without console functions, the `/api/chat` rate limit, removal of the old console vars.
  - agent-console-engineer: swap `requireSession` for `requireConsoleAdmin`; the deny-list (V6).
  - ux-designer-apple-hig: MFA enrollment, challenge and step-up screens; no Agents link in the app.
  - security-expert: review every `security definer` function and secret, and row c.
  - qa-engineer: the §15 tests.

## Alternatives

- **One origin with a `sessionStorage` console client** (this ADR's first draft). Cheaper: one site, one deploy. **Rejected (V1):** a same-origin script can `window.open('/console/')` and drive that window, the owner's app session is one storage key away, and every future script on `/` or `/app/` becomes a console risk. The `sessionStorage` client is kept as defence in depth on the console origin.
- **A backend-for-frontend on the console site** (refresh token in an `__Host-` HttpOnly cookie, refreshed server-side). Not adopted: it brings back cookie CSRF and a refresh race in the most sensitive code. Revisit if more than one person ever uses the console.
- **Step-up with `reauthenticate()` or token `iat`.** Rejected: the reauthenticate nonce is consumed inside `updateUser()` and can't be checked by our function; `iat` resets on every refresh.
- **SMS as the second factor.** Rejected for `super_admin`: SIM-swap risk and cost. Passkeys may be added later if Supabase supports them on our plan (unverified).
- **Role as a JWT claim via the custom access token hook.** Saves one read per request. Rejected: a demotion lags by up to an hour and a failing hook blocks every sign-in. Reconsider only if the per-request read is measured as too slow, and keep the table as the source of truth.
- **`getUser(jwt)` on every request.** Authoritative, but it would exhaust the per-IP bucket of 30 per 5 minutes for every user, since all functions share Netlify's IPs. Used only on Approve.
- **Verifying with `jose` against the JWKS.** Equivalent to `getClaims()`; `getClaims()` keeps one library and handles key rotation.
- **Keep the secret key for a few server jobs** (the D3 design). Fewer moving parts, but the owner ruled it out. It remains option (1) in each row of §9 if the owner grants a narrow exception.
- **Keep the console password beside Supabase login.** Two credentials and two lockout paths, with nothing gained once MFA is required.
- **Supabase Edge Functions for cron and webhooks.** They receive the secret key inside Supabase, and they add a second place for server code (D2). Whether that counts as "the secret key" is open question 3.

## Open questions for the owner

1. **Public exceptions to "every function checks the token and role"** (§8): `/api/public-config` and the landing-page `/api/chat` stay public. Security-expert recommends keeping the chat public but bounded (rate limit, Origin check, its own spend-limited key; review §11). Machine endpoints use their own credential. Confirm, or say if `/api/chat` should require sign-in.
2. **§9, rows a–h:** accept the recommendation per row (row c is held for security review), or grant a narrowly scoped secret-key exception for a named function.
3. **Do Supabase Edge Functions count as "the secret key"?** They hold it inside Supabase, not in Netlify or the repo. Does "never" mean "never in our code and config" or "never at all"? (Review §10.) Today's answer in this ADR: never at all.
4. **`CONSOLE_ADMIN_USER_IDS` (A33):** require the admin's UUID in a console-site env var **as well as** the role in `profiles`, so a bad migration or a database-only compromise can't open the console alone? Recommended by security-expert and by the architect; it adds one value to update when the admin account changes.
5. **The console origin's name:** a subdomain of the production domain, or a `*.netlify.app` name. Either works; a subdomain needs DNS.
6. **When to move Supabase to Pro.** Pro never pauses, and adds session time-boxing, inactivity timeouts and leaked-password protection, which Free lacks. Recommended: before the first real household signs up, and before any production use of the console.
7. **Supabase region:** match it to the Netlify Functions region to keep the per-request reads fast. The default Netlify region is **unverified**.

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

**Not verified:**
- the MFA and session behaviours listed under Risks (tests T-MFA-2, T-MFA-3, T-MFA-4, T-SESS-1, T-TOK-4, T-OAUTH-3);
- whether `pg_cron`/`pg_net` behave the same on Free, and whether cron runs prevent pausing;
- whether a `security definer` function can delete from `auth.users` on hosted Supabase;
- how two Netlify sites deploy from one repo with no build step, and whether Free plan limits are per site or per team;
- the TOTP recovery path in the Supabase dashboard;
- the Google/PKCE round trip in an installed iOS app;
- OneSignal `send_after` and cancel (row a3);
- the default Netlify Functions region;
- the exact supabase-js version and `getClaims` return shape (check at build time).
