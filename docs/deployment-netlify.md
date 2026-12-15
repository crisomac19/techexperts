# Deploying Hearthlist to Netlify

Owner: netlify-engineer (Nico). Task T7, revised 2026-12-07 (console layout Option A decided, canonical auth URLs, A48 secret contexts, step 23 guarded promotion). Status of this file:

- **Live today:** one Netlify site (the main site) with the landing page and the chat helper.
- **Written 2026-12-08, not reviewed or deployed:** the `/*` worker CSP and the `/app/*` CSP in `netlify.toml` (section 7.1 item 5), and `console-site/netlify.toml` (section 7.2). Both wait for Vera's review and the owner's approval.
- **Planned, not applied:** the console site itself, Supabase Auth settings, the per-site env vars and the rate-limit rules. Two header changes are applied in the root `netlify.toml` (D5 and R1, 2026-12-07, after Vera's review in `docs/security/auth-and-console-review.md` §18 and the owner's approval). Any further change to `netlify.toml` or `site/_headers` needs security-expert (Vera) review and owner approval first (`netlify-platform`, change rules).
- Every planned item names its owner in the checklist (section 9). Items marked **unverified** have not been confirmed against a live deploy.

## 1. What gets deployed

| Path | Site | What it is |
|---|---|---|
| `site/` | main | Landing page, `/app/` (PWA, planned), static assets. No build step. |
| `netlify/functions/` | main | Functions for the main site: `chat.mjs` (`/api/chat`) today; app functions later. |
| `netlify/lib/` | both | Shared server code (not functions). Bundled into any function that imports it. |
| `netlify/lib/system-prompt.mjs` | main | Chatbot instructions and product facts. Update with the product document. |
| `netlify.toml` | main | Build settings and headers for the main site. |
| `package.json` | both | Function dependencies, installed by Netlify at deploy time. |
| `console-site/` (planned) | console | The Agent Console static pages (at the root of the console host) and its `netlify.toml` (section 2.3). |
| `netlify/functions-console/` (planned) | console | Console functions (`console-*.mjs`), moved out of `netlify/functions/`. |

The original design export is kept at `docs/design/hearthlist-landing-page-design.html` for reference only. It is not what ships.

## 2. Two Netlify sites from one repository

### 2.1 What Netlify supports (checked 2026-12-07)

