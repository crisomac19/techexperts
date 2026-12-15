# 03 · Architecture: static Netlify site + Netlify Functions + Supabase Auth

Research date: December 2026. **Ask Tim (2026-12-15):** the home-repair helper per [ADR 0008](adr/0008-ask-tim.md) (proposed; §2 diagram, §4 layout, §6 env vars, §8 key flow). **v2.3 (2026-12-09):** Job notifications per [ADR 0007](adr/0007-job-notifications.md) (proposed; §2, §4 to §8, §11; aligned 2026-12-09 with the final ADR: caps, RPC order, one 200 body, `js/core/push.mjs`, the logout marker, the enforced minimal CSP; CDN risk accepted by the owner, D35). **v2.2 (2026-12-09):** Find pros nearby per [ADR 0006](adr/0006-find-pros-nearby.md) (§5, §6, §8). Updated 2026-12-07 for [ADR 0002](adr/0002-supabase-auth-and-roles.md) (Supabase Auth, publishable key only, `super_admin` role with MFA, console on its own Netlify site; **accepted** by the owner on 2026-12-07: console layout Option A, no Google on the console) and the security review [docs/security/auth-and-console-review.md](security/auth-and-console-review.md) (rules A1–A54, vetoes V1–V9, final review §17, wave 4 §18). **Round 2 (owner, 2026-12-07):** A33 adopted (`CONSOLE_ADMIN_USER_IDS`, fail closed), A52–A54 applied, Approve auto-publishes both sites; see [ADR 0002 "Amendments"](adr/0002-supabase-auth-and-roles.md). **v1 (2026-12-08):** scope, dev-only overrides, local mocks and the service-worker registration file per [ADR 0003](adr/0003-v1-scope-local-mocks.md) (proposed, security-reviewed in Vera's v1 review P1, awaiting owner acceptance; D24–D28). This turns the build plan ([chore-app-agent-build-plan.md](chore-app-agent-build-plan.md)) into a concrete layout that fits how this repo is already deployed ([deployment-netlify.md](deployment-netlify.md)).

## 1. Decisions

1. **Two Netlify sites from this one repo**, both static, no build step (matches `CLAUDE.md`):
   - **Main site** `https://<main-host>`, from `site/` and `netlify/functions/` (root `netlify.toml`, unchanged):
     - `/`: the marketing landing page (exists, `site/index.html`);
     - `/app/`: the installable PWA (new, `site/app/`);
     - app functions and `/api/chat`. **No console files or functions at all**, so `/console/` is a plain 404 there.
   - **Console site** `https://<console-host>` (its own `*.netlify.app` host, name chosen by the owner when creating the site), layout **Option A**: pages in `console-site/` served at the **root of the host** (`/` is the Agents page, see [04-agent-console.md](04-agent-console.md)), functions in `netlify/functions-console/`, config in `console-site/netlify.toml` (package directory `console-site`). `CONSOLE_ENABLED = "true"` only here. Only a dedicated `super_admin` account, created by the owner in the Supabase dashboard and signed in with password plus TOTP (`aal2`), gets past the first API call. No Google sign-in on the console (ADR 0002 §2, §6–§7; review V1, V2, A45).
   - How both sites deploy from one repo is netlify-engineer's ([deployment-netlify.md](deployment-netlify.md) §2, Option A); the deploy of the console site from its package directory is still **unverified** until its first test deploy.
2. **Netlify Functions are the only server code we write** (`netlify/functions/*.mjs`, served under `/api/*`). Third-party secret keys (Claude, GitHub, OneSignal REST, Resend, Twilio, Stripe, Places server key) live in Netlify environment variables and are used only there.
3. **Supabase is the data backbone**: Auth, Postgres with row-level security (RLS), and private Storage for photos.
   - **Only the project URL and the publishable key are used**, in the browser and in Functions.
   - No Supabase secret key or legacy `service_role` key exists anywhere we deploy.
   - RLS decides what each signed-in user can see, whether the request comes from the browser or from a Function acting with the user's token.
4. **Supabase Auth** for sign-up, log in, log out and forgot password (email + password), and Continue with Google **on the main site only**. supabase-js runs with `flowType: 'pkce'`. Email links use `token_hash` + `verifyOtp()`, so they work when opened in a different browser; every email template builds its link from `{{ .RedirectTo }}`, never `{{ .SiteURL }}`, so a console reset lands on the console (A47). The exact URLs are in §8. Auth email goes through custom SMTP on Resend. Owner: supabase-auth-engineer.
5. **Roles.** `public.profiles.role` is `user` (default) or `super_admin`. Users can read only their own row and can never change it ([docs/api/data-profiles.md](api/data-profiles.md), owner data-auth-engineer). Household roles (owner/member) and "pro" are separate: `household_members.role` and a `pros` row.
6. **Every function that acts for a user checks the access token and the role on every request** through the shared guards in `netlify/lib/auth/`. Each function's default export is the wrapper's return value, so the handler can't run unless the guard passes (ADR 0002 §4):
   - `export default requireUser(handler)` (app functions): Origin on writes plus the `Sec-Fetch-Site` rule, then `getClaims()` against the project's JWKS, checks `iss`, `aud`, `role`, `is_anonymous`, `exp`, then queries Supabase **as the user**, so RLS applies, and reads `profiles.role`.
   - `export default requireConsoleAdmin(handler, { approve })` (console functions), in this order: canonical host and `CONSOLE_ENABLED` (404), Origin on writes plus the `Sec-Fetch-Site` rule (403), token and claims (401), **`aal2` before the role** (A49), role `super_admin`, **the caller's UUID in `CONSOLE_ADMIN_USER_IDS`** (A33, fail closed), no `oauth` entry in `amr` and a **`password`** entry (A53, review §19.2 a), the newest under 12 hours old (from `amr`), the session-liveness RPC. The build spec for this order is [docs/api/auth.md](api/auth.md) §4.2. **Approve** (`{ approve: true }`) also needs a TOTP verification at most 5 minutes old and one `getUser()` call.
   - `export default publicRoute(handler)` only for the listed public routes: `/api/public-config` on the main site and `GET /api/console/config` on the console site. `/api/chat` is public too but keeps its own checks (rate limit, exact Origin, caps; review §18 C3).
   - **`Sec-Fetch-Site` rule** (A54) on every public, user and console function and every method, beside the Origin check, never instead of it: if present, `same-origin` passes, `none` passes on `GET`/`HEAD` only, anything else is 403; if absent, the Origin rule decides. Never on machine routes (they send no fetch metadata; the signature is their proof) and never on static pages (email links arrive `cross-site`).
   - One status rule: **401** not signed in, bad token or dead session; **403** signed in but wrong role or assurance (a role lookup error looks the same); **404** console disabled or wrong host; **500** misconfiguration only.
   - The role is never cached across requests, never read from the token and never read from `user_metadata`.
7. **Plain ES modules, no framework** for now, to keep "no build command" true. If a framework (Vite, React) is wanted later, change `CLAUDE.md` and `netlify.toml` first and record an ADR.

The build plan says keys are "called from an Edge Function" (Supabase Edge Functions). That conflicts with decision 2: we use Netlify Functions, so keys, logs and deploys are in one place. Server-side work that runs inside Supabase uses Postgres features instead (Cron, `pg_net`, `security definer` functions; see §11), not Edge Functions. Edge Functions are also given the Supabase secret key, and the owner ruled "never the secret key" means never, anywhere (ADR 0002 §3, §9), so we don't use them.

## 2. Diagram

```
 MAIN SITE  https://<main-host>   site/ + netlify/functions/   (no console files; CONSOLE_ENABLED unset)
 Phone / browser
 ├─ /            landing page (static) ───────── POST /api/chat (public, rate limit + Origin) ─► Claude API (key A)
 ├─ /app/        PWA: index.html + /app/sw.js (scope /app/)
 │     ├─ js/auth/ (supabase-js, publishable key, PKCE, session in localStorage; ordinary accounts only)
 │     │     ├─ sign up / log in / log out / reset ───────────────────────────► Supabase Auth
 │     │     ├─ Continue with Google ──► Supabase Auth ──► Google ──► /app/auth/callback/?code= (exact URL)
 │     │     └─ email links: confirm ──► /app/auth/callback/?token_hash=…  reset ──► /app/reset/?token_hash=…
 │     ├─ supabase-js (publishable key + user JWT) ───────────────────────────► Postgres (RLS) / Storage (private, RLS)
 │     ├─ OneSignal Web SDK v16 from https://cdn.onesignal.com/sdks/web/v16/ (path-scoped script-src; risk accepted, D35), loaded only by js/core/push.mjs,
 │     │  only where push can be offered or is on, never on sign-in or join pages; app ID only; login with a JWT from /api/notify/token
 │     │     └─ worker /push/onesignal/OneSignalSDKWorker.js (scope /push/onesignal/; fallbacks only if the iPhone check fails:
 │     │        1. nested /app/push/onesignal/, 2. importScripts in /app/sw.js after a new owner decision amending D8; ADR 0007 §5)
 │     └─ fetch /api/*  with  Authorization: Bearer <user access token>
 │                │
 │                ▼
 │   Main-site Netlify Functions (app provider keys; NO Supabase secret key, NO console code)
 │     ├─ requireUser(handler) (netlify/lib/auth/): getClaims(token) via JWKS + iss/aud/role/is_anonymous/exp
 │     │                                 ─► query as the user (RLS), read profiles.role ─► 401 / 403 / handler
 │     ├─ publicRoute: public-config, chat (landing helper: rate limit, Origin, caps)
 │     ├─ user:    notify (notify_begin RPC as the caller), notify/token (OneSignal identity JWT), pros/search, pros/saved,
 │     │           tim (Ask Tim: ask_tim_begin RPC as the caller, then a level-first NDJSON stream from Claude, key A; ADR 0008), quotes …
 │     ├─ machine: /api/hooks/reminders (HMAC + timestamp ≤5 min, IDs only, idempotent), stripe-webhook (Stripe signature)
 │     └─ ──► Claude API (key A: chat, tim) · OneSignal REST · Resend · Twilio · Google Places (Text Search, Place Details) · Stripe · Cloudinary (optional) · Sentry · PostHog
 │
 CONSOLE SITE  https://<console-host>   console-site/ + netlify/functions-console/   (CONSOLE_ENABLED = "true")
 Owner's browser, dedicated super_admin account only (created in the Supabase dashboard; no Google, no open sign-up)
 ├─ /login/  /forgot/  /reset/   sign-in documents (CAPTCHA, if used, only on /login/)
 └─ /        Agents page (static shell, vendored supabase-js, no third-party scripts, strict CSP)
       ├─ own supabase-js client: publishable key, PKCE, session in sessionStorage, own storageKey
       ├─ password ─► MFA challenge (TOTP, aal2) ─► fresh TOTP (≤5 min) before Approve ─────► Supabase Auth
       ├─ reset link ─► /reset/?token_hash=… ─► TOTP ─► new password ─► sign out other sessions
       └─ fetch /api/console/*  with  Authorization: Bearer <super_admin aal2 token>  (Origin = console host)
                  │
                  ▼
     Console-site Netlify Functions (console keys only)
       ├─ requireConsoleAdmin(handler, { approve }) (netlify/lib/auth/), every request, in order:
       │     host = console host, CONSOLE_ENABLED (else 404) ─► Origin + Sec-Fetch-Site (403) ─► token + claims (401)
       │     ─► aal2 (403) ─► role super_admin (403) ─► UUID in CONSOLE_ADMIN_USER_IDS (403; unset = nobody)
       │     ─► no oauth in amr, newest password <12 h (403) ─► session-liveness RPC (401)   Approve: + totp ≤5 min + getUser once
       ├─ publicRoute: GET /api/console/config (Supabase URL + publishable key only)
       ├─ agents, chat (streaming ≤60 s), run (background ≤15 min), jobs, proposals, approve, reject
       ├─ Netlify Blobs (console site): jobs, proposals, counters, audit log (incl. MFA factor changes)
       └─ ──► Claude API (key B, own spend limit) · GitHub REST (Approve only, GITHUB_TOKEN, D28)

 Inside Supabase (production project; previews and localhost use a second, test-only project):
   Cron (pg_cron) ─► security definer SQL claims due reminders ─► pg_net POST https://<main-host>/api/hooks/reminders
                                                   (fixed URL; IDs only, HMAC-SHA256 + timestamp, key in Vault)
   Signup trigger ─► public.profiles row (role 'user'); super_admin set only by owner-run SQL after TOTP enrollment
   No Edge Functions, no secret key.
```

Credentials on each arrow:
- Browser to Supabase (both sites): publishable key plus the user's JWT.
- Browser to Functions: the user's JWT (Bearer), on the site the page came from. The console's token is `aal2` and lives only in the console origin's `sessionStorage`.
- Functions to Supabase: publishable key plus the same user JWT. No Supabase secret key exists.
- Supabase Cron to main-site Functions: an HMAC-SHA256 signature over timestamp plus body, with a 32-byte key held in Vault and in one main-site env var (rejected if older than 5 minutes; idempotent by reminder id; the target URL is fixed to the main host).
- Stripe to main-site Functions: Stripe's webhook signature.
- Functions to third parties: each provider's key from that site's env vars. Each site has its own `ANTHROPIC_API_KEY`; only the console site has `GITHUB_TOKEN` (D28).

## 3. Netlify facts this design depends on

| Fact | Value | Source |
|---|---|---|
| Synchronous function limit | 60 s, not configurable | [Functions configuration](https://docs.netlify.com/build/functions/configuration/) |
| Streaming response | 60 s and 20 MB | [Functions API](https://docs.netlify.com/build/functions/api/) |
| Background function | 15 min; client gets `202` right away; `config: { background: true }` | [Background functions](https://docs.netlify.com/build/functions/background-functions/) |
| Scheduled function | 30 s execution limit; cron schedule in `config`; can't be called by URL | [Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/) |
| Modern function shape | `export default async (req, context) => Response` plus `export const config = { path: "/api/..." }` | Functions API |
| Netlify Blobs | key/value store per site; `getStore(name)`, `get/set` with `consistency: "strong"` option; 5 MB per value; no queries | [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |
| Env vars | Values per deploy context (Production, Deploy Previews, Branch deploys); scoping a key to Functions only is **not** available on the Free plan, where every variable is visible to the build; secrets don't belong in `netlify.toml`; Secrets Controller can mark values secret | [Env vars overview](https://docs.netlify.com/build/environment-variables/overview/), [Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller/) |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"], action }` in function code; Free plan allows 2 rules | [Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/) |
| Build hooks | a POST to a hook URL triggers a build and deploy | [Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/) |
| Manual deploys | `netlify deploy --dir ... --functions ...` uploads functions; drag-and-drop is for static files | [Get started with Netlify CLI](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/), [Create deploys](https://docs.netlify.com/deploy/create-deploys/) |

Consequences:

- A Claude reply must finish streaming within 60 s. Agent work that takes longer runs in a background function (see 04). The background function repeats the auth check when it starts, because the caller's 202 comes back before any work.
- The reminder send step must finish quickly. Postgres decides what is due (§8), and the Netlify function only sends a bounded batch (e.g. 100).
- Netlify Blobs is fine for console jobs, proposals and counters. App data (jobs, photos, quotes) belongs in Supabase Postgres, where it can be queried and protected by RLS.
- Two sites means two sets of env vars, two Blobs namespaces (console data lives on the console site) and two deploys. An Approve commit to `main` redeploys and, with "Stop auto publishing" off on both sites (owner, round 2), **publishes** every Git-linked site with no further click. **Unverified:** whether the Free plan's limits (2 rate-limit rules, 125,000 invocations, bandwidth) apply per site or per team; netlify-engineer to check.

## 4. Repo layout (Option A, accepted 2026-12-07)

```
site/
  index.html, assets/…          landing page (exists)
  how-it-works/ resources/ guide/   v1 info pages, linked from header and footer (D24; mobile-pwa-expert, D27)
  app/                          PWA
    index.html  manifest.webmanifest  sw.js  icons/
    js/core/                    boot code; register-sw.mjs holds the only serviceWorker.register call; whole folder never console-writable (A52, ADR 0003 §7)
    js/auth/                    sign up, log in, log out, reset, Google, session (supabase-auth-engineer); js/auth/vendor/ holds pinned supabase-js (A52, never console-writable)
    js/pages/                   one module per screen (home, account, offline, and the sign-in pages login/signup/forgot/reset/callback, which are never console-writable: ADR 0004 §6)
    js/data/                    data access (data-auth-engineer)
    js/core/push.mjs            v2.3: OneSignal loader, init, permission, login, logout and the hl.push.linked marker; the only file under js/ that may name cdn.onesignal.com (ADR 0007 §5, NT-SEC-11)
    js/lib/notify-api.mjs       v2.3: POST /api/notify with keepalive and the 10-minute pending list (hl.data.notify.pending.v1)
    js/  (planned after v1: router.js, api.js, board.js, job.js, camera.js, pros.js)
    account/ offline/           v1 signed-in Account screen and the offline fallback (D24)
    css/app.css                 design tokens from the product document
    auth/callback/              Google PKCE return and email confirmation (index.html)
    login/ signup/ forgot/ reset/  sign-in screens; reset/ takes the recovery link
  push/onesignal/               OneSignalSDKWorker.js (D8)
console-site/                   console site only (Option A); served at the root of <console-host>
  netlify.toml                  publish = "console-site", functions = "netlify/functions-console", no build command
  index.html                    the Agents page (/)
  login/ forgot/ reset/         sign-in documents (CAPTCHA, if used, only in login/, review A15)
  vendor/                       pinned supabase-js (no CDN, no third-party scripts)
netlify/
  functions/                    main-site functions, one file per endpoint; v1: chat.mjs (/api/chat), public-config.mjs (/api/public-config); v2.2: pros-search.mjs, pros-saved.mjs; v2.3: notify.mjs, notify-token.mjs; Ask Tim: tim.mjs (/api/tim, ADR 0008); no console code
  functions-console/            console functions, bundled only by the console site; v1: config, agents, chat (NDJSON stream), run-background, jobs, proposals, approve, reject (D16, ADR 0004)
  lib/                          shared server code (system-prompt.mjs exists); Ask Tim (ADR 0008): anthropic-client.mjs (the main site's one Anthropic client factory), tim-common.mjs (api-integration-expert), tim-prompt.mjs (home-repair-expert: prompt, the one tool, the emergency backstop patterns and message)
    auth/                       guards: requireUser, requireConsoleAdmin, publicRoute, requireMachine; dev-override.mjs: devBaseUrl(), supabaseUrl() (supabase-auth-engineer; D26, ADR 0003 §2)
    console/                    console helpers, incl. the response-header helper (agent-console-engineer); settings.mjs is the only reader of GITHUB_TOKEN and ANTHROPIC_API_KEY (D28), claude.mjs the only Anthropic client factory (ADR 0003 §3), policy.mjs the write allow-list (ADR 0004 §6)
supabase/
  migrations/                   SQL owned by data-auth-engineer
  tests/                        RLS tests
tests/                          Playwright e2e + axe (see 05)
  mocks/                        local Supabase (127.0.0.1:54321), Anthropic (:54331), GitHub (:54332) mocks; test-only, never imported by site/, console-site/ or netlify/ (D26, D27, ADR 0003 §4)
  local/                        local runner: scratch copy, CSP placeholder swap, one site at a time on localhost:8888 (D26, D27, ADR 0003 §5–6)
.claude/agents/                 agent definitions
docs/adr/                       architecture decision records
```

`netlify/lib/` already exists so shared modules aren't mistaken for functions. Keep that convention. Console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages (review A43, test T-GUARD-2). Guards come only from `netlify/lib/auth/index.mjs`; the dev overrides and the one `SUPABASE_URL` reader come only from `netlify/lib/auth/dev-override.mjs` (ADR 0003 §2). One Anthropic client construction per site: `netlify/lib/anthropic-client.mjs` on the main site (used by `chat.mjs` and `tim.mjs`; until it exists, `netlify/functions/chat.mjs`; [ADR 0008](adr/0008-ask-tim.md) §4), `netlify/lib/console/claude.mjs` on the console site (ADR 0003 §3). There is no `supabase-admin.mjs`: no module creates a client with a secret key. `site/console/` no longer exists under Option A; any file there is a mistake, and the main `netlify.toml` no longer has a `/console/*` header block (removed by netlify-engineer, review §18 D5): with no console files on the main site, nothing there needs console headers, and `/console/` is a plain 404.

Never console-writable (A52, ADR 0002 Amendment 4): `site/app/sw.js`, every `vendor/` folder under `site/`, and the whole folder `site/app/js/core/**`, which holds the app's only `navigator.serviceWorker.register` call in `site/app/js/core/register-sw.mjs` (decided in [ADR 0003](adr/0003-v1-scope-local-mocks.md) §7, A52b). The console refuses any proposed `site/` file containing `serviceWorker.register` or `importScripts(`. Full list: [04](04-agent-console.md) §7.2–7.3.

## 5. Public configuration without a build step

The browser needs a few **public** values:
- the Supabase URL and **publishable key** (`sb_publishable_...`);
- the OneSignal app ID;
- the Stripe publishable key.

There is **no Maps browser key**: Find pros nearby has no map and calls Google only from functions ([ADR 0006](adr/0006-find-pros-nearby.md)).

Serve them from a tiny public function, `GET /api/public-config`. The OneSignal app ID is its `onesignalAppId` field: `null` when `ONESIGNAL_APP_ID` is unset or `NOTIFY_ENABLED` is `"false"`, and then the app offers no notifications ([ADR 0007](adr/0007-job-notifications.md) §5). A fourth field, `askTimEnabled`, is `true` only when `ASK_TIM_ENABLED` is exactly `"true"`; with `false` the app renders no Ask Tim entry ([ADR 0008](adr/0008-ask-tim.md) §6). It never reports on `ANTHROPIC_API_KEY`. It reads env vars and returns JSON with `Cache-Control: public, max-age=300`. Nothing is committed and nothing secret is in the response.

This function has no auth check by design: the page needs it before anyone can sign in. Review it like a security boundary. A test asserts the response contains no value matching `sb_secret_`, `eyJ` (legacy JWT keys), `sk_` or any env var not on its allow-list.

It runs on the **main site** only. The console site serves no app functions and sets no CORS headers, so the console has its own config source, **accepted by security-expert** (review §17.4; agent-console-engineer builds it): `GET /api/console/config`, wrapped in `publicRoute`. It answers `GET` only (405 otherwise) and 404 unless the canonical-host and `CONSOLE_ENABLED` checks pass; reads exactly `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; returns 500 if the key starts with `sb_secret_`; and returns exactly `{ supabaseUrl, publishableKey }` with `no-store`. It is the one named exception to "every console function runs `requireConsoleAdmin`" (T-GUARD-1 lists it by name). A committed static `config.js` in `console-site/` would also be acceptable.

## 6. Environment variables

Two Netlify sites, each with its own variables (review §16). "—" means the variable must **not** be set on that site. Redeploy after any change (functions read env vars at deploy time).

The Free plan **can't scope variables to Functions only**: every variable is also visible to the build, and a fork pull request's deploy preview runs that PR's own `netlify.toml` and install scripts (review A48, V9). So:
- every secret on both sites has a value in the **Production** context only; Deploy Previews and Branch deploys stay unset (checked at every env change, test T-ENV-1);
- both sites set `NPM_FLAGS=--ignore-scripts`;
- console deploy previews are off;
- netlify-engineer checks Netlify's sensitive-variable policy for fork PRs and sets it to require approval (unverified on Free).

| Name | Secret? | Main site | Console site | Used by |
|---|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no (public) | yes | yes | public-config / console config, `netlify/lib/auth/`, every function that queries as the user |
| `ANTHROPIC_API_KEY` | yes | yes: key A, its own spend limit, shared by `/api/chat` and `/api/tim` (D39 (6)) | yes: key B, a **different** key and spend limit | `/api/chat`, `/api/tim` / console chat and run |
| `ASK_TIM_ENABLED` | no | optional: **only `"true"` turns `/api/tim` on; unset means off** (the reverse of the other switches); also drives `askTimEnabled` in `/api/public-config` | — | Ask Tim kill switch ([ADR 0008](adr/0008-ask-tim.md) §6) |
| `ASK_TIM_MODEL` | no | optional; default `claude-sonnet-5-5`; any id not in the code's evaluated-models list is ignored | — | `/api/tim` model (D39 (2), ADR 0008 §4) |
| `CONSOLE_ENABLED` | no | — (unset) | `"true"` | every console function returns 404 without it |
| `GITHUB_TOKEN` (was `CONSOLE_GITHUB_TOKEN`; renamed by the owner, D28) | yes | — (**never**) | yes, Production context only | Approve (D7, D28). Code reads `GITHUB_TOKEN` only, never both names |
| `NETLIFY_BUILD_HOOK_URL` | yes | — | optional | console redeploy button (see 04) |
| `CONSOLE_GITHUB_REPO`, `CONSOLE_GITHUB_BRANCH` | no (integrity matters) | — | optional, Production context only; defaults `crisomac19/techexperts` and `main` | `settings.mjs`: repo reads and the Approve commit (D24, D28; `docs/api/console.md` §11) |
| `CHAT_ENABLED` | no | optional: only `"false"` turns `/api/chat` off | — | `/api/chat` kill switch (D18; [deployment-netlify.md](deployment-netlify.md) §3.2) |
| `URL`, `DEPLOY_PRIME_URL`, `CONTEXT` | no; set by Netlify, read-only | provided | provided | guard host and Origin checks, `devBaseUrl()`; `/api/chat` also accepts `DEPLOY_PRIME_URL` as an Origin (D18, ADR 0003 §2) |
| `CONSOLE_ADMIN_USER_IDS` | no (integrity matters; only the owner sets it) | — (**never**) | **required**, Production context only: comma-separated `super_admin` UUIDs (A33, owner round 2). **Unset or empty fails closed:** no console function except the config route lets anyone through. A change needs a redeploy, so demoting in SQL stays the fastest stop | `requireConsoleAdmin` (after the role) |
| `SUPABASE_HOOK_SECRET` (name to confirm) | yes, narrow; 32 random bytes (64 hex chars) | yes (ADR 0002 §9 row a, accepted) | — | `/api/hooks/reminders`: verifies the HMAC-SHA256 signature over body + timestamp; the same key sits in Supabase Vault. One secret per purpose |
| `GOOGLE_MAPS_API_KEY` (was `GOOGLE_MAPS_SERVER_KEY` here) | yes; restricted to Places API (New), no application restriction (Netlify has no fixed IP); every other Places method capped at 0 per day | yes, Production context only | — (**never**) | `/api/pros/search`, `/api/pros/saved` ([ADR 0006](adr/0006-find-pros-nearby.md) §6). No browser Maps key exists |
| `PROS_ENABLED` | no | optional: only `"false"` turns both pros functions off | — | Find pros nearby kill switch (ADR 0006 §2) |
| `ONESIGNAL_APP_ID` / `ONESIGNAL_REST_API_KEY` | no / yes | yes; the REST key Production context only | — (**never**) | `/api/public-config` / `/api/notify` ([ADR 0007](adr/0007-job-notifications.md) §6) |
| `ONESIGNAL_IDV_PRIVATE_KEY` | yes (base64 PEM, ES256) | yes, Production context only | — (**never**) | `/api/notify/token`: OneSignal Identity Verification JWTs (D33 (8)) |
| `NOTIFY_ENABLED` | no | optional: only `"false"` turns both notify functions off and hides the opt-in | — | notifications kill switch (ADR 0007 §2) |
| `RESEND_API_KEY` | yes | yes | — | email from functions (invites, fallback reminders) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_FROM` | yes | yes | — | SMS |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY` | yes / no | yes (payments still an open decision) | — | payments |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | no / yes | optional | — | photo transforms |
| `NPM_FLAGS` = `--ignore-scripts` | no | yes | yes | blocks install scripts in builds (A48) |
| `SENTRY_DSN`, `POSTHOG_KEY` | no (public by design) | yes | server-side only if wanted; **no browser scripts** on the console (review A14) | monitoring |
| `DEV_ANTHROPIC_BASE_URL`, `DEV_GITHUB_API_URL`, `DEV_GOOGLE_PLACES_URL` (D32), `DEV_ONESIGNAL_URL` (ADR 0007 §6, D34) | no | — (**never** in Netlify, any context) | — (**never** in Netlify, any context) | local runs only, in the scratch copy's `.env`. Read only through `devBaseUrl()`, which ignores them unless `CONTEXT === "dev"` and the host is `127.0.0.1` or `localhost` (D26, ADR 0003 §2). There is no `DEV_SUPABASE_URL`: local runs set `SUPABASE_URL` itself, accepted as `http:` only under the same two gates |

Rule: a provider key goes only on the site whose functions call that provider. The console site holds only Supabase public values, its own Claude key, the GitHub token and console flags.

Deploy previews (D19, A14, [ADR 0003](adr/0003-v1-scope-local-mocks.md) §8, Vera v1-review-console §9.5): main-site previews use the dev Supabase project, but the committed `/app/*` CSP names only the production host, so `/app/` sign-in does not work on previews in v1, by decision. Auth is tested locally against the mocks or the dev project.

Local runs (D26, [ADR 0003](adr/0003-v1-scope-local-mocks.md) §4–6): dummy values only for `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `SUPABASE_PUBLISHABLE_KEY`, written to the scratch copy's `.env`, never to a committed file; `SUPABASE_URL=http://127.0.0.1:54321`. `SUPABASE_URL` that is not `https:` makes every reader of it answer 500 outside `CONTEXT=dev` (read through `supabaseUrl()`).

Must never be set on either site (review V4):
- `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` or any `sb_secret_…` value; the project has no secret keys;
- `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`, `ANTHROPIC_LOG`, `ANTHROPIC_CUSTOM_HEADERS`, or any `DEV_*` variable: the SDK reads the first four on its own if a client is built without explicit options, and always reads the last two; every client passes `apiKey`, `baseURL` and `logLevel: "warn"` explicitly, so this list is a second line of defence (D26, ADR 0003 §3, Vera v1 review P1-8);
- the legacy JWT secret, or any imported signing key;
- any secret value in a Deploy Previews or Branch deploys context.

Removed by ADR 0002:
- `SUPABASE_ANON_KEY`: replaced by `SUPABASE_PUBLISHABLE_KEY`; disable the legacy key in Supabase once unused;
- `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET`: the console uses Supabase sign-in, the `super_admin` role and TOTP.

Secrets held in the **Supabase dashboard**, not ours to deploy:
- Google OAuth client ID and secret (Auth → Providers);
- the Resend SMTP credentials (Auth → SMTP);
- the CAPTCHA secret (its site key is public);
- in Vault: the reminders hook key, and the SHA-256 hash of any Netlify → database RPC secret (ADR 0002 §9).

## 7. Data model (build plan + proposed changes)

data-auth-engineer owns the schema. These are proposals for it to accept or reject. **v2 (Phase 2a, the household job board) builds a subset with the changes in [ADR 0005](adr/0005-v2-job-board.md) (proposed): households, members, invites, chores and chore photos only, all writes through `security definer` RPCs, urgency band computed in a view.**

| Table | Change from the build plan | Why |
|---|---|---|
| `profiles` | `id` (= `auth.users.id`), `role` (`user`, `super_admin`), `created_at`; created by a signup trigger; select-own RLS; no client write grants; trigger lock on `role` | ADR 0002; spec and tests in [api/data-profiles.md](api/data-profiles.md) |
| `households` | `id, name, timezone (IANA), created_by, created_at` (ADR 0005 §1) | `timezone` decides "today" for due dates, repeats and the urgency band |
| `household_members` (new) | `household_id, user_id, role (owner, member), display_name, joined_at` instead of a `members` array on `households`; unique `user_id` in v2 (one household per user) | RLS policies can join on it ("is the caller a member of this household?"); `display_name` because `profiles` is own-row only (ADR 0005 §1) |
| `chores` | add `created_by, category, trade, severity, urgency_band, completed_by, completed_at, verified_at`; status enum: `open, assigned, in_progress, done, verified, reopened, needs_pro, cancelled`. **v2 (ADR 0005 §1–4):** no `trade` and no stored `urgency_band` (computed in the `chore_board` view); `due_on date` instead of `due_at`; adds `notes, room, assignee_id, repeat_unit, repeat_every, repeat_of, completion_note, verified_by, reopen_reason, reopened_at, cancelled_at, updated_at`; no client writes, one RPC per transition; no delete, cancel only | Notify the creator on completion; urgency score in [01](01-use-case-and-scoring.md) |
| `chore_photos` | add `uploaded_by`; `kind` in `before, after, progress, receipt, pro_completion`. **v2:** adds `household_id, storage_path`; kinds `before, after, progress` only (ADR 0005 §6) | Evidence trail |
| `quotes` (new) | `id, job_id, pro_id, amount_cents, currency, notes, valid_until, status (sent, accepted, declined, expired)` | Several pros quote one job |
| `jobs` | keep; drop the single `quote` field; add `accepted_quote_id`, status `quote_requested, quoted, booked, pro_done, verified, paid, cancelled` | Matches the pro flow |
| `pros` | add `user_id`, `place_id` (Google; allowed to store), `phone_verified`, `license_number`, `license_checked_at` | "Pro" is a row, not a `profiles.role`; verified flags set only by trusted paths (§11) |
| `notification_prefs` (new) | `user_id, push, email, sms, quiet_start, quiet_end, timezone`. **v2.3 (ADR 0007 §4):** only `user_id` (pk), `push_assigned`, `push_done`, `updated_at`; per account; no row = both on; written only by `set_notification_prefs`. Plus `private.notify_sends` (idempotency and limits per `chore_events` id) | Reminders need the rest |
| `reminders` | add `status (pending, sending, sent, failed)`, `attempts` | Postgres claims rows before sending, so retries are safe (§8) |
| `household_invites` (new) | `household_id, code_hash, created_by, expires_at, used_by`. **v2:** adds `id, created_at, used_at, revoked_at`; 10-character code shared by link `/app/join/#code=…`, no email; redeemed by `redeem_invite()` (ADR 0005 §5) | Invite a partner without the Auth admin API (§11) |
| `audit_events` (optional) | who changed what status, when | Disputes with pros |

Storage: one private bucket `chore-photos`, path `household/{household_id}/chore/{chore_id}/{uuid}.webp` (v2: `.jpg` when the browser can't encode WebP, as on iOS Safari; members view photos with `download()` and object URLs, not signed URLs; ADR 0005 §6). Storage RLS policies allow household members, who view photos through short-lived signed URLs or `download()` from their own client (Storage policies govern signing too). **Pro access to photos is held** (ADR 0002 §9 row c): security-expert did not accept pro-made signed URLs, because the pro's client picks the expiry and access could outlive the quote. It needs a separate security review when photos are designed.

## 8. Key flows

**Sign up, log in, log out, forgot password, Google.**
- **Sign up and log in** run entirely in the browser through supabase-js against Supabase Auth.
- **New accounts.** The signup trigger creates the `profiles` row with role `user`.
- **Confirmation and reset emails** are sent by Supabase Auth through Resend SMTP. Templates build links from `{{ .RedirectTo }}` with a `token_hash`, which the page verifies with `verifyOtp()`. Each call passes its own origin's exact page: `emailRedirectTo: 'https://<main-host>/app/auth/callback/'` for sign-up, `redirectTo: 'https://<main-host>/app/reset/'` for an app reset, `redirectTo: 'https://<console-host>/reset/'` for a console reset (A47).
- **Google (main site only).** `signInWithOAuth({ provider: 'google', options: { redirectTo: 'https://<main-host>/app/auth/callback/' } })`. Supabase redirects back with a PKCE code, and the app exchanges it in the same browser. The callback accepts `next` only as a same-origin path and drops `?code=` from the URL.
- **Log out.** `signOut()` ends the session. The access token itself stays valid until it expires (default 1 hour), so console endpoints also check that the session is live. On a device linked to OneSignal, the push module's sign-out cleanup also logs OneSignal out, driven by its own `hl.push.linked` marker rather than an `hl.data.` key, and re-checked at every boot (ADR 0007 §5, NT-SEC-7). No auth-module change.
- **Exact URLs** (ADR 0002 §2 is the single source; trailing slash always):

| Site | Path | Purpose |
|---|---|---|
| main | `/app/login/`, `/app/signup/`, `/app/forgot/` | sign-in screens |
| main | `/app/auth/callback/` | Google return (`?code=`) and email confirmation (`?token_hash=…&type=email`) |
| main | `/app/reset/` | recovery link (`?token_hash=…&type=recovery`), then a new password |
| console | `/` | Agents page |
| console | `/login/`, `/forgot/` | sign-in, request a reset |
| console | `/reset/` | recovery link, then TOTP, then a new password, then other sessions signed out |
| console | `/api/console/*` | console functions |

  There is no `/app/auth/confirm`, no `update-password` page and no console OAuth callback.
- **Supabase production project:** Site URL `https://<main-host>/app/`. Redirect allow-list, exact, nothing else: `https://<main-host>/app/auth/callback/`, `https://<main-host>/app/reset/`, `https://<console-host>/reset/`.
- **Supabase dev/preview project** (test data only): `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**` (review A35).
- **Google Cloud production client:** JavaScript origin `https://<main-host>` only; redirect URI = the Supabase callback shown in the dashboard.
- **Sign-up and reset never reveal whether an account exists** (Confirm email and Confirm phone both on; uniform messages).

Details: `docs/auth/**` and `docs/api/auth.md` (supabase-auth-engineer) and `docs/design/flows/` (Wren).

**Every protected request.** The browser sends `Authorization: Bearer <access token>` (never a cookie, query string or body). The function calls a guard.

App functions, `export default requireUser(handler)`:
1. Origin check on writes, plus the `Sec-Fetch-Site` rule on every method (403).
2. `getClaims(token)` checks the signature against the JWKS, plus `exp`, `iss`, `aud = authenticated`, `role = authenticated` and `is_anonymous !== true`. Failure returns 401.
3. With a client carrying the caller's token, the guard reads `profiles.role` (RLS: own row only). No row, a wrong role or a read error all return the same 403. A missing env var is 500.
4. The handler runs with the same user-scoped client, so PostgREST checks the token again and RLS applies.

Console functions, `export default requireConsoleAdmin(handler, { approve })`, on every request and in this order: canonical host and `CONSOLE_ENABLED` (404), Origin on writes and the `Sec-Fetch-Site` rule on every method (403), token and claims (401), `aal = aal2` (403 `mfa_required`, before the role so the server is role-blind until the second factor), role `super_admin` (403), the caller's UUID in `CONSOLE_ADMIN_USER_IDS` (403; unset, empty or no valid UUID = nobody passes), no `amr` entry may be `oauth` and one must be `password` (403, A53, review §19.2 a), the newest `password` entry under 12 hours old (403 `session_too_old`), the session-liveness RPC `session_is_live()` (401). Approve also requires a `totp` `amr` entry at most 5 minutes old (403) and calls `getUser()` once (401).

There are no extra function invocations. The added cost is one Supabase round trip for app calls, two for console calls.

**Create and assign a job, and the two alerts (v2.3, [ADR 0007](adr/0007-job-notifications.md), proposed).**
1. The browser writes only through the job-board RPCs (`create_chore`, `assign_chore`, `complete_chore`; ADR 0005 §2), which each add a `chore_events` row.
2. After a successful assign to someone else (or a create with someone else as assignee), or a complete, it adds `{ chore_id, event, at }` to `hl.data.notify.pending.v1` and calls `POST /api/notify { chore_id, event: "assigned" | "done" }` with `keepalive`. It drops the entry on any answer except 502, 504 or a network failure; those are re-sent once on the next load or `online` event if younger than 10 minutes, then dropped. This is also the only retry for OneSignal's 429 and 5xx.
3. The function (`requireUser`) runs in this order: `POST` only (405); kill switch `NOTIFY_ENABLED === "false"` (503 `unavailable`); `ONESIGNAL_APP_ID` and `ONESIGNAL_REST_API_KEY` present (else 500 `not_configured`, before the RPC so no event is claimed); body at most 1 KB with a UUID `chore_id` and a known `event`, other fields ignored (400 `bad_input`); then the `security definer` RPC `notify_begin(chore_id, event)` **with the caller's JWT** (5 s timeout). The RPC:
   - finds the chore and checks membership (`not_found` for missing or not yours), then the caller's own matching event from the last 10 minutes (`no_event`). **These two steps take no lock**; only after an event is found does it lock the household row, so the counts are exact;
   - claims the event once in `private.notify_sends` (one OneSignal `idempotency_key` per event; a repeat within 10 minutes and under 3 attempts gets the same key and the stored recipients, intersected with current members, never widened; then `already_sent`);
   - applies the caps to new claims that have a recipient: **per actor 20 an hour and 30 a day, per household 60 a day** (`rate_limited` with `retry_after_seconds`), and **per recipient at most 10 received an hour**, dropped silently. The numbers are tunable by Theo and the owner, not removable (D34 keeps them as orchestrator defaults);
   - returns the recipients: the new assignee for `assigned`; the creator for `done`, or every other current member when the creator finished it or has left; never the actor; minus opt-outs. It also returns the title and the actor's display name. A skip reason (`self`, `stale`, `no_recipients`, `recipient_limit`, `already_sent`; never `opted_out`) goes only into the log.
4. With no recipients the function answers 200 `{ "result": "ok" }`, **the same body as a send** (NT-SEC-4 (b)). Otherwise it makes **one** OneSignal request to those `external_id`s (8 s timeout, no retry inside the function), with Wren's text built from the RPC's values, a link to `/app/job/?id=`, a collapse topic per job and kind, and the RPC's key, then answers the same 200. Errors: 404, 409, 429, 503 drop the pending entry; 502 `upstream_error` and 504 `upstream_timeout` keep it; 500 for `not_configured`, an RPC error or OneSignal 401/403 (ADR 0007 §7). Push only; no email fallback in v2.3 (D33).
5. **On the device** (Juno, `site/app/js/core/push.mjs`): the SDK loads only when the Account "Notifications" section or an offer card is on screen, at boot on a device that is opted in, or when the `hl.push.linked` marker is set; never on `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/**`, `/app/join/` or `/app/start/` (its join view takes an invite code; N9-1), with or without the trailing slash (N9-2). Permission is asked only from a tap, `OneSignal.Notifications.requestPermission()` before any other `await`. After permission, `POST /api/notify/token` and `OneSignal.login(userId, jwt)`; the marker is set **before** `login()` is called, so a `login()` that fails after the SDK stored the External ID still leaves a marker, and cleared only after `logout()` resolves (N9-5). Sign-out and every boot log OneSignal out when the marker is set and nobody, or someone not opted in, is signed in; a mismatched External ID is logged out before the new `login`.
6. **CSP** (Nico, Vera reviews; NT-SEC-9): ship the **enforced minimal** policy, not Report-Only. `/app/*` gets `script-src 'self' https://cdn.onesignal.com/sdks/web/v16/` and `connect-src` adds `https://api.onesignal.com`; `img-src` and `worker-src` unchanged. A new `/push/onesignal/*` block: `default-src 'none'; script-src https://cdn.onesignal.com/sdks/web/v16/; connect-src https://api.onesignal.com`, `Cache-Control: no-cache`. The sign-in, join and `/app/start/` paths keep today's policy with no OneSignal source, checked by a post-deploy header test. Then run it on desktop Chrome, installed Android and the iPhone Home Screen app, reading the page and worker consoles; a host is added only after Vera's review of the exact violation. Report-Only may only trial a narrower policy; no `report-uri` or `report-to`.

**Reminders (inside Supabase, then send).**
1. Supabase Cron runs every 5 minutes. It calls a `security definer` SQL function that selects due `pending` reminders (`limit 100`), applies quiet hours and marks them `sending`.
2. `pg_net` POSTs a minimal batch of IDs (`reminder_id`, `external_id`, template key; no names, addresses or photos) to the fixed URL `https://<main-host>/api/hooks/reminders` (held in the SQL, `https` only, never a deploy permalink or preview host). The timestamp plus the body is signed with HMAC-SHA256, using a 32-byte key read from Vault.
3. The function verifies the signature in constant time, rejects timestamps older than 5 minutes, sends through OneSignal, and returns per-item results. Sends are idempotent by `reminder_id`.
4. A later cron run reads `net._http_response` (kept 6 hours), marks items `sent` or puts them back to `pending` with `attempts + 1`, and gives up after 3 attempts (`failed`).
5. The urgency band is recomputed daily by another cron job.

This replaces the earlier `reminders-tick` Netlify scheduled function, which needed the secret key. Accepted by the owner: ADR 0002 §9 row a.

**Complete with evidence.** The assignee uploads an `after` photo (required), then `complete_chore` sets the status to `done` (ADR 0005 §2, §6). Then `POST /api/notify { event: "done" }` alerts the checker(s) as above, with a link to the job, where they tap **Looks good** or **Reopen**. Offline, writes are refused; there is no outbox (ADR 0005 §7).

**Find pros nearby (v2.2, [ADR 0006](adr/0006-find-pros-nearby.md), proposed).** From a job in Needs a pro:
- `POST /api/pros/search { chore_id, trade, details? }` (`requireUser`). The function calls `pro_search_begin` as the caller: membership, status `needs_pro`, the household's 5-digit ZIP (`households.zip`, set by any member; never from input, never a street address or device location) and the quota (10 per user an hour, 15 per household a day). It then makes one Places API (New) **Text Search** (`"{trade} in {zip}"`, Enterprise SKU, fixed field mask, 10 results, Google's order, no score), and returns the results with Google Maps attribution data.
- The person calls, texts or opens the website themselves. Saving the chosen business is the `save_chore_pro` RPC from the browser, which stores **only the place ID** in `chore_pros` (Google's terms forbid storing names or phones), with `pro_saved` and `pro_removed` events.
- `POST /api/pros/saved { chore_id }` (`requireUser`) shows the saved pro: `pro_details_begin` returns the stored place ID (60 per user, 20 per household a day), then one **Place Details** call (Enterprise SKU). Results live in page memory only.
- No geocoding, no map, no browser key, no CSP change. Google daily quotas (30 Text Search, 30 Place Details, every other method 0) cap the spend. Test accounts only until the owner publishes Terms and a Privacy Policy that reference Google's terms (D31). Nothing is called vetted.

**Ask Tim ([ADR 0008](adr/0008-ask-tim.md), proposed).** From the job page or the Jobs board, `/app/tim/`:
- `POST /api/tim { job_id?, messages[] }` (`requireUser`; switch `ASK_TIM_ENABLED === "true"`, else 503). Up to 10 questions of 600 characters per chat. The function runs a keyword emergency backstop, then `ask_tim_begin` as the caller: household required (403 `no_household`), job membership (404), and the count (10 per person an hour, 30 a day, 60 per household a day; 429), recorded **before** the Claude call. The RPC returns the job's title, room and category; the client never sends job text.
- The 200 is NDJSON: a `level` line first (`diy`, `diy_careful`, `pro`, `emergency`, parsed from the model's `LEVEL:` header and only ever raised by the server), an `emergency` line when the backstop matched, `text` deltas, at most one validated `video_search` phrase (DIY levels only; the browser builds the YouTube search link), then `done` or `error`. Claude is aborted at 50 s.
- Nothing is stored on the server except who asked and when. Threads live in the tab's `sessionStorage` and are cleared on Log out. Logs hold no question, answer, job text or ids. `/app/tim/` gets the CSP without OneSignal. Test accounts only (D39 (3)).

**Quotes.** Pros who have signed up see `quote_requested` jobs sent to them (RLS) and submit to `quotes` as themselves. How they view the job's photos is held for security review (§7 Storage, ADR 0002 §9 row c). The household accepts one; the others expire.

**Agents page (console), on the console site only** (`https://<console-host>/`).
1. Setup, once (review A32, Q9): the owner creates a **dedicated** console account in the Supabase dashboard (the console has no sign-up page and no Google), completes one password reset from `https://<console-host>/forgot/` (proves the mailbox and that the link lands on `/reset/` on the console host), and enrolls TOTP plus a second authenticator, keeping the setup key offline and outside the password manager. Then the owner runs Ada's guarded promotion block ([data-profiles.md](api/data-profiles.md) §4) in the Supabase SQL editor (it refuses an account with any identity other than `email`, A53), and adds the account's UUID to `CONSOLE_ADMIN_USER_IDS` on the console site and redeploys. The console address is never a Google account. The owner's household account stays an ordinary `user`, and the app has no link to the console.
2. Each visit: the console's own supabase-js client (vendored, `sessionStorage`, PKCE) signs in with the password on `/login/`, then runs the MFA challenge on `/` to reach `aal2`.
3. It fetches `GET /api/console/config`, then calls `GET /api/console/agents`. On 200 it shows the UI. On 401/403 it shows the same "not available" screen; 403 `mfa_required` sends the owner to the challenge.
4. Every `/api/console/*` request runs `requireConsoleAdmin(handler)`: agents, chat, run, jobs, proposals, approve and reject. After 12 hours from sign-in the owner signs in again; after 30 idle minutes the page signs itself out.
5. Approve (`requireConsoleAdmin(handler, { approve: true })`): the console runs a fresh TOTP challenge, sends the new token and the hash of the proposal it showed, and the function re-checks everything (TOTP ≤ 5 min, `getUser`, hash match) before following [04](04-agent-console.md) §6: allow-list, content checks, one fast-forward commit to `main` (D6).
6. Emergency, fastest first (A21): set the role back to `user` in SQL (next request refused); revoke `GITHUB_TOKEN` at GitHub (D28); unset `CONSOLE_ENABLED` and redeploy, then delete or lock old console deploys (their permalinks already get 404 from the host check, A46).

**Payments (Phase 3, test mode first; still an open owner decision).** Stripe Connect. Connect's platform pricing is either **"Stripe handles pricing"** (no Connect fees for the platform) or **"You handle pricing"**, at **0.25% + 25¢ per payout** ([Stripe Connect pricing](https://stripe.com/connect/pricing)). Card processing fees are separate ([Stripe pricing](https://stripe.com/pricing)). Webhooks (`/api/stripe-webhook`) verify the signature with `STRIPE_WEBHOOK_SECRET`. How the webhook writes to Postgres without the secret key is ADR 0002 §9 row f (a single-purpose RPC with a header secret whose hash is in Vault), deferred until payments are decided.

## 9. Supabase facts

- **Free plan:** 500 MB database per project, 2 free projects, 50,000 monthly active users, unlimited API requests. **Projects pause after 1 week of low activity**; paused projects can be restored for up to a year. **Pro** ($25/month) never pauses ([Supabase pricing](https://supabase.com/pricing), [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)).
- Consequence: a paused project stops sign-in, every function's role check and the reminder cron. Use Pro before any real household uses it, or keep test activity going.
- **Sessions on Free never expire on their own;** time-box and inactivity timeouts are Pro features ([Sessions](https://supabase.com/docs/guides/auth/sessions)). The console enforces its own 12-hour limit from `amr`. **Leaked-password protection** is also Pro only ([Password security](https://supabase.com/docs/guides/auth/password-security)). The owner decided to move to Pro before any real household signs up (ADR 0002, owner answers).
- **Two projects:** production, and a test-only project for deploy previews and local development (the Free plan's 2 projects). Both in the same region as the Netlify Functions; the owner confirms the exact value in both dashboards.
- **Auth email:** the built-in SMTP sends only to project team members, at 2 emails per hour. Custom SMTP (Resend) is required before anyone outside the team signs up or resets a password ([Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)).
- **Token verification:** use asymmetric JWT signing keys, so `getClaims()` verifies locally. `GET /auth/v1/user` (what `getUser()` calls) is limited to 30 requests per 5 minutes **per IP**, and all functions share Netlify's IPs ([Signing keys](https://supabase.com/docs/guides/auth/signing-keys), [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)).
- RLS on every table from day one, with a test that a second user can't read the first user's data (build-plan rule 3).

## 10. Phase gates

The build plan's diagram didn't survive the copy; these gates are reconstructed from its text:

| Gate | After | Must be true to continue |
|---|---|---|
| **G1** | Phase 1: Backend & Auth | See the list below |
| **G2** | Phase 2: Chores & Photos + Reminders (in parallel) | Create → assign → remind (Supabase Cron → hook → OneSignal) → complete with after-photo → creator notified, end to end; push works on an installed PWA on Android **and** iPhone; email fallback works; quiet hours respected; reminder retries don't double-send; e2e + axe tests green |
| **G3** | Phase 3: Handyman Marketplace | Places search with correct attribution and field masks; pro sign-up with phone verification set only by a trusted path; quote → accept → pro_done → verify; Stripe in **test mode** only; a pro can't see other households' photos (test) |
| **G4** | Phase 4: QA & Release | Full test suite green; Lighthouse performance and accessibility budgets met; Sentry and PostHog live; owner signs off on any real payments or messages (build-plan rule 8); owner deploys manually |

G1 requires all of the following:
- **Sign-in flows:** sign up, log in, log out and forgot password work with email and password, and Continue with Google works. This includes the Google round trip **in an installed iPhone app** (or a documented fallback).
- **Auth email:** goes through custom SMTP.
- **Signing keys:** the project uses an asymmetric (ES256) signing key, and the legacy `anon`/`service_role` keys are disabled.
- **Two Supabase projects:** production has exact redirect URLs only; previews and localhost use the test project.
- **Console site:** deployed from `console-site/` on its own host with its own env vars, secrets in the Production context only; the main site answers 404 for `/console/` and every `/api/console/*` path (T-KILL-1); an old console deploy permalink gets 404 (T-KILL-3); with `CONSOLE_ADMIN_USER_IDS` unset or not holding the caller, a valid `aal2` `super_admin` gets 403; an `oauth`-started `super_admin` session gets 403 (T-OAUTH-5); cross-site and same-site `Sec-Fetch-Site` get 403 on every function class (T-FETCH-1); proposals touching `sw.js`, `vendor/`, `site/push/` or containing `serviceWorker`, `importScripts` or `respondWith` are refused (T-PATH-3).
- **MFA:** the `super_admin` account has a verified TOTP factor; `aal1` gets 403 on console endpoints; Approve with a TOTP older than 5 minutes gets 403 (T-MFA-1, T-MFA-2); a console reset link lands on the console host (T-OAUTH-4).
- **No secret key anywhere:** no Supabase secret or `service_role` key exists in the repo, the Netlify env vars or the browser (scan passes).
- **profiles and roles:** the profiles RLS tests pass, including "user can't change own role".
- **Guard tests** (one per endpoint class): an anonymous call gets 401; an expired, forged, wrong-`iss`/`aud` or anonymous-user token gets 401; a `user` calling `/api/console/*` gets 403; an `aal1` `super_admin` gets 403 `mfa_required` without the role being read; a demoted `super_admin` gets 403 on the next request; a signed-out token gets 401 on console endpoints; a console call on the wrong host or with `CONSOLE_ENABLED` unset gets 404; every function's default export is a guard wrapper (T-GUARD-1). The full list is the security review's §15.
- **Tables and storage:** all tables exist with RLS, the two-user RLS test passes, and the photo bucket is private.
- **Public config:** `/api/public-config` returns no secrets.
- **API notes:** written in `docs/api/`.

## 11. Server jobs without the secret key

ADR 0002 removes the Supabase secret key. These planned features used it. Each one's replacement is listed here; the options and trade-offs are in ADR 0002 §9. **The owner accepted every row on 2026-12-07; pro photo access stays held for security review.** No Supabase Edge Functions either (owner: never the secret key, anywhere).

| Feature | Recommended design (no secret key) | Credential |
|---|---|---|
| Reminder tick | Supabase Cron + `security definer` SQL claims due rows; `pg_net` → `/api/hooks/reminders` sends | HMAC over body + timestamp, IDs only (key in Vault + main-site env var) |
| Notify fan-out | `security definer` RPC `notify_begin()` (was `notify_targets()`) called with the caller's JWT: event check, recipients, idempotency and limits in one place ([ADR 0007](adr/0007-job-notifications.md) §3) | User JWT |
| Pro photo access | **Held** for a separate security review (pro-made signed URLs not accepted) | — |
| Super_admin promotion, support | Owner runs SQL in the Supabase dashboard | Owner's dashboard login |
| Pro phone verified | Supabase Auth phone verification + `security definer` RPC reads `phone_confirmed_at` | User JWT |
| License / ID checks | Owner-run SQL or a super_admin-only RPC (vetting still open) | Owner / super_admin JWT |
| Stripe webhook writes | Deferred with payments; then a single-purpose RPC; the secret arrives in a request header and only its hash is in Vault | Stripe signature + RPC secret |
| Delete my account | Client deletes its photos (RLS), then a `security definer` RPC deletes rows and the auth user (unverified on hosted Supabase); else a manual deletion | User JWT |
| Invite a partner | Invite code emailed by a function through Resend; the invitee signs up and redeems it via an RPC | User JWT + Resend key |

Rule for all of them: a `security definer` function is as powerful as the secret key inside its body. Each one:
- lives in a non-exposed schema, or answers only about `auth.uid()`;
- sets `search_path = ''` and has execute revoked from `public` and `anon`;
- ships with allow and deny tests;
- gets security-expert review.

Machine secrets (review §10, A51): 32 random bytes (checked as 64 hex or 43+ base64url characters), one per purpose. Database → Netlify calls carry IDs only and an HMAC-SHA256 signature over timestamp plus body, are rejected after 5 minutes, are idempotent by record id, and go to a fixed `https://<main-host>` URL. Netlify → database calls go to a **single-purpose** function that does one fixed, validated, idempotent write; the secret arrives in a request header (never as an argument), and only its SHA-256 hash is stored in Vault. Vetoed (V4): the legacy `service_role` key or JWT secret, an imported signing key used to mint tokens, and any general-purpose definer RPC guarded only by a shared secret.

## Sources

Netlify, Supabase and Stripe pages linked inline above. Supabase Auth sources (JWTs, JWT fields, signing keys, sessions, MFA, PKCE, passwords, Google, redirect URLs, SMTP, rate limits, CAPTCHA, custom access token hook, managing user data, database functions, webhooks, Cron, pg_net) are listed with fetch dates in [ADR 0002](adr/0002-supabase-auth-and-roles.md) and the security review's table S1–S18. Claude API usage (models, streaming, tool use) is covered in [04-agent-console.md](04-agent-console.md).

## Not yet verified

- `@netlify/blobs` `onlyIfMatch`/`onlyIfNew` on hosted Blobs, and where `included_files` land at run time (ADR 0004).

- Supabase Storage and bandwidth limits on the Free plan (only database size, MAU, API requests and pausing were checked).
- Netlify plan-specific limits on function invocations and Blobs storage, and whether they (and the 2 rate-limit rules) apply per site or per team now that there are two sites. Check the current plan page before launch.
- Whether the console site deploys from its package directory `console-site/` with its own `netlify.toml` and no build step, without the root `netlify.toml` overriding it (netlify-engineer, first test deploy).
- Whether function invocations on an old deploy permalink use that deploy's env snapshot (T-KILL-3; the host check stays either way), and Netlify's fork-PR sensitive-variable setting on Free.
- Whether Supabase Cron and `pg_net` behave the same on the Free plan, and whether cron activity prevents pausing.
- Whether a `security definer` function can read `auth.sessions` and delete from `auth.users` on hosted Supabase.
- The Google sign-in and PKCE round trip in an installed iOS Home Screen app (the console has no Google, so T-OAUTH-3 no longer applies to it).
- Whether `mfa.verify()` on an `aal2` session refreshes the `totp` timestamp in `amr` (T-MFA-2), and the TOTP recovery path for the `super_admin` account.
- OneSignal (ADR 0007): the SDK's full CSP host list and whether the v16 page bundle loads more code from the CDN (the device-console run on the enforced minimal CSP, §8), whether a worker at `/push/onesignal/` serves an iOS Home Screen app whose manifest scope is `/app/` and opens the tapped job inside it, `web_push_topic` on iOS, and Liquid rendering of `contents`.
- The default Netlify Functions region, and the latency of the per-request role read from there to the Supabase region (the owner confirms both regions match).
