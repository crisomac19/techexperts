# v2.2 Find pros nearby: QA plan and status (Quinn, card P4, 2026-12-09)

Sources: `docs/adr/0006-find-pros-nearby.md` section 7, `docs/api/pros.md`, `docs/design/flows/find-a-pro.md` section 18, `docs/design/visual/find-a-pro.md` section 5.

## What exists and how to run it (own ports: set `QA_PORT_OFFSET` and `QA_SCRATCH`; stop your servers afterwards)

| Piece | File | Runs under | Status |
|---|---|---|---|
| Google Places mock, 4 fixture sets, scripted 429/403/500/bad JSON/timeout/gone, masks pinned | `tests/mocks/google-places.mjs` (+ `.test.mjs`, 12 tests) | `npm test` | done, passing |
| Runner wiring: port 54333, `CONTEXT=dev`, `DEV_GOOGLE_PLACES_URL`, dummy `GOOGLE_MAPS_API_KEY` in the scratch env only | `tests/mocks/start.mjs`, `tests/local/run.mjs`, `tests/e2e/helpers/{env,mock,pros}.mjs` | e2e | done |
| Database tests (Ada's 52, RLS isolation, limits, grants, events, re-run) | `supabase/tests/pros.test.mjs` | `npm test` | Ada's; reviewed, see mutation results below |
| Quotas under real concurrency on PG16 (4 new tests) | `tests/db/concurrency.test.mjs` | `npm run test:db` and `npm test` | done, passing (11 of 11 in the file) |
| Functions end to end with no screens (29 tests: contract, every error row, limits, saved pro, nothing stored) | `tests/e2e/main/pros-api.spec.mjs` | `SITE=main`, desktop project only | done, passing |
| Screens, scenarios 1 to 12 of the flow spec (36 tests per project) | `tests/e2e/main/pros-ui.spec.mjs` | `SITE=main`, both projects, always on (the `QA_PROS_UI` gate was removed) | run: 72 pass on both projects (reconciled with the build, see the v2.2 section of `v2-verdict.md`) |
| Content integrity: no vetted, verified, background-checked, licensed, insured, Pro Match, quote or invented rating or review count in `netlify/lib/system-prompt.mjs` and `site/index.html` | `tests/content/integrity.test.mjs` | `npm test` | prompt clean; **`site/index.html` red until Juno applies `docs/design/copy/v2.2-vetted-rewording.md` section 1** |
| Live check against real Google, once, by the owner | `tests/live/places-live-check.mjs` (+ `tests/mocks/places-live-check.test.mjs`, 6 tests) | by hand, never CI | done, self-tested against the mock; **not run against Google** |

## The live check (owner, once, before production)

`GOOGLE_MAPS_API_KEY=<server key> node tests/live/places-live-check.mjs` makes 2 billed calls (1 Text Search Enterprise, 1 Place Details Enterprise, inside the 1,000 free a month each) and 3 free ones. It confirms the exact masks work and nothing outside them comes back, the place ID characters (letters, digits, `_`, `-`), the ID is the same in both calls, a request with no mask is refused, and what Google answers for an unknown place (the function expects 404 or NOT_FOUND). Optional `--probe-429 --confirm-billing` finds the daily cap and checks the 429 body (`error.status` RESOURCE_EXHAUSTED), at most 40 billed calls. It refuses to run in CI, with `--base` anywhere but Google or a loopback mock, and never prints the key. The billed SKUs cannot be read from a response: look in Cloud console > Billing > Reports, grouped by SKU (expect only Text Search Enterprise and Place Details Enterprise). Send the output (not the key) to Rafa if any line says FAIL.

## Mutation checks run on this work (14 migration mutants, 4 function mutants; each in a scratch copy)

Migration (`pros.test.mjs` and the new concurrency tests): household lock removed from search and from details, the four limits off by one (search 10 and 15, details 60 and 20), the membership check removed, anon allowed to execute `pro_search_begin`, `chore_pros` readable by everyone, the Needs a pro check removed, the quota row not recorded, clients allowed to read `private.pro_lookups`, a made-up ZIP default, and the person window widened. All 14 caught. Function (`pros-api.spec.mjs`): mask widened, closed businesses kept, an automatic retry, page size 20. See the handback for the result of the last one.

## Open points for the screens (conflicts between Wren's copy and Sable's markup; the UI spec accepts either until decided)

Heading of B12 ("Pro" in the flow spec 12.7, "Saved pro" in the visual spec 5.4); the details label ("What's the job? (optional)" and "Search words (optional)"); the reviews link name ("See reviews on Google Maps for {name}, opens in a new tab" and "View on Google Maps: {name}, opens in a new tab"); the offline line ("A pro is saved. Connect..." and "Pro saved. Connect..."); the rate-limited saved-pro line ("That's a lot of lookups for now." and "Too many looks at saved pros right now."); the Loading line ("Loading their details…" and "Loading contact details…"). `site/index.html` also still says "Booking a pro" in the how-it-works timeline (line 545), which the rewording list does not cover.

## Owed (not run)

The screens (written, skipped); the live check against Google; real devices (`tel:` and `sms:` on a real iPhone and Android, including a landline; the Call and Text links on a desktop pointer); WebKit/iOS; "kill switch" and "not configured" through a running server (they need the Netlify environment, so they are covered only by Rafa's unit tests).
