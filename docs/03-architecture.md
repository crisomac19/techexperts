# 03 · Architecture: static Netlify site + Netlify Functions + Supabase Auth

Research date: December 2026. Updated 2026-12-07 for [ADR 0002](adr/0002-supabase-auth-and-roles.md) (Supabase Auth, publishable key only, `super_admin` role; status **proposed** until the owner accepts). This turns the build plan ([chore-app-agent-build-plan.md](chore-app-agent-build-plan.md)) into a concrete layout that fits how this repo is already deployed ([deployment-netlify.md](deployment-netlify.md)).

## 1. Decisions

1. **One Netlify site, three areas**, all static, no build step (matches `netlify.toml` and `CLAUDE.md`):
   - `/`: the marketing landing page (exists, `site/index.html`);
   - `/app/`: the installable PWA (new, `site/app/`);
   - `/console/`: the Agent Console, the "Agents page" (new, `site/console/`, see [04-agent-console.md](04-agent-console.md)). Anyone can sign in there; only `super_admin` gets past the first API call.
2. **Netlify Functions are the only server code we write** (`netlify/functions/*.mjs`, served under `/api/*`). Third-party secret keys (Claude, GitHub, OneSignal REST, Resend, Twilio, Stripe, Places server key) live in Netlify environment variables and are used only there.
3. **Supabase is the data backbone**: Auth, Postgres with row-level security (RLS), and private Storage for photos.
   - **Only the project URL and the publishable key are used**, in the browser and in Functions.
   - No Supabase secret key or legacy `service_role` key exists anywhere we deploy.
   - RLS decides what each signed-in user can see, whether the request comes from the browser or from a Function acting with the user's token.
4. **Supabase Auth** for sign-up, log in, log out and forgot password (email + password) and Continue with Google. supabase-js runs with `flowType: 'pkce'`. Email links use `token_hash` + `verifyOtp()`, so they work when opened in a different browser. Auth email goes through custom SMTP on Resend. Owner: supabase-auth-engineer.
5. **Roles.** `public.profiles.role` is `user` (default) or `super_admin`. Users can read only their own row and can never change it ([docs/api/data-profiles.md](api/data-profiles.md), owner data-auth-engineer). Household roles (owner/member) and "pro" are separate: `household_members.role` and a `pros` row.
6. **Every function that acts for a user checks the access token and the role on every request** through one shared guard, `netlify/lib/auth/`. It verifies the token with `getClaims()` against the project's JWKS, then reads `profiles.role` as the caller, so RLS applies. The role is never cached across requests, never read from the token and never read from `user_metadata`.
7. **Plain ES modules, no framework** for now, to keep "no build command" true. If a framework (Vite, React) is wanted later, change `CLAUDE.md` and `netlify.toml` first and record an ADR.

The build plan says keys are "called from an Edge Function" (Supabase Edge Functions). That conflicts with decision 2: we use Netlify Functions, so keys, logs and deploys are in one place. Server-side work that runs inside Supabase uses Postgres features instead (Cron, `pg_net`, `security definer` functions; see §11), not Edge Functions.

## 2. Diagram

```
 Phone / browser  (one origin: /, /app/, /console/)
 ├─ /            landing page (static) ───────── POST /api/chat (public) ─────────────► Claude API
 ├─ /app/        PWA: index.html + /app/sw.js (scope /app/)
 │     ├─ js/auth/ (supabase-js, publishable key, PKCE, session in localStorage)
 │     │     ├─ sign up / log in / log out / reset ───────────────────────────► Supabase Auth
 │     │     └─ Continue with Google ──► Supabase Auth ──► Google ──► back to /app/auth/callback
 │     ├─ supabase-js (publishable key + user JWT) ───────────────────────────► Postgres (RLS) / Storage (private, RLS)
 │     ├─ OneSignal Web SDK (app ID only) ── worker /push/onesignal/OneSignalSDKWorker.js (scope /push/onesignal/)
 │     └─ fetch /api/*  with  Authorization: Bearer <access token> ─┐
 └─ /console/    Agents page (static shell, no third-party scripts)  │
       └─ own supabase-js client, session in sessionStorage ─────────┤  Bearer <super_admin token>
                                                                       ▼
                 Netlify Functions (third-party keys in env vars; NO Supabase secret key)
                 ├─ netlify/lib/auth/  guard on every user request:
                 │     getClaims(token) via JWKS ─► select profiles.role as the caller (RLS) ─► 401 / 403 / go
                 │     console only: session still live (RPC) ─► Supabase
                 ├─ public:      public-config, chat (landing helper)
                 ├─ user:        notify, places-search, quotes …                (requireUser)
                 ├─ super_admin: /api/console/*  agents, chat, run, jobs, proposals, approve, reject
                 ├─ machine:     reminders-send (/api/hooks/*, shared secret), stripe-webhook (Stripe signature)
                 ├─ streaming ≤60 s: chat, console chat · background ≤15 min: console run, bulk send
                 └─ Netlify Blobs: console jobs, proposals, counters, audit log
                         │
   OneSignal REST (push) · Resend (email, also Supabase Auth SMTP) · Twilio · Google Places/Geocoding
   Stripe Connect · Cloudinary (optional) · Sentry · PostHog · GitHub REST (console Approve only)

 Inside Supabase (no Netlify involvement):
   Cron (pg_cron) ─► security definer SQL claims due reminders ─► pg_net POST /api/hooks/reminders (Vault secret)
   Signup trigger ─► public.profiles row (role 'user')
```

