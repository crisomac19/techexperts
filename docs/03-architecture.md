# 03 · Architecture: static Netlify site + Netlify Functions

Research date: December 2026. This turns the build plan ([chore-app-agent-build-plan.md](chore-app-agent-build-plan.md)) into a concrete layout that fits how this repo is already deployed ([deployment-netlify.md](deployment-netlify.md)).

## 1. Decisions

1. **One Netlify site, three areas**, all static, no build step (matches `netlify.toml` and `CLAUDE.md`):
   - `/`: the marketing landing page (exists, `site/index.html`);
   - `/app/`: the installable PWA (new, `site/app/`);
   - `/console/`: the password-gated Agent Console (new, `site/console/`, see [04-agent-console.md](04-agent-console.md)).
2. **Netlify Functions are the only server code we write** (`netlify/functions/*.mjs`, served under `/api/*`). Every secret key lives in Netlify environment variables and is used only there.
3. **Supabase is the data backbone**: Auth, Postgres with row-level security (RLS), and private Storage for photos. The browser talks to Supabase directly with the **anon key**, and RLS decides what each user can see. Anything that needs a secret (service-role key, Stripe, Twilio, OneSignal REST key, Places server key, Claude) goes through a Netlify Function.
4. **Plain ES modules, no framework** for now, to keep "no build command" true. If a framework (Vite, React) is wanted later, change `CLAUDE.md` and `netlify.toml` first and say so in a PR.

The build plan says keys are "called from an Edge Function" (Supabase Edge Functions). That conflicts with decision 2. **Recommendation: use Netlify Functions** so keys, logs and deploys are in one place, and the repo already has a working pattern (`netlify/functions/chat.mjs`). Supabase Edge Functions stay an option for database-triggered work. The Backend agent should record the final choice in `docs/` (build-plan rule 6).

## 2. Diagram

```
 Phone / browser
 ├─ /            landing page (static)          ── /api/chat ───────────► Claude API
 ├─ /app/        PWA (static + service worker)
 │     ├─ supabase-js (anon key) ──────────────► Supabase Auth / Postgres (RLS) / Storage (private)
 │     └─ fetch /api/* ─┐
 └─ /console/    Agent Console (static, gated) ─┤
                                                 ▼
                         Netlify Functions (keys in env vars)
                         ├─ sync, ≤60 s: public-config, places-search, quotes, notify, photos-sign, stripe-*
                         ├─ streaming, ≤60 s: chat, console-chat
                         ├─ scheduled, ≤30 s: reminders-tick (every 5 min)
                         ├─ background, ≤15 min: console-run, bulk-notify
                         └─ Netlify Blobs: console jobs, proposals, rate counters, audit log
                                                 │
       OneSignal (push) · Resend (email) · Twilio (SMS, Verify) · Google Places/Geocoding
       Stripe Connect · Cloudinary (optional) · Sentry · PostHog · GitHub REST (console only)
```

## 3. Netlify facts this design depends on