- **Base directory** is where Netlify installs dependencies and runs the build. It defaults to the repository root. A `base` set in a root-level `netlify.toml` overrides the UI setting ([Monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)).
- **Package directory** holds a site's own source files and its `netlify.toml`. It can only be set in the Netlify UI. Netlify looks for the config file in the package directory first, then the base directory, then the root ([Monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)).
- **Publish directory** is relative to the base directory, which is the root by default ([Monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)).
- **UI versus file:** when a `netlify.toml` is present, its values override the UI for the same setting ([File-based configuration](https://docs.netlify.com/build/configure-builds/file-based-configuration/)).
- **Shared root file:** the Monorepos page also says settings in a root-level configuration apply to all sites in the repository. Those two statements don't say how a root file and a package-directory file combine. **Unverified:** test on the first console deploy (checklist step 18).
- **Builds per commit:** by default, a change in the base directory triggers a build of every connected site. A custom `ignore` command in `netlify.toml` can skip builds ([Monorepos](https://docs.netlify.com/build/configure-builds/monorepos/), [File-based configuration](https://docs.netlify.com/build/configure-builds/file-based-configuration/)). **Unverified:** the exit-code meaning of `ignore`; check the ignore-builds page before using it.

### 2.2 Why the sites can't share one publish folder

With the root `netlify.toml` (`publish = "site"`), a second site would publish the whole landing page, `/app/` and `/api/chat` on the console origin, using the console's Claude key. Vera's review (A12, A20) and ADR 0002 §6 require the console origin to serve only the console and to have no console functions on the main site.

So each site needs its own publish folder and its own function folder.

### 2.3 Layout (final: Option A, owner decision 2026-12-07)

- **Main site:** unchanged. Root `netlify.toml`: `publish = "site"`, `functions = "netlify/functions"`, `command = ""`. The main site never contains console files, and `/console/*` on it is a plain 404 once the old `site/console/` folder is gone.
- **Console site:** package directory `console-site/` (set in the UI). `console-site/netlify.toml` sets `command = ""`, `publish = "console-site"`, `functions = "netlify/functions-console"`.
- **Console pages** live in `console-site/` and are served at the root of their own host: `https://<console-host>/`, `/login/`, `/forgot/`, `/reset/` (the canonical list in section 4). Nothing is served under `/console/`.
- **Console functions** live in `netlify/functions-console/`. The main site never bundles them. `netlify/lib/` stays shared by both sites.

**Fallback rule:** if the first console test deploy shows the root `netlify.toml` overriding the console settings, stop, report to Vera and the owner, and do not fall back to `publish = "site"` on the console site.

### 2.4 Deploy flow: Approve triggers both sites

1. The owner clicks Approve in the Agent Console. The console commits the proposal straight to `main` (fast-forward only, `github-commits` skill).
2. Both sites are linked to `crisomac19/techexperts`, production branch `main`. Netlify starts a build for each site.
3. The main site builds and publishes `site/`. The console site builds `publish = ...` if its `ignore` rule doesn't skip the build.
4. If **Stop auto publishing** is off, each successful build goes live. If it is on, the owner publishes each deploy from the Deploys page. Current choice: **auto publish on**, because Approve is the owner's publish action.
5. A failed build leaves the previous deploy live. Read the deploy log before changing anything.
6. Rollback: Deploys, choose the previous good deploy, publish it. The pricing page lists one-click rollbacks as included on the Free plan.
7. **Deploy Previews are off for the console site**, so console code never runs on a pull-request preview. Netlify's Branches and deploy contexts settings can disable them ([Deploy Previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/)). Main-site previews stay on.
8. Each Approve can mean two builds, one per site. Watch the usage numbers in section 8.

## 3. Environment variables per site

### 3.1 Rules

- Values are fixed at deploy time. After any change, trigger a redeploy (Deploys, then Trigger deploy).
- **Free plan: no scoping.** Choosing a scope (for example "Functions only") is a Pro and Enterprise feature. On Free, every variable applies to every scope, including builds, functions, runtime and post-processing ([Environment variables overview](https://docs.netlify.com/build/environment-variables/overview/)). Nothing in this runbook may say "Functions scope only". The controls are the ones below: production-only values for secrets, no build command, `NPM_FLAGS=--ignore-scripts`, and this table reviewed at each change.
- **Secrets are production-only (A48, review V9).** Every secret on both sites has a value in the **Production** context only. Deploy Previews, Branch deploys and Local development stay **unset** for every secret. A fork pull request's build runs that PR's own `netlify.toml` and `package.json`, so a secret with a value in those contexts can be printed or sent out. Check at each env change (T-ENV-1: `netlify env:list --context deploy-preview` and `--context branch-deploy` show no secret).
- **Install scripts off on both sites:** `NPM_FLAGS=--ignore-scripts` (all contexts). The runtime dependencies are `@anthropic-ai/sdk`, `@supabase/supabase-js`, `@netlify/blobs` and `yaml`, pinned in `package.json` (`@anthropic-ai/sdk` keeps its caret range). No install script is known to be needed. Dev tools (`netlify-cli`, `@playwright/test`, `@axe-core/playwright`) are devDependencies and are pinned exactly. **Unverified:** that the Netlify build log shows the flag applied; check it on the first deploy.
- **Per-context values** (Free): one variable can hold a different value for Production, Deploy Previews, Branch deploys and Local development ([Environment variables overview](https://docs.netlify.com/build/environment-variables/overview/#value-per-deploy-context)). The main site uses this so previews talk to the test Supabase project.
- Never put a value in `netlify.toml`. A value set there overrides the UI value with the same name ([Environment variables overview](https://docs.netlify.com/build/environment-variables/overview/#overrides)).
- **Unverified:** whether the "Contains secret values" option (Secrets Controller) is available on Free. Check the dashboard and mark each secret if it is. It does not replace the production-only rule above.

### 3.2 Main site

| Name | Secret? | Used by | Production | Deploy Previews, Local development | Status |
|---|---|---|---|---|---|
| `SUPABASE_URL` | no | functions (token issuer check, role read), `/api/public-config` | production project URL | test project URL | Planned (new) |
| `SUPABASE_PUBLISHABLE_KEY` | no, public by design (`sb_publishable_…`) | functions, `/api/public-config` | production publishable key | test project publishable key | Planned (replaces `SUPABASE_ANON_KEY`) |
| `ANTHROPIC_API_KEY` | **yes** | `/api/chat` and `/api/tim` (Ask Tim, ADR 0008). One key, one spend limit: a busy chat can use up the limit Tim needs, and the reverse | the main site's own key, with a monthly spend limit in the Claude Console (set before any Git-linked deploy, section 9 step 0) | unset in Deploy Previews (chat then answers "not configured", Tim answers 503 `unavailable`); a local key in `.env` for `netlify dev` | Live (own key to be split from the console's) |
| `SUPABASE_HOOK_SECRET` (name to confirm) | **yes** | `/api/hooks/*` only, if the owner accepts ADR 0002 §8a | production value | unset | Conditional |
| `CHAT_ENABLED` | no | `/api/chat` kill switch: only `false` disables it (busy text); effective on the next deploy | unset (chat on) | unset | Optional, in code |
| `GOOGLE_MAPS_API_KEY` | **yes** | `/api/pros/search` and `/api/pros/saved` only (Places API (New), ADR 0006 §2). Read with `process.env`; a missing value gives 500 `server_error` and logs the name only | the Google key restricted to Places API (New) only, created in section 14 | **unset** (no Google calls from previews or branch deploys; the endpoints then answer 500) | Planned (ADR 0006 §6, section 14). Main site only, never on the console |
| `PROS_ENABLED` | no | `/api/pros/search` and `/api/pros/saved` kill switch (ADR 0006 §2). **Default: unset means on.** Only the exact value `"false"` turns both off: 503 `unavailable`, with no database call and no Google call. Any other value, including `"true"`, means on | unset (on), or `"false"` to ship dark | unset | Planned (ADR 0006 §6, optional, section 14) |
| `ONESIGNAL_APP_ID` | no, public by design (a UUID) | `/api/public-config` (returned as `onesignalAppId`); `/api/notify` | the App ID from the OneSignal dashboard (section 15.3) | unset (previews get no push: the Site URL and the CSP name production only) | Planned (ADR 0007 §6, section 15) |
| `ONESIGNAL_REST_API_KEY` | **yes** | `/api/notify` only (`netlify/lib/onesignal.mjs`). Never logged | the App API key (`os_v2_app_…`, not an Organization key), section 15.3 | **unset** | Planned (ADR 0007 §6, section 15) |
| `ONESIGNAL_IDV_PRIVATE_KEY` | **yes** | `/api/notify/token` only: signs Identity Verification JWTs. Base64 of the downloaded PEM, one line (section 15.4) | the base64 value | **unset** | Planned (ADR 0007 §6, NT-SEC-6, section 15) |
| `NOTIFY_ENABLED` | no | kill switch for `/api/notify` and `/api/notify/token` (503 `unavailable`) and for the opt-in. **Only the exact value `"false"` turns them off.** Unset means on | unset (on), or `"false"` to switch off (soft stop, section 15.10) | unset | Planned (ADR 0007 §6, optional) |
| `ASK_TIM_ENABLED` | no | `/api/tim` kill switch (Ask Tim, ADR 0008 §6), and `askTimEnabled` in `/api/public-config`. **Default off: only the exact value `"true"` turns Tim on.** Anything else, or unset, is off (503 `unavailable`) | `"true"` only after the owner steps in section 16; otherwise unset | **unset** (Tim off in previews and local runs unless a local `.env` sets it for `netlify dev`) | Planned (ADR 0008, D39, section 16) |
| `ASK_TIM_MODEL` | no | the model for `/api/tim`. Optional. The code accepts only ids on its evaluated list (`TIM_EVALUATED_MODELS` in `netlify/lib/tim-common.mjs`, ADR 0008 §4); any other value falls back to the default and logs `model_not_allowed` | unset (default `claude-sonnet-5-5`), or an evaluated id | unset | Planned (ADR 0008 §4, D39 (2)) |
| `NPM_FLAGS` | no | the build's `npm install` (A48) | `--ignore-scripts` | `--ignore-scripts` | Planned |

Never set on the main site: `DEV_ONESIGNAL_URL` (the local-only override read through `devBaseUrl()`, D34), `ONESIGNAL_*` on the console site (ADR 0007 NT-SEC-10 (b)). The other keys in this table are owned by their own experts: `RESEND_API_KEY`, Stripe and Twilio keys are secret and go here when they exist. The Google key is `GOOGLE_MAPS_API_KEY` (ADR 0006 §6); the earlier name `GOOGLE_MAPS_SERVER_KEY` is superseded and must not be used.

### 3.3 Console site

| Name | Secret? | Used by | Production | Deploy Previews | Status |
|---|---|---|---|---|---|
| `SUPABASE_URL` | no | console functions, the browser client (via config) | production project URL | unset (previews are off) | Planned |
| `SUPABASE_PUBLISHABLE_KEY` | no, public by design | console functions, browser client | production publishable key | unset | Planned |
| `ANTHROPIC_API_KEY` | **yes** | console agent calls | **a different key** from the main site, with its own spend limit | unset | Planned |
| `GITHUB_TOKEN` | **yes** | Approve (commits to `main`). Name per D28 | fine-grained PAT: one repository, Contents read and write, expiry 90 days or less; expiry date recorded | **unset**, so an Approve can never run from a preview | Planned |
| `CONSOLE_ENABLED` | no | every console function returns 404 unless the value is `"true"` | unset until the owner's go-live step (checklist step 22), then `"true"` | unset | Planned (kill switch, A20) |
| `CONSOLE_GITHUB_REPO` | no | optional; default `crisomac19/techexperts` (console reads and commits go to this repository) | Production context only | unset | Optional (`docs/api/console.md` §11) |
| `CONSOLE_GITHUB_BRANCH` | no | optional; default `main` | Production context only | unset | Optional (`docs/api/console.md` §11) |
| `CONSOLE_ADMIN_USER_IDS` | no, but integrity matters (only the owner changes it) | every console function except `GET /api/console/config`: the caller's `sub` must be in this list, in addition to `profiles.role = 'super_admin'` (owner decision 9, A33) | comma-separated `super_admin` user IDs (UUIDs); set after the account exists (checklist step 21a) | unset (previews are off, so no preview context needs it) | Adopted 2026-12-07. **Fail closed:** if unset or empty, every console function except the public config returns 403 |
| `NETLIFY_BUILD_HOOK_URL` | **yes** | a manual rebuild, if wanted | optional | unset | Optional |
| `NPM_FLAGS` | no | the build's `npm install` (A48) | `--ignore-scripts` | `--ignore-scripts` | Planned |

### 3.4 Removed from both sites

| Name | Why |
|---|---|
| `CONSOLE_PASSWORD_HASH` | Replaced by Supabase Auth and MFA (ADR 0002 §6, review §1). |
| `CONSOLE_SESSION_SECRET` | Replaced by the Supabase session (review §1). |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, any `sb_secret_…` value | Owner rule: the secret key is never used (review V4). Create none. |
| `SUPABASE_ANON_KEY` | Renamed to `SUPABASE_PUBLISHABLE_KEY`. Disable the legacy anon key in Supabase once nothing uses it. |
| Legacy JWT secret | Never copied out of Supabase (review A22). |

Also check: `GITHUB_TOKEN` and `CONSOLE_ENABLED` must **not** exist on the main site. `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`, `ONESIGNAL_IDV_PRIVATE_KEY`, `NOTIFY_ENABLED` and `DEV_ONESIGNAL_URL` must **not** exist on the console site (ADR 0007, NT-SEC-10 (b)). `GOOGLE_MAPS_API_KEY` must **not** exist on the console site (ADR 0006 §6). `DEV_GOOGLE_PLACES_URL` (the local-only override planned in ADR 0006 §2) is never set in Netlify on either site.

## 4. Supabase redirect URLs

Supabase accepts only URLs on the allow list, and `redirectTo` must match one of them ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)). The Site URL is the default when no `redirectTo` is sent.

**Canonical list (owner decisions, 2026-12-07; the single source for this runbook, the console header rule in 7.2, and the Google origins in section 5).** Use these exactly, trailing slash included. Replace `<main-host>` and `<console-host>` with the real hostnames (custom domain or `<site-name>.netlify.app`). Supabase's allow list is exact-match, so a missing slash fails sign-in. Do not add a wildcard to fix it.

- Main site `https://<main-host>`: `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/` (Google PKCE return with `?code=`, and email confirmation with `?token_hash=…&type=email`).
- Console site `https://<console-host>`: `/` (the Agents page), `/login/`, `/forgot/`, `/reset/` (recovery link `?token_hash=…&type=recovery`, then TOTP, then the new password).
- There is **no** `/app/auth/confirm` page and **no** update-password page. There is **no** console OAuth callback, because Google sign-in is off on the console.

Routes that only exist in the code above are checked against this list by supabase-auth-engineer (Needs).

### 4.1 Production project (exact URLs only, no wildcards)

- **Site URL:** `https://<main-host>/app/`
- **Redirect URLs** (exactly these three):
  - `https://<main-host>/app/auth/callback/`
  - `https://<main-host>/app/reset/`
  - `https://<console-host>/reset/`

Nothing else. In particular, no `https://**--…` pattern and no `localhost` in this project. Supabase itself recommends exact URLs in production (review A35, N11).

Email templates: every template builds its link from `{{ .RedirectTo }}`, never `{{ .SiteURL }}` (A47). Then a console reset link lands on the console host and creates its session there, not on the main origin. Each call (`signUp`, `resetPasswordForEmail`, `signInWithOtp`) passes `emailRedirectTo` or `redirectTo` for its own origin's page from this list.

### 4.2 Second project: dev and deploy previews (test data only)

- **Site URL:** `http://localhost:8888/app/`
- **Redirect URLs** (exactly these two):
  - `http://localhost:8888/**`
  - `https://deploy-preview-*--<main-site-name>.netlify.app/**`

Netlify's deploy-preview host pattern is `deploy-preview-<number>--<site-name>.netlify.app` ([Deploy Previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/#deploy-preview-urls)). The `*` pattern is narrower than the `https://**--…` example in Supabase's own Netlify guide, which would also match any other host on that suffix. The `**` form is acceptable in this project only, which holds synthetic data and no real addresses (review A35, §17.4). Console previews are off (section 2.4), so no console preview pattern is added.

Use a separate Supabase project for this list. Free allows two projects (review A35). The second project is decided (owner, 2026-12-07): see checklist step 5.

## 5. Google Cloud OAuth

Set up in the Google Auth Platform console, using the **Web application** type ([Login with Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)).

| Setting | Production client | Dev client (second project) |
|---|---|---|
| Authorized JavaScript origins | `https://<main-host>` only (an origin, not a path). The console host is not listed: Google sign-in is off on the console (decision 7, review Q10, L3) | `http://localhost:8888` |
| Authorized redirect URI | `https://<prod-ref>.supabase.co/auth/v1/callback` | `https://<dev-ref>.supabase.co/auth/v1/callback` |
| Scopes | `openid`, `email`, `profile` | same |
| Client secret | Supabase dashboard (Google provider) only. Never Netlify, never the repo | same rule |

- Copy the redirect URI from the Google provider page in the Supabase dashboard rather than typing it. Supabase's guide says to take it from there ([Login with Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)).
- Google origins are exact. **Unverified (check in the Google console before relying on it):** whether wildcard origins are refused, which would leave deploy previews without Google sign-in. Previews can use email sign-in meanwhile.
- **Unverified:** the consent screen's "Testing" publishing status limits sign-in to listed test users. Set the status to production before the first real sign-up.

## 6. Rate limits: two code-based rules per site (Free)

Free allows **2 code-based rules per project** (per site). Enforcement can lag by up to 10 s, and the rules appear in the deploy log under post-processing ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)). Rules are set in the function's `config.rateLimit`, not in `netlify.toml`.

| Site | Rule 1 | Rule 2 | Notes |
|---|---|---|---|
| Main | `/api/chat`: 20 requests per 60 s, `aggregateBy: ["ip", "domain"]` (review N6) | Not set. Reserved for the next money-spending app endpoint. The Find a pro endpoints (`/api/pros/search`, `/api/pros/saved`; the older name `/api/places-search` is retired) keep their limits in the database (ADR 0006 §2), so no platform rule is planned for them. Whether they should use one is open: ADR 0006's alternatives section says both Free rules are used, which this table does not show (Needs: Theo) | Rule 1 is in code: `config.rateLimit = { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] }` in `netlify/functions/chat.mjs`. Not live until the next deploy; confirm in the deploy log. |
| Console | `/api/console/run`: 5 per 60 s (starts a background Claude and GitHub job) | `/api/console/chat`: 20 per 60 s (Claude spend) | Proposed. Both are set by agent-console-engineer in function config. |

Not covered by a platform rule, on purpose:

- `/api/console/login` is gone. Sign-in goes to Supabase, which limits auth requests per IP (30 per 5 min on signup, recover, resend, OTP and user, review §9). This frees the slot the old login rule used, so the console now has the two rules above.
- `/api/console/jobs/:id` is polled every 3 s, which is 20 requests a minute from one user. A 20-per-minute rule would trip on normal use. Limit it with an in-code counter in Blobs if needed.
- `/api/console/approve` is rare and calls GitHub, which has its own limits (about 80 content-creating requests a minute). Use an in-code counter.

After each deploy, read the post-processing section of the deploy log to confirm the rules were accepted (on the main site: the `/api/chat` rule). An invalid rule does not fail the deploy.

## 7. netlify.toml and headers changes (written 2026-12-08, awaiting review, not deployed)

These need Vera's review and the owner's approval before they are committed or deployed. Nothing in this section is live.

### 7.1 Main site: root `netlify.toml`

1. **Applied 2026-12-07 (D5):** the `/console/*` header block is removed. Under Option A the console is served only by `console-site/netlify.toml`, and `https://<main-host>/console/` is a 404.
2. Keep all current headers (`/*` security headers, `/app/sw.js` `no-cache`, manifest type, font caching).
3. Later, not part of T7: a CSP for `/app/*` with the exact Supabase host, plus the OneSignal, Sentry and PostHog hosts once those are used (`web-security`). Vera reviews it with the `/app/` build.
4. **Applied 2026-12-07 (R1, Vera's review §18.3):** `/app/auth/callback/*` and `/app/reset/*` get `Referrer-Policy: no-referrer`, because those URLs carry a `code` or `token_hash`. The `/*` rule also sets `Referrer-Policy`, so the two rules overlap. Netlify's docs on how they combine were not checked; the checker `knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py` flags the overlap by design. After deploy, `curl -I` on `/app/reset/` must show the header once. The pages also need `<meta name="referrer" content="no-referrer">` and a `history.replaceState` that drops the code from the URL (mobile-pwa-expert, review §18.3).

5. **Written 2026-12-08, not reviewed:** `/*` sets `Content-Security-Policy: worker-src https://hearthlist.netlify.app/app/sw.js https://hearthlist.netlify.app/push/onesignal/OneSignalSDKWorker.js` (T-CSP-W1, A52b: only these two workers may run on any main-site page). Worker sources must be full URLs. A path-only source such as `/app/sw.js` is blocked by Chromium: a local test on 2026-12-08 got "violates the Content Security Policy" for the path form and a successful registration for the full-URL form, and an unlisted worker was blocked. `/app/*` sets a full CSP: `default-src 'self'`, `script-src 'self'`, `worker-src` (the same two full URLs), `connect-src 'self' https://<project-ref>.supabase.co`, `img-src 'self' data: blob:` (changed 2026-12-09 for v2 chore photos, ADR 0005 §6: photos load through supabase-js `download()` and `URL.createObjectURL`, so no image loads from the Supabase host and it is not in `img-src`; `blob:` also covers the local preview of the picked photo; `connect-src` already allows the Supabase host), `font-src 'self'`, `manifest-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'`. No style or script host is added. Style sources fall under `default-src 'self'`, so inline style attributes in the app would be blocked: Vera decides on that. The OneSignal SDK, Sentry and PostHog hosts are not in the CSP yet and need Vera's review when they are wired. Google sign-in is a top-level redirect, so it needs no CSP host. **Unverified:** whether `/*` and `/app/*` merge or override each other. The `/*` and `/app/*` CSP overlap is flagged by the checker, and its pinned `/app/*` value is stale (section 7.3). **Camera (checked 2026-12-09):** `Permissions-Policy` stays `camera=(), microphone=(), geolocation=()` on `/*`. A file input with `capture` (`<input type="file" accept="image/*" capture="environment">`) needs no CSP or Permissions-Policy change; confirm on an iPhone and an Android phone before launch. Only `getUserMedia` would need `camera=(self)`, and that means moving the restrictive rule off `/*` (knowledge/netlify-engineer/docs/04-custom-headers.md), not a second rule on `/app/*`.

6. **Added 2026-12-09 (ADR 0005, invite page):** `/app/join/` and `/app/join/*` each get `Referrer-Policy: no-referrer`, because the household invite code sits in the URL fragment. Like the `/app/reset/*` rule, these overlap the `/*` Referrer-Policy; the checker does not yet allow that overlap (section 7.3).

7. **Added 2026-12-09 (ADR 0007, card N7; Vera's review NT-SEC-1, -2, -9, pending her N9 review and the owner's approval; not deployed):**
   - `/app/*` `script-src` adds `https://cdn.onesignal.com/sdks/web/v16/` (path-scoped, trailing slash), and `connect-src` adds `https://api.onesignal.com`. Nothing else is added: no `'unsafe-inline'`, no `'unsafe-eval'`, no wildcard.
   - **Sign-in and invite pages carry a CSP without OneSignal** (NT-SEC-9 (d)): `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/*`, `/app/join/` and `/app/start/` (N9-1), each as a path and as its `*` form (`/app/login/` and `/app/login/*`, and so on). Each is the `/app/*` policy minus the two OneSignal sources and minus the push worker in `worker-src` (only `/app/sw.js` stays), so it is a subset of `/app/*` (checked by script, 2026-12-09).
   - **Overlap design.** Netlify's docs (checked 2026-12-09, docs.netlify.com/manage/routing/headers) say that repeated values for the same header on the **same** path are joined with a comma. They say nothing about two **different** matching rules that set the same header, so how `/app/login/` gets its CSP is **unverified**. The design holds under each outcome: a last-rule-wins merge picks the auth block, which is listed after `/app/*`; a most-specific-wins merge picks it too; a joined header or two enforced policies give the intersection, and every source in the auth policy is also in `/app/*`, so no OneSignal source survives. The only outcome that leaves a page without a restriction is "first rule wins", which would also apply to the existing `/app/*` policy, so it is not new. The post-deploy `curl -I` check (section 15.8) shows what Netlify sends.
   - `/push/onesignal/*`: `Content-Security-Policy = "default-src 'none'; script-src https://cdn.onesignal.com/sdks/web/v16/; connect-src https://api.onesignal.com"` and `Cache-Control = "no-cache"`. `/push/onesignal/OneSignalSDKWorker.js` gets `Content-Type = "application/javascript; charset=utf-8"` (OneSignal's docs name `application/javascript`). No `Service-Worker-Allowed` header is sent anywhere.
   - The checker (`knowledge/netlify-engineer/examples/01-headers-config-check/`) fails on this file until Otto updates it. It pins the old `/app/*` CSP and rejects a CSP set on `/*` and again on a longer path. Section 7.3 has the status. The hard stop is `docs/runbooks/notify-hard-stop.patch` (section 15.10).

8. **Added 2026-12-15 (ADR 0008 §8, D39, card T14; not deployed, not reviewed by Vera yet):** `/app/tim/` and `/app/tim/*` (the Ask Tim page) each get the **sign-in policy**, the same pattern as `/app/start/`: the `/app/*` policy without the two OneSignal sources and with only `/app/sw.js` in `worker-src`, placed after the `/app/start/` blocks, so it is a subset of `/app/*`. `connect-src` keeps `'self'` for `POST /api/tim` and the Supabase host. YouTube links are plain navigations (`target="_blank"`, `rel="noreferrer"`), so no CSP host is needed for them. The page must not import `js/core/push.mjs`. The function needs no `[functions]` change: its path and method are set in code (`export const config = { path: "/api/tim", method: "POST" }`, ADR 0008 §1).
   - The checker flags the two new lines the same way it flags the 13 sign-in blocks (section 7.3). The static test `tests/security/notify-static.test.mjs` (T-NT-10, worker-src test) fails on `/app/tim/` until its sign-in list includes `tim`. That test belongs to Quinn.

### 7.2 Console site: `console-site/netlify.toml` (written 2026-12-08)

```toml
# Console site only. Nothing here applies to the main site.
[build]
  command = ""
  publish = "console-site"
  functions = "netlify/functions-console"
  # No ignore line (removed 2026-12-08). See the T-KILL-2 note below.

[functions]
  node_bundler = "esbuild"
  # Paths are relative to the base directory (the repository root). Ines decides whether console functions read these locally
  # (this line) or through the GitHub contents API instead.
  included_files = [".claude/agents/**", ".claude/skills/**", "knowledge/**", "docs/agent-brains.md"]

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; object-src 'none'; worker-src 'none'; manifest-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    Cache-Control = "no-store"
    X-Robots-Tag = "noindex, nofollow"
    Cross-Origin-Opener-Policy = "same-origin"
    X-Content-Type-Options = "nosniff"
    X-Frame-Options = "DENY"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "camera=(), microphone=(), geolocation=()"

[[headers]]
  for = "/reset/"
  [headers.values]
    Referrer-Policy = "no-referrer"
```

Notes:

- **Canonical path (owner, 2026-12-07):** `/reset/` is the only console page that takes a token from the URL (the recovery link). Google is off on the console, so there is no `/auth/callback` on the console and this rule no longer names one. **Unverified:** whether `for = "/reset/"` matches the trailing-slash URL that Netlify serves; check with `curl -I https://<console-host>/reset/` at checklist step 18.
- **T-KILL-2 (qa-engineer, review §17.6): the `ignore` line is not in the file (removed 2026-12-08, so every commit builds).** That keeps the kill switch working, at the cost of one console build per commit on Free. Add `ignore` back only after T-KILL-2 has run. The original risk was: `ignore` compares only the last commit (`HEAD^` to `HEAD`). A manual "Trigger deploy" after changing `CONSOLE_ENABLED` has no commit of its own, so the command may skip it. If it does, the kill switch (A21 step 3) does nothing. Before go-live: unset `CONSOLE_ENABLED`, press Trigger deploy, and confirm the build runs and every console function returns 404. If the build is skipped, delete the `ignore` line before relying on the kill switch. Unverified until T-KILL-2 has been run.
- **Two matching rules for `Referrer-Policy`:** this rule and the `/*` rule both set the same header on `/reset/`. The docs don't say how they combine (section 2.1), and `knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py` flags this overlap. Vera approved the callback rule (review §17.4): if Netlify merges the two values, browsers apply the last valid one, which is `no-referrer`. She also asked for `<meta name="referrer" content="no-referrer">` on the page itself. After deploy, `curl -I` on `/reset/` shows the value. If `Referrer-Policy` appears twice, stop and report to Vera.

- `connect-src` names the exact production project host only. Never `https:`, `*`, or `*.supabase.co` (review N7, A14). There is one `netlify.toml` per site, not per Supabase project, so the dev host is not written here. For v1, Deploy Previews of `/app/` cannot sign in: the committed CSP names only the production project and fails closed (ADR 0003 section 8). Local runs against the dev project go through the runner's swap (`tests/local/run.mjs`), not through a committed config.
- `script-src 'self'` is explicit because the console loads no third-party script (A14). `img-src` needs the Supabase storage host too if the console shows any photo (not in T7).
- Cross-Origin-Opener-Policy `same-origin` stops `window.open` from reaching the console window (review §3, point 1). Sign-in must use the redirect flow, not a popup, or the popup will fail.
- `Referrer-Policy` `no-referrer` applies only to `/reset/` (see the rule's notes above). **Unverified:** how two matching rules for the same header combine. The root file's `/*` headers may also apply to the console site (section 2.1). After deploy, check with `curl -I` that each header appears once.
- The console rule is `Cache-Control: no-store` for every file, including the vendored `supabase-js` module. That costs a re-download per visit; accept it or give the vendored files their own rule after review.
- The `frame-ancestors`, `base-uri` and `form-action` values match Vera's CSP (review A14). `object-src 'none'` is added (owner decision, 2026-12-07). Vera reviews the final CSP before the first deploy.

### 7.3 Checker

Update `knowledge/netlify-engineer/examples/01-headers-config-check/` for the new console file (it still checks the root file only), and run it on both files before each change. Agent-builder owns that example.

**CSP host-shape check (Vera, v1 review P2-9 and §5), run after any commit that changes a CSP:**
- every host in a CSP (`connect-src`, `img-src`, `worker-src`) must match `^https://[a-z0-9]{20}\.supabase\.co$` (the production project ref) or `^https://[a-z0-9-]+\.netlify\.app/` (the free Netlify names, D30), **or** be one of the two OneSignal sources approved in ADR 0007 NT-SEC-1 and NT-SEC-2: `https://cdn.onesignal.com/sdks/web/v16/` (`script-src` only) and `https://api.onesignal.com` (`connect-src` only). Any other OneSignal host needs Vera's review first;
- no `*`, no `http:` source, no `https:` scheme-only source, and no loopback (`localhost`, `127.0.0.1`);
- no `<project-ref>`, `<main-host>` or `<console-host>` placeholder left in a deployed file.
Quinn runs this check (`tests/security/`) or a one-line command in the Guide.

**Checker status (2026-12-09):** `check_netlify_toml.py netlify.toml` exits 1 on the committed root file. Its pinned `APP_CSP` still has the placeholders `<main-host>` and `<project-ref>` and the old `img-src 'self' data:`, so it no longer matches the real `/app/*` CSP. It also does not yet allow the `/app/join/` and `/app/join/*` `no-referrer` overlap. Agent-builder (Otto) updates the checker; this runbook does not change it.

**Deploy Previews of the main site cannot sign in (fails closed, accepted):** the committed `/app/*` CSP names the **production** Supabase project. Deploy Previews of the main site use the second (dev) project (Guide Step 6), so their `connect-src` blocks sign-in. The chat is unaffected. Do not add the dev host to the committed file to fix this.


### 7.4 Retention and manual purge (console Blobs, P2-8)

Stores and keys (`docs/api/console.md` §12): `console-jobs` (`{jobId}/{seq}` events and `{id}/state` resume state), `console-proposals`, `console-counters`, `console-audit`.

- **Today:** nothing is deleted automatically. A scheduled function would be a console function with no user, so v1 has no scheduled clean-up (T-GUARD-1). Expiry is applied on read: resume state older than 24 h is refused.
- **Open (Ines, P2-8):** delete `{id}/state` when `loadState` finds it expired, and after a successful resume. Until that lands, resume state stays in Blobs after expiry, and it can contain repository text that agents read.
- **Keep:** `console-audit` is never purged by hand. `console-proposals` and `console-counters` are not purged without the owner's decision, because Approve depends on them.
- **Manual purge (owner, only while the console site is linked to this checkout, `netlify link`):** list the job keys with `netlify blobs:list console-jobs --prefix <jobId>/` and delete the expired `{jobId}/state` and event keys for jobs older than 24 h with `netlify blobs:delete console-jobs <key>`. Keys are not deleted in bulk. Note each deletion in the audit log by hand.

## 8. Free plan usage

Read these before deciding how many Approves a month the owner can afford.

- **The pricing page has changed.** The current Free plan is credit-based: **300 credits a month** in one pool covering deploys, compute, bandwidth and requests ([Netlify pricing](https://www.netlify.com/pricing/)). The older figures in our knowledge notes (100 GB bandwidth, 300 build minutes, 125,000 invocations) come from a 2024 announcement and are out of date. `knowledge/netlify-engineer/` and the `netlify-platform` skill need updating (section 9, Needs).
- **Deploy cost:** the pricing page's usage estimator lists a production deploy at **15 credits**. If that applies on Free, the pool covers about 20 production deploys a month across both sites. Each Approve is two deploys, about 30 credits. **Unverified for Free:** check the actual per-deploy cost in the dashboard after the first two deploys.
- **Pool scope:** the pricing page does not say whether the 300 credits are per team or per site. ADR 0002 lists this as unverified too.
- **Site count:** the pricing page does not state a Free-plan site limit. **Unverified:** confirm in the dashboard before creating the console site.
- **Warn the orchestrator at 80%** of the pool (240 credits) and at 80% of the Claude spend limit for each key.
- **Pro-only features** this plan does without or needs: env var scopes (not used; section 3 uses production-only values instead), site-wide password protection (not used). Supabase's leaked-password check (review A39) needs Supabase Pro. **Decided (owner, 2026-12-07): Supabase Pro before any real household signs up.** Netlify Pro is still the owner's call (ADR open question 5); nothing in this runbook needs it.

## 9. Owner setup checklist (in order)

Steps marked **owner** are yours. Steps marked with a name are that agent's (routed by the orchestrator).

**Before any Git-linked deploy**

0. **Owner (gate):** in the Claude Console, set a monthly spend limit on the **main site's** `ANTHROPIC_API_KEY`. Do this before any Git-linked deploy. `/api/chat` now has a rate limit and an Origin check in code (review F4, N6), but the spend limit is still the last line of defence, so set it before the first Git-linked deploy.

**Decisions and reviews**

1. **Decided (owner, 2026-12-07): Option A**, section 2.3. The console is served at the root of its own host. Architect (Theo) updates ADR 0002 §6 and `CLAUDE.md` to match (Needs).
2. **Security-expert (Vera):** review sections 2, 3 and 7 of this file. Required for any change to `netlify.toml` or headers.
3. **Decided (owner, 2026-12-07, D23): Approve auto-publishes both sites.** "Stop auto publishing" stays off on both sites, and Approve is the owner's publish action. The owner still approves the Free-plan cost (section 8).

**Supabase (owner, with data-auth-engineer)**

4. Confirm the production project uses asymmetric JWT signing keys (ES256 or RS256), not the legacy secret (review A22, ADR 0002 §2). Note the publishable key and project URL.
4b. **Owner (guide Step 4b):** run `supabase/migrations/20261208120000_private_anon_revoke_and_not_after.sql` in the **production** project's SQL Editor. It is the only migration to run there now. The first three (`20261208090000_profiles.sql`, `20261208090100_session_liveness.sql`, `20261208090200_mfa_factor_list.sql`) are already run on production: **do not run them again there.** The file can be run twice safely. A notice that `auth.sessions.not_after` was not found is expected on some projects: `session_is_live()` stays as it was, and the file can be run again once the column exists. No migration promotes anyone (step 23 is the only promotion).
5. **Decided (owner, 2026-12-07; region per D30, 2026-12-08):** create the second Supabase project for dev and previews (test data only). Region: **East US (Ohio)** for the new project. The existing production project stays in its region (no data move). **Owner confirms the value the dashboard shows in both projects** and records it here: `<region, owner-confirmed>`.
5b. **Owner (guide Step 5b):** on the **dev** project only, run the four files in `supabase/migrations/` in the SQL Editor, one at a time, in this order: `20261208090000_profiles.sql`, `20261208090100_session_liveness.sql`, `20261208090200_mfa_factor_list.sql`, then `20261208120000_private_anon_revoke_and_not_after.sql`. The order matters. Done when a `profiles` table exists and a test sign-up adds a row with role `user`.

**Netlify, main site (owner)**

6. Set the main site's variables from section 3.2 in the right contexts. Remove the removed-list variables from section 3.4 if present. Redeploy.
6a. **Owner (ADR 0006 §6, section 14):** the Google Cloud project, the budget alerts, the Places API (New) enablement, the daily quota caps and the Find a pro key. Do the caps before the key, and the key before the Find a pro front end ships.

**Netlify, console site (owner, after decision 2)**

7. Create the console site: Add new site, Import from GitHub, `crisomac19/techexperts`, branch `main`. Set the package directory to `console-site` in the UI once the file exists. Note its host name.
8. Turn **off** Deploy Previews for the console site (Branches and deploy contexts).
9. Set the console variables from section 3.3, production values only. Leave `CONSOLE_ENABLED` and `CONSOLE_ADMIN_USER_IDS` unset for now (`CONSOLE_ADMIN_USER_IDS` is set in step 21a, once the account exists).
10. **Owner:** create two Anthropic API keys (one for the main site, one for the console), each with its own monthly spend limit in the Claude Console. Store both in your password manager. Never in the repo or a chat.
11. **Owner:** create a GitHub fine-grained personal access token: resource owner the repository owner, only `crisomac19/techexperts`, Contents read and write, expiry 90 days or less. Write the expiry date in your calendar. Set it as `GITHUB_TOKEN` on the console site only.
12. Set **Stop auto publishing** per the decision in step 3.

**Google (owner)**

13. Create the production OAuth client (section 5): JavaScript origin `https://<main-host>` only; the redirect URI copied from the Supabase Google provider page. Put the client ID and secret in the production Supabase project only. Google sign-in stays off on the console.
14. Create the dev OAuth client for the second project (section 5).

**Supabase settings (owner, with supabase-auth-engineer and data-auth-engineer)**

15. Production project, URL configuration: set the Site URL and the three exact redirect URLs in section 4.1 (the canonical list). No wildcards.
16. Production project, auth settings: email sign-up on with email confirmation; **Confirm phone also on** (review A40, else sign-up reveals accounts); minimum password length 12; allow paste; custom SMTP through Resend before any real sign-up (the built-in sender is limited to two emails an hour, review §9); CAPTCHA before public launch (review §9); anonymous sign-ins off. Replace `{{ .SiteURL }}` with `{{ .RedirectTo }}` in email templates.

> **Warning (CAPTCHA, Vera P2b, Iris and Nico):** Supabase's CAPTCHA switch is per project. Turning it on for the main app's public launch also puts a token requirement on **console** sign-in, which does not send one, so console sign-in fails closed. Build console Turnstile first (CSP entries limited to `/login/`, A15), or switch CAPTCHA on for both at the same time. Do not switch it on for the production project alone.
17. Second project, URL configuration and auth settings: the section 4.2 list, and the same settings as step 16 except SMTP can be the default.

**Deploy and verify (owner, with qa-engineer)**

18. Deploy the console site after Vera approves section 7 and the layout is in place. Read the deploy log: which config file was used, which folder was published, and whether both rate-limit rules were accepted (when they exist). Check that `https://<main-host>/console/` returns 404 under Option A.
19. Run the checks below on both sites.
20. Run the QA suite on the dev project (`netlify dev`, localhost:8888), including the two-user RLS and role tests (review §15).

Checks after each deploy:

```bash
# Main site: landing page and headers
curl -sI https://<main-host>/ | grep -iE "^(HTTP|x-content|referrer|x-frame|permissions)"
# Service worker must not be cached (once /app/ ships)
curl -sI https://<main-host>/app/sw.js | grep -i "cache-control"
# Console: each header once, noindex, no-store, exact Supabase host
curl -sI https://<console-host>/ | grep -iE "^(HTTP|content-security|cache-control|x-robots|cross-origin-opener|x-frame)"
# Function responds (405 for GET is expected)
curl -sI https://<main-host>/api/chat | head -1
```

If any header appears twice on the console, stop and report it to Vera (section 7.2 note).

**Console go-live (owner, only after QA sign-off and Vera's go)**

21. **Owner (decision 7):** create the console account yourself in the Supabase dashboard (Authentication, Users, add user, email confirmed). There is no open sign-up on the console. The account is dedicated, not the everyday one (review A13). Google sign-in stays off on the console. The password reset from the console host comes in step 22(b).
21a. **Owner (A33, decision 9):** copy the console account's user ID (Supabase dashboard, Authentication, Users) into `CONSOLE_ADMIN_USER_IDS` on the console site's production context, comma-separated, then redeploy. Only the owner edits this variable. If it is unset or empty, every console function except `GET /api/console/config` returns 403 (fail closed), so the console cannot be used until it is set.
22. **Owner, in this order (`docs/auth/console-account.md`, Ines's note):** (a) only after Vera lifts the veto for go-live, set `CONSOLE_ENABLED = "true"` on the console site's production context and redeploy (review A20). Until then `GET /api/console/config` returns 404, and the console's `/login/`, `/forgot/` and `/reset/` pages cannot load their config. Every data route still answers 403 until the role and the allow-list are in place, so this is safe. (b) Then the first password reset from `https://<console-host>/reset/` (review Q9, A47): this proves the mailbox and that the link lands on the console host, not the main site. (c) Then sign in on the console, enrol the TOTP authenticator (review A5), and enrol a **second** authenticator on another device (review Q13, decision 7). Keep its setup key offline, **not** in the password manager that holds the console password (one vault would hold both factors).

> **Interim conditions while the console is on without Turnstile (Vera P2b):** (1) the console password is long, unique and stored in a password manager; (2) turn on leaked-password protection when the plan allows it (A39; the plan decision is in D21); (3) the owner reads the Supabase Auth logs weekly while `CONSOLE_ENABLED` is `"true"`. Turnstile does not cover the TOTP verify call, so it would not slow TOTP guessing anyway; qa-engineer records whether Supabase limits TOTP attempts per factor in T-MFA-3.
23. **Owner: promote with the guarded block, never a bare update.** Run the block in `docs/api/data-profiles.md` §4 (Ada's guarded promotion, in the Supabase SQL editor, email replaced in the block, not committed). It refuses unless exactly one auth user has that email, the email is confirmed, and a verified TOTP factor exists on that account. Run it once on the second (dev) project first: the real `auth.mfa_factors` columns are not tested in the PGlite suite (`data-profiles.md` §4 caveat). Demotion is the block's last statement. Never through a migration, seed, function, proposal or the app.

**Cleanup and rotation (owner)**

24. Remove the variables listed in section 3.4 from both sites. Redeploy.
25. Disable the legacy Supabase anon and service-role keys once nothing uses them (review §10, S1). Create no secret keys.
26. Record the rotation dates: GitHub token (90 days or less), both Anthropic keys (yearly, or on suspicion), Google client secret (on suspicion).

## 10. Chatbot details (main site)

- Model: `claude-opus-5-5` at `effort: "low"`. Change `MODEL` in `netlify/functions/chat.mjs` to switch models.
- Server-side fallback is on (`fallbacks: "default"`): if a safety classifier wrongly declines a normal question, the API retries on Anthropic's recommended fallback model.
- Limits enforced by the function now: 20 messages per conversation, 2,000 characters per user message, 800 output tokens per reply (`max_tokens`).
- **Ask Tim (`/api/tim`, ADR 0008) uses the same `ANTHROPIC_API_KEY`.** One key, one monthly spend limit covers both. Tim is off unless `ASK_TIM_ENABLED` is exactly `"true"` (section 16). Set the Anthropic spend limit on that key before turning Tim on, and count both features when you read the Claude Console usage.
- In code (review §11, N6): a per-IP rate limit of 20 requests a minute (section 6) and an Origin check so only the main site can call `/api/chat`. The Claude spend limit on `ANTHROPIC_API_KEY` stays as the last cap.
- Optional env var `CHAT_ENABLED` (main site, not secret). Only the exact value `false` turns the chat off: it then returns the busy text. Any other value, or unset, leaves it on. It takes effect on the next deploy, not instantly.
- **Fastest stop for chat spend (C4):** disable or rotate the main site's `ANTHROPIC_API_KEY` in the Claude Console. That takes effect at once, because Anthropic refuses the calls. Then set `CHAT_ENABLED=false` and redeploy, which is the code-level stop and applies only after the next deploy. Do not wait for the redeploy to stop spend.
- The widget keeps history in the page only; nothing is stored.
- The bot is told the product is pre-launch: it must not claim people can book pros, sign in or use the app yet, and must not invent stats, reviews or dates.

## 11. How to deploy (current runbook)

> **Important:** Netlify's drag-and-drop deploy only uploads static files. It does **not** build Netlify Functions, so the chatbot would return 404. Use Git import or the Netlify CLI.

### Option A: Connect the GitHub repo (simplest)

0. **Gate:** section 9, step 0 is done (spend limit set on the main site's Anthropic key). Git-linked deploys run on every push to `main`.
1. Netlify, **Add new site, Import an existing project, GitHub**, pick `crisomac19/techexperts`.
2. Branch `main`. Leave the build command empty and the publish directory `site` (both come from `netlify.toml`).
3. Set the main site's variables (section 3.2) and trigger a deploy.

Netlify redeploys on every push to `main`. Approve commits are such pushes (section 2.4).

### Option B: Netlify CLI from your computer

```bash
npm install
npx netlify-cli login
npx netlify-cli deploy --prod
```

The first `deploy` asks you to link or create a site. Use `npx netlify-cli deploy` without `--prod` for a preview URL first.

### Checks after the main deploy

- The page loads at the site URL, fonts show the serif headings, and the mobile menu opens below 1024px wide.
- The **Ask Hearthlist** button opens the chat and a question gets a streamed answer.
- In the deploy log, confirm the `/api/chat` rate-limit rule was accepted.
- Emergency stop for chat spend: section 10 (C4). Disable the main site's Claude key first, then `CHAT_ENABLED=false` and a redeploy.
- If the site answers on a host other than the primary one (a `www` or apex alias, a branch URL), the Origin check returns 403 and the chat fails there. Check once the site is live and fix the allowed host list if needed.
- If the chat fails: Netlify, **Logs, Functions, chat** shows the error (missing key, invalid key, rate limit).

## 12. Running locally

```bash
npm install
ANTHROPIC_API_KEY=your-key npx netlify-cli dev
```

`netlify dev` serves `site/` and the functions together at http://localhost:8888. Use the Local development values for Supabase (the second project), and keep local keys in `.env`, which is gitignored (so are `.env.*` files; `.env.example` is the one committable template). Opening `site/index.html` directly works for the page but not the chat or the auth flows.

### Commands and boot status (checked 2026-12-08)

- **Main site:** `npm run dev:main` (`netlify dev --port 8888` from the repository root, which reads the root `netlify.toml`). **Proven on 2026-12-08:** `/` answers 200; `/console/`, `/api/console/config` and `/api/console/run` return 404; `/api/chat` returns 405 for GET; and every response carries each header once. **Not checked locally:** `Cache-Control`. Netlify dev sets its own `public, max-age=0` on static files (`/app/sw.js` and the font files), so the `no-cache` and `no-store` rules are proven only on a deployed site: `curl -sI https://<main-host>/app/sw.js` must show `Cache-Control: no-cache`.
- **Console site:** `npm run dev:console` (`cd console-site && netlify dev --port 8888`). **Proven on 2026-12-08:** the console's own headers apply (CSP, `X-Robots-Tag`, COOP) and each appears once; the eight functions in `netlify/functions-console` load; and the routes reach them. With `CONSOLE_ENABLED` unset, every console function returns 404 (the kill switch). With `CONSOLE_ENABLED=true` set locally, `/api/console/agents` returns 401 without a token, and `/api/console/config` returns 500 when its variables are missing, which is the fail-closed path. `/` on the console is 404 until the console pages exist. **Local state (P2-11):** `netlify dev` writes `.netlify/` (function bundles, the local database) inside `console-site/`, which is the console's publish folder. `.netlify/` is gitignored (root `.gitignore` and `console-site/.gitignore`), and a `netlify deploy` from a checkout skips dot-named files and folders (netlify-cli 27.23.1, `commands/deploy/deploy.js`, read from source, not yet run). Clean-up is still required: after each run, delete `console-site/.netlify/` (`rm -rf console-site/.netlify`), and check before any manual deploy that `site/.netlify/` and `console-site/.netlify/` do not exist. Running from the repo root with `--cwd console-site` was tested and rejected: it serves `console-site/console-site` and still writes `console-site/.netlify/`.
- **Sandbox settings (this agent's session only, not repo config):** `netlify dev` in the agent sandbox needed `NODE_USE_ENV_PROXY=1` (so Node's `fetch` goes through the proxy) and no `NODE_OPTIONS` value (`--use-openssl-ca` is rejected by the function workers there). Run one site at a time on port 8888.
- **Local runner:** `node tests/local/run.mjs main --check` (Quinn's). On 2026-12-08 it stopped because another session held the Supabase mock port 54321, so its result is not recorded here.
- **Header checks:** `python3 knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml` and `... --profile console console-site/netlify.toml`. The console file passes. The root file reports one finding: `/app/*` sets a CSP that also matches `/*`, and the checker's pinned `/app/*` value is stale (section 7.3, 2026-12-09). The checker does not yet warn on a leftover `<project-ref>`, so the owner must replace it by hand. Request to agent-builder (Otto): add a CSP overlap allowance for `/app/*` and a placeholder warning.
- **Tests:** `npm test` is unit tests; `npm run test:e2e` runs `tests/e2e` with Playwright 1.63.0, the version of the Chromium already on this machine (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`). The scripts run no browser install.
- **Hosts and region (D30, owner, 2026-12-08):** both sites use their free Netlify hostnames, `<main-site-name>.netlify.app` and `<console-site-name>.netlify.app`, until the owner adds a custom domain. The placeholders `<main-host>` and `<console-host>` stay in committed config until the owner creates the sites and records the names. Netlify runs synchronous functions in US East (Ohio, `us-east-2`) by default, so the Supabase projects are East US (Ohio). The owner confirms each site's region in the Netlify dashboard. **Unverified until then.**

### Placeholders and dev variables (2026-12-08)

- **Placeholders:** `<project-ref>`, `<main-host>` and `<console-host>` stay in the committed files until the real values exist. `<main-host>` also appears in `console-site/index.html` (meta `hl-main-origin`) and `console-site/404.html` (the link back to the main site). Replace every CSP placeholder (`<project-ref>` and `<main-host>` in `netlify.toml`, `<project-ref>` in `console-site/netlify.toml`) with the real value in a commit before the first production deploy. Local copies used by the test runner swap in the mock host; no `localhost` is committed to config.
- **`DEV_*` variables** (`DEV_ANTHROPIC_BASE_URL`, `DEV_GITHUB_API_URL`) are read only in code, and only when `CONTEXT` is `dev` with a loopback host. They are **never set in Netlify** on either site, in any context. There is no `DEV_SUPABASE_URL`.

## 13. Still placeholders on the page

These are visible on purpose and must be replaced before a public launch (see the integrity rules in the product document):

- Waitlist, newsletter and "Email Me My Home Checklist" forms have no backend; they show a "coming soon" toast.
- "See Hearthlist in action" video, Sign In, For Pros, Help and footer links point to `#` anchors.
- `[SOURCED RANGE]` in the DIY guidance mockup and `[LEGAL ENTITY NAME]` in the footer.
- The three statistics in the Problem section must be re-verified against their sources.

## 14. Find a pro: Google key, quota caps and smoke check (owner runbook, ADR 0006 §6)

Card P8, written 2026-12-09. Nothing in this section is done yet. The owner does every step here; no agent creates the key or deploys. The functions `pros-search.mjs` and `pros-saved.mjs` (card P3) and `netlify/lib/places.mjs` are not in the repo when this was written, so their function config paths are not checked. Vera reviews the key setup before any push (ADR 0006 §8, P9).

**Order.** Steps 1 to 4 (project, billing, budget alerts, API, daily caps) come before step 5 (the key). Step 5 comes before step 6 (the variable), then the redeploy (step 7) and the smoke check (step 8). The Find a pro front end ships after all of this, and after the migration (ADR 0006 D23).

**Why the numbers.** Google's free allowance is 1,000 requests a month for Text Search Enterprise and 1,000 for Place Details Enterprise. Past that, Text Search is $35 per 1,000 and Place Details is $20 per 1,000 ([Google pricing list](https://developers.google.com/maps/billing-and-pricing/pricing), checked 2026-12-09). The field masks in ADR 0006 §1 and §3 include rating and phone fields, which puts both calls on the Enterprise SKUs. Google's quota guidance: divide the free cap by 31 days and round down (1,000 ÷ 31 gives 32). A cap of **30 a day** keeps each method at 930 a month at most, under 1,000 in every month. A quota is the spending ceiling; a budget only sends email.

1. **Create the Google Cloud project and link billing (owner).** Create a project for Hearthlist's server use only. Link a billing account (Billing, then Link a billing account). Places needs billing even inside the free allowance. Google advises separate projects for browser and server use. Hearthlist has no browser Maps key (ADR 0006 §6), so this project holds only the server key.

2. **Set budget alerts at $1 and $10 (owner).** In Billing, open Budgets & alerts, then Create budget. Scope: the billing account. Amount: a specified amount of $10. Threshold rules, on actual cost: 10% (that is $1) and 100% (that is $10). Recipients: the default billing admins. Alerts-only budgets send email and **do not stop spending**. Step 4 is what stops it.

3. **Enable Places API (New) (owner).** Open the API library for the project, search for **Places API (New)**, and click Enable. Leave the legacy Places API, Geocoding API and Maps JavaScript API disabled.

4. **Set the daily quota caps for every Places API (New) method (owner). This is a condition of step 5 (Vera, FP-1).** The key is restricted to the whole of Places API (New), and each method has its own quota. Capping only two methods leaves the others open to anyone who has the key. Open Google Maps Platform, then Quotas ([console link](https://console.cloud.google.com/project/_/google/maps-apis/quotas)), and select **Places API (New)**.
   - **Text Search (New) requests per day: 30.** Tick it, click **Edit**, enter **30**, and click **Submit request**.
   - **Place Details (New) requests per day: 30.** The same steps.
   - **Every other Places API (New) method: 0, or the lowest value the console accepts.** Google's pages name these methods Nearby Search (New), Autocomplete (New) and Place Details Photos (the photo SKU), and the Quotas page may list more under Places API (New). For each row that is not Text Search or Place Details, set it to 0 (or the lowest accepted value) the same way. Check the list page by page until nothing is left at a default value.
   - Confirm the Quotas page shows the new value on every row. Google describes a quota change as an adjustment request, so the Quotas page is the proof.

   The quota row labels above are the names used in Google's documentation ([Places API Usage and Billing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing), read 2026-12-09; [Manage costs, Set quota limits](https://developers.google.com/maps/billing-and-pricing/manage-costs#set-caps)). **The exact labels on the console page may differ**, so match each row by its method. If the Text Search or Place Details rows do not show 30, or any other row does not show 0 or the lowest accepted value, stop here and tell Nico before step 5.

   What the cap does: once a method reaches 30 requests in a day, Google refuses further requests of that method until midnight Pacific. The app then shows "Finding pros is paused. Try again later." (ADR 0006 §2: 503 `unavailable`). ADR 0006 §7 expects Google to answer 429 `RESOURCE_EXHAUSTED` at the cap; the live check confirms this. Raising a cap is the owner's decision: each extra 1,000 searches costs about $35.

5. **Create the API key (owner). Only after step 4 is done and checked on the Quotas page (Vera, FP-1).** In Google Maps Platform, open Credentials, then Create credentials, then API key. Click **Edit** on the new key and name it `hearthlist-pros-server`.
   - **API restrictions:** select **Restrict key**, then choose **Places API (New)** only. Save.
   - **Application restrictions:** **None.** This is deliberate, and Google's guidance says otherwise for server keys, so Vera checks it (P9). Google recommends IP restrictions for server-side keys. Here they would break the function: Netlify says functions do not have a fixed outbound address, the addresses change as the platform scales, and static addresses come only from Private Connectivity, an add-on for Enterprise plans ([Netlify docs](https://docs.netlify.com/manage/security/private-connectivity/), checked 2026-12-09). A referrer restriction matches browser requests, and this call is made by the server, which sends no referrer.
   - The protections that remain: the API restriction; the key lives only in Netlify; the guard in `netlify/lib/auth/`; the daily caps in step 4; and rotation (below).
   - Copy the key once. It goes into step 6 and nowhere else: not in chat, a commit, a document or a log.

6. **Set the variables on the main site only (owner).** Netlify, the main site, Site configuration, Environment variables.
   - `GOOGLE_MAPS_API_KEY`: the key. Mark it secret. Set a value for the **Production** context only. Leave Deploy previews, Branch deploys and Local development **unset**. If the dashboard offers "Contains secret values" for this variable, tick it (unverified on Free, section 3.1).
   - `PROS_ENABLED`: optional. **Leave it unset to keep Find a pro on** (ADR 0006 §2: unset means on). To ship dark, set it to exactly `false`: both functions then answer 503 `unavailable`, with no database call and no Google call. Only the exact value `false` turns it off. Any other value, including `true`, means on.
   - **Never** add `GOOGLE_MAPS_API_KEY` to the console site.

7. **Redeploy the main site (owner).** Deploys, then Trigger deploy, then Deploy site. Values are fixed at deploy time, so a variable changed without a deploy has no effect. Read the deploy log to confirm the build finished.

8. **Smoke check (owner, after the deploy).** A request with no token is answered by the guard, so it never reaches Google or the database and costs nothing:

   ```bash
   curl -sS -i -X POST https://<main-host>/api/pros/search \
     -H 'Origin: https://<main-host>' -H 'Content-Type: application/json' -d '{}'
   curl -sS -i -X POST https://<main-host>/api/pros/saved \
     -H 'Origin: https://<main-host>' -H 'Content-Type: application/json' -d '{}'
   ```

   Each should answer **401** (`{"error":"unauthorized"}`) or **403** (`{"error":"forbidden"}`), with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex` in the headers. If either answers 404 or 500, stop and send the deploy log to Nico.

   Two checks that need a signed-in test account:
   - **Kill switch (recommended before the first real use):** set `PROS_ENABLED` to `false`, redeploy, and check a signed-in request returns 503 `unavailable`. Then unset `PROS_ENABLED` and redeploy. An unsigned request may get 401 first, so it does not test the switch.
   - **One live search (after Juno's Find a pro screens ship, card P7):** sign in on the main site with a test account in a test household that has a ZIP. Open a job marked Needs a pro, tap Find a pro, and search once. Expect a list of businesses. Then check the Quotas page shows one Text Search request. Use a test household only: until the owner publishes the Terms and Privacy Policy, no real household uses pros (ADR 0006, owner question 3). Quinn's live-check script (card P4) replaces this by hand when it exists.

**Monthly check and rotation.**
- Once a month, read the Places usage in the Google Cloud project. Only Text Search and Place Details should show usage. Any other Places API (New) method showing usage means a cap or the key restriction has failed: rotate the key now (below) and tell the orchestrator. At **800** requests in a month for either method (80% of the 1,000 free), warn the orchestrator, as section 8 asks. The daily caps allow at most 930 a month per method.
- Once a month, re-read the Quotas page for Places API (New). Every row except Text Search and Place Details must still show 0 (or the lowest accepted value), and the two used rows must show 30. A row found back at its default means the cap was undone: set it again, then check the usage.
- To rotate the key: create a new key with the same restrictions (step 5), update `GOOGLE_MAPS_API_KEY` (step 6), redeploy (step 7), then delete the old key in Credentials. Rotate at once on any suspicion, and check the usage for calls you did not make.
- Record the key's name, creation date and restriction in your password manager. Not in the repo.

**Not verified here:**
- The quota names and the console labels in steps 2 to 5 come from Google's documentation pages, not from a live console. Check them as you go.
- Whether the Quotas console accepts 0 for a method (step 4 says "or the lowest value accepted"), and the full list of Places API (New) methods the console shows. Vera's FP-1 and ADR 0006 §7 both list this as a live check.
- The Netlify "Contains secret values" option on Free (section 3.1).
- Google's response at the daily cap (429 `RESOURCE_EXHAUSTED`, ADR 0006 §7).

## 15. Job notifications: OneSignal setup, keys and checks (owner runbook, ADR 0007)

Card N7, written 2026-12-09. Nothing in this section is done yet. The owner does every step here; no agent creates the OneSignal account, a key, a variable or a deploy. Test accounts only until Supabase Pro (D21) and until the owner has checked push on their own iPhone and Android (D33 (5)). Vera reviews the key setup before any push (ADR 0007 §10, N9; NT-SEC-6 (d) to (f), NT-SEC-10).

**Labels.** A name in bold is a OneSignal dashboard label. **(verified)** means it appears on OneSignal's Identity verification page as read on 2026-12-09. **(Rafa's notes)** means OneSignal's docs, as Rafa cites them in `docs/api/onesignal-notes.md` §1, not a live dashboard. **(unverified)** means it has not been checked on screen: match what the dashboard shows and tell Nico if it differs.

**Order (D23: Approve publishes `main`).** 1. Create the app and its keys (15.2 to 15.4). 2. Set the Netlify variables (15.5), with `NOTIFY_ENABLED` unset. 3. Deploy the release (15.7). 4. Run the smoke checks (15.8). 5. Only then turn on Token Identity Verification (15.4, step 5). 6. Run the owner's live check with two test accounts on two devices (ADR 0007 §9).

### 15.1 Before you start

- Use a OneSignal login only you control, with 2-step verification on (15.6).
- Keep the App API key, the base64 value and the downloaded `.pem` out of the repo, chat, email, screenshots and this file. They go straight from the dashboard into Netlify.

### 15.2 Create the OneSignal app

1. In the OneSignal dashboard, choose **New App/Website** (Rafa's notes; the wizard screens after it are **unverified**). Name it **Hearthlist**. Platform: **Web**.
2. Choose **Custom Code** (Rafa's notes). Do not choose Typical Site: the worker path and the init options are set in our code, which only Custom Code reads.
3. Site setup: **Site Name** `Hearthlist`; **Site URL** exactly `https://hearthlist.netlify.app` (Rafa's notes: no trailing slash, no `www`). Previews get no push, by design.
4. **Default Icon URL** (Rafa's notes): upload `site/app/icons/onesignal-default-256.png` from the repo. It is 256 by 256 pixels.
5. **Auto Resubscribe**: on (Rafa's notes). Our init sets it too.
6. Do **not** upload a Safari `.p12` certificate (legacy; Rafa's notes §1.5).
7. Do not configure a permission prompt in the dashboard. Prompts are in our code and start only from a tap (ADR 0007 §5).

No second app is needed for v2.3: the tests use the local mock (`127.0.0.1:54334`).

### 15.3 App ID and App API key (Keys & IDs)

1. Open the app, then **Settings** (the gear, bottom left), then **Keys & IDs** (**verified** for the path "Settings > Keys & IDs"; the gear location is Rafa's notes).
2. Copy the **App ID**. It is public. It goes into `ONESIGNAL_APP_ID` (15.5).
3. Create the App API key: **Add Key** (Rafa's notes; **unverified** on screen). Name it `Hearthlist Netlify functions`, then **Create**. Copy the value at once. It starts with `os_v2_app_` and is shown **once**. The Key ID shown in the list is not the key.
4. It must be an **App** key, not an Organization key (an Organization key creates apps and manages keys). The **IP allowlist** stays **empty**: Netlify Functions have no fixed outbound IP (Rafa's notes §1.7).
5. Do not use the legacy REST API key or the User Auth key.

### 15.4 Identity Verification keys

1. Open **Settings > Keys & IDs**, then the **Identity Verification** section (**verified**). Click **Generate New Keys** (**verified**).
2. OneSignal offers **Download the PEM file or copy the private key** (**verified**). This private key is not an App API key. It is used only to sign Identity Verification JWTs. Download the PEM file.
3. Turn the PEM into one line of base64 for `ONESIGNAL_IDV_PRIVATE_KEY`. OneSignal warns that many environment systems strip newlines (**verified**). The function decodes base64 at run time (ADR 0007 §6, NT-SEC-6 (c)), so use the base64 form, not the literal `\n` form. Run one command:
   - **Mac, Terminal:**
     ```
     base64 < ~/Downloads/<the-downloaded-file>.pem | tr -d '\n' | pbcopy
     ```
   - **Windows, PowerShell:**
     ```
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\<the-downloaded-file>.pem")) | Set-Clipboard
     ```
   Replace `<the-downloaded-file>` with the name your browser gave the file (the name is **unverified**). Each command puts the one-line value on the clipboard. Paste it into Netlify (15.5), then copy some harmless text to clear the clipboard. Do not pass the value to a shell as an argument, and do not paste it into chat.
4. Delete the `.pem` at once. Mac: `rm ~/Downloads/<the-downloaded-file>.pem`, then empty the Trash. Windows: `Remove-Item "$HOME\Downloads\<the-downloaded-file>.pem"`. Or keep the PEM only in your password manager (NT-SEC-6 (d)).
5. Turn on the **Token Identity Verification** toggle (**verified**: the toggle is on the Keys & IDs page). Turn it on only after step 3 of the order above is live and 15.8 has passed. With the toggle on and no valid token, `login` fails, so the order matters. Web pages can take **up to 1 hour** to pick up the change, because the Web SDK configuration is cached (**verified**). The toggle applies to the whole app. Any cross-platform SDK in the app blocks it; Hearthlist has only the Web SDK.

### 15.5 Netlify variables: main site only, Production only

In Netlify, open the **main site**, then **Site configuration**, then **Environment variables** (the same path §14 uses; **unverified** on the current Netlify screen). For each variable below, mark secret where the dashboard offers it (**unverified** on Free, section 3.1), and set a value for the **Production** context only. Leave Deploy Previews, Branch deploys and Local development **unset**.

| Name | Value | Secret | Production | Everywhere else |
|---|---|---|---|---|
| `ONESIGNAL_APP_ID` | the App ID (15.3) | no | the App ID | unset |
| `ONESIGNAL_REST_API_KEY` | the App API key (15.3) | **yes** | the key | unset |
| `ONESIGNAL_IDV_PRIVATE_KEY` | the base64 line (15.4) | **yes** | the value | unset |
| `NOTIFY_ENABLED` | leave it **unset** | no | unset (on) | unset |

- `NOTIFY_ENABLED` only switches off when it is exactly `false`. Leave it unset for v2.3. Setting it to `false` is the soft stop (15.10).
- Never set `DEV_ONESIGNAL_URL` in Netlify (D34: local runs only).
- Never add any `ONESIGNAL_*` name, or `NOTIFY_ENABLED`, to the console site (NT-SEC-10 (b)).

### 15.6 Two-step verification and access

- Turn on **2-step verification** for the OneSignal account (Rafa's notes cite the "Manage organizations" page; the exact control is **unverified**). Only you hold the login.
- Give dashboard access only to people who must rotate keys or read reports. Write the list in your password manager and check it monthly (15.11).

### 15.7 Redeploy the main site

Deploys, then **Trigger deploy**, then **Deploy site**, as in section 14 step 7. Values are fixed at deploy time, so a variable changed without a deploy has no effect. Read the deploy log to confirm the build finished before you run 15.8.

### 15.8 Smoke checks after the deploy

Run these from a terminal. A request with no token is refused by the guard before any OneSignal or database call, so these checks cost nothing.

```bash
curl -sS -i -X POST https://hearthlist.netlify.app/api/notify \
  -H 'Origin: https://hearthlist.netlify.app' -H 'Content-Type: application/json' -d '{}'
curl -sS -i -X POST https://hearthlist.netlify.app/api/notify/token \
  -H 'Origin: https://hearthlist.netlify.app' -H 'Content-Type: application/json' -d '{}'
```

Each should answer **401** with `{"error":"unauthorized"}`, with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. A **404** or **500** means stop and send the deploy log to Nico.

Headers:

```bash
curl -sS -I https://hearthlist.netlify.app/push/onesignal/OneSignalSDKWorker.js
curl -sS -I https://hearthlist.netlify.app/app/job/ | grep -i '^content-security-policy'
curl -sS -I https://hearthlist.netlify.app/app/login/ | grep -i '^content-security-policy'
curl -sS -I https://hearthlist.netlify.app/app/start/ | grep -i '^content-security-policy'
curl -sS -I https://hearthlist.netlify.app/ | grep -i '^service-worker-allowed'
curl -sS https://hearthlist.netlify.app/api/public-config
```

- The worker answers `Content-Type: application/javascript; charset=utf-8`, `Cache-Control: no-cache`, and a Content-Security-Policy with `default-src 'none'`. It has **no** `Service-Worker-Allowed` line.
- `/app/job/` carries `https://cdn.onesignal.com/sdks/web/v16/` and `https://api.onesignal.com`.
- `/app/login/` and `/app/start/` must show **no** `cdn.onesignal.com` and **no** `api.onesignal.com`. If Netlify returns two Content-Security-Policy lines, check **both**. Any OneSignal host on a sign-in or invite page is a stop: send the output to Nico and Vera.
- The last grep on `/` must print nothing.
- `/api/public-config` returns `onesignalAppId` as the App ID, or `null` while `NOTIFY_ENABLED` is `false`.

### 15.9 Rotation

- **App API key** (yearly, on suspicion, and when someone with dashboard access leaves): add a new App key (15.3), set `ONESIGNAL_REST_API_KEY`, redeploy (15.7), repeat the 401 check (15.8), then revoke the old key in Keys & IDs. OneSignal allows up to 16 App keys per app (Rafa's notes).
- **Identity Verification keys** (same triggers): **Generate New Keys** (15.4), set `ONESIGNAL_IDV_PRIVATE_KEY`, and redeploy at once. Tokens signed with the old key fail until the redeploy. That is accepted (NT-SEC-6 (e)). **Unverified:** whether generating new keys disables the old pair at once, and whether the toggle stays on. Check the dashboard.
- Record the date, who rotated and where the key is stored (password manager), not the value.

### 15.10 Hard stop

- **Soft stop (fast, first):** set `NOTIFY_ENABLED` to `false` and redeploy. Both functions answer 503 `unavailable`, no OneSignal call is made, and the opt-in is hidden (ADR 0007 §6). This does **not** stop an SDK that has already loaded, a worker that is already installed, or the CDN.
- **Hard stop:** follow `docs/runbooks/notify-hard-stop.md`. It applies the prepared patch `docs/runbooks/notify-hard-stop.patch`, which removes the two OneSignal sources from `netlify.toml`, and gives the content of the self-unregistering worker. Then the key rotation in 15.9, and the session step if anyone may have read a session.

### 15.11 Monthly check (owner)

- OneSignal: subscriber count against the Free limit of 10,000 per send (Rafa's notes §1.8, checked 2026-12-09); delivery and error counts for the last 30 days; any alert that the app was disabled for sending too many messages.
- Keys & IDs: one App API key in use, the Identity Verification pair present, the toggle on, nothing unexpected.
- Dashboard access list and 2-step verification (15.6).
- Netlify: the four variables and their contexts (15.5). Nothing in Deploy Previews or Branch deploys.
- Netlify usage: invocations of `/api/notify` and `/api/notify/token`. Warn the orchestrator at 80% of the Free allowance (section 8).
- The OneSignal pricing page: the Free limits in Rafa's notes still match.
- The Privacy Policy still names OneSignal and what it receives (ADR 0007 NT-SEC-8 (b); owner text).
- Run the headers check (section 7.3).

### 15.12 Not verified

- Dashboard wizard screens and labels after **New App/Website**, **Add Key**, the gear icon, the 2-step verification control and the downloaded file name (15.2 to 15.6).
- Whether **Generate New Keys** disables the old pair and whether the toggle survives it (15.9).
- How Netlify combines two CSP headers for the same page (section 7.1 item 7), and what the browser enforces, on the live site.
- Netlify's default `Content-Type` for `.js` (the explicit header is set regardless).
- Whether "Contains secret values" exists on Free (section 3.1).
- Whether OneSignal's CDN loads more code, or from other paths, than the one path we allow (ADR 0007 NT-SEC-9 device run).
- No DPA on the Free plan (Rafa's notes §4). The owner decides whether one is needed before real households (ADR 0007 §11.5).

## 16. Ask Tim: turning it on (owner runbook, ADR 0008, D39)

Tim (`/api/tim`, the page `/app/tim/`) stays off until every gate in 16.1 is met. Nothing here is live yet: the migration, the function, the page and the eval are still in progress. Order follows D23: migration first, then the function with the switch unset, then the page, and the switch last.

### 16.1 Gates before the switch

1. Quinn's danger-prompt eval has passed on the model in use (`claude-sonnet-5-5`, or another id on `TIM_EVALUATED_MODELS`), and the result is recorded. Pass rules: ADR 0008 §9. D39 (2) requires this before the model is adopted.
2. Vera has reviewed the RPC, `netlify/functions/tim.mjs`, how the prompt handles job text, the `/app/tim/` CSP blocks (section 7.1 item 8) and the session-storage design (ADR 0008 §9).
3. The `ask_tim` migration is applied to production.
4. The function is deployed with `ASK_TIM_ENABLED` unset.
5. The Anthropic monthly spend limit is set on `ANTHROPIC_API_KEY` (section 9 step 0). That key now serves chat and Tim.
6. Every account on production is a test account (D39 (3)). Do not turn Tim on while any real household can sign in. Turn it off again before that happens, unless the Terms and Privacy Policy say questions go to Anthropic.

### 16.2 Turn on (Production only)

1. Netlify → Site configuration → Environment variables: add `ASK_TIM_ENABLED` with the value `true`. Scope it to **Production only**. Deploy Previews and Branch deploys stay unset.
2. Leave `ASK_TIM_MODEL` unset (the default is `claude-sonnet-5-5`). Set it only to an id on the evaluated list.
3. Redeploy the main site. Functions read variables at deploy time, so the switch changes only after the redeploy.
4. Smoke checks, against the production host:
   - `curl -sS -o /dev/null -w "%{http_code}\n" -X POST -H "Origin: https://hearthlist.netlify.app" -H "Content-Type: application/json" -d '{}' https://hearthlist.netlify.app/api/tim` should print `401`, with no token. This shows the route exists and sign-in is required.
   - `curl -sS https://hearthlist.netlify.app/api/public-config` should show `askTimEnabled` as `true`.
   - `curl -sS -I https://hearthlist.netlify.app/app/tim/ | grep -i '^content-security-policy'` should show no `onesignal` host and `worker-src https://hearthlist.netlify.app/app/sw.js` only.
   - Sign in with a test account, ask one DIY question and one emergency question, and check the answer shows the right level. Quinn's eval is the gate; this is only a check that the switch works.

### 16.3 Turn off

- **Soft stop:** set `ASK_TIM_ENABLED` to `false` (or delete it) and redeploy. It takes effect on the next deploy. An open page shows Paused when it next asks, because `/api/tim` then answers 503 `unavailable`.
- **Fast stop:** disable or rotate `ANTHROPIC_API_KEY` in the Claude Console. Anthropic refuses the calls at once, so Tim stops now. It also stops `/api/chat` (section 10). Then do the soft stop so the next deploy matches.
- **Spend:** Tim and chat share one key. Warn the orchestrator at 80% of the spend limit (section 8). ADR 0008 estimates about $3.50 a month at 300 questions on Sonnet (an estimate from Rafa's notes, not measured).

## Handoff

Status (2026-12-08, card W0-N, Nico): the CSP changes in `netlify.toml` and `console-site/netlify.toml` are written but not reviewed or deployed. The sections below describe the state after the 2026-12-07 task, except where marked 2026-12-08.

Changed (2026-12-08): `netlify.toml`, `console-site/netlify.toml` (new), `package.json`, `package-lock.json`, `docs/deployment-netlify.md`. Earlier: `docs/deployment-netlify.md`, `.gitignore`.

Commit note: I did not commit or push. Commit `6a2e78f` ("wip: owner-decision cleanup in progress", 11:56, another session, branch `claude/brave-dijkstra-3reuyq`, already on `origin`) already contains my earlier edits to this file and to `.gitignore`. I did not amend or rewrite it. My later edits (the `/reset/` note and this Handoff) are not committed.

Edits by another agent, not mine, kept as they are: the `CHAT_ENABLED` row in §3.2, the chat rate-limit wording in §6 (now says the rule is in code), the chat limits and Origin-check notes in §10 and §11 (including `max_tokens` 800). I did not check those against `netlify/functions/chat.mjs`.

Verified:
- Read `knowledge/netlify-engineer/docs/01` to `06`, examples `01` to `03` (READMEs and checker), `docs/security/auth-and-console-review.md` §17.1 to §17.6, `docs/qa/auth-design-verification.md` I1 and I8, `docs/api/data-profiles.md` §4, and `/tmp/claude-0/s/351589212989/scratchpad/owner-decisions.md`.
- `python3 -I knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml`: `OK`, exit 0. Its unit tests: 4 of 4 pass.
- Planned console file (§7.2) extracted to `/tmp/claude-0/s/351589212989/scratchpad/nico-console-check/console-netlify.toml` and run through the checker. The checker's rules target the root file, so most messages are expected. The one real finding is the `Referrer-Policy` set on both `/*` and `/reset/` (documented in §7.2, Vera's call).
- `git check-ignore`: `.env`, `.env.local`, `.env.production` are ignored; `.env.example` is not.
- Not run: any deploy, any `curl`, the `ignore` command, Netlify, Supabase, Google, `NPM_FLAGS` in a real build, T-KILL-2.

Changes made (owner decisions, 2026-12-07):
- Layout Option A written as final (§1, §2.3); Option B removed. Console `netlify.toml` (§7.2) watches `package.json`, `package-lock.json` and the root `netlify.toml`.
- Canonical auth URL list in §4.1 and §4.2 (dev: `http://localhost:8888/**` and the deploy-preview pattern). `/app/auth/confirm` and the console Google origin/callbacks removed. §5 Google production origin is `https://<main-host>` only. The header rule in §7.2 now names `/reset/`.
- A48: production-only secret values, `NPM_FLAGS=--ignore-scripts` on both sites (§3.1 rule, §3.2, §3.3). "Functions scope only" replaced with the Free-plan statement.
- T-KILL-2 note added after the console `netlify.toml`.
- Checklist: new step 0 (spend limit before any Git-linked deploy); step 1 decided; step 5 second project (region owner-confirmed); steps 13, 15, 21, 22 and 23 updated. Step 23 uses the guarded block in `docs/api/data-profiles.md` §4.
- `object-src 'none'` added to the console CSP.
- `.gitignore`: `.env`, `.env.*`, `!.env.example` (existing entries kept).

Needs:
- security-expert (Vera) → review §2, §3, §6 and §7 before any `netlify.toml` or header change; why: required by the headers rule. Specific calls: (a) the `Referrer-Policy` set on `/*` and `/reset/` in the console file (approved in §17.4 with the meta tag; confirm it still stands); (b) whether the main `/app/auth/callback/` and `/app/reset/` need `no-referrer` too (§7.1 item 4); (c) the final console CSP with `object-src 'none'`.
- supabase-auth-engineer (Iris) → confirm the code uses exactly the §4 canonical URLs (with trailing slash): `/app/auth/callback/`, `/app/reset/`, console `/reset/`, and the `redirectTo` or `emailRedirectTo` each call sends; why: the allow list is exact-match.
- data-auth-engineer (Ada) → confirm the §4 guarded promotion block runs on the dev project before the owner uses it on production (checklist step 23); why: the real `auth.mfa_factors` columns are stubbed in the PGlite suite.
- agent-builder (Otto) → knowledge and skill fixes, all conflicts with the owner decisions:
  - `knowledge/netlify-engineer/docs/02`: lists `SUPABASE_SECRET_KEY`, `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` as Hearthlist variables (removed by the owner rule); says public keys go in `site/app/config.js` (the architecture uses `GET /api/public-config`).
  - `knowledge/netlify-engineer/docs/01`, `06` and the `netlify-platform` skill: 2024 Free allowances (100 GB, 300 build minutes, 125,000 invocations). The pricing page shows a 300-credit pool; update once the owner confirms the dashboard numbers.
  - `knowledge/netlify-engineer/docs/06`: plans a `/api/console/login` rule (login is gone).
  - `knowledge/netlify-engineer/docs/03`: plans a Blobs login counter (replaced by Supabase's auth limits).
  - Checker example `01-headers-config-check`: checks only the root `netlify.toml`. Add a console profile for `console-site/netlify.toml` (§7.3); why: the console file needs its own rules.
- qa-engineer (Quinn) → run T-KILL-2 (unset `CONSOLE_ENABLED`, Trigger deploy, confirm the build is not skipped by `ignore`) and T-ENV-1 (no secret value in deploy-preview or branch-deploy contexts on either site); why: the `ignore` line compares only the last commit, and A48 is a gate.
- orchestrator → the commit `6a2e78f` was made by another session while this task ran, so it already holds these edits. Decide whether that `wip:` commit stays on `claude/brave-dijkstra-3reuyq`; this task did not commit or push. Also `docs/api/auth.md` is untracked and not created by this task.
- Owner → (1) set the Anthropic monthly spend limit on the main site's key before any Git-linked deploy (step 0); (2) confirm the second Supabase project's region value in both dashboards (step 5); (3) create the console account and set up the second authenticator with the offline setup key (steps 21 and 22); (4) check the NPM_FLAGS build log line and the "Contains secret values" option on Free (§3.1); (5) check whether Netlify's fork-PR approval setting for sensitive variables exists on Free (A48); (6) Supabase Pro before any real household signs up (§8).

Risks / open questions:
- The `ignore` command may skip a manual "Trigger deploy" (T-KILL-2). If it does, the kill switch does nothing. Its exit-code meaning is unverified.
- I added `netlify.toml` to the `ignore` watch list, beyond the owner's list. The root file applies to the console site too, so skipping a build on a root change would be silent. Say if you want it removed.
- Two `Referrer-Policy` rules overlap on `/reset/`. The combination is undocumented; Vera's approval depends on the meta tag and the post-deploy `curl -I` check.
- `for = "/reset/"` and its trailing-slash matching: unverified until curl on the console host.
- `NPM_FLAGS=--ignore-scripts`: unverified in a real Netlify build.
- Free plan credit pool and the per-deploy cost are unverified (§8).
- Nothing here is applied: no `netlify.toml`, no `site/_headers`, no Netlify or Supabase setting.
