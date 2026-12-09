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
