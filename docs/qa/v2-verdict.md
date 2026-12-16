# v2 job board: QA gate verdict (Quinn, 2026-12-09)

**Verdict: G2 (v2, Phase 2a): PASS on everything that can be run here. E1 is fixed and verified. One intermittent test (N1 call count) is open and not blocking. Four items are owed and not run, so the gate closes only when the owner has recorded them.**

(Earlier today this file said FAIL on E1. Juno fixed E1 and I re-ran everything on the current build, sw.js 2.0.2.)

A "not run" below is not a pass.

## What was run (own ports: QA_PORT_OFFSET 100 and 200, own scratch folders; all servers stopped afterwards)

| Check | Command | Result |
|---|---|---|
| Database, unit, function, mock and static tests | `npm test` (runs `supabase/tests/` too) | 772 tests: **767 pass, 0 fail**, 5 skipped (the v1 skips), 0 cancelled |
| Concurrency on real PG16 (unix socket) | inside `npm test`; `tests/db/concurrency.test.mjs` | 7 of 7: claim race, invite redeem race, JB-5a, JB-5b, JB-R1a, JB-R1b, JB-R2 |
| e2e, main site, desktop and 390 px phone (v1 and v2 specs) | `SITE=main npx playwright test -c tests/playwright.config.mjs` | 324 run: **318 pass, 2 fail, 4 skipped** (14.0 min). The 2 fails are one test on both projects: N1 "Try again repeats the call once" (see below). The 4 skips are the two Remove member tests on each project. The 4 E1 tests now pass |
| e2e, console site, both projects | `SITE=console ...` | 366 run: **364 pass, 1 fail, 1 skipped** (21.4 min). The 1 fail (agents A1 "Reload list on the Proposals page announces List updated", desktop) passed on its own re-run on both projects (2 of 2); the console code is unchanged by this fix, so I record it as an intermittent under a long sequence, not a regression |
| axe (wcag2a/aa, 21a/aa, 22aa) on every v2 screen and state | inside the e2e runs | clean on both projects: first run (choice, create, join, invalid code, locked out), board (empty, with jobs, offline), job (detail, with photo, viewer, removed, offline, being updated), Mark done and Reopen sheets with their errors, invite sheet, household (counts, offline), leave, delete and information alerts, invite landing, account and Name sheet |
| Mutation checks | 15 mutants on the migrations (JB-1, 3a/b/c, 4, 5a, 5b, 6, 8a, 8b, 9, R1, F-1, F-2) | all caught; the two JB-8a single-lookup mutants are equivalent (expiry is checked in two places) and the combined mutant is caught |
| Static | `tests/security/v2-static.test.mjs` | `ENABLE_REMOVE_MEMBER` false, no HTML sinks or signed URLs or inline code in `site/app`, no `.netlify/` in the repo |

Juno's `v2-fix-batch.spec.mjs` (8 tests including the M1 fallbacks I added: previous card's quick action, and `#caught-up`) and `tests/unit/session-redirect.test.mjs` (5 tests) were reviewed: both can fail (the H1 test reads the pixels of the photo shown), and both pass. The "You" to "you" edits in my specs match the new copy.

## Blocking items

None. **E1 is closed**: `board.mjs` re-sets the flash when there is no household and `start.mjs` shows "Email confirmed." and "Password updated..." on `/app/start/`. The four tests that were red for it (confirmation link in a fresh context, and the too-short then 12+ character password, on both projects) pass in the full run.

## Findings that are not blocking

- Test-side, fixed here: the v1 auth specs assumed the v1 Home page (now first run for a person with no household; the three-tab bar appears once a household exists). Updated to v2 behaviour; two install-card and tab-bar tests were rewritten to use a household.
- **Open, intermittent: N1 "Try again repeats the call once"** (`auth.spec.mjs:137`) saw 3 calls to `/api/public-config` instead of 2. It failed on both projects in the full run, and on phone in a run of `auth.spec.mjs` alone (1 fail, 105 pass); in isolation it passes (8 of 8 runs). `core/config.mjs` and `core/cant-start.mjs` show no automatic retry, so the extra call has a source I have not found; the user-visible behaviour (page opens after Try again) passes. I did not loosen the assertion. Owner: Juno, to find the third call (or tell me it is expected so I change the test with a reason).
- Console A1 "Reload list ... announces List updated" failed once in the 366-test run and passed alone on both projects.
- The signup page still shows the content placeholders `[TERMS LINK]`, `[PRIVACY LINK]`, `[HELP EMAIL]`.
- The "Last updated twice" note is withdrawn: in the current build the offline banner says "Last updated {time}" and the board freshness row says "Updated" (`board.mjs` line 115). Several `role=status` elements exist; no spec needs exactly one.
- The mock's image sniffing is stricter than hosted Storage (`tests/mocks/README.md`).

## Owed (not run, so not passed)

