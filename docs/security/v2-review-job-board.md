# Hearthlist v2: security review JB (Phase 2a, household job board), pass 1

Reviewer: security-expert (Vera). Date: 2026-12-09. Scope: Ada's three migrations and two test files, Nico's `netlify.toml` changes, Wren's join design and the photo-privacy copy line. Read against `docs/adr/0005-v2-job-board.md` (including §10 and §11, which landed in commit `dd176f0` during this review), `docs/api/data-job-board.md` and the v2 brief. Precedence: owner decisions (`docs/decisions.md`), then `docs/security/auth-and-console-review.md`, then this file.

Pass 2 (Juno's screens under `site/app/`) is §6: approved, provided JB-P2-1 is fixed before the push. I only read `join-carry.js`, `join/index.html` and the redeem path in `start.mjs`, enough to rule on Wren's design.

Nothing in this review edits a migration or app code. All probes ran on a scratch copy of the repo.

## 8. Final v2 security verdict (2026-12-09)

**Security review: approved for v2 (Phase 2a, household job board): the three migrations, the data layer, the `site/app` screens (Juno's final batch at `e20fd47`, `sw.js` 2.0.1), the root `netlify.toml` changes, and Iris's `safeNext` change. No veto is open.** The JB-1 veto was lifted in §7.1a.

Final pass on Juno's batch:
- **`loginUrl(location.pathname + location.search)`** still runs through `safeNext` before encoding, and the login page applies `safeNext` again on read. Only the five signed-in app pages (board, job, household, account, start) call it, never the callback, reset or join pages, so no one-time code can reach `next`. Their queries are `?id=` and `?join=1`; the invite code stays in `sessionStorage`.
- **Sign-out:** the new `dropBoardCache()` adds to the full `clearDeviceData`, which the auth module still runs on every `SIGNED_OUT` (`auth/index.js:17`). So the comment "the carried invite survives" holds only for the cold-start dead-session path. Either behaviour is safe.
- **No new sinks:** T-JB-P2-4 (the static scan) and T-JB-P2-1 (the flag) pass. User text, including the reopen reason, is still rendered as text nodes. Error copy no longer includes names. Announcements and the photo-picker error are fixed strings. A focus selector is built only from a database UUID.
- **`ENABLE_REMOVE_MEMBER = false`** (JB-P2-1 closed).
- **Verified:** `tests/auth/browser.test.mjs`, `supabase/tests/data-layer.test.mjs` and `tests/security/v2-static.test.mjs`: 51 of 51 pass. Quinn's final full pass runs in parallel and is the record for the whole suite.

| Finding | Status |
|---|---|
| JB-1 (high), JB-R1 (medium) | Fixed and verified (§7, §7.1a), veto lifted |
| JB-2, JB-3, JB-P2-1 (medium) | Fixed and verified |
| JB-4, JB-5, JB-6, JB-8, JB-9, JB-R2, JB-P2-2, F-3 | Fixed and verified (mutants caught) |
| JB-7 | Accepted, recorded in the API note §5 |
| JB-P2-3 (EXIF) | Test exists and passes on Chromium (`tests/e2e/main/v2-offline-photos.spec.mjs`). **Owed:** a WebKit run for the iOS JPEG fallback path |
| JB-P2-4 (`.netlify/` in the repo) | Folder gone; `tests/local/run.mjs` refuses to start if it reappears |
| JB-10, JB-11, JB-P2-5, JB-P2-6 | Info, noted |

**Owed before or right after the production push (owner, with Quinn and Nico):**
1. **T-JB-10 on the hosted dev project, before production:** `private` is not in the API's Exposed schemas; the photo RPCs succeed (so the definer can read `storage.objects`); a real two-account `download()` works (member allowed, non-member refused); turn `pg_graphql` off if it isn't used.
2. **T-JB-P2-5, after the deploy:** `curl -I https://hearthlist.netlify.app/app/join/` shows exactly one `Referrer-Policy: no-referrer`.
3. **The owner's decision on `remove_member`** (§3.3). Until then the UI flag stays `false`. If the owner drops it, Ada deletes the function (it is isolated and marked in SQL). If the owner accepts it, Theo resolves the one-direction point in ADR §11.1.
4. A WebKit run of the EXIF test (JB-P2-3).
5. The photo copy line (§3.6) may ship only after item 1 passes.

## 1. Verdict

**Veto on `remove_member` and `leave_household` as written (JB-1, high). Status: lifted on 2026-12-09 after JB-R1 was fixed and verified (§7.1a).** A removed member gets straight back in with any invite code they saw before removal. That defeats the one reason `remove_member` exists. The fix is one statement in `private.detach_member` plus a test. Once that lands, migration 1 is approved. Nothing else blocks.

| Piece | Owner | Result |
|---|---|---|
| `20261209100000_households.sql` | Ada | **Blocked by JB-1.** Approved once JB-1 is fixed and tested. JB-4 and JB-5 are low |
| `20261209100100_chores.sql` | Ada | **Security review: approved** for chores, events, photos rows, the 11 chore RPCs and the 3 views. JB-6 and JB-7 are low |
| `20261209100200_chore_photos_storage.sql` | Ada | **Approved, with JB-3 (medium) to fix before G4.** I recommend shipping the fix with v2: it's one helper and one policy clause |
| `supabase/tests/job-board.test.mjs`, `data-layer.test.mjs` | Ada, Quinn | **Not green in the repo: 140 of 158 pass (JB-2).** With the harness fixed: 158 of 158, and 13 of 15 of my mutants are caught (§4). Test gaps in JB-8 |
| Root `netlify.toml`: `/app/*` `img-src`, `/app/join/` Referrer-Policy | Nico | **Security review: approved** (§3.5) |
| Wren's join design (fragment, then `sessionStorage` `hl.carry.invite`) | Wren, Juno | **Approved** (§3.4). The front-end details are checked in pass 2 |
| Copy line "Only people in your household can see these photos." | Wren | **Cleared, with three conditions** (§3.6) |
| `remove_member` (Ada's addition, ADR §11.1) | Theo, owner | **Acceptable from a security view once JB-1 is fixed.** It still needs the owner's acceptance, because it changes the rights model (§3.3) |
| Invite design: 50 bits, unsalted SHA-256, 5 failures per 15 min per user | Ada, Theo | **Approved.** The per-user limit is enough (§3.1) |

## 2. Findings

| ID | Severity | Where | Exploit or risk | Fix | Owner |
|---|---|---|---|---|---|
| JB-1 | **high** | `20261209100000_households.sql:138-157` (`private.detach_member`), used by `remove_member` (371-384) and `leave_household` (335-367) | Removal deletes the membership row but **leaves the household's live invite valid**. Any member can create an invite and sees its plaintext. Example: B made the current invite, or saw it in the family chat. A removes B. B calls `redeem_invite` with that code and is a member again, reading every job and photo. **Reproduced** (probe V2-1: `{"ok":true,...}`, B reads the household again). The same applies after `leave_household` (V2-1b). The partner who "moved out" is exactly the person who has seen the code. | In `private.detach_member`, before the delete: `update public.household_invites set revoked_at = now() where household_id = p_household and used_at is null and revoked_at is null;`. Revoke **all** live invites, not just the removed member's, because codes are shared inside the household. Tests: (a) remove, then redeem the old code → `invalid_code`; (b) the same after leave; (c) the remaining members can make a new invite. Add the mutant "drop the revoke" to the list in §4. | data-auth-engineer (Ada); tests reviewed by qa-engineer (Quinn) |
| JB-2 | **medium** | `tests/db/supabase-emulation.sql:115`; `supabase/tests/job-board.test.mjs:915` | Commit `dd176f0` moved Ada's suites onto the shared emulation. Its `storage.objects.owner_id` has no default, but the real Storage API sets it from the caller's JWT. So every photo path answers `photo_missing`: in the repo, **12 tests fail and 6 are cancelled** (the whole two-household isolation suite is among the cancelled). The storage and photo deny coverage that the API note claims is **not running**. Separately, line 915 expects `anon` to get 42501 on `storage.objects`. Hosted Supabase (and now the emulation) grants `anon` table privileges there, so the real and safe answer is zero rows. That failing assertion **masked my storage-read mutant** until I corrected it. | Emulation: `owner_id text default nullif(current_setting('request.jwt.claim.sub', true), '')`, which mirrors what the Storage API writes. Line 915: assert zero rows for `anon` (probe V2-4). Then update the API note's "158 tests" claim from a real run. With both changes applied in my scratch copy: **158 of 158 pass**. | qa-engineer (Quinn) for the emulation; Ada for line 915 and the API note |
| JB-3 | **medium** | `20261209100200_chore_photos_storage.sql:31-35` (upload policy) | The upload policy only checks membership and an active chore. It sets **no count limit**, and an upload needs no RPC call. Any signed-up account can create its own household and a chore, then upload 3 MB objects without limit. It can then cancel the chore and repeat, because cancelled chores don't count toward the 500-active cap. **Reproduced** (V2-8: 75 of 75 objects stored, zero `chore_photos` rows). Impact: the project's storage quota fills up, uploads fail for every household (and it costs money on Pro). Sign-up is open on the live site today. The same mechanism is the "orphan object" risk: orphans are not only rare failures, they can be made on purpose. | In the upload policy, add a `security definer` helper (`search_path = ''`, execute for `authenticated` only) that counts `storage.objects` in `chore-photos`: (a) at most **12 objects per chore folder** (10 rows plus 2 retries), and (b) at most **60 objects per `owner_id` in 24 h**. That caps orphans per chore and the bytes per account per day. Tests: the 13th object in one folder is refused, and so is the 61st object in a day. Before G4, add a Supabase usage alert and the orphan sweep that comes with account deletion (ADR §6). | Ada; Theo to note the caps in ADR §6 |
| JB-4 | low | `20261209100000_households.sql:327` | A successful redeem deletes the caller's failure rows. Example: a user with 4 failures redeems a code from a second account's household, leaves, and starts again with a clean counter (V2-2: 4 → 0). The gain is small (it needs a real code each cycle, and a household gets 10 invites a day), but it's free to remove. | Drop the `delete from private.invite_attempts where user_id = v_uid` on success; let rows age out with the 1-day cleanup. | Ada |
| JB-5 | low | `20261209100000_households.sql:244` and `314-322` | Two concurrency gaps, found by reading the code (PGlite is one connection, so not reproduced). (a) `create_invite` doesn't lock the household. Two members creating an invite at once both revoke, then both insert: two live invites, and the 8-member cap can be overrun by one. (b) `redeem_invite` checks that the caller's own household is empty without locking it. If someone is joining that household at the same moment, deleting it cascades and silently removes the person who just joined (they were told `ok: true`). | Take `select ... from public.households where id = ... for update` first: in `create_invite` on `p_household_id`, and in `redeem_invite` on `v_mine` (before the emptiness checks) and on `v_hid` (before the member count). Add it to Quinn's concurrency tests (`tests/db/concurrency.test.mjs`). | Ada; Quinn for the test |
| JB-6 | low | `20261209100100_chores.sql:140-161` (`private.photo_object_ok`) | When `storage.objects.owner_id` is missing, the fallback silently drops the "uploaded by the caller" check. A member could then attach another member's object as their own after-photo (same household only). The dynamic SQL itself is safe: it uses only constant text and no input. | Fail closed: raise an exception in the `else` branch ("owner_id missing: stop and tell the developer") instead of creating a weaker function. Hosted projects have `owner_id`; the pre-flight check in API note §1 already asks the owner to confirm it. | Ada |
| JB-7 | low | `20261209100100_chores.sql:320-327` | `create_chore` with `p_id` set to an existing chore of **another** household answers `bad_input`, while a fresh id succeeds (V2-3). That's an existence oracle, but it only works for someone who already holds a 122-bit chore id. | Accept, or answer `not_found` when the existing row's household isn't the caller's. My preference: accept, and write it down in the API note §5. | Ada |
| JB-8 | low | `supabase/tests/job-board.test.mjs:366-376` and the hardening suite | Test gaps (the code is correct today). (a) **Expiry is never tested on its own.** The "expired" invite is also revoked by the later `revoke_invite` (that function has no expiry filter), so dropping `expires_at > now()` from `redeem_invite` survives the suite (my M8). (b) Nothing asserts `security_invoker = true` on `my_household`. Removing it survives (M3). It's harmless today only because the view filters on `auth.uid()` itself. (c) There's no rejoin-after-removal test (JB-1) and no upload-cap test (JB-3). | (a) Redeem the expired code **before** creating the revoked one, or make the expired invite in another household. (b) One hardening test: every view in `public` has `security_invoker=true` in `pg_class.reloptions`. (c) Covered by the JB-1 and JB-3 fixes. | Ada; Quinn reviews |
| JB-9 | info | `20261209100000_households.sql:345` | `leave_household` takes `for update` on the households row **before** checking membership, so any signed-in user can briefly lock any household they know the id of. The lock ends with the call. It isn't worth an exploit, but the order is backwards. | Check membership first, then lock. | Ada |
| JB-10 | info | hosted project (not testable here) | These are unverified against hosted Supabase, and each fails closed or needs an owner check: (a) whether the `postgres` definer can read `storage.objects` (if not, every photo RPC answers `photo_missing`, which fails closed); (b) `private` is not in the API's Exposed schemas; (c) if `pg_graphql` is on and unused, turn it off (it applies the same grants, so this is defence in depth only); (d) a real two-account `download()` check: member 200, non-member refused. | Run on the dev project after the migrations, before production. | owner with Quinn |
| JB-11 | info | `.claude/skills/privacy/SKILL.md:19`, `.claude/skills/supabase-data-auth/SKILL.md:34`; the v2 brief | The skills (and the v2 brief's CSP line) still say photos are served by **signed URLs**, and that the Supabase host goes in `img-src`. ADR 0005 §6 chose `download()` plus object URLs, with no host in `img-src`. That is the better choice (no bearer-like token in a URL), and I rule for the ADR. An agent following the skill would add signed URLs and widen the CSP. | Skills: "members view photos with `download()` and an object URL; signed URLs (about 15 min) only for a future pro-access case, with Vera's review". | agent-builder (Otto), owner approves |

## 3. Rulings

### 3.1 Invite design: approved

- **Code strength.** `private.new_invite_code()` takes 10 bytes from two `gen_random_uuid()` values (PG 13+ uses `pg_strong_random`). It skips bytes 6 and 8 (the version and variant), and 256 mod 32 = 0, so there is no bias. That gives 50 uniform bits, matching ADR §11.2.
- **Unsalted SHA-256: accepted.** A salt or slow hash protects against someone who can read `code_hash`, and only `postgres` can. That reader can already insert members directly, so they gain nothing by cracking a code. The column grant holds: a filter on `code_hash` and a whole-row reference are both refused with 42501 (V2-6). Condition: if a database dump or backup ever leaves the project, revoke all live invites.
- **The per-user limit is enough.** Every household has at most one live invite. With L live invites, each guess succeeds with probability L / 2^50. At 5 failures per 15 min, one account makes 480 guesses a day. Even with 10,000 live invites and 1,000 confirmed throwaway accounts guessing for 7 days, the chance of any hit is about 3 × 10^-5. The real cost to an attacker is getting confirmed accounts (Confirm email on, Google sign-in, Supabase Auth's sign-up limits), and CAPTCHA at G4 raises it again. A per-IP limit isn't possible in SQL (no IP reaches the RPC), and it isn't needed. For G4, add a monitoring query: failures per hour across all users, alerting above a threshold. JB-4 removes the one counter reset.
- **Returned, not raised: correct.** An exception would roll back the attempt row. All four refusals (wrong, expired, used, revoked) return the identical `invalid_code`. `household_full` and `already_in_household` appear only after a correct code, so they tell a guesser nothing a success wouldn't. Too-many-attempts is checked first and isn't recorded.
- **Auto-delete of the joiner's empty household: correct.** It runs only if the caller is the sole member and the household has no chores. Chores can't be deleted, so a household that ever had a chore never qualifies, and no Storage object can exist in its folder (uploads need an active chore). That leaves the race in JB-5(b).

### 3.2 The 18 `security definer` RPCs, the views and the grants

- **All 18 public RPCs** (7 household, 11 chore) and all 7 private definer helpers are `security definer` with `search_path = ''` and schema-qualified names. Each checks `auth.uid()`. Execute is revoked from `public` and `anon` and granted to `authenticated`. The non-definer private helpers have execute revoked from `authenticated` too. Ada's hardening tests assert this, and my mutants on RLS, `search_path` and the anon revoke were caught. Under the emulation's worst-case default privileges, `anon` can't read any table or view or call any RPC (V2-5).
- **Membership before anything else.** Every chore RPC goes through `private.chore_for_update`. It reads the household id, checks membership, then locks, so another household's chore and a missing id give the same `not_found`. The household RPCs do the same. The one exception is JB-7, and it needs a known id. Uncaught errors (a `p_repeat_every` overflow, a same-id race) can surface a raw Postgres message, but only about the caller's own input.
- **Who may do what** matches ADR §11. That includes `coalesce(...)` on the null-assignee check, which Ada's suite caught as a real bug. `acts_as_creator` treats a deleted creator (null `created_by`) as "creator has left". I agree with that.
- **Views:** `chore_board`, `household_fair_share` and `my_household` are all `security_invoker = true`. Select is revoked from `anon` and granted to `authenticated`. The score is never a column. JB-8(b) adds a test for the third view.
- **Tables:** clients have `select` only. There's no insert, update or delete grant or policy anywhere, and `chore_events` is written only by the definer helper.

### 3.3 `remove_member`: acceptable once JB-1 is fixed, and the owner must accept it

The function is correct: `not_found` for a non-member caller or target, `not_allowed` for a plain member, `bad_input` for removing yourself. The mutant without the owner check was caught. Two points go to the owner, through Theo (ADR §11.1):
1. It gives `owner`, which means whoever created the household, power over the other person. The flow spec never shows the word "owner", so the removed person can't tell why it happened.
2. It only works in one direction. If the person who **created** the household moves out, the one who stays can't remove them, and they keep reading the home's jobs and photos. Before real users, Theo should decide whether an owner who has left can be removed by any remaining member, or whether ownership can be handed over.

### 3.4 Join design (Wren): approved

- The code travels in the fragment, which browsers never send in a request or a `Referer`. `join-carry.js` is a plain blocking script, loaded from `'self'` before any module. It accepts only `[A-Za-z0-9 -]{1,40}`, stores the code in `sessionStorage` `hl.carry.invite`, and calls `history.replaceState` at once. The login and sign-up links carry only `next=/app/join/`, never the code. `core/session.mjs:15` clears the carry on sign-out. Redeem needs an explicit **Join household** tap (`start.mjs:87`); nothing auto-submits. Keep it that way: an auto-redeem would let anyone who sends a link pull a person with an empty household into theirs.
- **Accepted risk:** some browsers record the original URL, fragment included, in global history before `replaceState` runs (unverified per browser). The code is single-use and lives 7 days, and the messenger already holds the same link. Pass 2 checks that Juno clears the carry after a successful redeem.
- Because nothing names the household before joining, the success toast that names it, plus an easy **Leave**, is the joiner's only check. Wren's spec has both.

### 3.5 Headers (Nico): approved

- `/app/*` `img-src 'self' data: blob:`. The Supabase host is **not** in `img-src`, which is right for `download()`. `blob:` appears only in `img-src`, not in `script-src` or `worker-src`. `connect-src` keeps the exact project host and nothing wider.
- `Referrer-Policy: no-referrer` on `/app/join/` and `/app/join/*`. This is defence in depth: the fragment is never in a `Referer` anyway. Whether Netlify merges this with the `/*` value or replaces it, the result is safe either way (`no-referrer` is listed last, and either value is acceptable). No other header changed.

### 3.6 "Only people in your household can see these photos.": cleared, with conditions

It is true of the policies as written. Storage read and `chore_photos` rows require **current** membership, checked on every request. People who leave or are removed lose access on their next request. Photos aren't cached by the service worker or in `hl.data.*`. There is no pro policy. Conditions:
1. JB-1 is fixed first. Until then, a removed person can get back in.
2. JB-10(d) passes on the dev project (a real member downloads, a non-member is refused).
3. The line changes when pros get photo access (Pro Match). The Privacy Policy (privacy rule 8) must say that Hearthlist's operators can access stored data for support and security, before real users.

## 4. What I verified

- Read all three migrations line by line, ADR 0005 including §10 and §11 (the latter appeared mid-review in `dd176f0`), the API note, Wren's flow spec §5 and §8.3, `join/index.html`, `join-carry.js`, the redeem path of `start.mjs`, and `core/session.mjs`.
- `node --test supabase/tests/job-board.test.mjs supabase/tests/data-layer.test.mjs` in the repo: **140 pass, 12 fail, 6 cancelled** (JB-2). On a scratch copy with the emulation's `owner_id` default and line 915 corrected: **158 of 158**.
- My probes (`/tmp/claude-0/s/351589212989/scratchpad/vera-run/supabase/tests/vera-probes.test.mjs`, 9 tests): V2-1 and V2-1b reproduce JB-1; V2-2 shows JB-4; V2-3 shows JB-7; V2-4 shows the anon storage answer is zero rows; V2-5 confirms anon can't reach any of the 9 tables and views; V2-6 confirms `code_hash` can't be filtered on or reached through a row reference; V2-7 confirms `not_found` for a foreign leave; V2-8 reproduces JB-3.
- **Mutation probes** (`mutate.sh` in the same scratch folder, each one applied to the real migration text and run against `job-board.test.mjs`). Caught: `security_invoker` dropped from `chore_board` and from `household_fair_share`, the views granted to `anon`, the open storage read policy (caught only once line 915 was corrected), upload without membership, the revoked check in redeem, `create_chore` without the membership check, the `owner_id` check dropped, `remove_member` without the owner check, `complete_chore` without the path and object checks, `cancel_chore` open to anyone, the member cap raised, and the attempt limit raised. **Survived:** `my_household` without `security_invoker` (harmless today, JB-8b) and the expiry check dropped from redeem (JB-8a). Score: 13 of 15.
- Not verified (JB-10): anything that needs a hosted project, and true concurrency (JB-5).

## 5. Tests requested

| Test | Who |
|---|---|
| T-JB-1: remove, then redeem the old code → `invalid_code`; the same after leave; remaining members can make a new invite | Ada writes, Quinn reviews |
| T-JB-2: the suite green on the shared emulation, with the anon storage expectation as zero rows | Quinn, Ada |
| T-JB-3: the 13th object in one chore folder and the 61st object per user in 24 h are refused | Ada |
| T-JB-4: a success doesn't clear earlier failures | Ada |
| T-JB-5: two concurrent `create_invite` calls leave one live invite; a join into a household that is being auto-deleted doesn't lose the joiner | Quinn (`concurrency.test.mjs`) |
| T-JB-8: the expired code is refused on expiry alone; every `public` view is `security_invoker` | Ada |
| T-JB-10: hosted dev project: two-account `download()`, `private` not exposed, photo RPCs succeed (the definer can read `storage.objects`) | owner with Quinn |

## 6. Pass 2: Juno's screens (`site/app/`), 2026-12-09

Scope: the v2 screens, components, `lib/`, the data layer as the screens use it, `sw.js` and `join-carry.js`, on the working tree at `f42414f`. The JB-1 veto (§1) stands until I re-review Ada's fix on her handback. The current tree already answers `invalid_code` to the rejoin (§6.3), so her fix appears to be in progress.

### 6.1 Verdict

**Security review: approved for the v2 screens, on one condition: JB-P2-1 is fixed before the push to `main`.** No XSS sink, no signed URL, no inline code, and the invite code stays out of every server-visible place. Juno's eight claims check out except one: the Remove control is behind its flag, but **the flag is on**.

| Juno's claim | Result | Evidence |
|---|---|---|
| Photos only through `download()` and `blob:`; no signed URLs; no `<img>` pointing at Supabase | **Holds** | No `createSignedUrl` or `getPublicUrl` anywhere in `site/app`. Every `<img src>` is a `blob:` URL (`job.mjs:184,199`, `photo-picker.mjs:34`) or a constant. `downloadPhoto` refuses any path not matching the photo shape |
| `join-carry.js` strips `#code` before any module | **Holds** | It's a plain blocking `<script src>`, listed before the module in `join/index.html`, and calls `history.replaceState` at once |
| Code only in `sessionStorage` `hl.carry.invite`, cleared on sign-out | **Holds** | Cleared by `clearDeviceData` (`core/session.mjs:15`). That runs on our own sign-out and also on every `SIGNED_OUT` event (`auth/index.js:17`: other tabs, a dead session). Also cleared after a successful redeem and on `invalid_code` (`start.mjs:104,112`) |
| Redeem never auto-submits | **Holds** | Only the form's `submit` handler calls `redeemInvite` (`start.mjs:87`). A prefilled code only moves focus |
| Board cache `hl.data.board.v1`, cleared on sign-out | **Holds** | `board-cache.mjs:3`. The value carries the user id and is ignored for anyone else. `dropHousehold` empties it when `my_household` returns no row (left or removed). No photos, paths are only the photo rows' names |
| Remove behind `ENABLE_REMOVE_MEMBER` | **Does not hold as intended:** `household.mjs:23` is `true` | JB-P2-1 |
| No inline style or script | **Holds** | No `<script>` without `src`, no `style=`, no `<style>`, no `on*=` attribute in any `site/app` HTML. No `.style` or `cssText` writes in JS. The served CSP is exactly `default-src 'self'; script-src 'self'`… with `img-src 'self' data: blob:` (checked on the running local site) |
| `sw.js` VERSION 2.0.0; `/app/join/` never cached | **Holds** | `sw.js:5`. `/app/join/` is in `NEVER_CACHE` (network, offline page as fallback). Every other origin, Supabase included, and every non-GET request is passed through untouched |

### 6.2 XSS and output

- `core/dom.mjs` `h()` writes text only with `textContent`, and children are appended as nodes, so strings become text nodes. Any other key goes to `setAttribute`. The repo has **no** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` outside the vendored bundle.
- User text (titles, rooms, notes, names, reopen reasons, completion notes) reaches the page as text nodes or as `alt` and `aria-label` values. Attribute values can't execute. The only data-built `href` is `/app/job/?id=${encodeURIComponent(job.id)}` (`job-card.mjs:20`). No `src`, `href` or `on*` attribute takes free text.
- Error copy is fixed text mapped from codes. Server messages are never shown.

### 6.3 What I ran

- **e2e through the shipping client** (`/tmp/claude-0/s/351589212989/scratchpad/vera-e2e.mjs`): the vendored supabase-js 2.120.0 and `site/app/js/data`, against my own instance of Quinn's SQL-backed mock (real migrations on PGlite).
  - An XSS title is stored verbatim; rendering is the client's job, covered in §6.2.
  - A member downloads the photo as `image/jpeg`.
  - The outsider is refused on every path: download → `not_found`, signed URL refused, folder list empty, upload into the folder → `not_allowed`, `chore_board` and invites → zero rows.
  - `code_hash` → 42501.
  - A `text/html` upload → 415. Upsert over a partner's photo is refused, and a delete deletes nothing.
  - Remove, then redeem the old code → `invalid_code`.
- **`node tests/local/run.mjs main`** didn't start: another agent's run held port 8888, and I didn't stop it. I probed that running instance read-only instead. `/app/`, `/app/job/`, `/app/household/`, `/app/start/` and `/app/join/` all carry the expected CSP. `/app/join/` gets `Referrer-Policy: no-referrer` **alone**: netlify dev replaces the `/*` value rather than merging it. Production is still to be confirmed with `curl -I` after the deploy. `/api/public-config` returns only the URL and an `sb_publishable_` key.
- My runs created nothing in `.netlify/`: modification time and contents are unchanged (JB-P2-4 is about the folder that was already there).

### 6.4 Findings (pass 2)

| ID | Severity | Where | Exploit or risk | Fix | Owner |
|---|---|---|---|---|---|
| JB-P2-1 | **medium** | `site/app/js/pages/household.mjs:23` | `ENABLE_REMOVE_MEMBER = true`, so the Remove button ships to every owner. The owner hasn't accepted `remove_member` yet (§3.3), and the orchestrator recommends dropping it for v2. A UI flag isn't a control anyway: while the RPC exists in SQL, any owner can call it from the console. | Set it to `false` now. If the owner drops the feature, Ada removes `public.remove_member` in the migration (or a forward one) and Juno deletes the button code. If the owner accepts it, JB-1's fix and the §3.3 one-direction point must land first. | Juno (flag); Ada (SQL, depending on the decision); owner decides |
| JB-P2-2 | low | `site/app/js/data/photos.mjs` `downloadPhoto`; `tests/mocks/storage-pglite.mjs` | The client trusts the downloaded blob's type. Hosted Storage checks only the **declared** content type against `allowed_mime_types`; it doesn't sniff. So a member using a raw client can store any bytes as `image/jpeg`. Shown in `<img>`, that is harmless (no script runs in an image). The mock does sniff, and refused HTML bytes declared `image/jpeg`, so it is stricter than production. | Defence in depth: `downloadPhoto` returns `new Blob([data], { type })` only when `data.type` is `image/webp` or `image/jpeg`, and refuses otherwise. Never open a photo object URL as a top-level page (today nothing does). Quinn: note in the mock's README that its sniffing is stricter than Supabase. | Ada (data layer); Quinn (mock note) |
| JB-P2-3 | low | `site/app/js/lib/photo.mjs` | EXIF stripping is correct by construction. Only `photo.blob`, re-encoded from canvas pixels, is uploaded (`job-form.mjs:120,137`, `job-actions.mjs:91`, `job.mjs:218`), and the picker preview uses the processed blob too. The size caps hold: 1600 px long edge, 3 MB or less, refused otherwise. But **no test proves stripping in a real browser**. Separately, decoding an enormous image (a decompression bomb) can crash the tab before scaling; that only hurts the person who picked it. | Playwright on the phone profiles: pick a JPEG fixture with GPS and Exif, then assert with the mock's `inspectImage` that the stored object has no Exif, XMP or GPS. Do it once for the WebP path (Chromium) and once for the JPEG fallback (WebKit). Optionally refuse input files over 30 MB before decoding. | Quinn (test); Juno (optional cap) |
| JB-P2-4 | info | repo root `.netlify/` | A `.netlify/` folder from 2026-12-08 sits in the repo root. It's gitignored and holds a local `db/` data directory; the secret-pattern grep found nothing. That breaks the brief's rule ("don't create `.netlify/` inside the repo"), and a future `git add -f` or a non-git copy would carry it. | Delete it (the owner, or the agent that made it). Have `tests/local/run.mjs` refuse to start if `<repo>/.netlify` exists. | Quinn |
| JB-P2-5 | info | `site/app/js/lib/context.mjs`, ADR 0005 §7 | A removed member's device keeps the cached board until it next loads the household online (then `dropHousehold`) or signs out. That is accepted (ADR §7). It means "lose access" is immediate on the server, not on a phone that stays offline. | None for v2; worth one line in the Privacy Policy's device-storage paragraph. | Wren / owner (copy) |
| JB-P2-6 | info | root `netlify.toml` `Permissions-Policy: camera=()` on `/app/*` | It doesn't affect `<input type=file capture>`, which opens the system camera. If the app ever uses `getUserMedia`, the header has to become `camera=(self)`, with my review. | None now. | Nico |

### 6.5 Photo-privacy copy line

The line isn't in the build yet (no match in `site/app`). That is correct while §3.6's conditions are open. Add it only after JB-1 is re-approved and T-JB-10 has passed.

### 6.6 Tests requested (pass 2)

| Test | Who |
|---|---|
| T-JB-P2-1: a static check that `ENABLE_REMOVE_MEMBER` is `false` until the owner decides (or the code is gone) | Quinn |
| T-JB-P2-2: `downloadPhoto` refuses a blob whose type isn't `image/webp` or `image/jpeg` | Ada |
| T-JB-P2-3: Playwright GPS-tagged JPEG → stored object has no Exif, XMP or GPS (Chromium and WebKit) | Quinn |
| T-JB-P2-4: a static scan of `site/app/**`: no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `createSignedUrl`, `getPublicUrl`, inline `<script>`, `style=` or `on*=`, outside `vendor/` | Quinn |
| T-JB-P2-5: after deploy, `curl -I https://hearthlist.netlify.app/app/join/` shows exactly one `Referrer-Policy: no-referrer` | owner (with Nico) |

## 7. Re-review of Ada's fix batch and Iris's `safeNext` change, 2026-12-09

Scope: the diffs from `f42414f` to `44f7ebd` in the three migrations, `site/app/js/data/photos.mjs`, `site/app/js/auth/safe-next.js` and its console copy (byte-identical, checked with `cmp`), and the allow-list in `tests/db/jobboard-isolation.test.mjs`.

### 7.1 Verdict

**The JB-1 veto is not lifted yet.** Ada's fix is correct and well tested for the plain sequence: remove (or leave), then redeem the old code, now gets `invalid_code`. But on real Postgres I reproduced the same outcome through a race (JB-R1, below): a removed person who has a `create_invite` in flight at the moment of removal keeps that new code and walks back in. The fix is a lock plus a re-check, a few lines in total. **I lift the veto when JB-R1 lands with its two-connection test.** I'll sign that off from the diff and the test output; it doesn't need another full pass.

Everything else in the batch: **Security review: approved.**

| Item | Result |
|---|---|
| JB-1 `detach_member` revokes every live invite | **Approved** (code). Mutant "drop the revoke" caught by both T-JB-1 tests. Superseded for sign-off by JB-R1 |
| JB-5 lock order (households by id, then invites) in `create_invite`, `redeem_invite`; JB-9 in `leave_household` | **Approved.** `redeem_invite` locks both households with `ORDER BY id ... FOR UPDATE` (rows are locked in sorted order), then re-reads the invite under the lock. It also reads `v_mine` again after the lock, so the stale first read is harmless. No lock cycle with `remove_member`/`detach_member`, which take only chore, invite and member row locks. Quinn's concurrency tests ran on a real Postgres in `npm test` (not skipped) |
| JB-4 the counter is not reset on success | **Approved.** Mutant caught (T-JB-4) |
| `private.handle_new_user()` revoke (guarded) | **Approved.** Postgres checks EXECUTE on a trigger function only at `CREATE TRIGGER`. The sign-up and role tests stay green |
| Invite bits from random positions only | **Approved.** Comment change only; the code already skipped bytes 6 and 8 (§3.1) |
| JB-3 `private.upload_within_caps(text)` in the upload policy | **Approved** (§7.2). Mutants caught: the clause removed, the folder cap raised, the per-user cap raised |
| Grant of execute on that helper to `authenticated` | **Acceptable** (§7.2) |
| JB-6 fail closed without `owner_id` | **Approved.** The `raise` aborts the editor's single transaction, so "nothing was applied" is true |
| `chore_events_id_seq` revoke | **Approved** |
| JB-7 accepted as `bad_input` | **Accepted** (needs a known 122-bit id). Record it in the API note §5 |
| Repeat occurrence logs `created` | **Approved** (no free text; the actor is the completer) |
| JB-P2-2 `downloadPhoto` type check | **Approved.** Mutant caught (T-JB-P2-2) |
| Iris: `safeNext` refuses the five auth screens | **Security review: approved** (§7.3). Iris can mark auth done for this change |

### 7.1a JB-R1 sign-off (2026-12-09): veto lifted

**Security review: approved for JB-R1. The JB-1 veto on `remove_member` and `leave_household` is lifted.**

- **Diff** (working tree on top of `5b2fbe8`, `20261209100000_households.sql`): `private.detach_member` locks the household row as its first statement, and `create_invite` calls `private.is_member` again right after its household lock. Lock order stays households first, then invites. Under READ COMMITTED each plpgsql statement takes a fresh snapshot, so the re-check sees a committed leave or removal.
- **Quinn's `tests/db/concurrency.test.mjs` on real Postgres:** 7 of 7 pass, none skipped (JB-R1a, JB-R1b, JB-R2 included).
- **My race probe** (`/tmp/claude-0/s/351589212989/scratchpad/race/race.test.mjs`): removal during B's `create_invite` leaves no live invite, and B's code gives `invalid_code`. B's `create_invite` during B's own leave gives `not_found`. Both exploits are closed.
- **Mutants, run against the concurrency file through `MIGRATIONS_DIR`:** dropping the `detach_member` lock fails JB-R1a; dropping the re-check fails JB-R1b. Each half of the fix has its own test.
- **Still open, not security blockers:** the owner's decision on `remove_member` (§3.3), JB-P2-1 (the flag, the only red test), and the hosted checks T-JB-10 and T-JB-P2-5.

### 7.1b F-3 sign-off (2026-12-09)

**Security review: approved for F-3.** The guarded `revoke execute on function private.profiles_lock_columns() from public, anon, authenticated` in `do $hard$` closes a client-executable trigger function. The role lock still works, because Postgres checks execute rights on a trigger function only when the trigger is created, not when it fires. `tests/db/roles.test.mjs` passes 17 of 17 with the role-lock tests, and dropping the revoke fails F-3.

### 7.2 The caps helper and its grant

- `upload_within_caps` must be executable by `authenticated`, because the storage policy runs as the uploader. It is `security definer` with `search_path = ''`, takes one text argument, writes nothing and returns one boolean. It counts objects in **the folder named by the path being uploaded** and objects **owned by the caller** in the last 24 h.
- What a caller could learn by calling it directly: an object count, never names or content. And only through SQL, which clients can't run: `private` is not exposed (still owed in T-JB-10 on the hosted project). Through the policy, it's AND'ed with `is_member` and `chore_is_active_in`, so a non-member is refused whatever it returns.
- A malformed name makes the folder prefix null, so that count is 0 and the cap reads true. That's harmless, because `is_member(null)` is false. Path parts are UUID-validated and `starts_with` is literal, so there is no pattern injection.
- **Accepted limits:** the caps are soft under true concurrency (two uploads at once at 11 can both land, giving 13), which is fine for a quota. The per-user count has no `owner_id` index, so it scans the bucket's rows on every upload. That's fine at v2 volumes; revisit before G4 if uploads grow (info).

### 7.3 `safeNext` (Iris)

The new check runs **after** all the existing refusals (scheme, `//`, backslash, controls, encoded separators, dot segments). It compares the path part, without query or fragment, against five exact screens. So it can only **narrow** what is accepted; it can't widen the open-redirect surface (T-OAUTH-1 unchanged). Near-misses like `/app/login` (no slash) or `/app/login/index.html` still pass. They don't loop, because the target page receives no `next` and falls back to `/app/`. The mutant "drop the denylist line" is caught by `tests/auth/browser.test.mjs`. The console copy is byte-identical.

### 7.4 Findings (re-review)

| ID | Severity | Where | Exploit or risk | Fix | Owner |
|---|---|---|---|---|---|
| JB-R1 | **medium** (keeps the JB-1 veto) | `20261209100000_households.sql`: `private.detach_member` and `remove_member` take no household lock; `create_invite` checks membership **before** waiting for its lock and never re-checks after | **Reproduced on real Postgres with two connections** (probe `/tmp/claude-0/s/351589212989/scratchpad/race/race.test.mjs`). (a) B has a `create_invite` in flight; A runs `remove_member(B)`. The revoke can't see B's uncommitted invite, so afterwards B is not a member, one invite is live, and B redeems it: `{"ok": true}`. (b) The mirror case: B's `leave_household` holds the lock; B's `create_invite`, already past `is_member`, waits, then issues a code for a household B has left, and B rejoins with it. The window is milliseconds, but a removed partner can keep trying (10 invites a day), and the outcome is exactly JB-1's. | (1) `private.detach_member` starts with `perform 1 from public.households where id = p_household for update;` (so `remove_member` and `leave_household` both serialise with `create_invite`). (2) `create_invite` re-checks `private.is_member(p_household_id)` **after** taking the lock, raising `not_found`. (3) Add both orderings to `tests/db/concurrency.test.mjs`, as in my probe: after the race, no live invite and `redeem` gives `invalid_code`, or `create_invite` gives `not_found`. | Ada (SQL); Quinn (test) |
| JB-R2 | low | `tests/` | JB-9's ordering (membership before lock in `leave_household`) has no test: moving the check back after the lock survives the suite (my F8). | One test: a non-member's `leave_household` on another household returns `not_found` and doesn't block a concurrent member action on that household (two connections). | Quinn |
| JB-R3 | info | `site/app/js/pages/household.mjs:23` | `ENABLE_REMOVE_MEMBER` is still `true`. It's the only failing test in `npm test` (T-JB-P2-1). JB-P2-1 stands. | As JB-P2-1. | Juno |

### 7.5 What I ran

- `npm test`: **762 tests, 756 pass, 1 fail (T-JB-P2-1), 5 skipped.** The five skips are the owed hosted-project checks (P6-1, the amr shape, T-MFA-2, T-SESS-1, T-TOK-4), correctly marked not-run. This matches Ada's report, apart from the skips, which she didn't mention.
- Mutation round 2 on a fresh scratch copy of the current tree (`mutate2.sh`, output in `mutate2.out`, same scratch folder). Caught 7 of 8: the detach revoke, the cap clause (caught when re-run alone; the first combined run hit its timeout), the folder cap, the per-user cap, the counter reset, the download type check, and the `safeNext` denylist. Survived: JB-9's order (JB-R2).
- Race probes on a throwaway real Postgres (unix socket, Quinn's `pgserver.mjs`): both JB-R1 orderings reproduce.
