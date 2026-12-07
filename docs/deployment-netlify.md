# Deploying Hearthlist to Netlify

Owner: netlify-engineer (Nico). Task T7, revised 2026-12-07 (console layout Option A decided, canonical auth URLs, A48 secret contexts, step 23 guarded promotion). Status of this file:

- **Live today:** one Netlify site (the main site) with the landing page and the chat helper.
- **Planned, not applied:** the console site, Supabase Auth settings, the per-site env vars, the rate-limit rules and the header changes. Nothing in `netlify.toml` or `site/_headers` changes until security-expert (Vera) has reviewed the planned changes in section 7 and the owner has approved them (`netlify-platform`, change rules).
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
- The ADR 0002 §6 and `CLAUDE.md` wording that says `site/console/` or `/console/` is for the architect to update (Needs, Handoff).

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
- **Install scripts off on both sites:** `NPM_FLAGS=--ignore-scripts` (all contexts). The only runtime dependency today is `@anthropic-ai/sdk`, which needs no install script. **Unverified:** that the Netlify build log shows the flag applied; check it on the first deploy.
- **Per-context values** (Free): one variable can hold a different value for Production, Deploy Previews, Branch deploys and Local development ([Environment variables overview](https://docs.netlify.com/build/environment-variables/overview/#value-per-deploy-context)). The main site uses this so previews talk to the test Supabase project.
- Never put a value in `netlify.toml`. A value set there overrides the UI value with the same name ([Environment variables overview](https://docs.netlify.com/build/environment-variables/overview/#overrides)).
- **Unverified:** whether the "Contains secret values" option (Secrets Controller) is available on Free. Check the dashboard and mark each secret if it is. It does not replace the production-only rule above.

### 3.2 Main site

| Name | Secret? | Used by | Production | Deploy Previews, Local development | Status |
|---|---|---|---|---|---|
| `SUPABASE_URL` | no | functions (token issuer check, role read), `/api/public-config` | production project URL | test project URL | Planned (new) |
| `SUPABASE_PUBLISHABLE_KEY` | no, public by design (`sb_publishable_…`) | functions, `/api/public-config` | production publishable key | test project publishable key | Planned (replaces `SUPABASE_ANON_KEY`) |
| `ANTHROPIC_API_KEY` | **yes** | `/api/chat` only | the main site's own key, with a monthly spend limit in the Claude Console | unset in Deploy Previews (chat then answers "not configured"); a local key in `.env` for `netlify dev` | Live (own key to be split from the console's) |
| `SUPABASE_HOOK_SECRET` (name to confirm) | **yes** | `/api/hooks/*` only, if the owner accepts ADR 0002 §8a | production value | unset | Conditional |
| `NPM_FLAGS` | no | the build's `npm install` (A48) | `--ignore-scripts` | `--ignore-scripts` | Planned |

Later, owned by the api-integration-expert (not part of T7): `ONESIGNAL_REST_API_KEY`, `RESEND_API_KEY`, `GOOGLE_MAPS_SERVER_KEY`, Stripe and Twilio keys. Each is secret and goes here.

### 3.3 Console site

| Name | Secret? | Used by | Production | Deploy Previews | Status |
|---|---|---|---|---|---|
| `SUPABASE_URL` | no | console functions, the browser client (via config) | production project URL | unset (previews are off) | Planned |
| `SUPABASE_PUBLISHABLE_KEY` | no, public by design | console functions, browser client | production publishable key | unset | Planned |
| `ANTHROPIC_API_KEY` | **yes** | console agent calls | **a different key** from the main site, with its own spend limit | unset | Planned |
| `CONSOLE_GITHUB_TOKEN` | **yes** | Approve (commits to `main`) | fine-grained PAT: one repository, Contents read and write, expiry 90 days or less; expiry date recorded | **unset**, so an Approve can never run from a preview | Planned |
| `CONSOLE_ENABLED` | no | every console function returns 404 unless the value is `"true"` | unset until the owner's go-live step (checklist step 22), then `"true"` | unset | Planned (kill switch, A20) |
| `CONSOLE_ADMIN_USER_IDS` | no, but integrity matters | console functions (only if the owner adopts A33) | the admin's user ID | unset | Optional, owner decides |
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

Also check: `CONSOLE_GITHUB_TOKEN` and `CONSOLE_ENABLED` must **not** exist on the main site.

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
| Main | `/api/chat`: 20 requests per 60 s, `aggregateBy: ["ip", "domain"]` (review N6) | Reserved for the first money-spending app endpoint. Proposed: `/api/places-search`, 10 per 60 s, set with api-integration-expert | Rule 1 is not in code yet (`chat.mjs` has no `rateLimit`). Rafa adds it with the Origin check. |
| Console | `/api/console/run`: 5 per 60 s (starts a background Claude and GitHub job) | `/api/console/chat`: 20 per 60 s (Claude spend) | Proposed. Both are set by agent-console-engineer in function config. |

Not covered by a platform rule, on purpose:

- `/api/console/login` is gone. Sign-in goes to Supabase, which limits auth requests per IP (30 per 5 min on signup, recover, resend, OTP and user, review §9). This frees the slot the old login rule used, so the console now has the two rules above.
- `/api/console/jobs/:id` is polled every 3 s, which is 20 requests a minute from one user. A 20-per-minute rule would trip on normal use. Limit it with an in-code counter in Blobs if needed.
- `/api/console/approve` is rare and calls GitHub, which has its own limits (about 80 content-creating requests a minute). Use an in-code counter.

After each deploy, read the post-processing section of the deploy log to confirm both rules were accepted. An invalid rule does not fail the deploy.

## 7. Planned netlify.toml and headers changes (not applied)

These need Vera's review and the owner's approval before anyone edits `netlify.toml` or `site/_headers`. Nothing here is live.

### 7.1 Main site: root `netlify.toml`

1. Remove the `/console/*` header block: under Option A the console files are no longer in `site/`.
2. Keep all current headers (`/*` security headers, `/app/sw.js` `no-cache`, manifest type, font caching).
3. Later, not part of T7: a CSP for `/app/*` with the exact Supabase host, plus the OneSignal, Sentry and PostHog hosts once those are used (`web-security`). Vera reviews it with the `/app/` build.
4. **Open for Vera:** the main `/app/auth/callback/` and `/app/reset/` pages also receive a `code` or `token_hash` in the URL. Vera decides whether they get the `Referrer-Policy: no-referrer` rule that section 7.2 gives the console's `/reset/`. Until she decides, the `/*` value (`strict-origin-when-cross-origin`) sends only the origin to other hosts.

### 7.2 Console site: `console-site/netlify.toml` (new file)

```toml
# Console site only. Nothing here applies to the main site.
[build]
  command = ""
  publish = "console-site"
  functions = "netlify/functions-console"
  # Skip builds unless files that the console site uses change. Watches package*.json (dependencies) and the root netlify.toml (it applies to this site too). Confirm the ignore semantics (section 2.1) before use. See the T-KILL-2 note below.
  ignore = "git diff --quiet HEAD^ HEAD -- console-site netlify/functions-console netlify/lib package.json package-lock.json netlify.toml"

[functions]
  node_bundler = "esbuild"

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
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

- **Canonical path (owner, 2026-12-07):** `/reset/` is the only console page that takes a token from the URL (the recovery link). Google is off on the console, so there is no `/auth/callback` on the console and this rule no longer names one.
- **T-KILL-2 (qa-engineer, review §17.6): the ignore command can skip a build the owner needs.** `ignore` compares only the last commit (`HEAD^` to `HEAD`). A manual "Trigger deploy" after changing `CONSOLE_ENABLED` has no commit of its own, so the command may skip it. If it does, the kill switch (A21 step 3) does nothing. Before go-live: unset `CONSOLE_ENABLED`, press Trigger deploy, and confirm the build runs and every console function returns 404. If the build is skipped, delete the `ignore` line before relying on the kill switch. Unverified until T-KILL-2 has been run.
- **Two matching rules for `Referrer-Policy`:** this rule and the `/*` rule both set the same header on `/reset/`. The docs don't say how they combine (section 2.1), and `knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py` flags this overlap. Vera approved the callback rule (review §17.4): if Netlify merges the two values, browsers apply the last valid one, which is `no-referrer`. She also asked for `<meta name="referrer" content="no-referrer">` on the page itself. After deploy, `curl -I` on `/reset/` shows the value. If `Referrer-Policy` appears twice, stop and report to Vera.

- `connect-src` names the exact production project host only. Never `https:`, `*`, or `*.supabase.co` (review N7, A14). Use the dev host in the dev project's own config, not here.
- `script-src 'self'` is explicit because the console loads no third-party script (A14). `img-src` needs the Supabase storage host too if the console shows any photo (not in T7).
- Cross-Origin-Opener-Policy `same-origin` stops `window.open` from reaching the console window (review §3, point 1). Sign-in must use the redirect flow, not a popup, or the popup will fail.
- `Referrer-Policy` `no-referrer` applies only to `/reset/` (see the rule's notes above). **Unverified:** how two matching rules for the same header combine. The root file's `/*` headers may also apply to the console site (section 2.1). After deploy, check with `curl -I` that each header appears once.
- The console rule is `Cache-Control: no-store` for every file, including the vendored `supabase-js` module. That costs a re-download per visit; accept it or give the vendored files their own rule after review.
- The `frame-ancestors`, `base-uri` and `form-action` values match Vera's CSP (review A14). `object-src 'none'` is added (owner decision, 2026-12-07). Vera reviews the final CSP before the first deploy.

### 7.3 Checker

Update `knowledge/netlify-engineer/examples/01-headers-config-check/` for the new console file (it still checks the root file only), and run it on both files before each change. Agent-builder owns that example.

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

0. **Owner (gate):** in the Claude Console, set a monthly spend limit on the **main site's** `ANTHROPIC_API_KEY`. Do this before any Git-linked deploy. `/api/chat` has no rate limit or Origin check yet (review F4, N6), so a push to `main` can deploy an open spend amplifier until the limit is in place.

**Decisions and reviews**

1. **Decided (owner, 2026-12-07): Option A**, section 2.3. The console is served at the root of its own host. Architect (Theo) updates ADR 0002 §6 and `CLAUDE.md` to match (Needs).
2. **Security-expert (Vera):** review sections 2, 3 and 7 of this file. Required for any change to `netlify.toml` or headers.
3. **Owner:** approve the Free-plan cost (section 8) and whether Approve auto-publishes both sites (default: yes).

**Supabase (owner, with data-auth-engineer)**

4. Confirm the production project uses asymmetric JWT signing keys (ES256 or RS256), not the legacy secret (review A22, ADR 0002 §2). Note the publishable key and project URL.
5. **Decided (owner, 2026-12-07):** create the second Supabase project for dev and previews (test data only). Region: the same as the Netlify Functions region. **Owner confirms the exact value in both dashboards.** Record it here once confirmed: `<region, owner-confirmed>`.

**Netlify, main site (owner)**

6. Set the main site's variables from section 3.2 in the right contexts. Remove the removed-list variables from section 3.4 if present. Redeploy.

**Netlify, console site (owner, after decision 2)**

7. Create the console site: Add new site, Import from GitHub, `crisomac19/techexperts`, branch `main`. Set the package directory to `console-site` in the UI once the file exists. Note its host name.
8. Turn **off** Deploy Previews for the console site (Branches and deploy contexts).
9. Set the console variables from section 3.3, production values only. Leave `CONSOLE_ENABLED` unset.
10. **Owner:** create two Anthropic API keys (one for the main site, one for the console), each with its own monthly spend limit in the Claude Console. Store both in your password manager. Never in the repo or a chat.
11. **Owner:** create a GitHub fine-grained personal access token: resource owner the repository owner, only `crisomac19/techexperts`, Contents read and write, expiry 90 days or less. Write the expiry date in your calendar. Set it as `CONSOLE_GITHUB_TOKEN` on the console site only.
12. Set **Stop auto publishing** per the decision in step 3.

**Google (owner)**

13. Create the production OAuth client (section 5): JavaScript origin `https://<main-host>` only; the redirect URI copied from the Supabase Google provider page. Put the client ID and secret in the production Supabase project only. Google sign-in stays off on the console.
14. Create the dev OAuth client for the second project (section 5).

**Supabase settings (owner, with supabase-auth-engineer and data-auth-engineer)**

15. Production project, URL configuration: set the Site URL and the three exact redirect URLs in section 4.1 (the canonical list). No wildcards.
16. Production project, auth settings: email sign-up on with email confirmation; **Confirm phone also on** (review A40, else sign-up reveals accounts); minimum password length 12; allow paste; custom SMTP through Resend before any real sign-up (the built-in sender is limited to two emails an hour, review §9); CAPTCHA before public launch (review §9); anonymous sign-ins off. Replace `{{ .SiteURL }}` with `{{ .RedirectTo }}` in email templates.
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

21. **Owner (decision 7):** create the console account yourself in the Supabase dashboard (Authentication, Users, add user, email confirmed). There is no open sign-up on the console. The account is dedicated, not the everyday one (review A13). Google sign-in stays off on the console. Then complete one password reset from `https://<console-host>/reset/` (review Q9, A47): this proves the mailbox and that the link lands on the console host, not the main site.
22. Enrol the TOTP authenticator on that account first (review A5). Then enrol a **second** authenticator on another device (review Q13, decision 7) and keep its setup key offline, **not** in the password manager that holds the console password (one vault would hold both factors). Only then set `CONSOLE_ENABLED = "true"` on the console site's production context and redeploy (review A20).
23. **Owner: promote with the guarded block, never a bare update.** Run the block in `docs/api/data-profiles.md` §4 (Ada's guarded promotion, in the Supabase SQL editor, email replaced in the block, not committed). It refuses unless exactly one auth user has that email, the email is confirmed, and a verified TOTP factor exists on that account. Run it once on the second (dev) project first: the real `auth.mfa_factors` columns are not tested in the PGlite suite (`data-profiles.md` §4 caveat). Demotion is the block's last statement. Never through a migration, seed, function, proposal or the app.

**Cleanup and rotation (owner)**

24. Remove the variables listed in section 3.4 from both sites. Redeploy.
25. Disable the legacy Supabase anon and service-role keys once nothing uses them (review §10, S1). Create no secret keys.
26. Record the rotation dates: GitHub token (90 days or less), both Anthropic keys (yearly, or on suspicion), Google client secret (on suspicion).

## 10. Chatbot details (main site)

- Model: `claude-opus-5-5` at `effort: "low"`. Change `MODEL` in `netlify/functions/chat.mjs` to switch models.
- Server-side fallback is on (`fallbacks: "default"`): if a safety classifier wrongly declines a normal question, the API retries on Anthropic's recommended fallback model.
- Limits enforced by the function now: 20 messages per conversation, 2,000 characters per user message, 4,096 output tokens per reply.
- Planned (section 6): a per-IP rate limit of 20 requests a minute, and an Origin check so only the main site can call `/api/chat` (review §11, N6). Until then, the only cap is the Claude spend limit on `ANTHROPIC_API_KEY`.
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
- If the chat fails: Netlify, **Logs, Functions, chat** shows the error (missing key, invalid key, rate limit).

## 12. Running locally

```bash
npm install
ANTHROPIC_API_KEY=your-key npx netlify-cli dev
```

`netlify dev` serves `site/` and the functions together at http://localhost:8888. Use the Local development values for Supabase (the second project), and keep local keys in `.env`, which is gitignored (so are `.env.*` files; `.env.example` is the one committable template). Opening `site/index.html` directly works for the page but not the chat or the auth flows.

## 13. Still placeholders on the page

These are visible on purpose and must be replaced before a public launch (see the integrity rules in the product document):

- Waitlist, newsletter and "Email Me My Home Checklist" forms have no backend; they show a "coming soon" toast.
- "See Hearthlist in action" video, Sign In, For Pros, Help and footer links point to `#` anchors.
- `[SOURCED RANGE]` in the DIY guidance mockup and `[LEGAL ENTITY NAME]` in the footer.
- The three statistics in the Problem section must be re-verified against their sources.

## Handoff

Status: done (runbook only; the planned netlify.toml and headers changes are not applied and need review).

Changed: `docs/deployment-netlify.md`. Nothing else edited, no commit, no push.

Verified:
- Read `knowledge/netlify-engineer/docs/01` to `06`, `examples/01`, `docs/security/auth-and-console-review.md` (sections 0 to 16), `docs/adr/0002-supabase-auth-and-roles.md` (re-read after it changed on disk), `docs/deployment-netlify.md` and `netlify.toml`.
- Netlify docs checked 2026-12-07: monorepos (base and package directories, config search order, root file overriding UI, builds per commit), file-based configuration (UI overridden by TOML), deploy previews (host pattern, disabling previews), environment variables (scopes are Pro and Enterprise, per-context values, TOML overrides UI), rate limiting (2 code-based rules on Free per project, 10 s enforcement lag, `windowSize` max 180), pricing (credit-based Free pool of 300 credits).
- Supabase docs checked: redirect URLs (exact paths, `**` and `*` syntax, Netlify preview example, Site URL default) and Google sign-in (JavaScript origins, Supabase callback in Authorized redirect URIs).
- Ran `check_netlify_toml.py` on the live `netlify.toml`: `OK` (unchanged file).
- Not run: any deploy, any curl against a live site, the `ignore` command, the Google console, the Supabase dashboard.

Needs:
- software-architect (Theo) → choose the console layout (Option A or B, section 2.3); update ADR 0002 §6 (`site/console/` wording, console URL at the root of its host if Option A) and `CLAUDE.md`; confirm the console-site rule set; why: the ADR's "serves only site/console/" can't be met on one shared function folder without the layout change.
- security-expert (Vera) → review sections 2, 3, 6 and 7 of this file, including the CSP exact host, COOP, `no-store` on vendored files, the `Referrer-Policy` callback rule, and the function bundling decision (a function split is needed so the main site doesn't bundle console code); required by the netlify.toml and headers rules.
- agent-console-engineer (Ines) → move console functions to `netlify/functions-console/`; set the two rate-limit rules (`/api/console/run`, `/api/console/chat`) in function config; update the allow-list and `policy.mjs` paths; keep the `/api/console/jobs/:id` poll out of any platform rule.
- api-integration-expert (Rafa) → add `config.rateLimit` (20/60 s) and the Origin check to `netlify/functions/chat.mjs` (review N6); choose the second main-site rule (proposed `/api/places-search`, 10/60 s).
- data-auth-engineer (Ada) and supabase-auth-engineer → confirm the exact callback and confirm paths in section 4 match the code; name `SUPABASE_HOOK_SECRET` if ADR §8a is accepted.
- agent-builder (Otto) → knowledge conflicts to fix:
  - `knowledge/netlify-engineer/docs/02` lists `SUPABASE_SECRET_KEY` (service role), `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` as Hearthlist variables. The owner rule and ADR 0002 remove them.
  - `knowledge/netlify-engineer/docs/02` says public keys go in `site/app/config.js`; the architecture says `GET /api/public-config`.
  - `knowledge/netlify-engineer/docs/06` plans a `/api/console/login` rule and says the console run endpoint uses the second rule. Login is gone; the two rules are now listed in section 6.
  - `knowledge/netlify-engineer/docs/03` plans a Blobs login counter. Replaced by Supabase's auth limits.
  - `knowledge/netlify-engineer/docs/01` and `06` and the `netlify-platform` skill quote Free allowances (100 GB, 300 build minutes, 125,000 invocations) from a 2024 announcement. The pricing page now shows a 300-credit pool. Update after the owner confirms the real numbers.
  - The `netlify-engineer` checker example checks only the root `netlify.toml`.
- Owner → decide the console layout (step 1), whether Approve auto-publishes both sites (step 3), Pro upgrade timing (ADR open question 5), and the console URL change if Option A.
- Owner → confirm the Free-plan credit use per deploy and the site limit in the dashboard (section 8); both are unverified.

Risks / open questions:
- Netlify's root-file rule and package-directory rule may combine in a way the docs don't describe. A wrong combination could publish the main site on the console origin. The first console deploy is the test (checklist step 18); roll back and report if it fails.
- Until the console functions move, the main site bundles console code. It stays inert because `CONSOLE_ENABLED` is unset there, but that is a defence in depth, not isolation.
- The `ignore` command's exit-code behaviour is unverified.
- The Free-plan credit pool may be too small for two sites with Approve-driven deploys if the estimator's 15-credit figure applies on Free.
- Google's wildcard-origin and consent-screen behaviour is unverified (section 5).
- The "Contains secret values" option on Free is unverified (section 3.1).
- Callback and confirm paths in section 4 are placeholders until the auth code exists.
- Deploy Previews are disabled for the console on purpose; if the owner later wants previews for console changes, the redirect list and the token rules need revisiting.
