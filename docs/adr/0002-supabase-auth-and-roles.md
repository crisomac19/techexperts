# 0002 Supabase Auth with the publishable key only, and a super_admin role read from the table

Status: proposed
Date: 2026-12-07
Deciders: owner (to accept), software-architect (author). Reviews needed: security-expert (trust boundaries move), data-auth-engineer (schema), supabase-auth-engineer (auth flows and the guard).

## Context

The owner asked (task T2, 2026-12-07): sign-up, log in, log out and forgot password with email and password, plus "Continue with Google"; a `profiles` table with a `role` (default `user`) that users can read but never change; only `super_admin` may open the Agents page, chat with agents or Approve; **every Netlify Function checks the Supabase access token and the role on every request**; **use only the project URL and the publishable key, never the secret key**.

Facts that bind the design:

- Static PWA on Netlify, Netlify Functions are the only server code, no other servers (D2). Netlify Free plan (D5). Supabase for auth, data and photos (D3). Approve commits straight to `main` (D6).
- D3's practice column says "the service-role key is used only in Netlify Functions", and `docs/03-architecture.md` (before this ADR) planned that key for reminders, notify and admin tasks. The Agent Console was gated by its own password (`CONSOLE_PASSWORD_HASH`, an HMAC cookie; `docs/04-agent-console.md` §4). The owner's instruction replaces both.
- Supabase keys: the publishable key "only reaches what Row Level Security allows"; the secret key "bypasses Row Level Security" ([API keys](https://supabase.com/docs/guides/getting-started/api-keys), via `knowledge/data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md`).
- Verifying a user's token: `getClaims()` verifies the JWT locally against the project's JWKS when the project uses **asymmetric signing keys**. With the legacy shared secret (HS256), or without WebCrypto, it falls back to a request to the Auth server, like `getUser()` ([auth-js `getClaims` source docs](https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/src/GoTrueClient.ts); [JWTs](https://supabase.com/docs/guides/auth/jwts)). `getUser()` always calls `GET /auth/v1/user`.
- `/auth/v1/user` shares the **per-IP** sign-in bucket: 30 requests per 5 minutes, burst 30 ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), page updated 2026-10-26). Netlify Functions call from Netlify's IPs, so calling `getUser()` on every request would rate-limit all users together.
- JWKS: edge-cached for 10 minutes; client libraries may cache keys 10 more minutes ([Signing keys](https://supabase.com/docs/guides/auth/signing-keys)).
- Sessions: access tokens last 5 minutes to 1 hour (default 1 hour). Signing out deletes the session rows. A locally verified token stays valid until `exp`. To reject a signed-out token, check that its `session_id` still exists in `auth.sessions` ([Sessions](https://supabase.com/docs/guides/auth/sessions)).
- PKCE: supabase-js defaults to `flowType: 'implicit'` (auth-js source, `DEFAULT_OPTIONS`), so PKCE must be set explicitly. The PKCE code is valid for 5 minutes and can be exchanged once. The verifier is stored locally, so "the code exchange must be initiated on the same browser and device where the flow was started" ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)). For email links, the docs give a `token_hash` + `verifyOtp()` template that has no such limit ([Passwords](https://supabase.com/docs/guides/auth/passwords)).
- Google: `signInWithOAuth({ provider: 'google' })`; Google's client ID and secret go into the Supabase dashboard; scopes `openid`, `userinfo.email`, `userinfo.profile` ([Login with Google](https://supabase.com/docs/guides/auth/social-login/auth-google)). Redirect targets must be on the project's Redirect URLs allow-list ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)).
- Auth email: the built-in SMTP sends only to the project team's addresses, at **2 emails per hour**, with no SLA. Production needs custom SMTP. Resend is a listed provider ([Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp); [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)).
- Roles must not live in `user_metadata`: "Users can edit their own user metadata ... Don't use user metadata ... in RLS policies or authorization logic" ([Managing user data](https://supabase.com/docs/guides/auth/managing-user-data)).
- The custom access token hook runs before every token is issued, including on `token_refresh`, and can add claims such as an admin flag ([Custom access token hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)).
- Supabase plans: all include unlimited API requests; Free includes 50,000 monthly active users ([Supabase pricing](https://supabase.com/pricing), search excerpt 2026-12-07). Free projects pause after a week of low activity (D3).
- Ada's design note `docs/api/data-profiles.md` already defines `public.profiles (id, role in ('user','super_admin'), created_at)`. It has select-own RLS, no client write grants and a trigger lock on `role`. 13 PGlite tests pass.

## Decision

**1. Sign-in methods.** We will use Supabase Auth from the browser with supabase-js. The client is created with the project URL, the publishable key and `auth: { flowType: 'pkce' }`. Supported:
- `signUp`, `signInWithPassword`, `signOut`;
- forgot password: `resetPasswordForEmail`, then `updateUser({ password })` on the reset page;
- `signInWithOAuth({ provider: 'google' })` with a `redirectTo` on our allow-list.

Email links (confirm sign-up, reset password) use the `token_hash` template and `verifyOtp()`, not the PKCE code. A link opened in another browser, such as Mail opening Safari instead of the Home Screen app, still works. Auth email goes through custom SMTP on Resend. supabase-auth-engineer owns the flows (`site/app/js/auth/**`, `docs/auth/**`, `docs/api/auth.md`).

**2. Keys.** We will use only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), in the browser and in Functions. No Supabase secret key (`sb_secret_...`) or legacy `service_role` key will exist in the repo, the browser or Netlify env vars. The project uses **asymmetric JWT signing keys** (RS256 or ES256). If it was created with the legacy JWT secret, we rotate before G1, so `getClaims()` verifies locally and never falls back to the rate-limited `/auth/v1/user`. Legacy `anon`/`service_role` keys are disabled once nothing uses them.

**3. One guard in every user-facing function.** `netlify/lib/auth/` (owner: supabase-auth-engineer) exports `requireUser(req)` and `requireRole(req, 'super_admin')`. Each call does the following, every request, with no cross-request caching of identity or role:
1. Read `Authorization: Bearer <access token>`. If it's missing, return 401.
2. Verify signature, `exp`, `iss` and `aud = authenticated` with `getClaims(token)` on a client built from the publishable key. If verification fails, return 401.
3. With a client carrying the caller's token (`global.headers.Authorization`), `select role from profiles where id = sub`. RLS lets the caller read only their own row. No row or a database error means fail closed: 403 or 503, never 200.
4. Compare the role: 403 if it isn't allowed.
5. **Console endpoints only:** also confirm the token's `session_id` is still live. This uses a `security definer` RPC from data-auth-engineer that answers only about `auth.uid()`, so log out and "sign out everywhere" take effect at once on the console.

The function then does its work with that same user-scoped client, so RLS still applies to every row it touches.

**4. Role source: the table, on every request; no hook claim.** We will read `profiles.role` from Postgres on every protected request and will not add a custom access token hook. Reasons:
- the owner asked for a check on every request;
- a demotion takes effect on the next request, instead of after up to an hour (the token lifetime);
- a broken hook would block every sign-in and token refresh.

Cost on Free (D5):
- no extra Netlify invocations, because the check runs inside the same invocation;
- one indexed primary-key read through the Data API (unlimited on every Supabase plan);
- one JWKS fetch per cold function instance, served from Supabase's edge cache.

Latency is one round trip to Supabase per request (not measured; see Open questions).

**5. Who may call what.**

| Class | Endpoints and pages | Check |
|---|---|---|
| Public | `GET /api/public-config` (URL, publishable key, OneSignal app ID, other public IDs); `POST /api/chat` (the landing-page helper) | None. Public by design: rate limit only. See Open question 1 |
| Signed-in user | `/app/` data calls, `POST /api/notify`, `POST /api/places-search`, quotes, any future app endpoint | `requireUser` (role `user` or `super_admin`) |
| super_admin | The Agents page (`/console/`), agent chat (`POST /api/console/chat`, `POST /api/console/run`, `GET /api/console/jobs/:id`), proposals list and view, **Approve** and Reject, `GET /api/console/agents`: **all of `/api/console/*`** | `requireRole('super_admin')` plus the live-session check |
| Machine | Scheduled functions (no URL, can't be called from outside), `POST /api/stripe-webhook` (Stripe signature), any `/api/hooks/*` called by Supabase (shared secret) | Not a user JWT; each one's own credential. See section 7 |

`/console/` stays a static shell that holds no secrets or data. It shows a sign-in screen, and it shows the Agents UI only after `GET /api/console/agents` returns 200. The functions are the real gate. The background function `console-run` repeats the check when it starts, because its 202 is returned before any work.

**6. Console session replaces the console password.** `POST /api/console/login` and `/logout`, `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, the HMAC cookie and `netlify/lib/console/auth.mjs`'s `requireSession` are removed. The console signs in with Supabase Auth like the app. Because `/`, `/app/` and `/console/` share one origin and localStorage, the console uses its own supabase-js client:
- `storage: window.sessionStorage` and its own `storageKey`, so a script running on `/app/` (OneSignal SDK, analytics) can't read a super_admin's console session from another tab;
- `/console/` loads no third-party scripts and gets a strict CSP.

Bearer tokens in a header aren't sent automatically, so the cookie CSRF defence is no longer needed; the Origin check stays.

**7. What supersedes what.** This ADR, once accepted, supersedes:
- **D3, practice column**: "the service-role key is used only in Netlify Functions" becomes "no Supabase secret or service-role key is used anywhere; Functions use the publishable key plus the caller's JWT".
- **D6, last sentence**: "Security relies on the password gate" becomes "relies on Supabase sign-in plus the `super_admin` role checked on every request".
- `docs/03-architecture.md` §1–2, §5–6, §8 and §10 (rewritten alongside this ADR).
- `docs/04-agent-console.md` §2 (login/logout rows, `requireSession`), §4 (password gate), §7.4 and §7.5 (login rate limit) and the env-var checklist.
- The "service-role key in functions after checking the caller" lines in these files: the `system-architecture`, `supabase-data-auth`, `netlify-functions`, `web-security` and `secrets-management` skills; `knowledge/data-auth-engineer/docs/03-...`; `knowledge/data-auth-engineer/examples/02-pro-signed-photo-url/`; `knowledge/software-architect/docs/02-...` and `examples/03-...` (step 7). Owners: agent-builder for skills and knowledge, the orchestrator for `04`, `decisions.md` and `README.md`.

**8. Features that the old design built on the secret key.** We will not use the secret key for them silently. Each has a recommended secret-free design below. The owner decides each one (Open question 2).

| # | Feature | Why it had no user JWT or needed more than RLS | Options | Recommendation |
|---|---|---|---|---|
| a | **Reminder tick** (scheduled; due reminders across all households) | Runs on a timer with no user. It reads every household's reminders and prefs and marks them sent | (1) Secret key in `reminders-tick` only. (2) **Supabase Cron (`pg_cron`) runs a `security definer` SQL function that claims due reminders (marks them `sending`), then `pg_net` POSTs a minimal batch to `POST /api/hooks/reminders`.** The batch holds the reminder id, the OneSignal `external_id` (user UUID) and a template key, and the request carries a shared secret kept in Supabase Vault and a Netlify env var. A later cron run retries rows whose `net._http_response` failed (kept 6 h). (3) Schedule each push in OneSignal when a job is claimed (`send_after`) and cancel it on unclaim or done; no tick at all. (4) Drop scheduled push; email digest only | **(2)**. Selection and state stay inside Postgres, and the Netlify function only sends. The shared secret can trigger only sends of rows Postgres chose; it can't read data. Check (3) with api-integration-expert as a later simplification |
| b | **Notify fan-out** on user actions (assigned, done, verify) | The caller must reach other members' push IDs and quiet hours, which RLS-as-caller may hide | (1) Secret key in `notify`. (2) **`security definer` RPC `notify_targets(chore_id, event)` called with the caller's JWT.** It checks membership and returns only the other members' user UUIDs plus a `quiet_now` flag, never emails or phones. (3) Database webhook on `chores` to `/api/hooks/*` with a shared secret | **(2)**. The caller is a member, so the user JWT is the right credential. Use (3) only if offline replays prove unreliable |
| c | **Pro photo signed URLs** | Pros had no Storage read, so a function signed with the secret key after checking `jobs` | (1) Secret key in `photos-sign` only. (2) **A `storage.objects` SELECT policy for a pro on photos of chores linked to them by an active `jobs` row.** Storage policies govern creating signed URLs too (`knowledge/data-auth-engineer/docs/02-...`), so the pro's own client signs (300 s) or downloads. (3) Drop pro photo access | **(2)**. Downside: the pro's client picks the expiry, so a pro could make a long-lived URL for a photo they may already see. Vera to accept or require (1) |
| d | **Super_admin promotion and support tasks** (role changes, look up or ban a user) | Clients can never write `role` | (1) Secret key in an admin function. (2) **The owner runs SQL in the Supabase dashboard** (`docs/api/data-profiles.md` §4). (3) A `security definer` RPC callable only by `super_admin` | **(2)**. Rare, and it keeps role changes out of reach of any deployed code and of console agents |
| e | **Pro onboarding: mark a pro phone-verified or license-checked** | The pro can't be allowed to set their own verified flags | (1) Secret key in the verify function. (2) **Phone check through Supabase Auth's own phone verification. A `security definer` RPC then sets `pros.phone_verified` from `auth.users.phone_confirmed_at` for `auth.uid()`.** (3) License or ID checks: owner-run SQL or a super_admin RPC | **(2) for phone; (3) for license/ID**, once vetting is decided (still open) |
| f | **Stripe webhook** writes payment status | Stripe calls us with no user | (1) Secret key in `stripe-webhook` only. (2) The webhook verifies Stripe's signature, then calls a `security definer` RPC guarded by a Vault-held shared secret that may only upsert `payments` and `jobs.status`. (3) Store the Stripe events and let the client poll Stripe through a function | **Defer.** Payments are still an open owner decision. If they go ahead, (2), with Vera's review; (1) is the fallback |
| g | **Delete my account** (privacy rule 6) | `auth.admin.deleteUser` needs the secret key | (1) Secret key in a `delete-account` function. (2) The client deletes its photos through Storage (RLS), then a `security definer` RPC deletes the caller's rows and `auth.users` row. (3) A manual owner-run deletion within 30 days, on request | **(2), proven by a test at G1; else (3) before launch.** That an RPC can delete from `auth.users` on hosted Supabase is **unverified** |
| h | **Invite a partner** to a household | `auth.admin.inviteUserByEmail` needs the secret key | (1) Secret key. (2) **An invite code or link. Resend sends the email from a function. The invitee signs up normally and redeems the code with a `security definer` RPC** | **(2)**. The Resend key is not a Supabase key |

## Consequences

- Positive: no key that bypasses RLS exists anywhere we deploy, so a leaked Netlify env var or a function bug can't read every household. RLS is the single access model for the browser and for Functions. One guard module serves every function. The console loses its own password system (scrypt, HMAC cookie, lockout counter) in favour of a maintained one. A demoted admin loses access on the next request.
- Negative: work that the secret key did in a line of code becomes `security definer` RPCs, cron jobs and Vault secrets that data-auth-engineer must write, test and keep correct. A `security definer` function is as powerful as the secret key inside its own body, so each one needs Vera's review and allow/deny tests.
- Harder: the reminder path now spans Postgres (`pg_cron`, `pg_net`, Vault) and a Netlify function, so there are two places to debug. A new shared secret (`SUPABASE_HOOK_SECRET`, name to confirm) exists, narrower than the secret key but still a secret.
- Cost: one extra Supabase round trip per protected request, with unmeasured latency; no plan cost. JWKS key rotation: allow about 20 minutes for caches (Supabase guidance).
- Risk: one origin. A super_admin token sits in that tab's sessionStorage, and an XSS on `/console/` gives an attacker Approve rights to `main`. Mitigated by the strict CSP, no third-party scripts on `/console/`, the live-session check, and optional MFA step-up for Approve (Open question 3).
- Risk: a free Supabase project that pauses stops sign-in, every function check **and** the cron. The app and console fail closed until it is resumed (D3: move to Pro before real households).
- Risk: Google sign-in and PKCE from an **installed iOS Home Screen app**. The OAuth redirect may return to Safari or an in-app browser view instead of the app's storage, and the code exchange fails. **Unverified.** QA tests it on a real iPhone at G1. Fallback: email/password in the installed app, Google in the browser.
- Risk: console agents can propose files under `supabase/migrations/**` and `site/app/**` (allow-list in 04 §7.2). A proposal could grant itself `super_admin` or weaken the guard. Add `netlify/lib/auth/**` and `site/app/js/auth/**` to the deny-list. Review any migration touching `profiles`, `auth` or `security definer` as a security change.
- Follow-ups:
  - supabase-auth-engineer: the guard in `netlify/lib/auth/` with its API note (`docs/api/auth.md`), flows, email templates and redirect URLs;
  - data-auth-engineer: the session-liveness RPC and the RPCs in section 8 once the owner chooses;
  - netlify-engineer: remove `CONSOLE_PASSWORD_HASH`/`CONSOLE_SESSION_SECRET`, rename `SUPABASE_ANON_KEY` to `SUPABASE_PUBLISHABLE_KEY`, re-spend the freed rate-limit rule, and add the CSP for `/console/`;
  - agent-console-engineer: swap `requireSession` for the guard and update the allow-list;
  - security-expert: review this ADR and every `security definer` function;
  - qa-engineer: two-user and role tests, plus the iPhone OAuth test.

## Alternatives

- **Role as a JWT claim via the custom access token hook.** It saves one read per request, and RLS can read `auth.jwt()` cheaply. Rejected: a demotion lags by up to the token lifetime (default 1 hour), and the owner asked for a check on every request. A failing hook blocks every sign-in. Reconsider only if the per-request read is measured as too slow. Even then, keep the table as the source of truth and treat the claim as a UI hint.
- **`getUser(jwt)` on every request.** It is authoritative from the Auth server, but `/auth/v1/user` is limited to 30 requests per 5 minutes per IP, and all our calls come from Netlify's IPs. Keep it only as a manual fallback if asymmetric keys can't be used, with IP forwarding, which itself needs the secret key ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)).
- **Verifying with `jose` against JWKS directly.** It works ([JWTs](https://supabase.com/docs/guides/auth/jwts)) and is equivalent to `getClaims()`. Using `getClaims()` keeps one library and handles key rotation for us.
- **Keep the secret key for a few server jobs** (the D3 design). Fewer moving parts, but the owner ruled it out. It remains option (1) in each row of section 8 if the owner grants a narrow exception.
- **Keep the console password alongside Supabase login.** Two systems and two secrets to rotate; the owner asked for roles instead.
- **Console on its own origin** (a second Netlify site or subdomain), so its storage is fully separate from `/app/`. Stronger isolation, but a second site, deploy and function set. Reconsider if any third-party script has to run on `/console/`.
- **Supabase Edge Functions for cron and webhooks.** They would need the secret key too, and they break D2 (one place for server code).

## Open questions for the owner

1. **"Every Netlify Function checks the token and role"**: we read this as every function that acts for a user. `/api/public-config` must stay public (it hands out the publishable key needed to sign in), and so must the landing-page chat helper `/api/chat` (visitors aren't signed in). Stripe and Supabase callbacks have no user. Confirm, or say if `/api/chat` should require sign-in.
2. **Section 8, rows a–h:** accept the recommendation per row, or grant a narrowly scoped secret-key exception for a named function.
3. **MFA for super_admin:** require TOTP (aal2) on console endpoints, and a fresh MFA check before Approve? Recommended by the architect; Vera to confirm.
4. **Supabase region:** match it to the Netlify Functions region to keep the per-request role read fast. The default Netlify region is **unverified**.

## Sources

Fetched 2026-12-07 from the Supabase docs source (github.com/supabase/supabase, `apps/docs/content/guides`) or the rendered pages:
- JWTs and verification: https://supabase.com/docs/guides/auth/jwts
- Signing keys, JWKS caching, rotation: https://supabase.com/docs/guides/auth/signing-keys
- Sessions, expiry, sign-out and `session_id`: https://supabase.com/docs/guides/auth/sessions
- PKCE flow: https://supabase.com/docs/guides/auth/sessions/pkce-flow
- Passwords, `token_hash` email templates: https://supabase.com/docs/guides/auth/passwords
- Google: https://supabase.com/docs/guides/auth/social-login/auth-google
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Auth rate limits (rendered numbers): https://supabase.com/docs/guides/auth/rate-limits
- Custom access token hook: https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
- Managing user data (user_metadata, signup trigger): https://supabase.com/docs/guides/auth/managing-user-data
- Database webhooks, Vault for the key: https://supabase.com/docs/guides/database/webhooks
- Cron and pg_net: https://supabase.com/docs/guides/cron, https://supabase.com/docs/guides/database/extensions/pg_net
- supabase-js `getClaims`/`getUser`/`flowType` default: https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/src/GoTrueClient.ts
- Pricing (unlimited API requests, 50,000 MAU on Free): https://supabase.com/pricing (search excerpt; re-check before launch)

**Not verified:**
- whether `pg_cron`/`pg_net` behave the same on the Free plan, and whether cron runs count as activity that prevents pausing;
- whether a `security definer` function can read `auth.sessions` and delete from `auth.users` on hosted Supabase;
- OneSignal `send_after` and cancel (option a3);
- the Google/PKCE round trip in an installed iOS app;
- the default Netlify Functions region;
- the exact supabase-js version and `getClaims` return shape (check at build time).
