# 0005 v2 household job board: write-through RPCs, a computed urgency band, invite codes without email, and a read-only offline cache

Status: proposed
Date: 2026-12-09, amended the same day for Wren's questions (§10) and Ada's migrations (§11), then for Vera's review `docs/security/v2-review-job-board.md` (JB-1, JB-3, §3.3). Author: software-architect (Theo). Needs: security-expert review (every `security definer` function, the storage policies, the CSP line), data-auth-engineer acceptance of the schema shape, owner acceptance.

## Context

Phase 2a ("v2") builds the household job board with **no new third-party key**: households, invites without email, chores with the status machine of [01 §2.1](../01-use-case-and-scoring.md), photo evidence, an urgency band, a fair-share count, and honest offline behaviour. Push, email, SMS, Cloudinary, photo AI, pros, quotes and payments are out of scope.

Constraints that bind every choice below:
- Static PWA on Netlify plus Netlify Functions, no other servers (D2); Supabase for data, auth and photos (D3).
- The browser and functions use only the publishable key; no secret or `service_role` key anywhere, no Edge Functions (D11, D17). RLS and single-purpose `security definer` RPCs do the work ([03 §11](../03-architecture.md) rules: `search_path = ''`, `auth.uid()` checked in the body, execute revoked from `public` and `anon`, allow and deny tests, security review).
- No build step (D2, [ADR 0003](0003-v1-scope-local-mocks.md)). The main-site CSP is `'self'` plus the exact Supabase host in `connect-src` (`netlify.toml`).
- The owner runs migrations by hand in the SQL editor, dev project first (D19), then production. The Supabase production project holds test accounts only until Pro (D21).
- Facts checked for this ADR: iOS Safari does not encode WebP from a canvas in 2026; `toBlob(cb, "image/webp")` returns PNG there ([caniuse: toBlob webp](https://caniuse.com/mdn-api_htmlcanvaselement_toblob_type_parameter_webp), fetched 2026-12-09). Everything else cites the docs above.

## Decision

### 1. Data model (v2 subset of 03 §7)

We will create these tables, all with RLS on. Clients get **`select` only**; every insert, update and delete goes through the RPCs in §2 and §5. No table gets a client `delete` grant in v2.

| Table | Columns (v2) | Notes |
|---|---|---|
| `households` | `id uuid pk`, `name text` (1–60), `timezone text` (IANA, default `'UTC'`, validated against `pg_timezone_names`), `created_by uuid → auth.users on delete set null`, `created_at` | Timezone comes from the creator's browser (`Intl.DateTimeFormat().resolvedOptions().timeZone`). It decides "today" for due dates and repeats. |
| `household_members` | `household_id → households on delete cascade`, `user_id → auth.users on delete cascade`, `role` (`owner`, `member`), `display_name text` (1–40), `joined_at`; pk `(household_id, user_id)`; **unique `(user_id)` in v2** | Many-to-many shape kept; the unique index enforces one household per user and can be dropped later. `display_name` lives here because `profiles` is own-row only. All members have equal rights in v2; `owner` only marks who inherits on leave. Max 8 members. |
| `household_invites` | `id`, `household_id → households on delete cascade`, `code_hash bytea` (unique), `created_by`, `created_at`, `expires_at` (= `created_at + 7 days`), `used_by`, `used_at`, `revoked_at` | Members may select every column **except `code_hash`** (column grant). The plaintext code is never stored. |
| `private.invite_attempts` | `user_id`, `attempted_at` | Not exposed. Failed redeems only (§5). |
| `chores` | `id uuid pk` (client may supply), `household_id → households on delete cascade`, `title text` (1–120), `notes text` (≤ 1000), `room text` (≤ 40, free text), `category text` (§1a), `severity text` (`low`, `normal`, `high`; default `normal`), `status chore_status` (§2), `due_on date` (nullable), `repeat_unit text` (`day`, `week`, `month`, nullable), `repeat_every smallint` (nullable; `day` 1–365, `week` 1–52, `month` 1–12), `repeat_of uuid → chores` (unique, nullable), `created_by`, `assignee_id`, `completed_by`, `completed_at`, `completion_note text` (≤ 500), `verified_by`, `verified_at`, `reopen_reason text` (1–300), `reopened_at`, `cancelled_at`, `created_at`, `updated_at` | User columns reference `auth.users on delete set null`; membership of `assignee_id` is enforced in the RPCs. Checks: `repeat_unit` and `repeat_every` both null or both set, with the per-unit range; a repeat needs `due_on`. |
| `chore_events` | `id bigint identity pk`, `chore_id → chores on delete cascade`, `household_id`, `actor_id → auth.users on delete set null`, `event` (`created`, `claimed`, `assigned`, `unassigned`, `started`, `done`, `verified`, `reopened`, `needs_pro`, `cancelled`), `assignee_id` (set for `created`, `claimed`, `assigned`), `created_at` | Added by §10 Q5. Written **only** inside the RPCs (one insert per transition); members select; no free text (the reopen reason stays on `chores`). |
| `chore_photos` | `id`, `chore_id → chores on delete cascade`, `household_id` (denormalised, must equal the chore's), `kind` (`before`, `after`, `progress`), `storage_path text` (unique), `uploaded_by`, `created_at` | Max 10 photos per chore. `receipt` and `pro_completion` from 03 §7 come back with pros. |

Left out of v2: `quotes`, `jobs`, `pros`, `reminders`, `notification_prefs`, a general `audit_events` (v2 has only `chore_events`), and the columns `chores.trade` and a stored `chores.urgency_band` (§3 computes it).

**Due date is a `date` plus the household's timezone, not a `timestamptz`.** Household jobs are due on a day. A date avoids "due 23:59 local" arithmetic that drifts by an hour across daylight-saving changes, and makes repeats exact (`due_on + 7`).

**Repeat rule format:** two columns, `repeat_unit` and `repeat_every`. None = both null. Daily = `day, 1`. Weekly = `week, 1`. Monthly = `month, 1`; every 3, 6 or 12 months = `month, 3|6|12`. Every N days = `day, N`; every N weeks = `week, N`. Month steps use Postgres date arithmetic, so 31 January + 1 month = 28 February, and the series then stays on the 28th (accepted drift, noted for Wren).

**1a. Categories** (text plus a check constraint, so the list can change without an enum migration; labels are Wren's):
- Safety (01 §3.1, 40 points): `gas`, `electrical_hazard`, `water_leak_active`, `smoke_co_detector`, `broken_lock`.
- Damage spreads (20 points): `leak`, `roof`, `gutter`, `mold`, and `water_leak_active` (an active leak spreads damage too; a deliberate v2 reading of 01).
- Everyday: `plumbing`, `electrical`, `appliance`, `heating_cooling`, `walls_paint`, `floors`, `doors_windows`, `yard_garden`, `cleaning`, `pests`, `other` (default).

### 2. Status transitions: one `security definer` RPC per action

Enum `chore_status`: `open`, `assigned`, `in_progress`, `done`, `verified`, `reopened`, `needs_pro`, `cancelled`. "Claimed" is `assigned` with `assignee_id = caller`. Terminal: `verified`, `cancelled`.

"Creator" below means `created_by`; if the creator has left the household, any member acts as creator. "Checker" means any current member **except `completed_by`** (§10 Q1). "Active" means `open`, `assigned`, `in_progress`, `reopened` or `needs_pro`.

| RPC | Who | From | To and side effects |
|---|---|---|---|
| `create_chore(p_id, p_household_id, p_title, p_notes, p_room, p_category, p_severity, p_due_on, p_repeat_unit, p_repeat_every, p_assignee_id)` | any member | — | `open`, or `assigned` if an assignee (any member, self included) is given. Refused past 500 active chores per household. |
| `update_chore(p_id, …same detail fields…)` | creator or assignee | active | details only; never status or people |
| `claim_chore(p_id)` | any member | active with `assignee_id` null | `assigned`, assignee = caller |
| `assign_chore(p_id, p_assignee_id)` | creator or current assignee | active | assignee set → `assigned`; null → `open` |
| `start_chore(p_id)` | assignee | `assigned`, `reopened` | `in_progress` |
| `complete_chore(p_id, p_photo_path, p_note)` | assignee, or any member when unassigned | active | `done`; inserts the `after` photo row (path checked, §6); sets `completed_by/at`, assignee = caller if null. If the caller is the **only** current member, goes straight to `verified` (nobody else can check). Otherwise it stays `done` for a checker, even when the caller created it. Creates the next occurrence (§4). |
| `verify_chore(p_id)` | checker | `done` | `verified`, `verified_by/at` |
| `reopen_chore(p_id, p_reason)` | checker | `done` (never from `verified`, §10 Q4) | `reopened`; keeps the assignee and the photos; clears `completed_by/at`; sets `reopen_reason`, `reopened_at` |
| `mark_needs_pro(p_id)` | any member | `open`, `assigned`, `in_progress`, `reopened` | `needs_pro` (UI shows "Pro Match is coming") |
| `cancel_chore(p_id)` | creator | active | `cancelled`, `cancelled_at`; ends a repeat series |
| `add_chore_photo(p_id, p_kind, p_photo_path)` | any member | active | inserts a `before` or `progress` row (`after` only through `complete_chore`) |

Every RPC: `security definer`, `set search_path = ''`, schema-qualified names, `auth.uid()` required, membership checked in the body, `select … for update` on the chore row before checking its status (two people tapping Claim at once: the second gets `bad_state`), `updated_at = now()`. Execute revoked from `public` and `anon`, granted to `authenticated`. Errors are raised with a fixed message the client maps to copy: `not_found` (also used for "not your household", so there is no existence oracle), `not_allowed`, `bad_state`, `bad_input`, `photo_missing`, `limit_reached`.

**Why RPCs and not a trigger on direct updates.** With a trigger, clients keep `update` on `chores` and a trigger compares `OLD` and `NEW` to guess which transition was meant, then polices every other column per transition. That is a hidden rule set that grows with each column, and side effects (the next repeat, the after-photo row) would happen inside a trigger nobody sees from the client. One RPC per action is an explicit contract: one name, typed arguments, one test file of allow and deny cases, and no client path to a state the table didn't intend. The cost is eleven chore RPCs for Vera to review; they share one private helper (`private.chore_for_update(p_id)` returning the locked row after the membership check) so the risky part is written once.

### 3. Urgency band: computed at read time in a view

We will compute the band in Postgres, at read time, in a view **`public.chore_board`** created `with (security_invoker = true)`, so the caller's RLS applies. It returns every `chores` column plus `urgency_band` (`'urgent'`, `'soon'` or null), `urgency_rank` (0 urgent, 1 soon, 2 none; PostgREST can't order by an expression), `is_overdue`, and `can_check` (`status = 'done' and completed_by is distinct from auth.uid()`, §10 Q1). The score itself is never a column. The arithmetic lives in one plain (invoker) SQL function `private.urgency_score(category, severity, due_on, created_at, today)`; nothing stores the score, so no cron is needed.

Inputs available now (01 §3.1, with "today" = `(now() at time zone households.timezone)::date`):
- Safety category: 40. Damage spreads (category in that set, or `severity = 'high'`): 20.
- Overdue: `least(20, 20 × days_overdue / 14)`, 0 when not overdue or no due date.
- Age: `least(10, 10 × days_since_created / 60)`.
- Reminder snoozes: not available in v2 (0).

Bands as 01: 80+ urgent, 50–79 soon. **Two v2 floors**, because without the reminder signal a fresh gas job would score 40 and show no band: a safety category is always at least **Soon**, and a safety category with `severity = 'high'` is **Urgent**. Only active statuses get a band. The board orders by `urgency_rank`, then `due_on` (nulls last), then `created_at`.

Fair share: a second invoker view, **`public.household_fair_share`** (`household_id`, `user_id`, `display_name`, `completed_30d`): per current member, chores with `completed_by` = them, status `done` or `verified`, `completed_at` in the last 30 days. Reopening clears `completed_by`, so a reopened job stops counting. Counts only.

### 4. Repeats: created on done, inside `complete_chore`

When a chore with a repeat rule moves to `done` (or straight to `verified` for a one-member household), the same transaction inserts the next chore: same household, title, notes, room, category, severity, repeat rule, `created_by` = the original creator, `repeat_of` = this chore's id, `due_on` = this `due_on` plus the step, repeated until it is after today in the household's timezone (a long-lapsed series doesn't spawn an already-overdue job). The assignee carries over if still a member (`assigned`), else `open`. The next occurrence gets one `created` event whose actor is the person who completed this one (decided by the orchestrator, Q-QA-1). The unique index on `repeat_of` makes it once only; a reopen and second completion of the same occurrence doesn't create another. Cancelling ends the series.

We create on **done, not verified**: the work happened, the next one is due regardless of when the creator gets round to verifying, and a creator who never verifies would otherwise stall the series.

### 5. Invites without email

- **Code:** 10 characters from Crockford base32 (`0–9 A–Z` minus `I L O U`), shown as `XXXXX-XXXXX`; 50 bits, generated in the database from the random bits of `gen_random_uuid()` (§11.2). Input is normalised (upper case, spaces and hyphens removed, `O→0`, `I/L→1`).
- **Stored:** `sha256(normalised code)` in `household_invites.code_hash`. An unsalted fast hash is enough for a 50-bit random, 7-day, single-use, attempt-limited code; the table can't be read for it anyway.
- **`create_invite(p_household_id) returns table(code text, expires_at timestamptz)`:** any member; revokes the household's other unused invites (one live invite at a time); max 10 per household per 24 hours (`limit_reached`); refused when the household has 8 members. The plaintext is returned once and never again: a lost code means a new invite.
- **`revoke_invite(p_household_id)`:** any member; revokes the live invite.
- **`redeem_invite(p_code text, p_display_name text) returns jsonb`.** It **returns** `{ "ok": true, "household_id", "household_name" }` or `{ "ok": false, "error": … }` instead of raising, so the failed-attempt row commits:
  - `too_many_attempts`: 5 or more failures by this user in the last 15 minutes (checked first; not recorded).
  - `invalid_code`: no match, expired, used or revoked, all the same answer; records an attempt.
  - `already_in_household`: the caller belongs to a household that has other members or any chore. If the caller's current household has **only them and no chores** (someone who clicked "Start a household" before the invite arrived), that household is deleted and the redeem continues.
  - `household_full`, `bad_input` (display name not 1–40).
  - On success, one atomic `update … set used_by, used_at where code_hash = … and used_at is null and revoked_at is null and expires_at > now() returning household_id`, then the member insert.
- **Link:** `https://hearthlist.netlify.app/app/join/#code=XXXXX-XXXXX`. The fragment never reaches Netlify, logs or `Referer`. The join page reads it, removes it at once with `history.replaceState`, and, if the person must sign up or log in first, carries it in `sessionStorage` key `hl.carry.invite` (cleared after redeem and on sign-out). If the email-confirmation link opens in another browser context, the carry is lost and the person types the code: the join page always offers manual entry. There is no preview RPC that names the household before redeem (it would be a code oracle); the household's name is shown after joining.
- **Household lifecycle RPCs** (same rules): `create_household(p_name, p_timezone, p_display_name)` (refused if already in one), `set_display_name(p_household_id, p_name)`, `leave_household(p_household_id)`, and owner-only `remove_member(p_household_id, p_user_id)` (§11.1). On leave or removal, **every live invite of the household is revoked** (JB-1: codes are shared inside the household, so a person who leaves or is removed must not be able to rejoin with one they saw), and the leaver's active chores are unassigned (back to `open`); if they were `owner`, the longest-standing member becomes `owner`. The **last member** may leave only if the household has no chores (then it is deleted); otherwise `not_allowed` ("Deleting a household comes later"). This means no Storage object is ever orphaned by SQL, which can't delete Storage objects.

### 6. Photos

- **In the browser, before upload:** `createImageBitmap(file, { imageOrientation: "from-image" })`, draw onto a canvas with the long edge at most **1600 px**, then `toBlob("image/webp", 0.8)`. If the result's `type` isn't `image/webp` (iOS Safari), re-encode with `toBlob("image/jpeg", 0.82)`. Re-encoding from pixels drops all EXIF, GPS included, on both paths. The original file is never uploaded.
- **Bucket:** `chore-photos`, private, `file_size_limit` 3 MB, `allowed_mime_types` `image/webp`, `image/jpeg`.
- **Upload caps in the storage upload policy (JB-3),** through a `security definer` helper that counts `storage.objects` in `chore-photos`: at most **12 objects per chore folder** (10 photo rows plus 2 retries) and at most **60 objects per uploader (`owner_id`) per 24 hours**. This bounds orphans per chore and bytes per account per day, deliberate or not. Before G4: a Supabase usage alert and the orphan sweep.
- **Path:** `household/{household_id}/chore/{chore_id}/{uuid}.webp` or `….jpg` (the extension follows the real type). The client creates the chore first (it may pass its own `p_id` from `crypto.randomUUID()`), uploads with `upsert: false`, then calls `add_chore_photo` or `complete_chore` with the path.
- **Storage policies:** select, for members of the household in segment 2. Insert, for members, only when segment 4 is a chore of that household in an active status. No update, no delete in v2. The RPCs re-check the path shape, that it is inside this chore's folder, and that the object exists in `storage.objects` uploaded by the caller (`owner_id`; Ada confirms the column name against the live schema).
- **Viewing: `download()` plus an object URL, not signed URLs.** The member's own client downloads the object through supabase-js (the session goes in a header, never in an image URL), turns it into `URL.createObjectURL(blob)`, and revokes it when the view closes. Photos load on the detail screen, not as board thumbnails, so list views stay light.
- **CSP:** `img-src 'self' data: blob:` is enough. **Don't add the Supabase host to `img-src`:** with `download()` no image loads from it, and `connect-src` already allows it. `blob:` also covers the local preview of the picked photo.
- **Deleting:** chores can't be deleted in v2, only cancelled; photos stay with the cancelled chore as history. A photo whose RPC call fails after upload stays as an orphan object (rare; a clean-up comes with account deletion, owner of that: Ada, before G4).

### 7. Offline: a read-only cache, writes refused

We will **not** build an outbox in v2. `site/app/js/core` has none, and an outbox here would have to replay a state machine against changes made by the other partner meanwhile (claimed twice, verified while offline), keep photo blobs in IndexedDB, and refresh tokens before replay. That is a lot of code for the one thing a household app must never do: claim something was saved when it wasn't.

- **Reads:** after each successful load, the app stores the board, members and fair-share rows (no photos) in `localStorage` under `hl.data.board.v1`, with the user id inside the value; a mismatch is ignored. The existing sign-out cleanup already clears `hl.data.*` (`site/app/js/core/session.mjs`). Offline, the board shows that copy with "Last updated {time}" and photos show a placeholder.
- **Writes:** while `navigator.onLine` is false, every action button is disabled with one clear line ("You're offline. You can look, but changes need a connection."). A write that fails mid-flight keeps the form's content and offers Try again. Nothing is queued.
- **Freshness:** refetch on load, on `visibilitychange` to visible, on `online`, and after every action. No Realtime in v2.
- **Service worker:** the new pages and modules join the precache; Supabase stays network-only (as now). `/app/join/` is network-only, like the auth pages.

This changes 03 §8 "Complete with evidence" (outbox replay) for v2; the outbox can come back with its own ADR.

### 8. Functions: none new

Everything above runs through supabase-js with the publishable key and the member's session: table reads under RLS, views with `security_invoker`, RPCs, and Storage. The existing `GET /api/public-config` already supplies the URL and key. **v2 adds no Netlify Function.** (`/api/notify` arrives with push, out of scope.)

### 9. Migration order (owner runs by hand, dev project first, then production)

Ada names the files; suggested, after `20261208120000`:
1. `20261209100000_households.sql`: `private.is_member`, `households`, `household_members`, `household_invites`, `private.invite_attempts`, RLS and grants, the household and invite RPCs.
2. `20261209100100_chores.sql`: `chore_status`, `chores`, `chore_photos`, RLS and grants, `private.chore_for_update`, `chore_events`, the chore RPCs, `private.urgency_score`, the views `chore_board`, `household_fair_share` and `my_household` (here because `has_chores` reads `chores`).
3. `20261209100200_chore_photos_storage.sql`: the bucket and its two storage policies, read and upload (needs `chores` for the active-status check).

Each is additive, idempotent where Postgres allows (`if not exists`, `create or replace`, `on conflict do nothing`), ends with a `raise notice`, and is followed by the `supabase/tests` run for it on the dev project. **Run all three on production before pushing the v2 front end to `main`**: auto-publish is on (D23), so a push goes live at once, and the v1 app doesn't touch the new tables, so running migrations first is harmless. The front end still shows a plain "Hearthlist is being updated" state if an RPC answers "function not found" (PostgREST `PGRST202`) or a table is missing (`42P01`).

### 10. Answers to Wren's questions (2026-12-09; `docs/design/flows/job-board.md` §16)

| Q | Decision | Impact on Ada's migrations |
|---|---|---|
| Q1 who checks | **Any current member except the person who completed it** (`completed_by`) may verify or reopen. Creator-only favours whoever adds the most jobs and stalls when the creator travels. Consequence: the creator's own completion no longer auto-verifies; it waits for the partner. Auto-verify only when the completer is the household's only member. | `verify_chore`, `reopen_chore`: replace the creator check with `completed_by is distinct from auth.uid()` plus membership. `complete_chore`: auto-verify only when member count = 1. `chore_board`: add `can_check`. |
| Q4 reopen from Checked | **No.** `verified` stays terminal in v2. A mis-tap is the cost; if real use shows it matters, a short undo window comes with its own change. | None (already so). Test: `reopen_chore` on `verified` → `bad_state`. |
| Q5 event log | **Yes, minimal:** `chore_events` (§1), written only by the transition RPCs, select-only for members. History can then show claims and hand-offs, which matter for fairness. No trigger, no client writes, no free text. | New table + RLS select (`private.is_member`) + index `(chore_id, created_at)`; one insert in each of `create_chore`, `claim_chore`, `assign_chore` (`assigned` or `unassigned`), `start_chore`, `complete_chore` (`done`, plus `verified` on auto-verify), `verify_chore`, `reopen_chore`, `mark_needs_pro`, `cancel_chore`. `leave_household` writes `unassigned` for each job it unassigns. Not for `update_chore` or photos. |
| Q6 month 3, 6, 12 | **Allowed.** Any `month` 1–12; `week` 1–52; `day` 1–365. | Replace the single 1–365 check with the per-unit check (§1). |
| "Get my household" | **A view, `public.my_household`** (`security_invoker = true`, so plain RLS): `household_id`, `name`, `timezone`, `my_role`, `my_display_name`, `member_count`, `has_chores` (any chore, any status). One row, or none before the first household. Members come from `household_members`, and "who may check each Done job" is `chore_board.can_check` per row, not on the household. No RPC needed: it only reads what RLS already lets the caller see. | New view, granted select to `authenticated`, revoked from `anon`. |

### 11. Reconciled with Ada's migrations (2026-12-09; `docs/api/data-job-board.md` §10)

All eight accepted. Where Ada's code and this ADR differ, the items below win.

1. **`remove_member(p_household_id, p_user_id)`, owner only: accepted. Needs owner acceptance** (it gives `owner` its first real power: one partner can remove the other). Rules: not for removing yourself (that is `leave_household`); the removed member's active jobs are unassigned exactly as on leave, with one `unassigned` event each; refused for a non-member target (`not_found`); revokes the household's live invites (JB-1). Without it, a partner who moved out keeps reading the household's jobs and photos.
   **One-way problem (Vera §3.3). Owner decision needed.** Only the `owner`, who is whoever created the household, can remove someone. So if the creator moves out without tapping Leave, the partner who stays can't remove them, and they keep reading the home's jobs and photos. (If the creator does leave, ownership already passes to the longest-standing member, §5.) Options, simplest first:
   - **(a) Recommended: any member may remove any other member.** It is one line: drop the owner check. It matches v2's "all members are equal" and needs no activity tracking. The cost is that either partner can remove the other. That person can be re-invited, sees "You're no longer in this household", and the remover can't act alone in secret, because `chore_events` keeps the history. Concurrent removals are safe: the row lock means the second caller is no longer a member and gets `not_found`.
   - (b) The owner may remove anyone, and any member may remove an owner who has made no `chore_events` entry for 30 days. This is fairer on paper, but it adds a rule people can't see, and reading isn't logged, so "inactive" is a guess.
   - (c) Owner-only, as built, plus a "hand over ownership" action. This doesn't help, because the person who moved out has to cooperate.
   Until the owner decides, the migration stays owner-only as Vera reviewed it. Choosing (a) is a one-line change for Ada plus a re-test.
2. **Invite code from `gen_random_uuid()` bytes: accepted.** Take the 50 bits only from the UUID's random positions, never the version or variant nibbles (a v4 UUID has 122 random bits).
3. **Required arguments first; `update_chore` requires `p_category` and `p_severity`: accepted.** Callers use named arguments, so order doesn't matter to them.
4. **Fair share is the 30-day view only: accepted** (as §3).
5. **Two storage policies, read and upload: accepted.** "Four" in my first §9 was wrong and is now fixed.
6. **`create_invite` open to any member; `leave_household` has no delete flag: accepted** (as §5).
7. **`private.is_member`: accepted.**
8. **`complete_chore` works from `needs_pro`: accepted** (`needs_pro` is active). Ways out of `needs_pro`: `assign_chore(null)` → `open`, `assign_chore(member)` → `assigned`, `claim_chore` when unassigned → `assigned`, `complete_chore`, `cancel_chore`.

**Who may do what. This is the single source; it corrects Ada's reading:**
- `update_chore` and `assign_chore`: the creator **or the current assignee**, or any member once the creator has left (§2 as written; a handoff by the assignee is part of sharing the load).
- `cancel_chore`: the creator, or any member once the creator has left.
- `verify_chore` and `reopen_chore`: any current member except `completed_by` (§10 Q1).
- `claim_chore`, `mark_needs_pro`, `create_chore`, `add_chore_photo`: any member. `start_chore`: the assignee. `complete_chore`: the assignee, or any member when unassigned.

## Consequences

- Easier: one rule for every write (call the RPC), so the client can't skip states, forge `completed_by` or attach a photo to another household's chore. Tests map one to one onto the transition table. No cron, no function, no new secret, no new CSP host.
- Easier: the band is always current, because it is computed on read from "today" in the household's timezone.
- Harder: one extra insert per transition for `chore_events` (§10 Q5); a household of one can't have its jobs checked by anyone else, so they auto-verify.
- Harder: eighteen `security definer` functions to review and keep consistent. Mitigated by one shared locking helper and a fixed error vocabulary. Any new chore field needs an RPC signature change, not just a column.
- Harder: offline, nobody can tick a job off in the garage with no signal. That is honest, and an outbox can be added later on top of the same RPCs (they are already safe to retry against a changed state: they answer `bad_state`).
- Riskier: the v2 urgency floors are a product heuristic, not research (01 says its weights are design choices to tune). The `redeem_invite` code is the only door into a household; it gets the strictest tests. Photos are downloaded in full on the detail screen (about 150–500 KB each after resizing); fine on mobile data at v2 volumes.
- Storage: Supabase Free storage is limited (check the current quota on the [pricing page](https://supabase.com/pricing) before G4; not re-verified for this ADR).

## Alternatives

- **Direct table writes guarded by RLS plus a validating trigger.** Fewer functions; rejected in §2 (implicit rules, hidden side effects).
- **One generic `chore_transition(id, action, args jsonb)`.** One function to review, but a big switch with loosely typed arguments; harder to grant, test and read. Rejected.
- **Urgency computed in the client.** No SQL, but two phones could disagree, and the future reminder cron needs the same number server-side. Rejected. **A stored `urgency_band` updated by cron:** needs Supabase Cron, which arrives with reminders. Deferred.
- **`due_at timestamptz`.** Rejected for the daylight-saving drift in repeats (§1).
- **Signed URLs in `<img src>`.** Needs the Supabase host in `img-src` and puts a bearer-like token in a URL that browser history and caches can keep. Rejected for members; pro access stays held (ADR 0002 §9 row c).
- **Always JPEG.** Simpler, but larger on Android. Kept as the fallback only.
- **An IndexedDB outbox.** Rejected for v2 (§7).
- **Repeats created on verify.** Rejected (§4).
- **Invite by email through Resend (03 §11).** Needs a key and a sending domain that don't exist yet (D30). The code-and-link design doesn't block adding email later; the same `redeem_invite` serves both.

## Sources

- [docs/01-use-case-and-scoring.md](../01-use-case-and-scoring.md) §2.1, §3.1; [docs/03-architecture.md](../03-architecture.md) §7, §8, §11; [docs/decisions.md](../decisions.md) D2, D3, D11, D17, D19, D21, D23, D30; [ADR 0002](0002-supabase-auth-and-roles.md) §9; [ADR 0003](0003-v1-scope-local-mocks.md).
- Supabase: [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [API keys](https://supabase.com/docs/guides/getting-started/api-keys) (via `knowledge/software-architect/docs/02-supabase-architecture.md`).
- [caniuse: canvas toBlob WebP](https://caniuse.com/mdn-api_htmlcanvaselement_toblob_type_parameter_webp) (fetched 2026-12-09).
- Not verified here: the `storage.objects.owner_id` column name, `security_invoker` views on the project's Postgres version (needs 15+; Supabase projects created in 2026 are on 15 or 17), the Free-plan storage quota.