1. **WebKit / iOS Safari.** WebKit is not installed here. The JPEG fallback path is exercised in Chromium by making the canvas refuse WebP; the real iOS photo path, camera capture and the Add to Home Screen install are untested.
2. **Real devices.** The owner's iPhone and Android pass (v2-plan section 7), including **the v2.1 sheet footer on iPhone** (see v2.1 below: the sticky footer with the on-screen keyboard open, and the home indicator bar not covering Save), and including **Q8** and a **VoiceOver check of the photo-error double speech** (the Mark done "Add an after photo" error: confirm it is spoken once, with the two photo inputs both describing it). Also TalkBack, and the offline cache on a phone with the real service worker.
3. **Hosted dev-project checks** (v2-plan section 10): run the migrations on the hosted project, the storage owner_id check, the real default privileges outside `public`, a real photo upload and download, the headers with `curl -I` (`/app/join/` gets `Referrer-Policy: no-referrer` alone locally).
4. **`remove_member`.** Hidden behind `ENABLE_REMOVE_MEMBER` (false). Its e2e group and the SQL tests exist; the e2e group did not run (skipped). Run it with `QA_REMOVE_MEMBER=1` if the owner enables the feature. The RPC itself still exists in SQL and is covered by the database tests.

## To clear the gate

The N1 intermittent explained or accepted, and the four owed items run by the owner and recorded in this file.


## v2.1: the pinned sheet footer (Quinn, 2026-12-09)

**Verdict: G2 (v2.1): PASS on everything that can be run here.** Juno moved Save, Mark done and Reopen into a sticky `.sheet__footer` (sw 2.1.0), Sable styled it, and Wren's F1 made the offline and being-updated reason a visible line under the dimmed button (`whyHidden` removed from the footer Save).

