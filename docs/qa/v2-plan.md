# V2 test plan: the household job board (Phase 2a)

Owner: Quinn (qa-engineer). Date: 2026-12-09. Inputs: `docs/adr/0005-v2-job-board.md` (including section 10), `docs/design/flows/job-board.md`, `supabase/migrations/20261209100000` to `100200`, the v2 brief. Nothing here has been run against the hosted Supabase project; "ran" below means ran locally on PGlite, a local PostgreSQL, or the mocks.

## 1. Test infrastructure (done in wave 0)

| Piece | Where | What it is |
|---|---|---|
| One Supabase emulation | `tests/db/supabase-emulation.sql`, `tests/db/harness.mjs` | Real Postgres 17 (PGlite, WASM, in process, no network service). Roles `anon`, `authenticated` (no `service_role`: D11, D17). Default privileges set to the worst case: ALL on new tables, functions and sequences to both roles, in every schema (hosted behaviour outside `public` is unverified, v1 review P1-5), so a forgotten REVOKE fails here. `auth.uid()`, `auth.jwt()`, `auth.role()` read the same settings PostgREST sets; `auth.users`, `auth.sessions` (with `not_after`), `auth.mfa_factors`; `storage.buckets`, `storage.objects` (RLS on, `owner_id`), `storage.foldername()`; `extensions` schema with pgcrypto; hosted `search_path`. Applies every file in `supabase/migrations/` in order. `db.as(userId)`, `db.asAnon()`, `db.admin()`; `attempt()` never throws and returns `{ok, rows, error:{code,message}}`. About 1.2 s to boot. Ada's `supabase/tests/*` now use it too (her private stubs were deleted). |
| Real concurrency | `tests/db/pgserver.mjs`, `tests/db/concurrency.test.mjs` | PGlite has one connection. For two-connection races the suite starts a throwaway PostgreSQL 16 from the apt packages on a **unix socket** (no TCP), runs the emulation and migrations, and drives two `psql` sessions. If it cannot start, the tests report SKIPPED with the reason (not run, not passed). |
| PostgREST and Storage on real SQL | `tests/mocks/postgrest-pglite.mjs`, `tests/mocks/storage-pglite.mjs`, `startSupabaseMock({ db })` | The Supabase mock, when given a harness database, serves `/rest/v1` (tables, views, embeds, filters, order, count, insert, upsert, update, delete, RPC) and `/storage/v1` (upload, download, remove, list, signed URL) by running SQL as the caller's role with the caller's claims. RLS, grants, RPCs and storage policies are Ada's real ones, so e2e exercises the rules, not a copy of them. Users, sessions and TOTP factors from GoTrue are mirrored into `auth.*`, so `profiles` rows come from the real signup trigger. `/__mock/reset` empties app data and storage. `/__mock/storage/objects` reports what was really uploaded (format, EXIF, XMP, GPS). Off by default for the console site; `tests/local/run.mjs` turns it on for the main site (`QA_DB=0` forces the v1 approximation). |
| Why this, not hand-written table handlers | | Every v2 rule is SQL. A JS re-implementation would be a second copy that drifts and would pass while the SQL was wrong. The cost is a PostgREST subset (section 8 lists what is not implemented). |

Mock approximations to remember: PostgREST error bodies and statuses follow the documented SQLSTATE mapping but are not verified against the hosted API. A storage upload that RLS refuses answers 403 with statusCode `403` (hosted may use HTTP 400, unverified). A storage download RLS hides answers 404. File size and MIME limits are enforced from the bucket row. Nothing here proves the hosted project's default privileges.

## 2. Database tests (run by `npm test`, or `npm run test:db`)

All in `tests/db/` and `supabase/tests/`. Each row of the ADR section 2 table has its own group in `jobboard-rpc.test.mjs`.

### 2.1 Transition matrix (`jobboard-rpc.test.mjs`)

For every RPC: who may call it, from which states, what it becomes, and the fixed error for everything else.

