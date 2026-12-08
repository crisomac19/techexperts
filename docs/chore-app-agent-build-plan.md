# Chore App: Agent Build Plan

Dec 6, 2026 · @Cristian

> **Updated 2026-12-07 by the orchestrator** for owner decisions D10 to D14 ([decisions.md](decisions.md)), [ADR 0002](adr/0002-supabase-auth-and-roles.md) and [Vera's auth and console review](security/auth-and-console-review.md). What changed: sign-in is Supabase Auth with email and password plus Google; **only the Supabase project URL and publishable key are used, never the secret or service-role key**; `profiles.role` is `user` or `super_admin` (household and pro roles live elsewhere); the Agent Console is `super_admin` only, with TOTP MFA, on its own Netlify site. The new section [Sign-in and access: phases, G1 gate and task cards](#sign-in-and-access-phases-g1-gate-and-task-cards) plans that work. The agent team is now 13 agents ([expert-roster.md](expert-roster.md)); the five agents below are the original plan's slices. The owner said **"don't build the app yet"**: build cards wait for the owner's go-ahead.

> **Updated again 2026-12-07** for the owner's answers D15 to D21: ADR 0002 is **accepted** (D10 to D14 with it) and its §9 rows too, except row c (held); the console lives in **`console-site/`** with functions in **`netlify/functions-console/`** on its own Netlify site (D16); no secret key in Supabase Edge Functions either (D17); `/api/chat` stays public with limits (D18); a second Supabase project in the Netlify Functions region (D19); the console account is created in the dashboard, with no Google and an offline recovery path (D20); Supabase Pro before any real household (D21). The decided items below are marked; the docs-sync and chat-fix cards are AU-14 to AU-21.

> **Round 2, 2026-12-07:** the owner adopted A33 (`CONSOLE_ADMIN_USER_IDS` on the console site, fail closed: D22), kept auto publishing on for both sites so Approve publishes (D23), left the auth sender and help address open (`[AUTH SENDER]`, `[HELP EMAIL]`), and gave the go-ahead for the landing-page accessibility fixes (Quinn's B1, B2), Vera's §18.5 follow-ups and Quinn's N1 to N4. Those are cards AU-22 to AU-31 below. Rule 1 no longer says "Functions scope" (Vera D3, Quinn N3).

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

1. **Keys stay secret.** Every secret API key goes in a secret Netlify env var with a value in the **Production** context only (Deploy Previews, Branch deploys and Local development stay unset), with `NPM_FLAGS=--ignore-scripts` on each site, and is called from a Netlify Function (D2). The Free plan can't scope a variable to Functions, so never promise "Functions scope" (A48; [deployment-netlify.md](deployment-netlify.md) §3.1). Only public keys (the Supabase project URL and **publishable** key, Google Maps browser key restricted to your domain, OneSignal app id, Stripe publishable key) may appear in front-end code. **No Supabase secret or service-role key is used anywhere**, in the browser, Functions or the repo (D11); Functions use the publishable key plus the caller's token.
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

Waves: done AU-1, AU-2 · wave 0 (docs sync and chat fix, now) AU-14 to AU-21 · round 2 follow-ups (now) AU-22 to AU-31 · build wave 1 AU-3, AU-4, AU-5, AU-6, AU-7, AU-8 (AU-8 after AU-1) · wave 2 AU-9, AU-10, AU-11 · wave 3 AU-12, then AU-13 and the G1 verdict.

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

**Round 2: landing-page accessibility and Vera's §18.5 follow-ups (owner go-ahead 2026-12-07, D22, D23):**

Sources: [Quinn's verification](qa/owner-decisions-verification.md) B1, B2, N1 to N4; [Vera's review](security/auth-and-console-review.md) §18.3, §18.5 (A52, A53, A54, G1, A51a, C1 to C4, D1 to D5, R1) and §18.7 tests. Every owner reads its own `knowledge/<agent-name>/` folder first. AU-22 to AU-30 run in parallel: no two of them write the same file. AU-31 waits for AU-22 and AU-28 because it edits the same test files. Code cards (AU-22, AU-27, AU-28) stop at the working tree: no commit or push until the owner asks.

Where each §18.5 item lands: A52 → AU-23, AU-26 (Juno's part, the worker registration living in a denied file, is an input to AU-9); A53 → AU-24, AU-25, AU-26; A54, G1 → AU-24, AU-26 (G1 test → AU-31); A51a, D2 → AU-26; C1, C2 → AU-28 (C1 test → AU-31); C3, D1 → AU-24; C4, D5 → AU-27; D3 → AU-30; D4 → AU-23, AU-26, AU-31; R1 → AU-27 (Juno's meta and `replaceState` part goes into AU-9, the callback pages don't exist yet). Quinn's N1 → AU-26; N2 → AU-24, AU-27; N3 → AU-30; N4 → AU-28.

```
ID: AU-22
Task: Fix the landing page's two axe findings (B1 label in name, B2 contrast)
Status: in progress (started 2026-12-07)
Owner: mobile-pwa-expert (Juno), assigned by the orchestrator for this card (the landing page has no owner in the ownership map; Juno already wrote the chat widget's history trimming)
Inputs: Quinn B1, B2; docs/hearthlist-product-document.md design system (tokens, WCAG 2.2 AA); knowledge/mobile-pwa-expert/ (accessibility notes first)
Output: site/assets/js/chat.js (launcher aria-label starts with the visible text "Ask Hearthlist", or no aria-label), site/index.html (play-demo button label; the "before" illustration text either aria-hidden as decoration with a one-line comment saying why, or raised to 4.5:1), the landing stylesheet under site/assets/ (AFTER caption green darkened to at least 4.5:1)
Done when: axe on the whole page with the widget open reports no label-content-name-mismatch and no color-contrast; any text left visible meets 4.5:1 in light and dark; focus rings and prefers-reduced-motion unchanged; tests/unit/chat-widget-history.test.mjs still 6/6; no copy change beyond the two labels
Depends on: none
Reviewers: ui-designer-apple-liquid-glass (Sable: colours and the decoration call), qa-engineer (axe re-run, AU-31)
```

```
ID: AU-23
Task: Console doc: A33, A52 and D4 in docs/04-agent-console.md
Status: in progress (started 2026-12-07)
Owner: agent-console-engineer (Ines)
Inputs: D22, D23; Vera §18.3 (A52 ruling), §18.5 A52, D4; knowledge/agent-console-engineer/
Output: docs/04-agent-console.md
Done when: §7.2 never-writable adds site/app/sw.js, any vendor/ under site/, docs/chore-app-agent-build-plan.md and docs/design/flows/auth.md; §7.3 refuses any proposed site/** file containing serviceWorker.register or importScripts(; the console's auth section says role AND sub in CONSOLE_ADMIN_USER_IDS, unset or empty → 403 except GET /api/console/config; the Approve section says Approve publishes both sites (D23); the chat tests path follows AU-31 (tests/security/)
Depends on: none
Reviewers: security-expert
```

```
ID: AU-24
Task: Guard spec and runbooks: A33, A53, A54, G1, C3, D1, N2
Status: in progress (started 2026-12-07)
Owner: supabase-auth-engineer (Iris)
Inputs: D22; Vera §18.3 (A53, A54 rulings), §18.5; Quinn N2; knowledge/supabase-auth-engineer/ (guard example notes first)
Output: docs/api/auth.md, docs/auth/** (console-account.md: the console address is not a Google account and is never used with Google sign-in; CONSOLE_ADMIN_USER_IDS set by the owner after promotion)
Done when: §4 guard order includes the CONSOLE_ADMIN_USER_IDS check (fail closed), the primary amr = password rule (oauth → 403) and the Sec-Fetch-Site rule exactly as §18.3 (every function class except machine routes, never static pages; Origin rule still mandatory); the isGuarded WeakSet brand and T-GUARD-2 import pinning are specified; §4.3 and §7 record the /api/chat exceptions (missing Origin allowed, capped assistant turns, not wrapped in publicRoute: C3); the §4.2 "Differences" paragraph lists only what is still open (D1); the stale "older URLs" note at line 43 is gone (N2). Guard code itself stays in AU-5
Depends on: none
Reviewers: security-expert
```

```
ID: AU-25
Task: Promotion block refuses non-email identities (A53)
Status: in progress (started 2026-12-07)
Owner: data-auth-engineer (Ada)
Inputs: Vera §18.3 (A53), §18.7 T-OAUTH-5; D20, D22; knowledge/data-auth-engineer/
Output: docs/api/data-profiles.md (§4 promotion block and its check query)
Done when: the guarded block refuses when auth.identities has any provider other than email for the account; the note says to re-run the block or the check query after any factor or identity change; it reminds the owner to add the UUID to CONSOLE_ADMIN_USER_IDS (D22) after promotion; the note's own tests cover the new refusal
Depends on: none
Reviewers: security-expert
```

```
ID: AU-26
Task: Skills, agents and knowledge for A33, A51a, A52, A53, A54, G1, D2, D4 and N1
Status: in progress (started 2026-12-07)
Owner: agent-builder (Otto); owner approves
Inputs: D22; Vera §18.4, §18.5; Quinn N1
Output: .claude/** (agent-security, function-auth-guard and related skills), knowledge/** (guard example, check-wrappers, allow-list example, supabase-auth-engineer docs/04)
Done when: agent-security never-writable adds docs/03, docs/04, the build plan, docs/design/flows/auth.md, site/app/sw.js and site/**/vendor/** (D2, D4, A52); the allow-list example refuses the T-PATH-3 cases; the guard example has the CONSOLE_ADMIN_USER_IDS fail-closed check, the amr = password rule, Sec-Fetch-Site (T-FETCH-1 cases), the isGuarded brand, and A51a (64 hex or 43+ base64url by decoded length); check-wrappers fails the three G1 inputs as fixtures; knowledge/supabase-auth-engineer/docs/04 lists the canonical exact production allow-list, no wildcards (N1); every example's tests green
Depends on: none
Reviewers: security-expert
```

```
ID: AU-27
Task: Netlify follow-ups: A33 env row, D23, C4, D5, R1, N2
Status: in progress (started 2026-12-07)
Owner: netlify-engineer (Nico)
Inputs: D22, D23; Vera §18.3 (R1 ruling), §18.5 C4, D5, R1; Quinn N2; knowledge/netlify-engineer/
Output: docs/deployment-netlify.md, netlify.toml (main site), site/_headers if used
Done when: the console env table lists CONSOLE_ADMIN_USER_IDS as required, Production context only, owner-set, fail closed (no longer "optional"); step 3 and step 12 record D23 as decided; §10-§11 name the Claude Console key as the instant chat stop, then CHAT_ENABLED=false and redeploy (C4); the dead /console/* CSP block is gone from the main netlify.toml (D5); /app/auth/callback/ and /app/reset/ send Referrer-Policy: no-referrer once (R1, header part); stale "Needs" at lines 47, 412 and 419 removed (N2); the netlify checker script passes
Depends on: none
Reviewers: security-expert (veto: netlify.toml and headers)
```

```
ID: AU-28
Task: Chat test fixes: valid-JSON body-size test, run-time dummy key, MAX_BODY_CHARS (C1, C2, N4)
Status: in progress (started 2026-12-07)
Owner: api-integration-expert (Rafa)
Inputs: Vera §18.5 C1, C2; Quinn N4; knowledge/api-integration-expert/
Output: netlify/functions/chat.mjs (constant renamed MAX_BODY_CHARS, comment: counts UTF-16 units, not bytes; no behaviour change), tests/functions/chat.test.mjs
Done when: the body-size test sends valid JSON padded with whitespace past 60,000 characters → 400 with no SDK call, and removing the cap on a scratch copy makes it fail; no literal sk-ant- string in the repo's tests; node --experimental-test-module-mocks --test tests/functions/chat.test.mjs green
Depends on: none
Reviewers: security-expert, qa-engineer
```

```
ID: AU-29
Task: ADR 0002 and 03: record D22 and D23, A52 and A53
Status: in progress (started 2026-12-07)
Owner: software-architect (Theo)
Inputs: D22, D23; Vera §18.3, §18.6 (V1 and V6 widened); knowledge/software-architect/
Output: docs/adr/0002-supabase-auth-and-roles.md, docs/03-architecture.md
Done when: A33 is "adopted (D22)", not "if adopted", with fail closed and the publicRoute exception; the console account rules include no non-email identity and the password amr rule (A53); V6 includes the service worker and vendored code (A52); 03 says Approve publishes both sites (D23); no "Functions scope" promise
Depends on: none
Reviewers: security-expert
```

```
ID: AU-30
Task: Record round 2 in the decision log; fix the "Functions scope" wording (D3, N3); add these cards
Status: done 2026-12-07
Owner: orchestrator (Maren)
Inputs: owner answers, round 2 (2026-12-07); Vera §18.5 D3; Quinn N3
Output: docs/decisions.md (D22, D23, D7 and D8 wording, still-open list), docs/expert-roster.md (S18), this plan (rule 1, AU-5 inputs, AU-22 to AU-31), docs/README.md
Done when: no "Functions scope" promise left in these four files; the auth sender and help address still open with placeholders
Depends on: none
Reviewers: security-expert (D7, D8 wording)
```

```
ID: AU-31
Task: Tests from Vera §18.7 and the axe spec after the fixes
Status: queued (starts when AU-22 and AU-28 hand off)
Owner: qa-engineer (Quinn)
Inputs: Vera §18.7; AU-22 and AU-28 handoffs; Quinn's own B1, B2 spec
Output: tests/** (chat tests moved under tests/security/ per D4; T-CHAT-2 local part; the B1 test.fail flipped to a pass and the known axe rule list emptied; T-PATH-3, T-OAUTH-5, T-FETCH-1 and T-GUARD-1b written against the examples now and against the real code in AU-12)
Done when: every moved and new test green locally, with the commands recorded; deploy-only parts (T-CHAT-2 429 burst) listed as not run
Depends on: AU-22, AU-28
Reviewers: security-expert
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
Inputs: ADR 0002 §4, §8; Vera A1, A3, A6-A9, A16, A22-A26, A46 (host check), A49 (aal before role), L4, A33 (adopted, D22: role AND `sub` in `CONSOLE_ADMIN_USER_IDS`, unset or empty → 403 except `publicRoute`), A53 (primary `amr` must be `password`), A54 (Sec-Fetch-Site), G1 (runtime `isGuarded` brand), as specified by AU-24; knowledge/supabase-auth-engineer/examples/03-function-auth-guard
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

## v1 build: the PWA shell, info pages and the Agent Console (2026-12-08)

Source: the owner's v1 goal (D24 to D28 in [decisions.md](decisions.md)); the orchestrator's wave plan, accepted 2026-12-08. These cards carry out AU-3 to AU-13 within the v1 scope. Settled facts and dev rules: D24 to D28 (the GitHub token env var is `GITHUB_TOKEN`, D28). Start each card as soon as its own dependencies are met; cards in the same wave write disjoint paths.

| Card | Wave | Owner | May write | Depends on | Reviewers |
|---|---|---|---|---|---|
| W0-M | 0 | orchestrator (Maren) | `docs/decisions.md`, this file | none | none |
| W0-T | 0 | software-architect (Theo) | `docs/adr/0003-v1-scope-local-mocks.md`, `docs/03-architecture.md` | none | security-expert |
| W0-W | 0 | ux-designer-apple-hig (Wren) | `docs/design/flows/agent-console.md`, `docs/design/flows/app-shell.md`, `docs/design/flows/info-pages.md` | none | ui-designer, security-expert (console) |
| W0-S | 0 | ui-designer-apple-liquid-glass (Sable) | `site/app/css/**`, `docs/design/visual/app.md` | none (uses `flows/auth.md`) | Wren, Juno |
| W0-A | 0 | data-auth-engineer (Ada), AU-3 | `supabase/migrations/**`, `site/app/js/data/**`, `docs/api/data-profiles.md` (status lines) | none | security-expert, qa-engineer |
| W0-I | 0 | supabase-auth-engineer (Iris), AU-5 + AU-6 | `netlify/lib/auth/**` (incl. `dev-override.mjs`), `site/app/js/auth/**` (incl. vendored supabase-js), `tests/auth/**`, `docs/api/auth.md`, `docs/auth/**` | none | security-expert, qa-engineer |
| W0-N | 0 | netlify-engineer (Nico), AU-7 | `package.json`, `package-lock.json`, `netlify.toml`, `console-site/netlify.toml`, `docs/deployment-netlify.md` | none | security-expert |
| W0-Q | 0 | qa-engineer (Quinn) | `tests/mocks/**`, `tests/local/**` | none | data-auth-engineer, security-expert |
| W1-S2 | 1 | Sable | `docs/design/visual/console.md`, `docs/design/visual/info-pages.md` (ready-to-copy CSS) | W0-W | Wren |
| W1-IS | 1 | agent-console-engineer (Ines), AU-10 server | `netlify/lib/console/**`, `netlify/functions-console/**`, `tests/console/**`, `docs/api/console.md`, `docs/04-agent-console.md` | W0-I, W0-N, W0-T | security-expert (veto), Rafa, Quinn, Theo |
| W1-R | 1 | api-integration-expert (Rafa), AU-11 | `netlify/functions/**`, `netlify/lib/*` (not `auth/`, `console/`), `tests/functions/**`, `docs/api/public-config.md` | W0-I | security-expert, qa-engineer |
| W1-JA | 1 | mobile-pwa-expert (Juno), AU-9 + PWA shell | `site/app/**` except `css/`, `js/data/`, `js/auth/` | W0-W, W0-S, W0-I, W0-A | Wren, Sable, Iris, security-expert, Quinn |
| W1-Q2 | 1 | Quinn | `tests/e2e/**`, `tests/security/**`, `tests/playwright.config.mjs` | W0-W, W0-Q | security-expert |
| W2-IC | 2 | Ines, AU-10 client | `console-site/**` except `netlify.toml` | W1-S2, W1-IS, W0-I | security-expert, Wren, Sable, Iris, Quinn |
| W2-JP | 2 | Juno | `site/index.html`, `site/how-it-works/**`, `site/resources/**`, `site/guide/**`, `site/assets/**` | W1-S2, W0-W, W0-N | Wren, Sable, Quinn |
| P1 to P10 | 3 (peer review, all at once) | Vera ×2 (`docs/security/v1-review-platform.md`, `docs/security/v1-review-console.md`), Wren, Sable, Iris, Rafa, Theo, Quinn, Ada, Nico (findings in their Handoff) | review files only | all wave 0 to 2 cards done | n/a |
| Fixes | 3b | each author, in parallel | own area only | review findings | same reviewer re-checks; at most 2 rounds, then the owner decides |
| I1 | 4 | Nico | `README.md` (deploy steps for both sites, env vars, local run) | fixes done | security-expert |
| I2 | 4 | Quinn, AU-12 (local, mocked) | `tests/**` results, `docs/qa/v1-verdict.md` | fixes done | security-expert |
| I3 | 5 | security-expert (Vera), AU-13 (local scope) | `docs/security/v1-review-console.md` (verdict) | I2 | none |
| I4, I5 | 5 | orchestrator gate verdict and owner report; main session commits and pushes to `main` (owner asked) | `docs/decisions.md`; git | I3 | n/a |

Peer reviews in wave 3:
- **Vera:** the platform (Ada, Iris, Nico, Rafa, the mock gating) and the console (Ines).
- **Wren and Sable:** every user-facing screen.
- **Iris:** Juno's and Ines's use of the auth module and the guard.
- **Rafa:** Ines's Anthropic and GitHub code.
- **Theo:** conformance to the ADRs.
- **Quinn:** every author-written test (can each one fail?).
- **Ada:** the guard's RPC and profile calls, and the Supabase mock.
- **Nico:** function config and env reads.

What stays open after v1 (G1 blockers, not v1 blockers):
- real-iPhone and WebKit runs;
- every test that needs a real Supabase project (T-SESS-1, T-MFA-2, T-MFA-5, T-OAUTH-2, T-OAUTH-4);
- T-KILL-2, T-KILL-3 and T-ENV-1 on real Netlify sites;
- the console's production veto (D13). `CONSOLE_ENABLED` stays unset until Vera lifts it.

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