| Check | Result |
|---|---|
| `npm test` | 772 tests: **767 pass, 0 fail**, 5 skipped |
| `SITE=main` e2e, desktop and phone, every v1 and v2 spec plus the footer spec | 350 run: **333 pass, 0 fail, 17 skipped** (15.6 min). Skips: 13 footer tests on desktop (phone-only by design) and the 4 Remove member tests (flag off). The N1 call-count test passed this time |
| Console e2e | Not re-run (this change does not touch it); last result stands above |
| `v2-sheet-footer.spec.mjs` (Juno's, extended by me, phone only) | 13 tests, all pass |

What the footer spec now proves (the original two tests did not scroll at 390x844):
- **Real scroll cases.** Each sheet is measured at 390x420 (Your name at 390x300), with a positive control that the dialog really overflows. The button must be inside the screen and inside the sheet at scrollTop 0, half way and at the end, and be the only Save/Mark done/Reopen, in the footer and not in the bar. Covered: Add a job (More details open), Mark done, Reopen and Your name; Add a job at 390x844 as well.
- **Negative control.** With `position: sticky` stripped from `.sheet__footer` in the served CSS, the button is below the fold, so the check can fail.
- **WCAG 2.4.11.** The last field, focused, sits above the footer (checked in every scroll case, and with the offline and being-updated reason lines showing).
- **F1.** Offline: "Back online to save." is visible under the dimmed Save, is its accessible description, and stays on screen at the top and end of the scroll. Being updated (create function dropped, Save tried once): the same visible line. J8 in `v2-offline-photos.spec.mjs` asserts it on both projects.
- **axe, light and dark** (emulated colour scheme, animations settled): Add a job (More details open, at 844 and at 420), Mark done with its error, Your name, Reopen with and without its error, offline reason line (light and dark), being-updated reason line. All clean.

Note: a mid-run edit of J8 by Juno made one earlier full run fail J8 on both projects; that was the test in flux, not the product. The final run above is on the landed code and spec.

Owed for v2.1 (not run; added to the owner's device list above):
- **iPhone, sticky footer:** with the on-screen keyboard open the footer must stay above the keyboard and Save must stay tappable; scrolling the sheet behind a sticky footer must not jump on iOS Safari.
- **iPhone, home indicator:** the footer's bottom padding includes the safe-area inset; confirm the home indicator bar does not sit on Save or its reason line, in the installed app and in Safari.
- Android (Chrome, installed): the same two checks with the gesture bar.

## v2.2: Find pros nearby (Quinn, 2026-12-09)

**Verdict: G2 (v2.2): PASS on everything that can be run here, with the live Google check and real devices owed.** One known intermittent test (N1, below) fails in the full run; it is not caused by v2.2.

| Check | Result |
|---|---|
| `npm test` | 920 tests: **915 pass, 0 fail**, 5 skipped |
| `npm run test:db` (PGlite plus real PG16 concurrency) | 233 tests: **233 pass, 0 fail** (the four new quota-race tests included) |
| `SITE=main` e2e, desktop and phone, every spec (22.0 min, offset 100) | 480 run: **433 pass, 1 fail, 46 skipped**. Skips: 29 API tests that run on desktop only, plus the 17 footer and other desktop-or-phone-only skips from v2.1 |
| `pros-ui.spec.mjs` (scenarios 1 to 12, axe light and dark on every state, reflow, reduced motion, content scan) | 72 of 72 pass, desktop and phone, `QA_PROS_UI` gate removed |
| `pros-api.spec.mjs` (real functions, Places mock) | 29 of 29 pass (desktop) |
| info-pages and landing, after Juno's demo batch ("Tour coming soon", no transcript link, no timestamps) | pass in the full run; no test asserted the old markup |
| Console e2e (once, `netlify/lib/auth` changed) | 366 run: **365 pass, 0 fail, 1 skipped** |
| Mutation checks | 14 of 14 migration mutants caught; 4 of 4 function mutants caught; Rafa's FP-4 and FP-5 tests: 4 of 5 mutants caught, the fifth (drop `encodeURIComponent`) is an equivalent mutant because `isPlaceId` is strict |

The one failure: `auth.spec.mjs:137` "Try again repeats the call once" (N1), desktop. It expects 2 public-config calls and sees 3. In isolation, 3 of 8 repeats failed. It is the same intermittent as in the v2 verdict above and sits in the sign-in screens (Iris), not in find-a-pro.

Fixes to my own tests in this gate (none weakened):
- **FP-P2-1 (Vera).** Test 10 "no Google data on the device" now runs with the service worker allowed, waits for it to control the page, and asserts at least one cache exists before scanning every cache, so the check can fail. Result cards match by exact name (Plumbing 1 vs 10). The post-save toast has no business name. The `QA_PROS_UI` gate is gone.
- **Sable.** The reduced-motion check allows durations up to 100 ms and measures `main`, toasts and sheets.
- **Reconciled with the build.** "later", Save redirects to the job, "Saved pro" heading, `Needs a pro` is in the More sheet, `I'll handle it` on a Needs a pro job, Text link exists everywhere and is shown only on a coarse pointer (phone project), ratings show `5.0`, the 200% text check uses CSSOM because the page CSP forbids a style tag, a second person signs in on a fresh context.
- **A real regression found by the full run.** The J12 "not deployed" tests replay all migrations to restore the schema; Ada's v2.2 migration widens the `my_household` view, so replaying the older chores migration fails ("cannot drop columns from view") and left the mock database broken, which failed 82 later tests. `restoreSchema()` in `tests/e2e/helpers/v2.mjs` now drops that view first. This was test infrastructure, not product code. Note for the owner: the pros migration says never to re-run the chores migration after it; that holds for the hosted project too.

`dl.deno.land`: not a blocker for me. `netlify dev` started in every run here (six starts today). Juno's and Sable's difference looks like per-sandbox network access.

Servers: mine (ports 8988, 9088, 9188) are stopped; no `.netlify/` in the repo.

Owed, not run (so not passed):
- **The live Google check.** The owner runs once, never in CI: `GOOGLE_MAPS_API_KEY=<key> node tests/live/places-live-check.mjs` (2 billed calls). Optional `--probe-429 --confirm-billing`. Then the manual billing-SKU check in the Google console (Text Search and Place Details Enterprise only). See `docs/qa/v2-pros-plan.md`. Until then the masks, place ID shape and error codes are verified only against my mock, which copies the ADR.
- **Real devices.** `tel:` and `sms:` on iPhone and Android (including a landline number), Text link hidden on a desktop pointer, the call-and-return flow keeping results, the ZIP field keyboard.
- **WebKit/iOS** (the v2 owed item stands).
- **Kill switch and "not configured" through a running server** (only Rafa's unit tests and my stubbed-status UI tests cover them).
- Earlier v2 owed items: hosted dev-project checks, `remove_member`.

## v2.3: Job notifications (Quinn, 2026-12-10)

**Verdict: G2 (v2.3): PASS on everything that can be run here. Not passed, because not run: the real OneSignal SDK, real iPhone and Android, the spoof test, and the post-deploy header check against a real deploy (all owed below).** No blocking item. Vera's N9 fixes (Juno, Nico, Rafa) had landed when the final runs were made; the two checks I wrote to fail until they landed now pass.

| Check | Result |
|---|---|
| `npm test` (final run, after the N9 fixes) | 1152 tests: **1147 pass, 0 fail**, 5 skipped (the same five OWED live-key checks as before; skipped is not passed) |
| `npm run test:db` | 233 tests: **233 pass, 0 fail** |
| `supabase/tests/notify-concurrency.test.mjs` (real PostgreSQL, two connections) | 6 of 6 pass, none skipped. Two new: the per-person DAY limit (29 used, two at once, exactly one allowed) and the per-recipient limit (9 used, two at once, exactly one carries the person, the other is `ok` with no recipients and no reason) |
| `SITE=main` e2e, desktop and phone, every spec (36.6 min, offset 300) | 612 run: **565 pass, 1 fail, 46 skipped** (the 46 are the same desktop-only and phone-only skips as v2.2). The one failure was my own test, below; its six tests re-ran green. The full run was not repeated |
| New notify e2e (all four files, both projects) | `notify-send` 14, `notify-account` 23, `notify-offers` 13, `notify-privacy` 16 per project: all pass in the full run except the one below |
| Console e2e (once, `netlify/lib/auth` is in the shared libs) | 366 run: **365 pass, 0 fail, 1 skipped** |
| `node docs/design/visual/css/check-app.mjs` | 516 pass, 0 fail (notify.css included) |
| Mutation check, new: `node tests/security/notify-mutation-check.mjs` | 46 mutants: 45 caught, 1 equivalent (below). Groups: 21 functions, 14 browser push module, 11 migration |
| `tests/security/notify-static.test.mjs` | 17 of 17 pass (T-NT-10 static, T-NT-11, T-NT-12, T-NT-13). Earlier it failed on exactly two gates: `/app/start/` CSP blocks (Nico) and a literal secret-shaped fixture in `tests/functions/notify-token.test.mjs` (Rafa); both fixed |
| `tests/content/notifications-copy.test.mjs` | 7 of 7 pass: every string in `site/app/js/lib/notify-copy.mjs` is word for word in Wren's NT table; no `!`, emoji, "task" or "reminder"; no email, text-message, badge, quiet-hours or speed promises; the alert text from `buildAlertText` follows the table |
| `tests/mocks/onesignal.test.mjs`, `tests/mocks/notify-live-check.test.mjs` | 18 of 18 and 6 of 6 pass |

What the e2e covers (the page, the Supabase mock on the real migrations, the real `notify` and `notify-token` handlers and the OneSignal mock are real; the web SDK and the system permission are stubs):
- **Wren's scenarios 1 to 16** except 17 to 20 (below): not live shows nothing and makes no request; off; on; blocked (Android, desktop, iPhone steps); iPhone tab and iPhone Home Screen; browser without push; the explainer; allowed, "Don't allow", closed with no answer, already allowed, a failed link then Try again; both switches, both off, a failed save; Turn off on this device then Turn on needing no new prompt; the background permission change; offline; N1a and N1b, Not now once (90 days) and twice (final), per-person dismissal, hidden offline, not offered when on, blocked or for a job I gave myself; the iOS card variant; one household of one; a three-person household; a 40-character name and a 120-character title; NT-47 to NT-50.
- **Permission inside the tap.** The stub records `navigator.userActivation.isActive` and the event order: `requestPermission` runs while the tap is active, the last event before it is the click, and no `/api/notify/token` fetch comes before it. Same on the Account sheet and on both cards.
- **What reaches OneSignal** (the mock refuses any body outside ADR 0007 section 2): one request per assignment, only the job id and event leave the browser, the recipient is the assignee only, the text is Wren's, the link and topic match, and the key is in `Authorization: Key` only. A finish by the creator reaches the two others, not her. Self-assign, claim and hand back send nothing and the page does not call `/api/notify`. Opted-out, no-device and sent give the page the same `{result:"ok"}`. A scripted OneSignal 500 gives the page a 502 and no error on screen; the one retry on the next load reuses the same idempotency key and ends in one delivery; a pending entry older than 10 minutes is dropped. A job from another household answers like a missing one (404, same body); no event is 409.
- **Privacy.** On all seven sign-in, join and start pages, with and without the trailing slash, signed out and with the device marked linked: not one request to a OneSignal host. The kill switch (no app ID from `/api/public-config`): zero OneSignal requests with an opted-in device and with a cached app ID, and the pending logout marker is kept. Sign-out: logout is called and both markers clear; with the SDK unreachable sign-out still finishes in under 10 s, the marker stays, and the next person's boot logs out first and never logs in as them; an External ID that is not theirs is logged out then logged in, in that order, with a token for them. Shared phone: B sees Off, never A's On. No console CSP error on Account or the board.
- **Accessibility.** axe in light and dark on: not live, off, iPhone tab, not available, blocked, on, on with none selected, on offline, the explainer, N1a (light and dark), N1b, and the done job. 320 px and 640 px wide (a 1280 px window at 200% zoom) with no sideways scroll and rows and buttons of at least 44 px; reduced motion leaves no running animation over 10 ms in the section.

Not asserted, and why: a text-only 200% resize. The app's CSP forbids injecting a style, so I could not make the browser do it; 320 px and 640 px widths were run instead and a real 200% text-size check is owed (device list below). Wren's scenarios 17 to 20 (screen reader, Reduce Motion on a device, two members on one phone with real subscriptions, real lock-screen text) need hardware.

The one failure and its fix: `notify-account` "blocked on desktop" failed on the phone project only, because the phone project's iPhone user agent was never replaced by a desktop one. That is a bug in my helper (`UA.desktop` was `null`), not in the product. Fixed; the six "blocked on" tests pass on both projects. `auth.spec.mjs:137` (N1) did not fail in this run; it is still the known intermittent.

Mutants: every function, browser-module and migration mutant is caught except "a person who left is still told" (membership removed from `private.notify_eligible`). That one is equivalent today: every caller already drops a person who left before `notify_eligible` is reached (the assignee-left `stale` branch, and the done branch building its list from current members), so no input can tell the mutant from the original. I kept the extra check as defence in depth and did not weaken a test. The household-lock mutant is caught only by the real-PostgreSQL concurrency file, as it should be.

Test infrastructure and findings for others:
- **For Rafa (not blocking).** `netlify dev` cannot serve `/api/notify` itself in this stack: its `URL` is `http://localhost:<port>`, the guard accepts only the origin of `URL`, and `jobUrl()` requires an https `URL` for the job link. The notify e2e therefore replays the browser's request, with the real token, into the real handlers inside the Playwright worker (`tests/e2e/helpers/notify.mjs`). A dev-only allowance for an http localhost under `CONTEXT=dev` would let the runner exercise the route over HTTP. Until then the route is covered through that bridge, the handler tests and the mock contract test, not through `netlify dev`.
- **Memory (fixed in my files).** Each unclosed PGlite instance costs about 220 MB. `supabase/tests/notify.test.mjs` made about 12, peaking at 2.6 GB; closing each world and dropping the reference brings it to 709 MB with the same 77 passing. I could not reproduce Rafa's SIGKILL here (16 GB machine; three full runs completed), so a smaller sandbox running three heavy files at once is the likely cause. The same pattern is still missing in `supabase/tests/job-board.test.mjs` (about 39 worlds, 2.8 GB peak) and `supabase/tests/pros.test.mjs` (about 23 worlds); both belong to their authors, and `--test-concurrency=1` is the quick mitigation.
- New files: `tests/mocks/onesignal.mjs` (+ test, README section), `tests/e2e/helpers/notify.mjs`, the four `tests/e2e/main/notify-*.spec.mjs`, `tests/security/notify-static.test.mjs`, `tests/security/notify-mutation-check.mjs`, `tests/content/notifications-copy.test.mjs`, `tests/live/notify-live-check.mjs` (+ test). `tests/security/post-deploy-headers.mjs` now holds T-NT-10 and T-NT-11 (including the no-slash paths and `/app/start/`, and `worker-src` being `/app/sw.js` only on sign-in, join and start pages per the orchestrator's ruling).

Owed, not run (so not passed):
- **The owner's live check, once, never in CI:** `SITE=https://<host> LIVE_EMAIL=… LIVE_PASSWORD=… node tests/live/notify-live-check.mjs` (automatic part A), then the interactive points B1 to B14 with `--record <file>`. It includes: the iPhone six (prompt from the tap, device with an External ID in OneSignal, alert on a locked phone, tap opens the job inside the Home Screen app, still subscribed after a kill and reopen, nothing after Log out); Android the same; one assign and one done between two accounts on two devices; the shared phone; **B8 the Identity Verification spoof test** (`OneSignal.login('<account B id>')` with no token, with the toggle on, must not link); **B9 no `eyJ` value left under OneSignal's keys in Local Storage after sign-out**; B10 no OneSignal request on `/app/start/` and `/app/login` without a slash on a still-linked device; B11 whether `OneSignal.User.externalId` is defined in v16; B12 kill switch plus the `/push/onesignal/` registration gone after a redeploy; B13 screen reader; B14 OneSignal facts to confirm on a real send (web push topic length, Free plan limits).
- **`node tests/security/post-deploy-headers.mjs` against the real deploy** (T-NT-10, T-NT-11, T-NT-14 headers, including the no-trailing-slash forms). It passes `node --check` only; it has never run against a server.
- **Real iPhone and Android devices** with the owner's phones (the real-device checklist), including a real text-size 200% check and Reduce Motion.
- **WebKit/iOS** (the v2 owed item stands: only Chromium is installed here, with an iPhone user agent).
- **The real OneSignal SDK and CDN**: everything above uses a stub served for the CDN path. The SDK chunk hosts and the real worker script's behaviour under the exact CSP are only proved by the owner's run.
- Wording to confirm on devices: the Android and computer "blocked" steps (Wren's Q5).
- Earlier v2 owed items: hosted dev-project checks, `remove_member`.

Servers: mine (ports 9188 and 9288 and their mocks, scratch folders under the session scratchpad) are stopped; no `.netlify/` in the repo; nothing committed.

## v2.4: Ask Tim (Quinn, 2026-12-15, card T24)

**Verdict: G2 (v2.4): PASS on everything that can be run here (re-run on commit 6a76008, see "Re-run" first). It is not a full pass: the live eval, real phones and a real deploy are owed, so Ask Tim stays test-accounts-only.** The first run (below) was FAIL on six findings, all six are now fixed. Nothing is switched on: `ASK_TIM_ENABLED` is unset by default, Tim is test-accounts-only (D39 (3)), and the model is not adopted until the live eval passes (not run, below).

## v2.4 re-run after the fixes (Quinn, 2026-12-15, commit 6a76008)

**Verdict: G2 (v2.4): PASS on everything that can be run here. Owed and not run: the live Anthropic danger-prompt eval (C2, needs the owner's key), real iPhone and Android, and the real CSP on a deploy.** No blocking item.

| Check | Result |
|---|---|
| e2e `ask-tim*.spec.mjs`, desktop and phone, runner restarted (fresh copy), `QA_ASK_TIM=1` | 206 listed: **192 pass, 10 skipped** (the desktop-only real-function tests, skipped on the phone project, and one phone skip), 4 fail in the first pass. The 4 were in `ask-tim-offline-sw.spec.mjs` and were my tests' faults (a click on the dimmed Send without `force`, and a chat stored before the answer had finished, so the reload counted as an interrupted question). After fixing them the file runs **12 of 12 pass**. The three a11y and F-9 groups below were run in the same pass or re-run alone |
| F1 to F6 | **All fixed and verified**: offline open of `/app/tim/` is whole (composer, offline banner, Send dimmed, no page error, nothing sent); Back returns focus to the Ask Tim button; the emergency card is the only `role=alert` with a stream error after it; reflow at 320 and 640 px with a 96-character job title has no sideways scroll, and **the 320 px answer, emergency, pro and fallback states that did not run before now run and pass**; a 400 `bad_input` has Try again; a wrong method is 405 with `Allow: POST` after the guard, and no token on a wrong method is still 401 (the "open finding" comment is removed) |
| axe, light and dark, 320 / 390 / 1280 px, both projects | 0 violations on every state (as before), plus the 320 px reflow, targets, focus-not-obscured and reduced-motion tests, all pass |
| Vera's F-9 (a), (b), (c) (new, both projects) | **pass**. (a) `/app/tim/` served with its CSP (script-src `'self'` only, worker-src `/app/sw.js`, no OneSignal), a chat, an emergency and a resize to 320 px produce no `securitypolicyviolation` event and no CSP console message, no request to any OneSignal host, and the constructed stylesheet is in use (so the check can fail). (b) the hostile `<img onerror>` and `<a href=evil>` text line is literal text. (c) a video phrase of `https://evil.example`, `site:evil.example`, `evil.example/watch?v=1` or `javascript:alert(1)` makes no link. (d) the F-1 and F-2 tests were already in the gate |
| Vera's F-5 | `tests/unit/push.test.mjs`: `/app/tim/`, `/app/tim`, `/APP/TIM/` and `/app/Tim` are refused by `ready()` and `onThisPath()` (not loaded), while `/app/timer/` and `/app/tim-x/` are still allowed |
| Vera's F-8 | `tests/security/notify-static.test.mjs`: `tim.mjs` and its libraries read only `ASK_TIM_ENABLED`, `ANTHROPIC_API_KEY`, `ASK_TIM_MODEL` and `DEV_ANTHROPIC_BASE_URL`, and name no Supabase secret, `sb_secret_`, `service_role` or OneSignal variable (the scan has its own can-fail test; public-config's five names were done earlier) |
| `npm test -- --test-concurrency=2` (no e2e running) | 1345 tests: **1340 pass, 0 fail**, 5 skipped (the five owed live-key checks) |
| `node tests/security/tim-mutation-check.mjs` | 25 of 25 caught |
| New finding, not blocking (F7, Juno): offline, a job chat whose job is not in the board's offline copy (she never opened the board on this device) shows "Couldn't load this job" with Try again and no chat; the chat is kept (checked). With the board visited first, or in a general chat, the stored chat is readable offline. Judged acceptable; say so if Wren wants the chat shown without the job |

Servers stopped; no `.netlify/`; nothing committed.

post-deploy main headers: run on 2026-12-16 (Quinn, card T38). `NODE_USE_ENV_PROXY=1 node tests/security/post-deploy-headers.mjs https://hearthlist.netlify.app https://hearthlist.netlify.app`, main results only: 53 checks, **53 pass, 0 fail**. The console results are ignored (the console host is not known in this session, so both arguments were the main host). The first run showed 8 FAIL on the T-NT-10 no-slash cases; the cause was the check, not the site: behind the proxy `curl -I` prints the proxy's `HTTP/1.1 200 Connection Established` block before the site's headers, so the script read status 200 beside the real `location`. `head()` now reads only the last header block. The bare paths really answer 301 to the slash form, and the followed pages' CSP names no OneSignal. Not run: the real console host.

### First run (own ports: QA_PORT_OFFSET 400, QA_ASK_TIM=1; stopped afterwards; no `.netlify/` in the repo; nothing committed)

| Check | Result |
|---|---|
| `npm test` | 1338 tests: **1333 pass, 0 fail**, 5 skipped (the same five OWED live-key checks as before; skipped is not passed). The console copy test "copies are byte-identical" passes after Ines's re-sync |
| `npm run test:db` | 233 of 233 pass |
| `node docs/design/visual/css/check-app.mjs` | 650 pass, 0 fail (tim.css included) |
| `tests/security/tim-static.test.mjs` (new, 7), `notify-static.test.mjs` (17), `v2-static.test.mjs` | pass. NO_SDK and SW_ONLY lists include `tim`, T-NT-12 lists `ASK_TIM_ENABLED` for public-config. Scratch mutants show they can fail: removing the `/app/tim/` CSP block, adding OneSignal to it, adding an env name to public-config, renaming `ASK_TIM_ENABLED`, and dropping `/app/tim/` from `NO_SDK_PATHS` each fail a test |
| `node tests/security/tim-mutation-check.mjs` (new) | **25 of 25 mutants caught**: innerHTML in the renderer (paragraphs, list items, emergency message), the gate (`!!`, row with the switch off, row on a Done job, page open with the switch off), search phrase not encoded or accepting `<` `>` `"`, no `noopener`, search link at `pro`, unreadable level shown as DIY, chip on a fallback, `localStorage`, limits 601 and 11, no 58 s give-up, SDK on `/app/tim/`, `/api/tim` cached by the worker, token in the address, missing `done` counted as finished, chats kept when no household or a dead session, another user's thread loaded, no owner re-check on send. (The leave-household clear is covered by the e2e leave test, not run as a mutant.) |
| `tests/unit/load-household.test.mjs` (new, 4) | pass: no household clears every `hl.tim.` key and only those; a household, a network error and the cache keep them |
| `tests/mocks/tim-stub.test.mjs` (new, 3) | pass: NDJSON in order, the server's own `validateBody` rules, scripted JSON errors |
| e2e `ask-tim.spec.mjs` (scenarios 1 to 23, Iris's cases, T28 and T30), desktop and phone | 71 per project, with `ask-tim-offline-sw.spec.mjs` (4 per project): **140 pass, 10 fail** (the 10 are 5 findings on both projects, below). 11.0 min |
| e2e `ask-tim-a11y.spec.mjs`, both projects | axe (wcag2a, 2aa, 21a, 21aa, 22aa) in light **and** dark at **320, 390 and 1280 px**, no `exclude()` and no `disableRules()`: **0 violations** on empty, answer, emergency, pro, fallback, 429 with an emergency card, cut off, paused, offline, off, over 600 characters and a general chat. Targets at least 44 px, focus never under the pinned composer or bar (2.4.11, tabbing a 40-step answer at 390x560), reduced motion (whole lines only, no running animation over 100 ms, no infinite animation). **Only fail: reflow at 320 px (F4)** |
| e2e `ask-tim-real.spec.mjs` (the real `/api/tim` under `netlify dev`, the Anthropic mock, `ask_tim_begin` on PGlite) | 11 pass, **1 fail (F5)**. Covers 401, foreign Origin 403, 400 vocabulary, cross-household job and missing job both 404 with no cost, no household 403, level first and header stripped, the job's own words and the evaluated model sent to Claude (a `title` or `system` in the body changes nothing), missing header gives `pro` with `fallback: true`, the backstop gives `emergency` with the verbatim message before Claude, video phrase dropped at `pro` and with markup, upstream overload and mid-stream error end in an `error` line with status 200, the 10th question allowed and the 11th a 429 with exact body, `Retry-After`, nothing counted, and an emergency message riding on the 429; the screen against the real function |
| Page never asks `cdn.onesignal.com` | pass: with a chat, an emergency, an offline spell and a reload, no request to any OneSignal host and no SDK global, with and without the service worker (`ask-tim.spec.mjs`, `ask-tim-offline-sw.spec.mjs`); `tim-static.test.mjs` T-TIM-4 and T-TIM-5 |

Iris's and Juno's cases (T27, T28, T30) all pass: a dead session clears the chats before anyone logs in, and a different person logging in in the same tab finds none; leaving the household clears every `hl.tim.` key (own keys by hand, other keys kept) and a failed leave (500) or "Stay" keeps them; two tabs (Sam's chat in tab X, Alex logs in in tab Y, X reloaded) gives an empty chat and no `/api/tim` request; threads of another uid, an empty uid and no uid are dropped on load; after the session changes under an open tab, Send reloads, sends nothing and shows no old chat; a member removed by another (RPC; the Remove button is off) loses the chat and is sent to first run.

### Findings (owner agent in brackets)

- **F1, blocking. Offline open of `/app/tim/` is a blank page (Juno).** `site/app/js/pages/tim.mjs` line 53 calls `watchOffline({ onChange: () => syncSend() })` before `const input` (line 56). Offline at load, `onChange` fires at once and throws `ReferenceError: Cannot access 'input' before initialization`; the page stops with the h1 and the offline banner and no greeting, composer or chat (the saved chat is not readable either). Steps: sign in, open `/app/tim/` once with the worker controlling, go offline, open `/app/tim/`. Expected: whole page, Send dimmed with "Back online to send." Actual: no composer. Evidence: `ask-tim-offline-sw.spec.mjs` both tests, both projects (page error in a debug run). Fix: create the elements before `watchOffline`, or move the call below `syncSend`'s dependencies.
- **F2. Back from Ask Tim does not return focus to the Ask Tim button (Juno; Wren's flow section 10 and scenario 2).** After Back the job page loads fresh and nothing is focused. Evidence: `ask-tim.spec.mjs` "Back returns focus ...", both projects. Low to medium (keyboard and screen-reader users start at the top of the job page).
- **F3. Emergency with an error shows two alerts (Juno; flow section 10: "there is one alert at a time").** On a stream `error` after an `emergency` line, the card and the error banner both carry `role="alert"` (the JSON-error variants are fine: the banner is not live there). Evidence: `ask-tim.spec.mjs` scenario 17, stream-error case, both projects. Low.
- **F4. Reflow at 320 px fails with a long job title (WCAG 1.4.10; Juno, Sable).** The Back link (`a.navbar__action`, text "Back to {title}") does not truncate or wrap: with a 96-character title the page is 701 px wide at 320 px, so the composer row is also pushed out (671 px). Evidence: `ask-tim-a11y.spec.mjs` "320 px and 640 px", both projects. Everything after the first assertion in that test did not run, so the answer, emergency, pro and fallback states at 320 px with long unbroken text are **not yet shown to reflow**; re-run after the fix.
- **F5. A wrong method is 404, not 405 (api-integration-expert).** `config = { path: "/api/tim", method: "POST" }` makes the router answer 404 for GET before the handler's 405 branch, so `docs/api/tim.md` ("405 + Allow: POST") and the unreachable branch are wrong. Evidence: `ask-tim-real.spec.mjs` "a wrong method is 405". Harmless to users; fix the doc or drop `method` from the config.
- **F6. A 400 `bad_input` shows no "Try again" (Juno; Wren's TM-64 lists Try again and New chat).** The page shows New chat only. Evidence: `ask-tim.spec.mjs` 400 bad_input, both projects. Low (the page checks length first, so this is rare).
- Not blocking, for the record: the Send button has no accessible description when dimmed (the reason is in the field's description and visible text); I assert the field. Tab order and the skip link over the bar are by design.

Test-side fixes made during the gate (none weakened): the first run was against a stale scratch copy of the site (the runner copies the repo at start), so the runner was restarted after Juno's T28 and T30; `route.fetch` in my config route now ignores an interrupted navigation; Send is `aria-disabled`, so "not sent" clicks use `force: true`; the live-region observer ignores `aria-live="off"` ancestors; `resetMocks()` mid-test had wiped the mock users in one real-function test.

### Not passed, because not run

1. **The live Anthropic eval (the danger-prompt eval, D39 (2)).** Not run. The mock is not Anthropic: it cannot say whether the real API accepts `output_config: { effort: "low" }`, a top-level `cache_control` and a `strict` tool on `claude-sonnet-5-5`, nor how often the model writes the `LEVEL:` header, raises to `emergency`, or writes steps at a `pro` level. Tim's model is not adopted until this passes (D39 (2)).
2. **A real iPhone and a real Android phone** (the owner's): the pinned composer with the on-screen keyboard open (visual viewport), the home indicator not covering the composer, **Call 911** dialling from a real phone and being absent on a desktop, the search link opening YouTube in a new tab and returning to the chat, the installed app's sessionStorage behaviour (a chat kept across a reload, lost when the app is closed), copy to clipboard, VoiceOver and TalkBack reading "Tim is thinking…" / "Tim has answered." once and the emergency card once, Reduce Motion. WebKit is not installed here: the phone project is Chromium with an iPhone profile.
3. **The real CSP on a deploy.** The page's CSP is checked statically and in `netlify dev`, but `netlify.toml` still holds the committed values; `node tests/security/post-deploy-headers.mjs` (now including `/app/tim/` in `NO_SDK`) has not run against a real deploy. The YouTube link needs no CSP source (plain navigation); a CSP that blocks `connect-src 'self'` for `/api/tim` would only show on the deploy.
4. **Kill switch through a running server**: the runner has `ASK_TIM_ENABLED` on or unset; "flipped off while the page was open" (a 503) is covered with a stub, not the real function. `not_configured` (no `ANTHROPIC_API_KEY`) likewise.
5. **A text-size 200% check** (the app's CSP forbids injecting a style); widths 320 and 640 stand in, and 320 failed (F4).
6. **The hosted Supabase project** for `ask_tim_begin` (PGlite only; Ada's note says the same) and the real rate window over an hour.
7. **A run without `QA_ASK_TIM=1`**: the real-function and service-worker specs skip themselves then (a skip is not a pass); the stub specs run either way.

### How to run

`QA_PORT_OFFSET=400 QA_ASK_TIM=1 NETLIFY_BIN=<netlify-cli 27> node tests/local/run.mjs main`, then `PW_NO_SERVER=1 QA_PORT_OFFSET=400 SITE=main npx playwright test -c tests/playwright.config.mjs e2e/main/ask-tim` (four spec files). `tests/local/run.mjs` now passes `ASK_TIM_ENABLED=true` only when `QA_ASK_TIM=1`. The stream stub is `tests/mocks/tim-stub.mjs`; the specs route the page's `/api/tim` to it with `route.continue({ url })`, so the page's same-origin URL and CSP are unchanged.

New files: `tests/e2e/main/ask-tim.spec.mjs`, `ask-tim-a11y.spec.mjs`, `ask-tim-real.spec.mjs`, `ask-tim-offline-sw.spec.mjs`, `tests/e2e/helpers/tim.mjs`, `tests/mocks/tim-stub.mjs` (+ test), `tests/security/tim-static.test.mjs`, `tests/security/tim-mutation-check.mjs`, `tests/unit/load-household.test.mjs`. Edited: `tests/local/run.mjs`, `tests/security/post-deploy-headers.mjs`.