| RPC | Allowed | Refused with |
|---|---|---|
| `create_chore` | any member; open, or assigned with a member assignee; client `p_id` replay returns the same row | `not_found` (non-member, other household), `bad_input` (title, category, severity, repeat rule, assignee outside household, another household's `p_id`), `limit_reached` (500 active). Repeat ranges: `month` 1, 3, 6, 12 and `week` 1, 52 and `day` 1, 365 accepted; `month` 13, `week` 53, `day` 366, 0 refused |
| `update_chore` | creator or assignee, active only | `not_allowed`, `bad_state` (done and terminal), `bad_input` |
| `claim_chore` | any member, active and unassigned | `bad_state` (assigned, done, terminal; the second of two claims) |
| `assign_chore` | creator or current assignee, active | `not_allowed`, `bad_state`, `bad_input` (assignee not a member) |
| `start_chore` | the assignee, from assigned or reopened | `not_allowed` (anyone else, including the creator), `bad_state` |
| `complete_chore` | the assignee, or any member when unassigned; needs an after-photo this caller uploaded for this chore | `not_allowed`, `photo_missing` (null, not uploaded, other chore's folder, uploaded by someone else, bad shape, traversal, another household's object), `bad_state`, `limit_reached` (11th photo) |
| `verify_chore` | any member **except the person who completed it**, from `done` | `not_allowed` (the doer, including a creator who did it), `bad_state` (every other state), `not_found` (left the household) |
| `reopen_chore` | same people, from `done`, with a reason 1 to 300 | `not_allowed`, `bad_input` (empty, spaces, 301, null), `bad_state` (**including `verified`: terminal in v2**) |
| `mark_needs_pro` | any member, from open, assigned, in progress, reopened | `bad_state` |
| `cancel_chore` | creator, any active state | `not_allowed`, `bad_state` |
| `add_chore_photo` | any member, active; `before` or `progress` only; retry returns the same photo id | `bad_input` (`after`, unknown kind), `photo_missing`, `bad_state`, `limit_reached` |

Cross-cutting, per RPC: another household's member, a signed-in user with no household and an unknown id all get the **same** `not_found` (P0002); anon cannot execute any function in `public`; each RPC is `security definer` with `search_path=""`; clients hold no insert, update or delete grant on `chores`. "Two claims at once": sequentially the second gets `bad_state`; truly concurrent in `concurrency.test.mjs` (exactly one winner, one `claimed` event). The row lock is also asserted in the helper's source.

Section 10 rules covered: the doer cannot verify or reopen; reopening `verified` is `bad_state`; a household of one auto-verifies on completion and a household of several does not, even when the creator completes; the event rows (below).

### 2.2 Events, `my_household`, `can_check` (`jobboard-events.test.mjs`)

- Clients cannot insert, update, delete or truncate `chore_events`; outsiders and anon read nothing.
- Each transition writes exactly one event with the actor (`created` with the assignee, `claimed`, `assigned`, `unassigned`, `started`, `needs_pro`, `done`, `reopened`, `verified`, `cancelled`); `update_chore`, photos and refused calls write none; **an auto-verify writes two** (`done`, `verified`); `leave_household` writes `unassigned` for each job it hands back.
- `my_household`: one row with exactly `household_id, name, timezone, my_role, my_display_name, member_count, has_chores`; no row for a user with no household; C never sees H1's name, size or chores flag; `has_chores` is true for any status; anon refused; security invoker.
- `chore_board.can_check`: true on `done` for everyone but the doer, false in every other state.

### 2.3 Invites (`jobboard-invites.test.mjs`, `concurrency.test.mjs`)

Format `XXXXX-XXXXX` Crockford; 7-day expiry; only a 32-byte hash stored; `code_hash` and `select *` refused to members; one live invite at a time; 10 per 24 h; refused at 8 members; non-member `create_invite` and `revoke_invite` are `not_found`. Redeem: normalisation (case, space, hyphen, O to 0, I and L to 1); used, expired, revoked and wrong codes are the **same** `{ok:false, error:"invalid_code"}`; malformed input never raises; **5 failures in 15 minutes lock the caller out even for the right code**, the failure rows are committed, another person is not locked, the lock lifts after the window; bad display names do not burn the code; `already_in_household` (other members, or any chore) leaves the code usable; an empty one-person household is deleted and the redeem continues; `household_full`. Atomic single use: two connections redeem one code at once, exactly one joins. No preview or lookup function exists (no code oracle). Leave and remove: active jobs return to the board, owner passes on, last member only without chores, `remove_member` owner only.

### 2.4 Band, timezone, repeats, fair share (`jobboard-board.test.mjs`)

- The board exposes `urgency_band`, `urgency_rank`, `is_overdue`, `can_check`; **no score column**, nothing stored.
- Floors: each of the five safety categories is at least **Soon** fresh, **Urgent** with severity high; an everyday job with severity high has no band; 80 is Urgent, 50 is Soon (boundary tested at exactly 50 and at 40); overdue and age caps (20 and 10); only active statuses get a band; sort order `urgency_rank`, `due_on` nulls last, `created_at`.
- "Today" is the household's timezone: a job due on Pago Pago's today is overdue in Kiritimati (25 hours ahead) and not in Pago Pago. Built from `now()` so the test does not depend on the date it runs.
- Repeats: one next job on done, same fields, `repeat_of`, original creator, due date after today in the household's timezone; a lapsed series does not spawn an overdue job; month-end drift (31 Jan to 28 Feb); reopen then complete again creates **no second** occurrence; a one-off creates none; unique index on `repeat_of`; cancelling ends the series.
- Fair share: counts only (`household_id, user_id, display_name, completed_30d`); done and verified count once; **reopen takes the count back**, completing again restores it; 31 days ago does not count, 29 does; cancelled and needs_pro never count; a member who left disappears; outsiders and anon see nothing.

### 2.5 Isolation, read-only clients, storage (`jobboard-isolation.test.mjs`, `roles.test.mjs`)

- Two-user RLS on every table and view: `households`, `household_members`, `household_invites` (column grant), `chores`, `chore_photos`, `chore_events`, `chore_board`, `household_fair_share`, `my_household`. Members see rows, another household and a user with none see none of H1's, anon is refused, direct id lookups from outside are empty (not an error).
- Contract: `authenticated` holds no insert, update, delete, truncate, references or trigger on any public relation; `anon` holds nothing on public relations, functions or sequences; every table has RLS on; every `security definer` function pins `search_path`; no RPC takes `created_by`, `completed_by`, `verified_by`, `uploaded_by`, a status or a role as an argument; the three views are `security_invoker`; no function body mentions a service key.
- Storage (`chore-photos`): private, 3 MB, webp and jpeg only; members upload into an **active** job of their household; other households, strangers and anon are refused; refused for another household's folder or chore id, a chore that does not exist, and `done`, `verified`, `cancelled` jobs; malformed paths (no prefix, upper case, traversal, wrong extension, extra folder, non-uuid) are refused with `42501`, not an error; read is members only; no update and no delete policy; a member who left loses access to the photos.
- v1 contracts T-ROLE-1 to T-ROLE-4, `session_is_live` (own live session, deleted, expired `not_after`, someone else's), `my_mfa_factors` (own only, no secret column), and the anon-execute allow-list (`roles.test.mjs`).
- Hardening: the `private` security definer functions that clients can execute directly must be the policy helpers only.

### 2.6 Mutation checks

Tests that cannot fail are not tests. `MIGRATIONS_DIR=<mutated copy> node --test ...` points the suite at a changed copy. Run so far: removing the `anon` revokes (caught by the anon-execute contract), removing the profiles role-lock trigger and the table revoke (six tests fail), removing `for update` from the chore lock helper (caught by the concurrency test and the source assertion). Repeat for each Vera finding that is fixed.

## 3. Mock self-tests

`tests/mocks/postgrest-pglite.test.mjs` (a toy schema, real supabase-js: RLS isolation, embeds, filters, order, count, upsert-free insert/update/delete, RPC with arrays and void, security_invoker view, storage upload/download/limits/signed URL, reset). `tests/mocks/postgrest-v2.test.mjs` (the real v2 schema end to end through supabase-js: household, invite, redeem, job, claim, photo, done, verify, events, fair share, direct writes refused, EXIF inspector). Not implemented in the PostgREST layer (answers 400 `PGRST100` with "mock:", never silently ignored): JSON path operators, range and overlap operators, full-text search, embedded-resource filters, GET rpc, `Prefer: tx=rollback`.

## 4. End-to-end journeys (Playwright, Chromium; desktop and 390 px phone project)

Setup per test: `/__mock/reset`, sign in through the UI or mint a session, `serviceWorkers: "block"` except the offline project. Two browser contexts (A and B) for the household journeys. The mock database is real, so assertions can also read `chore_events` and `/__mock/storage/objects`.

| Id | Journey | Must observe |
|---|---|---|
| J1 | Create household → invite → partner joins **by link** → add job with a before-photo → claim → done with after-photo → verify | A signs up, sees F1, starts "Our home", opens Household, makes an invite and sees the link and code once. B (second context) opens `/app/join/#code=...` signed out, sees F4, signs up, lands in F3 prefilled, joins, board shows A's job. B claims, marks done with a photo (job shows Done and "Looks good" is not offered to B). A verifies; board shows Checked; fair share shows B 1. History lists created, claimed, done, verified. The fragment is removed from the URL at once and not sent to the server (request log has no code) |
| J2 | Join **by typed code** | Same as J1 but B types the code in lower case with a space; same result. Wrong code shows `invalid_code` copy; the fifth wrong code shows the `too_many_attempts` copy and the correct code is then refused |
| J3 | Repeat | A creates a weekly job with a due date; B completes with a photo; the board now has the next occurrence (one, due after today, same title, assigned to B); A verifies and no second one appears; reopen-then-done on another job creates none |
| J4 | Reopen | A reopens B's done job with a reason; job shows Reopened with the reason; B can start and finish again; fair share for B drops to 0 then returns to 1 |
| J5 | Household of one | Creator completes alone: job goes straight to Checked, History shows done and verified |
| J6 | Doer cannot check | B (doer) sees no "Looks good" or "Reopen" on B's own done job; a forged RPC call from B's console is `not_allowed` |
| J7 | Misuse in the UI | Second claim on a stale screen shows the `bad_state` copy and refreshes; leaving as the last member with jobs shows the `not_allowed` copy; leave as a member returns to F1 |
| J8 | Offline | Context offline: board and job text open from the cache with the banner and "Last updated"; **every change control is `aria-disabled="true"` with the reason line (not `disabled`, not removed)**; activating one changes nothing and announces the offline line politely; photos show "Photos need a connection"; Copy link and Copy code still work; a sheet open when the connection drops keeps what was typed and photo; going back online shows "You're back online." once and the board refetches; no "Saved", "Added" or "will sync" text ever appears (assert the mock saw no write while offline) |
| J9 | Photo has no EXIF | The test builds a JPEG with an EXIF block carrying GPS tags, picks it with `setInputFiles`, uploads it through Add job and Mark done; `/__mock/storage/objects` reports `hasExif:false`, `hasXmp:false`, `hasGps:false`, `mime` webp or jpeg, long edge at most 1600, size under 3 MB; the original filename does not appear in the path (path is `household/{h}/chore/{c}/{uuid}.webp|jpg`). A non-image file and a 5 MB image are refused with the screen's copy |
| J10 | Photos by download only | The detail screen shows the photo from a `blob:` URL; no request to `/storage/v1/object/sign` is made; no `<img src>` points at the Supabase host (CSP `img-src 'self' data: blob:`); a non-member context gets "Couldn't load this photo" |
| J11 | Session and role edges | Signed-out visit to `/app/job/?id=` goes to login and back; signed-in with no household goes to `/app/start/` except `/app/account/`; sign-out clears `hl.data.*` and `hl.carry.invite`; a second user on the same browser never sees the first user's cached board |
| J12 | "Being updated" | Drop the v2 functions (admin SQL) and reload: U1 shows (PGRST202), nothing crashes |

Selectors rule: roles and accessible names first (`getByRole`), then `getByLabel`, `data-testid` only where there is no name (section 9).

## 5. Accessibility (every new screen and state)

axe via `@axe-core/playwright` with `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`, in light and dark, on: F1, F2, F3, F4, B1 (empty, one job, many jobs with urgent and soon tags, offline, error), B2 (open, More details open, errors), B3, B4 (each status: open, assigned, in progress, done as doer, done as checker, reopened, needs pro, verified, cancelled), B5, B6, B7, B8, B9, B10, G1 (alone, with partner, with a waiting invite, offline), G2, G3 (three variants), G4, A1, E1, U1. No `exclude()` without an issue link and owner. axe cannot judge the following, so each has an explicit assertion or a manual pass: focus never hidden behind the tab bar or an open sheet (2.4.11, scroll the focused control and compare rects), 44 px targets (2.5.8, `boundingBox` of every button and link on each screen), no drag-only action (2.5.7), a status never by colour alone (urgent and soon are words plus an icon), sheets and dialogs: focus in, trapped, Escape closes, focus returns to the opener, `aria-live` polite for toasts and "Job marked done", errors linked with `aria-describedby`, reduced motion (`prefers-reduced-motion: reduce` project: no transitions longer than 0.01 ms), photo alt text built from context ("After photo for: Fix running toilet, by Ben, 3 Dec"), the invite code is real text (selectable, readable by a screen reader) and Copy has a result announcement. Manual (not automatable here): VoiceOver on the installed iPhone app and TalkBack on Android through J1.

## 6. Phone layout

390 px project plus 320 px and 200% zoom reflow: no horizontal scroll on any screen; the board card, filters, Add job button, sheets and tab bar fit; sticky bars never cover the focused element or the last card (`scroll-padding-bottom`); safe-area insets; sheet at full height with the keyboard (visual viewport) keeps Save reachable; long titles, long names (40 chars) and 8 members wrap rather than clip. Screenshots are captured for review, not compared pixel by pixel.

## 7. Real-device checklist (iPhone and Android, owner's phones; G2 onwards)

Not run. Record results in the gate verdict. Items specific to v2: install, sign in, create a household; photo capture from the camera and from the library (EXIF orientation, large HEIC from the iPhone library, WebP fallback to JPEG on iOS Safari: the ADR says iOS does not encode WebP from a canvas); a portrait photo is upright after upload; the invite link opened from a messenger lands on the join page and the code is not lost after email confirmation in another browser context; copy to clipboard; airplane mode shows the cached board and disabled changes; 2 phones at once claiming the same job; the photo viewer; VoiceOver and TalkBack passes; text size at the largest setting.

## 8. Findings and open questions so far

Findings from this wave (details and owners in the Handoff): F-1 `public.chore_events_id_seq` is executable and usable by `anon` (the table was revoked but not its identity sequence). Low severity; two tests fail on it (`roles.test.mjs` contract and `jobboard-isolation.test.mjs` read-only contract) and stay failing until fixed. F-2 hardening only: `private.handle_new_user()` can be called by `authenticated` under worst-case default privileges (Postgres refuses to run it outside a trigger; allow-listed in the test, tracked as v1 P1-5).

Open questions: Q-QA-1 (Theo): should the next occurrence of a repeating job get a `created` event? ADR section 10 is silent; the current code writes none, and the test asserts only the completed job's events. Q-QA-2 (Juno, Theo): the ADR says `create_chore` has a `p_id`; the migration signature is `(p_household_id, p_title, p_id default null, ...)`, so named-argument calls only: the data layer must always use named arguments (it does today). Q-QA-3 (Vera): do hosted default privileges grant execute outside `public`? Dev-project query in section 10.

## 8a. Status of the e2e specs (2026-12-09)

Files: `tests/e2e/main/v2-journeys.spec.mjs` (J1 to J7, J11, the invite-link sign-up edge, the status-region note), `tests/e2e/main/v2-offline-photos.spec.mjs` (J8 offline, J9 photo privacy, J10 download and blob:, J12 not deployed, Remove member), helpers in `tests/e2e/helpers/v2.mjs`, static checks in `tests/security/v2-static.test.mjs`.

How to run (own ports, so it can sit beside another agent's run):

```
QA_PORT_OFFSET=100 QA_SCRATCH=<own scratch dir> NETLIFY_BIN=$PWD/node_modules/.bin/netlify SITE=main \
  npx playwright test -c tests/playwright.config.mjs tests/e2e/main/v2-journeys.spec.mjs tests/e2e/main/v2-offline-photos.spec.mjs
```

`QA_PORT_OFFSET` shifts 8888, 54321, 54331 and 54332 by the same number (the runner, the mocks, the Playwright config and the helpers all read it). Without it everything is on the usual ports. Stop the run with Ctrl-C or let Playwright end it; check `ps` for a leftover `run.mjs` or `netlify dev` afterwards.

Decisions:

- **Status regions.** The DOM has several `role=status` elements (toast region, `#live-status`, banners, one in each first-run form, one in the invite sheet). The specs never ask for "the" status: they address a message by its text, or the toast region by id. So nothing needs exactly one, and it is not a finding against the app. One cosmetic point is recorded instead: `Last updated` appears twice on the offline board (banner and freshness row).
- **Remove member.** The group in `v2-offline-photos.spec.mjs` follows the flag in `household.mjs`. `QA_REMOVE_MEMBER=0` skips it, `QA_REMOVE_MEMBER=1` forces it. Skipped means not run, never passed. `tests/security/v2-static.test.mjs` fails while the flag is true (T-JB-P2-1).
- **Cancel invite has no alert** by design (flow spec 9: "needs no alert"); the spec asserts that no dialog opens and that the toast says "Invite cancelled.".
- **Offline** uses the service worker (this group only) so the app shell loads offline; the cache, the dimmed controls and their reason lines are asserted. Playwright treats `aria-disabled` as not actionable, so dimmed controls are activated with `force: true`, as a finger would.
- **Photos.** The fixture is a real Chromium canvas JPEG at 2400 x 1800 with Exif (GPS IFD), XMP and a GPS string added in Node; the helper fails if the fixture itself is not tagged (positive control). The stored object (via `/__mock/storage/objects`) must be WebP or JPEG, 1600 px or less on the long edge, 3 MB or less, with no Exif, XMP or GPS, and no filename in its path. The iOS Safari path (a canvas that cannot encode WebP) is exercised in Chromium by making `toBlob("image/webp")` return PNG. WebKit itself is not installed here (`/opt/pw-browsers` holds Chromium only), so a real WebKit run is **not run**.
- **Mock additions** (tests/ only): `POST /__mock/users` (a confirmed password user), `POST /__mock/sql` (admin SQL or re-run the v2 migrations, test setup only), image `width` and `height` in `/__mock/storage/objects`.

## 9. What the screens must expose (for Juno)

- Every actionable control is a real `button` or `a` with a stable visible name from the copy deck (tests use `getByRole("button", { name: "Mark done" })`), so renaming copy means updating the deck and the tests together.
- Landmarks: one `main`, the tab bar is `nav` with an accessible name, headings per screen (`h1` is the screen title).
- Sheets and alerts: `dialog` (or `role="dialog"` / `alertdialog`) with an accessible name; the Add job sheet's fields are labelled (Title, Room, Category, Due date, Repeat, Notes, Assign to).
- Offline: change controls carry `aria-disabled="true"` and `aria-describedby` pointing at the reason line; a single `role="status"` region for toasts and the offline or back-online messages.
- `data-testid` only for: the photo viewer image (`photo-viewer-img`), each job card (`job-card`, with `data-job-id`), each member row (`member-row`, with `data-user-id`), the urgency tag (`urgency-tag`, text Urgent or Soon), the invite code text (`invite-code`), the invite link text (`invite-link`), the fair-share count (`fair-share-count`), the build-time-free "last updated" text (`last-updated`).
- The job page stays `/app/job/?id=<uuid>`; the join page reads `#code=`, removes it with `history.replaceState`, and stores `hl.carry.invite` in `sessionStorage` only while it is needed.
- The photo preparer exposes no test hook; tests drive it through the file input (`input[type=file]`, labelled), so the file input must exist in the DOM even when styled as a button.
- Do not import anything from `tests/`. No `localhost` in committed config.

## 10. Checks to run on the hosted dev project (not run)

Owner runs in the SQL editor after the three migrations, dev project first; Quinn records the output. (1) `select has_function_privilege('anon', 'private.chore_for_update(uuid)', 'execute')` and the same for `authenticated` (answers Q-QA-3). (2) `select has_sequence_privilege('anon', 'public.chore_events_id_seq', 'usage')` (F-1). (3) `select column_name from information_schema.columns where table_schema = 'storage' and table_name = 'objects' and column_name = 'owner_id'` (expect one row; the photo checks depend on it). (4) `show server_version` (15 or higher, for security_invoker views). (5) A real upload and download through the app as two accounts in two households, to confirm what status the Storage API returns for a refused upload (the mock assumes 403).

## 11. Gate

V2 G2-style verdict will be given only with: the database suite green (`npm test`, which now includes `supabase/tests/`), the concurrency tests actually run (not skipped), J1 to J12 green on desktop and 390 px, axe clean on every screen and state in section 5, the dev-project checks in section 10 recorded, and the real-device pass. Until then: not given.

Verdict given 2026-12-09: see `docs/qa/v2-verdict.md` (pass on the automated gate after the E1 fix, N1 intermittent open; owed: WebKit/iOS, real devices, hosted dev-project checks, remove_member).
