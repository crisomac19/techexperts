# v2 job board: QA gate verdict (Quinn, 2026-12-09)

**Verdict: G2 (v2, Phase 2a): FAIL, one blocking item (E1). Everything else that can be run here is green. Four items are owed and not run.**

A "not run" below is not a pass.

## What was run (own ports: QA_PORT_OFFSET 100 and 200, own scratch folders; all servers stopped afterwards)

| Check | Command | Result |
|---|---|---|
| Database, unit, function, mock and static tests | `npm test` (runs `supabase/tests/` too) | 772 tests: **767 pass, 0 fail**, 5 skipped (the v1 skips), 0 cancelled |
| Concurrency on real PG16 (unix socket) | inside `npm test`; `tests/db/concurrency.test.mjs` | 7 of 7: claim race, invite redeem race, JB-5a, JB-5b, JB-R1a, JB-R1b, JB-R2 |
| e2e, main site, desktop and 390 px phone (v1 and v2 specs) | `SITE=main npx playwright test -c tests/playwright.config.mjs` | 324 run: **316 pass, 4 fail (E1), 4 skipped** (the two Remove member tests on each project) |
| e2e, console site, both projects | `SITE=console ...` | 366 run: 359 pass, 6 fail, 1 skipped in the full run; the 6 were test-side (a hard-coded port in the console reset specs; a `.pytest_cache` folder counted as knowledge). Fixed, then re-run: console auth and agents specs 112 run, 110 pass, 2 fail (the Nico knowledge count); after the count fix Nico passes, 4 of 4. Net: **0 failing** |
| axe (wcag2a/aa, 21a/aa, 22aa) on every v2 screen and state | inside the e2e runs | clean on both projects: first run (choice, create, join, invalid code, locked out), board (empty, with jobs, offline), job (detail, with photo, viewer, removed, offline, being updated), Mark done and Reopen sheets with their errors, invite sheet, household (counts, offline), leave, delete and information alerts, invite landing, account and Name sheet |
| Mutation checks | 15 mutants on the migrations (JB-1, 3a/b/c, 4, 5a, 5b, 6, 8a, 8b, 9, R1, F-1, F-2) | all caught; the two JB-8a single-lookup mutants are equivalent (expiry is checked in two places) and the combined mutant is caught |
| Static | `tests/security/v2-static.test.mjs` | `ENABLE_REMOVE_MEMBER` false, no HTML sinks or signed URLs or inline code in `site/app`, no `.netlify/` in the repo |

Juno's `v2-fix-batch.spec.mjs` (8 tests including the M1 fallbacks I added: previous card's quick action, and `#caught-up`) and `tests/unit/session-redirect.test.mjs` (5 tests) were reviewed: both can fail (the H1 test reads the pixels of the photo shown), and both pass. The "You" to "you" edits in my specs match the new copy.

## Blocking item

**E1 (medium, owner Juno).** A person with no household never sees "Email confirmed." after confirming a sign-up link, nor "Password updated. You're logged in, and other devices are logged out." after a reset. Both flashes are handled only on the Jobs board (`pages/board.mjs`), but the person is sent on to `/app/start/` first, and `start.mjs` takes the flash and ignores it. The reset message is the only place that says other devices were signed out. Red tests (kept red, not bent): `auth.spec.mjs` "the confirmation link ... confirms in a fresh browser context" and "a too-short new password is refused, then a 12+ character one saves and logs in", on both projects. Fix: show those two flashes on `/app/start/` as well.

## Findings that are not blocking

- Test-side, fixed here: the v1 auth specs assumed the v1 Home page (now first run for a person with no household; the three-tab bar appears once a household exists). Updated to v2 behaviour; two install-card and tab-bar tests were rewritten to use a household.
- One timing flake under load: "Try again repeats the call once" (N1) saw 3 calls instead of 2 once, when two e2e runs shared the machine; it passes alone, 6 of 6.
- The signup page still shows the content placeholders `[TERMS LINK]`, `[PRIVACY LINK]`, `[HELP EMAIL]`.
- "Last updated" appears twice on the offline board (banner and freshness row). Several `role=status` elements exist; no spec needs exactly one.
- The mock's image sniffing is stricter than hosted Storage (`tests/mocks/README.md`).

## Owed (not run, so not passed)

1. **WebKit / iOS Safari.** WebKit is not installed here. The JPEG fallback path is exercised in Chromium by making the canvas refuse WebP; the real iOS photo path, camera capture and the Add to Home Screen install are untested.
2. **Real devices.** The owner's iPhone and Android pass (v2-plan section 7), including **Q8** and a **VoiceOver check of the photo-error double speech** (the Mark done "Add an after photo" error: confirm it is spoken once, with the two photo inputs both describing it). Also TalkBack, and the offline cache on a phone with the real service worker.
3. **Hosted dev-project checks** (v2-plan section 10): run the migrations on the hosted project, the storage owner_id check, the real default privileges outside `public`, a real photo upload and download, the headers with `curl -I` (`/app/join/` gets `Referrer-Policy: no-referrer` alone locally).
4. **`remove_member`.** Hidden behind `ENABLE_REMOVE_MEMBER` (false). Its e2e group and the SQL tests exist; the e2e group did not run (skipped). Run it with `QA_REMOVE_MEMBER=1` if the owner enables the feature. The RPC itself still exists in SQL and is covered by the database tests.

## To clear the gate

E1 fixed and its four tests green; then the owed items run by the owner and recorded in this file.