| Fact | Value | Source |
|---|---|---|
| Synchronous function limit | 60 s, not configurable | [Functions configuration](https://docs.netlify.com/build/functions/configuration/) |
| Streaming response | 60 s and 20 MB | [Functions API](https://docs.netlify.com/build/functions/api/) |
| Background function | 15 min; client gets `202` right away; `config: { background: true }` | [Background functions](https://docs.netlify.com/build/functions/background-functions/) |
| Scheduled function | 30 s execution limit; cron schedule in `config` | [Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/) |
| Modern function shape | `export default async (req, context) => Response` plus `export const config = { path: "/api/..." }` | Functions API |
| Netlify Blobs | key/value store per site; `getStore(name)`, `get/set` with `consistency: "strong"` option; 5 MB per value; no queries | [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |
| Env vars | Scope a key to **Functions**; secrets don't belong in `netlify.toml`; Secrets Controller can mark values secret | [Env vars overview](https://docs.netlify.com/build/environment-variables/overview/), [Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller/) |
| Rate limiting | `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip","domain"], action }` in function code; available on all plans in code | [Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/) |
| Build hooks | a POST to a hook URL triggers a build and deploy | [Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/) |
| Manual deploys | `netlify deploy --dir ... --functions ...` uploads functions; drag-and-drop is for static files | [Get started with Netlify CLI](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/), [Create deploys](https://docs.netlify.com/deploy/create-deploys/) |

Consequences:

- A Claude reply must finish streaming within 60 s. Agent work that takes longer runs in a background function (see 04).
- The reminder tick must finish in 30 s. It only selects due reminders and sends a bounded batch (e.g. 100). If more are due, it hands the rest to a background function.
- Netlify Blobs is fine for console jobs, proposals and counters. App data (jobs, photos, quotes) belongs in Supabase Postgres, where it can be queried and protected by RLS.

## 4. Repo layout (proposed)

```
site/
  index.html, assets/…          landing page (exists)
  app/                          PWA
    index.html  manifest.webmanifest  sw.js  icons/
    js/  (router.js, api.js, supabase.js, board.js, job.js, camera.js, push.js, pros.js)
    css/app.css                 design tokens from the product document
  console/                      Agent Console UI
netlify/
  functions/                    one file per endpoint (chat.mjs exists)
  lib/                          shared server code (system-prompt.mjs exists; supabase-admin.mjs, auth.mjs, places.mjs …)
supabase/
  migrations/                   SQL owned by the Backend agent
  tests/                        RLS tests
tests/                          Playwright e2e + axe (see 05)
.claude/agents/                 agent definitions (see 04)
```

`netlify/lib/` already exists so shared modules aren't mistaken for functions. Keep that convention.

## 5. Public configuration without a build step

The browser needs a few **public** values: Supabase URL and anon key, OneSignal app id, Stripe publishable key, the domain-restricted Maps browser key. Serve them from a tiny function, `GET /api/public-config`, that reads env vars and returns JSON with `Cache-Control: public, max-age=300`. Nothing is committed, and nothing secret is in the response. Never add a secret to that function's output: review it like a security boundary.

## 6. Environment variables

| Name | Secret? | Used by |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | chat, console functions |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | no (public) | public-config |
| `SUPABASE_SERVICE_ROLE_KEY` | **yes, bypasses RLS** | reminders, notify, admin tasks only |
| `GOOGLE_MAPS_SERVER_KEY` | yes (API-restricted) | places-search, geocoding |
| `GOOGLE_MAPS_BROWSER_KEY` | no (HTTP-referrer restricted) | public-config |
| `ONESIGNAL_APP_ID` / `ONESIGNAL_REST_API_KEY` | no / yes | push |
| `RESEND_API_KEY` | yes | email |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_FROM` | yes | SMS, pro phone verification |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY` | yes / no | payments |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | no / yes | photo transforms (optional) |
| `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, `CONSOLE_GITHUB_TOKEN`, `NETLIFY_BUILD_HOOK_URL` | yes | Agent Console (see 04) |
| `SENTRY_DSN`, `POSTHOG_KEY` | no (public by design) | monitoring |

All secrets get the **Functions** scope only. Redeploy after any change (functions read env vars at deploy time).

## 7. Data model (build plan + proposed changes)

The Backend agent owns the schema. These are proposals for it to accept or reject:

| Table | Change from the build plan | Why |
|---|---|---|
| `household_members` (new) | `household_id, user_id, role (owner, member), joined_at` instead of a `members` array on `households` | RLS policies can join on it ("is the caller a member of this household?") |
| `chores` | add `created_by, category, trade, severity, urgency_band, completed_by, completed_at, verified_at`; status enum: `open, assigned, in_progress, done, verified, reopened, needs_pro, cancelled` | Notify the creator on completion; urgency score in [01](01-use-case-and-scoring.md) |
| `chore_photos` | add `uploaded_by`; `kind` in `before, after, progress, receipt, pro_completion` | Evidence trail |
| `quotes` (new) | `id, job_id, pro_id, amount_cents, currency, notes, valid_until, status (sent, accepted, declined, expired)` | Several pros quote one job |
| `jobs` | keep; drop the single `quote` field; add `accepted_quote_id`, status `quote_requested, quoted, booked, pro_done, verified, paid, cancelled` | Matches the pro flow |
| `pros` | add `place_id` (Google; allowed to store), `license_number`, `license_checked_at` | Link to Places without caching Google content; vetting |
| `notification_prefs` (new) | `user_id, push, email, sms, quiet_start, quiet_end, timezone` | Reminders agent needs it |
| `audit_events` (optional) | who changed what status, when | Disputes with pros |

Storage: one private bucket `chore-photos`, path `household/{household_id}/chore/{chore_id}/{uuid}.jpg`. Storage RLS policies allow household members, and pros only when a `jobs` row links that chore to them. Serve with short-lived signed URLs.

## 8. Key flows

**Create and assign a job.** The browser inserts into `chores` via supabase-js (RLS checks membership), uploads the photo to Storage, then calls `POST /api/notify { event: "assigned", chore_id }`. The function re-reads the row with the service role and checks that the caller is a member. It sends push via OneSignal (email fallback), then creates `reminders` rows.

**Reminders.** `reminders-tick` (scheduled, every 5 minutes, ≤30 s): select `reminders where send_at <= now() and sent = false limit 100`, respect quiet hours, send, mark sent. Re-compute the urgency band daily.

**Complete with evidence.** The assignee uploads an `after` photo (required), sets the status to `done`, and the function notifies `created_by` with a link to the job. The creator taps **Verify** or **Reopen**.

**Find a pro.** `POST /api/places-search { chore_id }`: the function geocodes the household address (cache lat/lng on `profiles`, which is the user's own data). It calls Places Nearby Search with a minimal field mask and scores results ([01](01-use-case-and-scoring.md)). It returns them with attribution data and stores only `place_id`s.

**Quotes.** Pros who have signed up see `quote_requested` jobs sent to them (RLS), view the photos through signed URLs, and submit to `quotes`. The household accepts one; the others expire.

**Payments (Phase 3, test mode first).** Stripe Connect. Connect's platform pricing is either **"Stripe handles pricing"** (no Connect fees for the platform) or **"You handle pricing"**, at **0.25% + 25¢ per payout** ([Stripe Connect pricing](https://stripe.com/connect/pricing)). Card processing fees are separate ([Stripe pricing](https://stripe.com/pricing)). Webhooks (`/api/stripe-webhook`) verify the signature with `STRIPE_WEBHOOK_SECRET`. Whether Hearthlist takes a fee at all is still open in the product document and the build plan.

## 9. Supabase facts

- **Free plan:** 500 MB database per project, 2 free projects, and **projects pause after 1 week of low activity**. Paused projects can be restored for up to a year. **Pro** ($25/month) never pauses ([Supabase pricing](https://supabase.com/pricing), [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)).
- Consequence: a free project used only for testing will pause and the app will error. Use Pro before any real household uses it, or keep test activity going.
- RLS on every table from day one, with a test that a second user can't read the first user's data (build-plan rule 3).

## 10. Phase gates

The build plan's diagram didn't survive the copy; these gates are reconstructed from its text:

| Gate | After | Must be true to continue |
|---|---|---|
| **G1** | Phase 1: Backend & Auth | Sign-up/sign-in works (homeowner and pro roles); all 8+ tables exist with RLS; the two-user RLS test passes; the photo bucket is private; `/api/public-config` returns no secrets; API note in `docs/` |
| **G2** | Phase 2: Chores & Photos + Reminders (in parallel) | Create → assign → remind → complete with after-photo → creator notified, end to end; push works on an installed PWA on Android **and** iPhone; email fallback works; quiet hours respected; e2e + axe tests green |
| **G3** | Phase 3: Handyman Marketplace | Places search with correct attribution and field masks; pro sign-up with phone verification; quote → accept → pro_done → verify; Stripe in **test mode** only; pro can't see other households' photos (test) |
| **G4** | Phase 4: QA & Release | Full test suite green; Lighthouse performance and accessibility budgets met; Sentry and PostHog live; owner signs off on any real payments or messages (build-plan rule 8); owner deploys manually |

## Sources

Netlify, Supabase and Stripe pages linked inline above. Claude API usage (models, streaming, tool use) is covered in [04-agent-console.md](04-agent-console.md).

## Not yet verified

- Supabase Storage and bandwidth limits on the free plan (only database size and pausing were checked).
- Netlify plan-specific limits on function invocations and Blobs storage. Check the current plan page before launch.
- Whether Supabase `pg_cron` would be a better reminder scheduler than a Netlify scheduled function (not researched; the Netlify option is verified).
