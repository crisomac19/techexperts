# Chore App: Agent Build Plan

Dec 6, 2026 · @Cristian

> **Updated 2026-12-07 by the orchestrator** for owner decisions D10 to D14 ([decisions.md](decisions.md)), [ADR 0002](adr/0002-supabase-auth-and-roles.md) and [Vera's auth and console review](security/auth-and-console-review.md). What changed: sign-in is Supabase Auth with email and password plus Google; **only the Supabase project URL and publishable key are used, never the secret or service-role key**; `profiles.role` is `user` or `super_admin` (household and pro roles live elsewhere); the Agent Console is `super_admin` only, with TOTP MFA, on its own Netlify site. The new section [Sign-in and access: phases, G1 gate and task cards](#sign-in-and-access-phases-g1-gate-and-task-cards) plans that work. The agent team is now 13 agents ([expert-roster.md](expert-roster.md)); the five agents below are the original plan's slices. The owner said **"don't build the app yet"**: build cards wait for the owner's go-ahead.

> **Updated again 2026-12-07** for the owner's answers D15 to D21: ADR 0002 is **accepted** (D10 to D14 with it) and its §9 rows too, except row c (held); the console lives in **`console-site/`** with functions in **`netlify/functions-console/`** on its own Netlify site (D16); no secret key in Supabase Edge Functions either (D17); `/api/chat` stays public with limits (D18); a second Supabase project in the Netlify Functions region (D19); the console account is created in the dashboard, with no Google and an offline recovery path (D20); Supabase Pro before any real household (D21). The decided items below are marked; the docs-sync and chat-fix cards are AU-14 to AU-21.

## Overview

The app helps households plan and remember chores, keep photos of each chore, and hire a local handyman when a job is too big. Five agents build it in four phases on a free-tier stack: Supabase as the backbone, with Cloudinary, OneSignal, Resend, Twilio, Google Maps and Stripe around it.

| Job | API | Why this one | Free tier |
| --- | --- | --- | --- |
| Database, login, file storage, server functions | [Supabase](https://supabase.com/docs) | One dashboard for data, auth, photo storage and edge functions | Yes |
| Photo resizing, thumbnails, fast delivery | [Cloudinary](https://cloudinary.com/documentation) | Transforms photos by URL; keeps the app fast on phones | Yes |
| Push reminders | [OneSignal](https://documentation.onesignal.com/) | Unlimited free push to web and mobile | Yes |
| Email reminders and receipts | [Resend](https://resend.com/docs) | Clean API, works with React Email templates | Yes |
| Text reminders, phone verification for pros | [Twilio](https://www.twilio.com/docs) | SMS plus Verify codes in one account | Trial |
| Find pros nearby, maps, addresses | [Google Maps Places, JavaScript and Geocoding APIs](https://developers.google.com/maps/documentation) | Business search with ratings, plus map display | Yes |
| Payments and payouts to pros | [Stripe](https://docs.stripe.com/) (with Connect) | Collects from homeowners, pays handymen, keeps a fee | Test mode free |
| Homeowner and pro chat | [getstream.io](https://getstream.io/chat/docs/) | Ready-made chat; Supabase Realtime is the cheaper fallback | Yes |
| Smart suggestions from photos | [Google Gemini API](https://ai.google.dev/gemini-api/docs) | Reads a photo and suggests the chore or trade needed | Yes |
| Errors and analytics | [Sentry](https://docs.sentry.io/), [PostHog](https://posthog.com/docs) | Catch crashes, see what users do | Yes |

No API on the [directory](https://mcp-api.netlify.app/) offers a ready-made handyman network (Thumbtack, Angi and TaskRabbit are absent). Google Places finds pros to invite; the app's own pro sign-up and Stripe Connect turn them into bookable providers.

## Agent roster

Five agents, each owning a clear slice of the app and its APIs. The Backend agent owns the database schema; every other agent asks it for table changes instead of editing tables directly.

| Agent | Owns | APIs | Delivers |
| --- | --- | --- | --- |
| 1. Backend & Auth | Database schema, login, security rules, server functions | Supabase (Postgres, Auth, Storage); server code runs in Netlify Functions, not Edge Functions, and no Edge Function ever uses the secret key (D2, D11, D17) | Tables, row-level security, sign-up for homeowners and pros, shared API layer. Now split between Ada (schema, RLS) and Iris (sign-in, function guards), D14 |
| 2. Chores & Photos | Chore lists, schedules, recurring chores, photo upload and gallery | Supabase Storage, Cloudinary, Gemini (optional) | Chore screens, before/after photos, thumbnails, AI chore suggestions from a photo |
| 3. Reminders | Every notification the app sends | OneSignal, Resend, Twilio, Google Calendar API (optional) | Push, email and SMS reminders on schedule; quiet hours; user preferences |
| 4. Handyman Marketplace | Pro profiles, search, booking, chat, payments | Google Maps Places, JavaScript and Geocoding APIs; Stripe Connect; getstream.io; Twilio Verify | Find-a-pro map, pro onboarding, job requests, quotes, payment and payout |
| 5. QA & Release | Tests, error tracking, analytics, deployment | Sentry, PostHog, Netlify or Render | Test suite, monitoring, staging and production deploys |

If you run fewer agents, merge 2 and 3 first; keep Backend and Marketplace separate because both touch money and security.

## Build order

Build in four phases; the Backend agent goes first alone, then the agents fan out.

_(The original plan embedded a build-order diagram here: 4 phases, 3 gates. Reconstructed from the surrounding text: Phase 1: Backend & Auth alone. Phase 2: Chores & Photos and Reminders in parallel. Phase 3: Handyman Marketplace. Phase 4: QA & Release. See [03-architecture.md](03-architecture.md) for the phase gates.)_

Phase 2's two agents work side by side once login and storage exist. Handyman features wait until chores work, so the marketplace is built on a tested core.

## Data model

Eight core tables in Supabase cover the first release. Photos live in Supabase Storage; the table keeps only the file path and Cloudinary ID.

| Table | Key fields | Owner agent |
| --- | --- | --- |
| `profiles` | user id, role (`user` or `super_admin`, locked: D12), created at; display fields only if added with column grants that exclude `role`. Homeowner and pro are **not** in this column: household roles are in `household_members`, pro status in `pros` | Backend (Ada) |
| `households` | id, name, owner id, members | Backend |
| `chores` | id, household id, title, room, assignee, due date, repeat rule, status | Chores & Photos |
| `chore_photos` | id, chore id, storage path, Cloudinary id, kind (before, after, receipt), taken at | Chores & Photos |
| `reminders` | id, chore id, channel (push, email, SMS), send at, sent flag | Reminders |
| `pros` | user id, trades, service radius, hourly rate, verified flag, Stripe account id, rating | Marketplace |
| `jobs` | id, chore id, homeowner id, pro id, description, photos, quote, status, scheduled at | Marketplace |
| `payments` | id, job id, Stripe payment id, amount, platform fee, status | Marketplace |

Every table gets row-level security from day one: a household sees only its own chores and photos, and a pro sees only jobs sent to them.

## Rules for all agents

Paste these rules into every agent's instructions so they work the same way.

1. **Keys stay secret.** Every secret API key goes in a Netlify env var (Functions scope) and is called from a Netlify Function (D2). Only public keys (the Supabase project URL and **publishable** key, Google Maps browser key restricted to your domain, OneSignal app id, Stripe publishable key) may appear in front-end code. **No Supabase secret or service-role key is used anywhere**, in the browser, Functions or the repo (D11); Functions use the publishable key plus the caller's token.
2. **One schema owner.** Only the Backend agent writes database migrations. Others request changes in writing with the table, fields and reason.
3. **Security on every table.** No table ships without row-level security policies and a test that a second user cannot read the first user's data.
4. **Test mode first.** Stripe, Twilio and OneSignal run in test or sandbox mode until Phase 4 sign-off.
5. **Photos are private.** Storage buckets are private; the app serves photos through signed URLs or Cloudinary with restricted delivery.
6. **Shared contracts.** Each agent writes a short API note (endpoints, inputs, outputs) in the repo's `/docs` folder before others build on its work.
7. **Small merges.** One feature per branch and pull request; QA & Release reviews before merge.
8. **No real payments or messages to real people** without your explicit sign-off.

## Sign-in and access: phases, G1 gate and task cards

Added 2026-12-07. Sources: D10 to D14, [ADR 0002](adr/0002-supabase-auth-and-roles.md), [Vera's review](security/auth-and-console-review.md) (rules A1 to A40, vetoes V1 to V6, tests §15), [docs/api/data-profiles.md](api/data-profiles.md) (Ada), [docs/design/flows/auth.md](design/flows/auth.md) (Wren), [docs/03-architecture.md](03-architecture.md) §10.

### Where auth sits in the phases

| Phase | Auth work in it |
|---|---|
| 1 (G1) Backend & Auth | Everything in this section: `profiles` and its RLS, the signup trigger, the session-liveness RPC, the two Supabase projects, email and password, Google, the browser auth module, the app's sign-in screens, the function guards, the console on its own site with `super_admin` + TOTP MFA, and the secret-free G1 rows of ADR 0002 §9 (d, g, h). |
| 2 (G2) Chores, photos, reminders | Every new app function calls `requireUser`. Reminders and notify use the secret-free designs (ADR 0002 §9 a, b; accepted, D15). |
| 3 (G3) Marketplace | Pro phone verification through Supabase Auth plus a definer RPC (§9 e); pro photo access only after Vera's separate review (§9 c, held: D15); Stripe webhook per §9 f if payments go ahead. |
| 4 (G4) Release | CAPTCHA on sign-up, sign-in and reset (Turnstile, non-interactive: Vera's recommendation, decided unless the owner objects); full §15 suite green on production settings. Supabase Pro (leaked-password protection, session time-box) comes **earlier**: before the first real household signs up, whatever the phase (D21). |

### G1 gate: sign-in and access criteria

G1 is not passed until all of these have evidence (a command and its result, or a reviewer's sign-off). They add to the G1 list in [03 §10](03-architecture.md).

1. **profiles migration with its RLS tests.** Ada's migration (from `data-profiles.md` §2, with Vera's §12b changes) applies cleanly; pgTAP tests pass for T-ROLE-1 (user can't update, insert or delete; sees only own row), T-ROLE-2 (`signUp` with `data.role = 'super_admin'` gets `user`), T-ROLE-3 (a stray update policy still can't change `role`; `postgres` can) and T-ROLE-4 (trigger and helpers not callable by `anon`/`authenticated`). A deliberately loosened policy makes at least one test fail.
2. **Guard 401/403 matrix**, for every endpoint class (public, signed-in user, console, machine): no token, malformed, expired, wrong `iss` or `aud`, anonymous user → 401 (T-TOK-1); token only in a cookie, query or body → 401 (T-TOK-2); valid `user` on a console endpoint → 403; role removed in SQL → 403 on the next request (T-TOK-3); every `console*` handler wrapped by `requireConsoleAdmin` (static check, T-GUARD-1); valid caller → 200.
3. **MFA and session tests:** `super_admin` at `aal1` → 403 with an "MFA required" code, `aal2` → 200 (T-MFA-1); Approve with a `totp` entry older than 5 min → 403, fresh → 200 (T-MFA-2, which also settles the A8 fallback); refreshed tokens keep old `amr` (T-MFA-3); no second factor enrolled from `aal1` (T-MFA-4); primary sign-in over 12 h → 403; session-liveness RPC true while live, false after `signOut()`, answers only for `auth.uid()` (T-SESS-1); a signed-out token on Approve → 401 (T-TOK-4).
4. **The rest of Vera's §15 tests pass:** T-CSRF-1 (foreign Origin and the main-site origin refused on console writes), T-KILL-1 (`CONSOLE_ENABLED` unset → 404; no console functions on the main site, `https://<main-host>/console/` → 404), T-OAUTH-1 (`next` open-redirect cases), T-OAUTH-2 (redirect not on the production allow-list refused), T-OAUTH-3 (Google PKCE in `sessionStorage` on the console origin), T-ENUM-1 (same response for new and existing emails on sign-up and reset), T-CHAT-1 (`/api/chat` foreign Origin → 403, burst → 429), T-LEAK-1 (no `sb_secret_`, `service_role` JWT or GitHub token in any response or static asset).
5. **Sign-in flows work** on Android and a real iPhone (installed and in Safari): sign up with confirmation, log in, log out, forgot and reset password with `token_hash` links opened in another browser, Continue with Google (or the documented fallback in the installed iPhone app). Wren's device tests T1 to T8; axe clean on every auth screen.
6. **Keys and settings:** asymmetric signing keys; no secret key exists in the repo, Netlify env vars or the browser (scan); legacy keys disabled; production redirect allow-list exact paths only, previews on the second project; Confirm email and Confirm phone on; password minimum 12; custom SMTP sending.
7. **Console on its own site:** second Netlify site live from `console-site/` with functions from `netlify/functions-console/` (D16), its own env vars and CSP (exact Supabase host); the main site contains no console files; `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` deleted everywhere; the deny-list in [04 §7.2](04-agent-console.md) includes the auth paths and auth migrations (V6).
8. **Reviews:** Vera signs off the migration, every `security definer` function, both guards, the callback pages and the console; V1 to V6 met, so the console's production veto is lifted. Wren and Sable sign off the auth screens; Quinn gives the gate verdict.

### Task cards (planned; build cards wait for the owner's go-ahead)

Card IDs are `AU-n` so they don't clash with the session's T-numbers or Vera's test IDs. One owner per card; no two cards in the same wave write the same files (Iris's AU-5 and AU-6 write different paths; run them one after the other if only one Iris session is open).

Waves: done AU-1, AU-2 · wave 0 (docs sync and chat fix, now) AU-14 to AU-21 · build wave 1 AU-3, AU-4, AU-5, AU-6, AU-7, AU-8 (AU-8 after AU-1) · wave 2 AU-9, AU-10, AU-11 · wave 3 AU-12, then AU-13 and the G1 verdict.

**Now (docs only, allowed before the build):**

```
ID: AU-1
Task: Update the auth flow spec for MFA and the separate console origin
Status: delivered 2026-12-07 (commit e0a8915); security-expert approved §11 (review §17.4); Sable's review not yet recorded; Option A URL update in AU-18
Owner: ux-designer-apple-hig (Wren)
Inputs: docs/design/flows/auth.md; Vera's review §12b row 4 and §2-3; ADR 0002 §6-7; D13
Output: docs/design/flows/auth.md (TOTP enrolment for the super_admin account, MFA challenge, fresh-TOTP step before Approve, console sign-in on its own origin; remove the Agents row from the app's Profile; settle Q3, Q4, Q7 as decided)
Done when: every new screen has states and copy; no screen links the app to the console; Vera's 12b conflicts closed
Depends on: none
Reviewers: security-expert, ui-designer-apple-liquid-glass
```

```
ID: AU-2
Task: Apply Vera's 12b changes to the profiles note
Status: delivered 2026-12-07 (commit b36861e, plus docs/api/data-auth-settings.md); security-expert approved §4 and the settings checklist with two added rows (review §17.4), see AU-17
Owner: data-auth-engineer (Ada)
Inputs: docs/api/data-profiles.md; Vera's review §12b row 1; D12
Output: docs/api/data-profiles.md (promotion statement requires email_confirmed_at and a verified TOTP factor, looks up by UUID; §5 sample marked "role check only"; session-liveness RPC spec added)
Done when: PGlite tests still pass, plus new cases for the promotion preconditions
Depends on: none
Reviewers: security-expert
```

**Wave 0: docs sync and cleanup after the owner's answers (2026-12-07, docs and the live chat only):**

These run in parallel now; each writes only its own files. Reviewer for all: security-expert (Vera), who checks them against her §17.5 fixes.

```
ID: AU-14
Task: Mark ADR 0002 accepted; apply Option A and the §17 fixes to the ADR and 03
Status: in progress (started 2026-12-07)
Owner: software-architect (Theo)
Inputs: D15-D21; Vera §17.4-17.5 (F7a, F7d, A45, A48, A51)
Output: docs/adr/0002-supabase-auth-and-roles.md (status accepted, §6 console-site paths, §9 row a idempotent), docs/03-architecture.md
Done when: status line says accepted; no stale site/console/ path; guard form is requireConsoleAdmin(handler, { approve }); no "Functions scope only" promise
Depends on: none
Reviewers: security-expert
```

```
ID: AU-15
Task: Update the console doc for Option A and Vera's A41-A44
Status: in progress (started 2026-12-07)
Owner: agent-console-engineer (Ines)
Inputs: D16; Vera §17.5 A41-A44, A48, A50, F7a
Output: docs/04-agent-console.md
Done when: console paths are console-site/ and netlify/functions-console/; nothing in console-site/** or supabase/** is console-writable; A43 deny-list added; proposal hash (A44) in §6
Depends on: none
Reviewers: security-expert
```

```
ID: AU-16
Task: Deployment runbook for Option A, per-site env vars; widen .gitignore
Status: in progress (started 2026-12-07)
Owner: netlify-engineer (Nico)
Inputs: D16, D19, D20; canonical URL list (D16); Vera A45, A46, A48, L2, L3, F7c
Output: docs/deployment-netlify.md, .gitignore (.env* with !.env.example)
Done when: one exact URL list matching D16; console host not a Google origin; secrets production-context only; NPM_FLAGS=--ignore-scripts; ignore command watches package files
Depends on: none
Reviewers: security-expert
```

```
ID: AU-17
Task: Auth API note with the canonical URLs, owner runbooks, and Ada's two settings rows
Status: in progress (started 2026-12-07)
Owner: supabase-auth-engineer (Iris) for docs/api/auth.md and docs/auth/**; data-auth-engineer (Ada) for docs/api/data-*.md
Inputs: D10, D16, D19, D20; Vera §17.4 (Q9, Q12, Q13), A47, F7c, F7g
Output: docs/api/auth.md, docs/auth/** (Iris); docs/api/data-auth-settings.md (email templates use {{ .RedirectTo }}, Secure email change ON), docs/api/data-profiles.md (F7g) (Ada)
Done when: docs/api/auth.md is the one URL list, identical to D16; the recovery runbook matches D20; the two settings rows exist
Depends on: none
Reviewers: security-expert
```

```
ID: AU-18
Task: Auth flow spec for Option A console URLs and D20
Status: in progress (started 2026-12-07)
Owner: ux-designer-apple-hig (Wren)
Inputs: D16, D20; Vera §17.4 Q9-Q18
Output: docs/design/**
Done when: console screens use /, /login/, /forgot/, /reset/ on <console-host>; no Google on the console; Q9-Q18 marked settled; Q1 and Q5 still open
Depends on: none
Reviewers: security-expert, ui-designer-apple-liquid-glass
```

```
ID: AU-19
Task: Skills, agents and knowledge fixes from Vera's §17.5
Status: in progress (started 2026-12-07)
Owner: agent-builder (Otto); owner approves
Inputs: Vera §17.4-17.5 (A41-A43, A46, A47, A49, F5, F7a, F7b, F7e, F7f, L1); D16, D17
Output: .claude/**, knowledge/**
Done when: agent-security never-writable list matches A41-A43 with console-site/ paths; supabase-auth-flows uses {{ .RedirectTo }}; allow-list example and tests updated and green
Depends on: none
Reviewers: security-expert
```

```
ID: AU-20
Task: Bound the public /api/chat (D18)
Status: first fix committed 2026-12-07 (017e157: per-IP rate limit, foreign Origin 403, conversation and output caps, CHAT_ENABLED kill switch; widget follow-up 380c2f7); still in progress. Orchestrator re-run: tests/functions/chat.test.mjs 16/16 only with node --test --experimental-test-module-mocks (fails without the flag on Node 22); tests/unit/chat-widget-history.test.mjs 6/6
Owner: api-integration-expert (Rafa)
Inputs: D18; Vera §11 (N6), F4
Output: netlify/functions/chat.mjs
Done when: foreign Origin → 403; rate limit → 429; input, output and turn caps; T-CHAT-1 cases pass locally (node --test)
Depends on: none
Reviewers: security-expert, qa-engineer
```

```
ID: AU-21
Task: Record the owner's answers; sync the index, plan, roster and CLAUDE.md
Status: done 2026-12-07
Owner: orchestrator (Maren)
Inputs: owner answers 2026-12-07; Vera §17.4 (D12 wording)
Output: docs/decisions.md (D15-D21, D10-D14 accepted, D12 wording), docs/README.md, this plan, docs/expert-roster.md, CLAUDE.md
Done when: no open question that the owner answered; no site/console/ path left in these files except as "moved from"
Depends on: none
Reviewers: none
```

**Build wave 1 (after the owner's go-ahead; ADR 0002 accepted on 2026-12-07):**

```
ID: AU-3
Task: profiles migration and session-liveness RPC
Owner: data-auth-engineer (Ada)
Inputs: docs/api/data-profiles.md §2, §9; Vera A27-A31, A24; ADR 0002 §4-5
Output: supabase/migrations/<ts>_profiles.sql, supabase/migrations/<ts>_session_liveness.sql
Done when: supabase db reset clean; Quinn's profiles tests green (AU-4)
Depends on: ADR 0002 accepted (met 2026-12-07, D15); owner go-ahead to build
Reviewers: security-expert, qa-engineer
```

```
ID: AU-4
Task: pgTAP tests for profiles and session liveness
Owner: qa-engineer (Quinn)
Inputs: docs/api/data-profiles.md §9; Vera §15 T-ROLE-1..4, T-SESS-1
Output: supabase/tests/profiles_rls_test.sql, supabase/tests/session_liveness_test.sql
Done when: green against AU-3; a loosened policy or a role-copying signup trigger makes them fail
Depends on: the spec only (written in parallel with AU-3, deny tests first)
Reviewers: security-expert
```

```
ID: AU-5
Task: Function guards requireUser and requireConsoleAdmin
Owner: supabase-auth-engineer (Iris)
Inputs: ADR 0002 §4, §8; Vera A1, A3, A6-A9, A16, A22-A26, A46 (host check), A49 (aal before role), L4, A33 if adopted (open); knowledge/supabase-auth-engineer/examples/03-function-auth-guard
Output: netlify/lib/auth/**, docs/api/auth.md (incl. the list of public exceptions), tests/auth/guard.test.mjs
Done when: node --test green for the full 401/403/200 matrix, MFA and amr cases (mocked); static check that no module reads a secret key; mocked parts listed
Depends on: ADR 0002 accepted (met, D15); owner go-ahead to build; AU-3's RPC name (mock until then)
Reviewers: security-expert, qa-engineer
```

```
ID: AU-6
Task: Browser auth module and owner runbooks
Owner: supabase-auth-engineer (Iris)
Inputs: ADR 0002 §1-3; Vera A34-A40; docs/design/flows/auth.md; knowledge/supabase-auth-engineer/examples/01-02
Output: site/app/js/auth/**, docs/auth/** (Google client for the main site only, exact callback URLs per origin, console account, TOTP enrolment and recovery per D20, first super_admin sequence; links to Ada's data-auth-settings.md and SQL, copies no values), tests/auth/*.test.mjs
Done when: node --test green; next-validation and enumeration cases covered; runbook says what could not be checked without the real project
Depends on: ADR 0002 accepted (met, D15); owner go-ahead to build; runbooks start now as AU-17
Reviewers: security-expert, qa-engineer
```

```
ID: AU-7
Task: Second Netlify site for the console, env vars and headers
Owner: netlify-engineer (Nico)
Inputs: ADR 0002 §6; Vera A12, A14, A20, §11, §16; docs/03-architecture.md §6
Output: netlify.toml, console-site/netlify.toml (publish console-site, functions netlify/functions-console: D16), site/_headers, docs/deployment-netlify.md
Done when: console CSP has the exact Supabase host; callback pages send Referrer-Policy: no-referrer; CONSOLE_PASSWORD_HASH and CONSOLE_SESSION_SECRET gone; SUPABASE_PUBLISHABLE_KEY replaces SUPABASE_ANON_KEY; Free-plan cost of a second site confirmed; netlify checker script passes
Depends on: console layout (decided: Option A, D16); the owner picks `<console-host>` when creating the site
Reviewers: security-expert
```

```
ID: AU-8
Task: Visual specs for the auth and MFA screens
Owner: ui-designer-apple-liquid-glass (Sable)
Inputs: docs/design/flows/auth.md (after the "now" update); design tokens
Output: docs/design/ auth visual spec, site/app/css/ auth styles
Done when: contrast passes WCAG 2.2 AA on every state, light and dark; Google's official button used as provided
Depends on: AU-1
Reviewers: ux-designer-apple-hig, qa-engineer
```

**Build wave 2:**

```
ID: AU-9
Task: App sign-in screens and callback pages
Owner: mobile-pwa-expert (Juno)
Inputs: docs/design/flows/auth.md; Sable's spec; Iris's module and docs/api/auth.md
Output: site/app/ auth screens (signup, login, forgot, reset), site/app/auth/** callback pages
Done when: Playwright on the android and iphone projects green; axe clean; next validation and pageshow reset in place
Depends on: AU-6, AU-8
Reviewers: ux-designer-apple-hig, ui-designer-apple-liquid-glass, security-expert, qa-engineer
```

```
ID: AU-10
Task: Console on Supabase sign-in, super_admin and MFA
Owner: agent-console-engineer (Ines)
Inputs: ADR 0002 §4, §6-7; Vera A1-A21; docs/04-agent-console.md §2, §4, §7; Iris's guard
Output: console-site/** (sign-in, MFA challenge, Approve step-up, vendored supabase-js; moved from site/console/), netlify/functions-console/** (moved from netlify/functions/console*), netlify/lib/console/** (requireSession and login/logout removed; policy.mjs deny-list per V6; audit of factor changes)
Done when: T-GUARD-1, T-MFA-1/2, T-CSRF-1, T-KILL-1 green (mocked where needed); no console function issues its own session
Depends on: AU-5, AU-7, AU-1
Reviewers: security-expert (veto), qa-engineer, ux-designer-apple-hig, ui-designer-apple-liquid-glass
```

```
ID: AU-11
Task: Public config and a bounded /api/chat; wrap app functions
Owner: api-integration-expert (Rafa)
Inputs: ADR 0002 §8; Vera §11 (finding N6)
Output: netlify/functions/public-config.mjs, requireUser in any app function (the /api/chat limits moved forward to AU-20, D18)
Done when: public-config returns only URL, publishable key and public IDs; T-CHAT-1 still green
Depends on: AU-5
Reviewers: security-expert, qa-engineer
```

**Build wave 3 and the gate:**

```
ID: AU-12
Task: Security and device test suite for G1 sign-in and access
Owner: qa-engineer (Quinn)
Inputs: Vera §15; Wren's T1-T8; the G1 criteria above
Output: tests/** (e2e, security, axe), a G1 verdict
Done when: every §15 test run against the dev project, with results recorded; iPhone runs on a real device; unrun items listed as blockers
Depends on: AU-9, AU-10, AU-11 (and AU-3 to AU-7)
Reviewers: security-expert
```

```
ID: AU-13
Task: Code review of sign-in and the console; lift or keep the veto
Owner: security-expert (Vera)
Inputs: every wave 1-3 change; V1-V6
Output: docs/security/ G1 auth review
Done when: each V1-V6 marked met or not, with evidence
Depends on: AU-12
Reviewers: none
```

Owner-only steps along the way: ~~accept ADR 0002~~ (done, D15); ~~choose the console layout~~ (Option A, D16); create the two Supabase projects in the Netlify Functions region (D19) and the Google client (main site only); create the console site and pick `<console-host>`; set up SMTP; create the dedicated console account in the dashboard and do one password reset from the console origin (D20); enrol TOTP and a second authenticator, keep the setup key offline; then run Ada's guarded promotion block (D12); move production Supabase to Pro before the first real household (D21).

## Setup checklist

Create these accounts before the agents start, using one email for all of them. Phase 1 needs only the first three.

- [ ] GitHub repository for the project
- [ ] Supabase projects (two: production, and previews/dev with test data, both in the same region as the Netlify Functions: D19): copy the project URL and the **publishable** key only. Use asymmetric JWT signing keys. Create no secret key, and disable the legacy `anon` and `service_role` keys once nothing uses them (D11). Turn on TOTP MFA. Settings: `docs/api/data-auth-settings.md` (Ada); runbooks: `docs/auth/` (Iris)
- [ ] Google Cloud OAuth client for Continue with Google (secret goes only into the Supabase dashboard)
- [ ] A dedicated email for the `super_admin` console account, created by the owner in the Supabase dashboard; two authenticator apps on separate devices and the setup key kept offline, not in the password manager (D13, D20)
- [ ] Netlify account for hosting (D2): two sites from this repo, main (`site/`) and console (`console-site/`, D16)
- [ ] Cloudinary account: cloud name, API key and secret
- [ ] OneSignal app: app id and REST API key
- [ ] Resend account: API key and a verified sending domain
- [ ] Twilio trial: account SID, auth token, a phone number, and a Verify service
- [ ] Google Cloud project with Places, Maps JavaScript and Geocoding APIs enabled; one browser key restricted to your domain, one server key
- [ ] Stripe account in test mode with Connect turned on
- [ ] getstream.io app (or decide to use Supabase Realtime for chat)
- [ ] Google AI Studio key for Gemini (optional)
- [ ] Sentry and PostHog projects

Open questions to settle before Phase 3:

- [x] Phone app, web app, or both? **Decided:** an installable PWA on Netlify (D2); push through OneSignal (D8).
- [ ] What fee does the app take per handyman job, if any?
- [ ] How are pros verified: phone code only, or ID and license checks too?

## Sources

- [Vibe Coding API Directory](https://mcp-api.netlify.app/), the list these APIs were chosen from