Credentials on each arrow:
- Browser to Supabase: publishable key plus the user's JWT.
- Browser to Functions: the user's JWT (Bearer).
- Functions to Supabase: publishable key plus the same user JWT.
- Supabase Cron to Functions: a shared hook secret held in Vault and in a Netlify env var.
- Stripe to Functions: Stripe's webhook signature.
- Functions to third parties: each provider's key from env vars.

## 3. Netlify facts this design depends on

| Fact | Value | Source |
|---|---|---|
| Synchronous function limit | 60 s, not configurable | [Functions configuration](https://docs.netlify.com/build/functions/configuration/) |
| Streaming response | 60 s and 20 MB | [Functions API](https://docs.netlify.com/build/functions/api/) |
| Background function | 15 min; client gets `202` right away; `config: { background: true }` | [Background functions](https://docs.netlify.com/build/functions/background-functions/) |
| Scheduled function | 30 s execution limit; cron schedule in `config`; can't be called by URL | [Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/) |
| Modern function shape | `export default async (req, context) => Response` plus `export const config = { path: "/api/..." }` | Functions API |
| Netlify Blobs | key/value store per site; `getStore(name)`, `get/set` with `consistency: "strong"` option; 5 MB per value; no queries | [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |
| Env vars | Scope a key to **Functions**; secrets don't belong in `netlify.toml`; Secrets Controller can mark values secret | [Env vars overview](https://docs.netlify.com/build/environment-variables/overview/), [Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller/) |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"], action }` in function code; Free plan allows 2 rules | [Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/) |
| Build hooks | a POST to a hook URL triggers a build and deploy | [Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/) |
| Manual deploys | `netlify deploy --dir ... --functions ...` uploads functions; drag-and-drop is for static files | [Get started with Netlify CLI](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/), [Create deploys](https://docs.netlify.com/deploy/create-deploys/) |

Consequences:

- A Claude reply must finish streaming within 60 s. Agent work that takes longer runs in a background function (see 04). The background function repeats the auth check when it starts, because the caller's 202 comes back before any work.
- The reminder send step must finish quickly. Postgres decides what is due (§8), and the Netlify function only sends a bounded batch (e.g. 100).
- Netlify Blobs is fine for console jobs, proposals and counters. App data (jobs, photos, quotes) belongs in Supabase Postgres, where it can be queried and protected by RLS.

## 4. Repo layout (proposed)

```
site/
  index.html, assets/…          landing page (exists)
  app/                          PWA
    index.html  manifest.webmanifest  sw.js  icons/
    js/auth/                    sign up, log in, log out, reset, Google, session (supabase-auth-engineer)
    js/data/                    data access (data-auth-engineer)
    js/  (router.js, api.js, board.js, job.js, camera.js, push.js, pros.js)
    css/app.css                 design tokens from the product document
  push/onesignal/               OneSignalSDKWorker.js (D8)
  console/                      Agents page UI
netlify/
  functions/                    one file per endpoint (chat.mjs exists)
  lib/                          shared server code (system-prompt.mjs exists)
    auth/                       token + role guard: requireUser, requireRole (supabase-auth-engineer)
    console/                    console helpers (agent-console-engineer)
supabase/
  migrations/                   SQL owned by data-auth-engineer
  tests/                        RLS tests
tests/                          Playwright e2e + axe (see 05)
.claude/agents/                 agent definitions
docs/adr/                       architecture decision records
```

`netlify/lib/` already exists so shared modules aren't mistaken for functions. Keep that convention. There is no `supabase-admin.mjs`: no module creates a client with a secret key.

## 5. Public configuration without a build step

The browser needs a few **public** values:
- the Supabase URL and **publishable key** (`sb_publishable_...`);
- the OneSignal app ID;
- the Stripe publishable key;
- the domain-restricted Maps browser key.

Serve them from a tiny public function, `GET /api/public-config`. It reads env vars and returns JSON with `Cache-Control: public, max-age=300`. Nothing is committed and nothing secret is in the response.

This function has no auth check by design: the page needs it before anyone can sign in. Review it like a security boundary. A test asserts the response contains no value matching `sb_secret_`, `eyJ` (legacy JWT keys), `sk_` or any env var not on its allow-list.

## 6. Environment variables

| Name | Secret? | Used by |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | chat, console functions |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | no (public) | public-config, `netlify/lib/auth/` and every function that queries as the user |
| `SUPABASE_HOOK_SECRET` (name to confirm) | yes, narrow | `/api/hooks/*` called by Supabase Cron or `pg_net`; the same value sits in Supabase Vault. Only if the owner accepts ADR 0002 §8 row a |
| `GOOGLE_MAPS_SERVER_KEY` | yes (API-restricted) | places-search, geocoding |
| `GOOGLE_MAPS_BROWSER_KEY` | no (HTTP-referrer restricted) | public-config |
| `ONESIGNAL_APP_ID` / `ONESIGNAL_REST_API_KEY` | no / yes | push |
| `RESEND_API_KEY` | yes | email from functions (invites, fallback reminders) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_FROM` | yes | SMS |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY` | yes / no | payments (still an open decision) |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | no / yes | photo transforms (optional) |
| `CONSOLE_ENABLED`, `CONSOLE_GITHUB_TOKEN`, `NETLIFY_BUILD_HOOK_URL` | no / yes / yes | Agent Console (see 04) |
| `SENTRY_DSN`, `POSTHOG_KEY` | no (public by design) | monitoring |

Removed by ADR 0002:
- `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`): must not be set;
- `SUPABASE_ANON_KEY`: renamed to `SUPABASE_PUBLISHABLE_KEY`;
- `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET`: the console uses Supabase sign-in and the `super_admin` role.

Secrets held in the **Supabase dashboard**, not ours to deploy:
- Google OAuth client ID and secret (Auth → Providers);
- the Resend SMTP credentials (Auth → SMTP);
- the hook secret in Vault.

All secrets get the **Functions** scope only. Redeploy after any change (functions read env vars at deploy time).

## 7. Data model (build plan + proposed changes)

data-auth-engineer owns the schema. These are proposals for it to accept or reject:

| Table | Change from the build plan | Why |
|---|---|---|
| `profiles` | `id` (= `auth.users.id`), `role` (`user`, `super_admin`), `created_at`; created by a signup trigger; select-own RLS; no client write grants; trigger lock on `role` | ADR 0002; spec and tests in [api/data-profiles.md](api/data-profiles.md) |
| `household_members` (new) | `household_id, user_id, role (owner, member), joined_at` instead of a `members` array on `households` | RLS policies can join on it ("is the caller a member of this household?") |
| `chores` | add `created_by, category, trade, severity, urgency_band, completed_by, completed_at, verified_at`; status enum: `open, assigned, in_progress, done, verified, reopened, needs_pro, cancelled` | Notify the creator on completion; urgency score in [01](01-use-case-and-scoring.md) |
| `chore_photos` | add `uploaded_by`; `kind` in `before, after, progress, receipt, pro_completion` | Evidence trail |
| `quotes` (new) | `id, job_id, pro_id, amount_cents, currency, notes, valid_until, status (sent, accepted, declined, expired)` | Several pros quote one job |
| `jobs` | keep; drop the single `quote` field; add `accepted_quote_id`, status `quote_requested, quoted, booked, pro_done, verified, paid, cancelled` | Matches the pro flow |
| `pros` | add `user_id`, `place_id` (Google; allowed to store), `phone_verified`, `license_number`, `license_checked_at` | "Pro" is a row, not a `profiles.role`; verified flags set only by trusted paths (§11) |
| `notification_prefs` (new) | `user_id, push, email, sms, quiet_start, quiet_end, timezone` | Reminders need it |
| `reminders` | add `status (pending, sending, sent, failed)`, `attempts` | Postgres claims rows before sending, so retries are safe (§8) |
| `household_invites` (new) | `household_id, code_hash, created_by, expires_at, used_by` | Invite a partner without the Auth admin API (§11) |
| `audit_events` (optional) | who changed what status, when | Disputes with pros |

Storage: one private bucket `chore-photos`, path `household/{household_id}/chore/{chore_id}/{uuid}.webp`. Storage RLS policies allow household members. If the owner accepts ADR 0002 §8 row c, they also allow pros whose active `jobs` row links that chore. Serve with short-lived signed URLs created by the viewer's own client (Storage policies govern signing too).

## 8. Key flows

**Sign up, log in, log out, forgot password, Google.**
- **Sign up and log in** run entirely in the browser through supabase-js against Supabase Auth.
- **New accounts.** The signup trigger creates the `profiles` row with role `user`.
- **Confirmation and reset emails** are sent by Supabase Auth through Resend SMTP. Their links carry a `token_hash`, which `/app/` verifies with `verifyOtp()`.
- **Google.** `signInWithOAuth({ provider: 'google', options: { redirectTo: '<origin>/app/auth/callback' } })`. Supabase redirects back with a PKCE code, and the app exchanges it in the same browser.
- **Log out.** `signOut()` ends the session. The access token itself stays valid until it expires (default 1 hour), so console endpoints also check that the session is live.
- **Redirect URLs.** Exact production URLs plus localhost for development. No wildcard in production.

Details: `docs/auth/**` and `docs/api/auth.md` (supabase-auth-engineer) and `docs/design/flows/` (Wren).

**Every protected request.** The browser sends `Authorization: Bearer <access token>`. The function calls the guard:
1. `getClaims(token)` checks the signature against the JWKS, plus `exp`, `iss` and `aud`. Failure returns 401.
2. As the caller, the guard reads `profiles.role` (RLS: own row only). No row or a read error means 403 or 503. A wrong role means 403.
3. Console only: a live-session RPC check.
4. The work runs with the same user-scoped client.

There are no extra function invocations. The added cost is one Supabase round trip.

**Create and assign a job.**
1. The browser inserts into `chores` via supabase-js (RLS checks membership) and uploads the photo to Storage.
2. It calls `POST /api/notify { event: "assigned", chore_id }`.
3. The function runs `requireUser`, then calls the `security definer` RPC `notify_targets(chore_id, event)` **with the caller's JWT**. The RPC checks membership and returns only the other members' user UUIDs and a `quiet_now` flag.
4. The function sends push via OneSignal to those `external_id`s (email fallback via Resend). Reminder rows are inserted as the caller under RLS.

**Reminders (inside Supabase, then send).**
1. Supabase Cron runs every 5 minutes. It calls a `security definer` SQL function that selects due `pending` reminders (`limit 100`), applies quiet hours and marks them `sending`.
2. `pg_net` POSTs a minimal batch (`reminder_id`, `external_id`, template key; no names, addresses or photos) to `POST /api/hooks/reminders`, with the hook secret read from Vault.
3. The function checks the secret in constant time, sends through OneSignal, and returns per-item results.
4. A later cron run reads `net._http_response` (kept 6 hours), marks items `sent` or puts them back to `pending` with `attempts + 1`, and gives up after 3 attempts (`failed`).
5. The urgency band is recomputed daily by another cron job.

This replaces the earlier `reminders-tick` Netlify scheduled function, which needed the secret key. Pending owner decision: ADR 0002 §8 row a.

**Complete with evidence.** The assignee uploads an `after` photo (required) and sets the status to `done`, both through supabase-js under RLS. Then `POST /api/notify { event: "done" }` notifies `created_by` with a link to the job. The creator taps **Verify** or **Reopen**. If the phone is offline, the outbox replays both steps.

**Find a pro.** `POST /api/places-search { chore_id }` (`requireUser`):
- The function reads the household's address as the caller (RLS).
- It geocodes the address and caches lat/lng on the caller's own row.
- It calls Places Nearby Search with a minimal field mask and scores the results ([01](01-use-case-and-scoring.md)).
- It returns them with attribution data and stores only `place_id`s.

**Quotes.** Pros who have signed up see `quote_requested` jobs sent to them (RLS), view the photos (§7 Storage, ADR 0002 §8 row c), and submit to `quotes` as themselves. The household accepts one; the others expire.

**Agents page (console).**
1. `/console/` signs in with its own supabase-js client (session in `sessionStorage`).
2. It calls `GET /api/console/agents`. On 200 it shows the UI. On 403 it shows "This account can't use the Agents page".
3. Every `/api/console/*` request runs `requireRole('super_admin')` plus the live-session check: agents, chat, run, jobs, proposals, approve and reject.
4. Approve then follows [04](04-agent-console.md) §6: allow-list, content checks, one fast-forward commit to `main` (D6).

**Payments (Phase 3, test mode first; still an open owner decision).** Stripe Connect. Connect's platform pricing is either **"Stripe handles pricing"** (no Connect fees for the platform) or **"You handle pricing"**, at **0.25% + 25¢ per payout** ([Stripe Connect pricing](https://stripe.com/connect/pricing)). Card processing fees are separate ([Stripe pricing](https://stripe.com/pricing)). Webhooks (`/api/stripe-webhook`) verify the signature with `STRIPE_WEBHOOK_SECRET`. How the webhook writes to Postgres without the secret key is ADR 0002 §8 row f, deferred until payments are decided.

## 9. Supabase facts

- **Free plan:** 500 MB database per project, 2 free projects, 50,000 monthly active users, unlimited API requests. **Projects pause after 1 week of low activity**; paused projects can be restored for up to a year. **Pro** ($25/month) never pauses ([Supabase pricing](https://supabase.com/pricing), [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)).
- Consequence: a paused project stops sign-in, every function's role check and the reminder cron. Use Pro before any real household uses it, or keep test activity going.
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
- **Signing keys:** the project uses asymmetric JWT signing keys, and the legacy `anon`/`service_role` keys are disabled.
- **No secret key anywhere:** no Supabase secret or `service_role` key exists in the repo, the Netlify env vars or the browser (scan passes).
- **profiles and roles:** the profiles RLS tests pass, including "user can't change own role".
- **Guard tests** (one per endpoint class): an anonymous call gets 401; an expired or forged token gets 401; a `user` calling `/api/console/*` gets 403; a demoted `super_admin` gets 403 on the next request; a signed-out token gets 401 on console endpoints.
- **Tables and storage:** all tables exist with RLS, the two-user RLS test passes, and the photo bucket is private.
- **Public config:** `/api/public-config` returns no secrets.
- **API notes:** written in `docs/api/`.

## 11. Server jobs without the secret key

ADR 0002 removes the Supabase secret key. These planned features used it. Each one's recommended replacement is listed here; the options and trade-offs are in ADR 0002 §8. **Each is an open owner decision until ADR 0002 is accepted.**

| Feature | Recommended design (no secret key) | Credential |
|---|---|---|
| Reminder tick | Supabase Cron + `security definer` SQL claims due rows; `pg_net` → `/api/hooks/reminders` sends | Hook secret (Vault + env var) |
| Notify fan-out | `security definer` RPC `notify_targets()` called with the caller's JWT | User JWT |
| Pro photo URLs | `storage.objects` SELECT policy for pros linked by an active job; the pro's client signs (300 s) | User JWT |
| Super_admin promotion, support | Owner runs SQL in the Supabase dashboard | Owner's dashboard login |
| Pro phone verified | Supabase Auth phone verification + `security definer` RPC reads `phone_confirmed_at` | User JWT |
| License / ID checks | Owner-run SQL or a super_admin-only RPC (vetting still open) | Owner / super_admin JWT |
| Stripe webhook writes | Deferred with payments; then a narrow RPC guarded by a Vault secret | Stripe signature + hook secret |
| Delete my account | Client deletes its photos (RLS), then a `security definer` RPC deletes rows and the auth user (unverified on hosted Supabase); else a manual deletion | User JWT |
| Invite a partner | Invite code emailed by a function through Resend; the invitee signs up and redeems it via an RPC | User JWT + Resend key |

Rule for all of them: a `security definer` function is as powerful as the secret key inside its body. Each one:
- lives in a non-exposed schema, or answers only about `auth.uid()`;
- sets `search_path = ''`;
- ships with allow and deny tests;
- gets security-expert review.

## Sources

Netlify, Supabase and Stripe pages linked inline above. Supabase Auth sources (JWTs, signing keys, sessions, PKCE, passwords, Google, redirect URLs, SMTP, rate limits, custom access token hook, managing user data, webhooks, Cron, pg_net) are listed with fetch dates in [ADR 0002](adr/0002-supabase-auth-and-roles.md). Claude API usage (models, streaming, tool use) is covered in [04-agent-console.md](04-agent-console.md).

## Not yet verified

- Supabase Storage and bandwidth limits on the Free plan (only database size, MAU, API requests and pausing were checked).
- Netlify plan-specific limits on function invocations and Blobs storage. Check the current plan page before launch.
- Whether Supabase Cron and `pg_net` behave the same on the Free plan, and whether cron activity prevents pausing.
- Whether a `security definer` function can read `auth.sessions` and delete from `auth.users` on hosted Supabase.
- The Google sign-in and PKCE round trip in an installed iOS Home Screen app.
- The default Netlify Functions region, and the latency of the per-request role read from there to the Supabase region.
