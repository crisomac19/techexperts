# data-job-board: households, invites, jobs, photos, fair share  (owner: data-auth-engineer)

Path / table: `public.households`, `household_members`, `household_invites`, `chores`, `chore_events`, `chore_photos`; views `my_household`, `chore_board`, `household_fair_share`; 18 RPCs; private Storage bucket `chore-photos`.
Auth: Supabase access token. Browser and functions use the **project URL and the publishable key only**; no secret key or `service_role` key exists. RLS and `security definer` RPCs decide everything.
Input: clients **read** tables and views and **write only through the RPCs** (sections 3 and 4). No client has insert, update or delete on any table.
Output: rows as stored (snake_case); RPCs return the updated row, an id, or a small JSON object.
Errors: section 5. Every database error is a fixed code in `message`; the browser maps it with `site/app/js/data/errors.mjs`.
Limits: 8 members per household, 500 active jobs, 10 photos per job, 3 MB per photo, 10 invites per household per day, 5 failed invite tries per user per 15 minutes.
Side effects: transitions write one `chore_events` row each; completing a repeating job creates its next occurrence; leaving or removal returns the person's unfinished jobs to the board.
Changed: 2026-12-09 first version. Shape: [ADR 0005](../adr/0005-v2-job-board.md) (proposed) including section 10. Migrations written, tested on PGlite (158 tests, section 9), **not yet run on a hosted Supabase project**.

## 1. Run order for the owner (SQL editor, dev project first, then production)

| Step | File | What it does |
|---|---|---|
| 0 | `supabase/migrations/20261208090000_profiles.sql` and the two after it | Already applied on production. **Still owed on the dev project** if not done. v2 does not depend on `profiles`, but the guard does. |
| 1 | `20261209100000_households.sql` | households, members (one household per user), invites, invite-attempt log, 7 RPCs |
| 2 | `20261209100100_chores.sql` | `chore_status`, chores, events, photos, 11 RPCs, urgency functions, 3 views |
| 3 | `20261209100200_chore_photos_storage.sql` | the private bucket and 2 storage policies |

Paste each file whole and run it. They are safe to run again (nothing is dropped or changed in existing tables, policies are recreated), and each prints `NOTICE` lines saying what it did. The editor runs a file as one transaction, so an error leaves nothing half-applied. Fix the error and run the file again.

Before step 1, check two facts (the files also stop with a clear message if they fail):
```sql
show server_version;   -- 15 or higher (views with security_invoker)
select column_name from information_schema.columns
 where table_schema = 'storage' and table_name = 'objects' and column_name = 'owner_id';   -- one row
```
If `owner_id` is missing, migration 2 prints a notice and `complete_chore` / `add_chore_photo` then check only that the object exists, not who uploaded it. Tell the developer.

**Production: run all three before the v2 front end is pushed to `main`** (auto-publish is on, D23). The v1 app does not touch the new objects, so running first is harmless. If the front end meets a project without the migrations, it gets `not_deployed` (PostgREST `PGRST202` or `42P01`).

**Do not** set any `super_admin` or edit `profiles` here; nothing in v2 touches them.

Checks after running on a project (copy into the editor; each should match):
```sql
select count(*) from pg_policies where schemaname = 'public' and tablename in
  ('households','household_members','household_invites','chores','chore_events','chore_photos');   -- 6
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'chore-photos'; -- public = false, 3145728
select count(*) from pg_policies where schemaname = 'storage' and policyname like 'chore-photos:%';  -- 2
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and prosecdef and not coalesce(proconfig::text like '%search_path=""%', false);  -- no rows
select has_function_privilege('anon', 'public.claim_chore(uuid)', 'execute');                         -- false
```
Then two sign-ins on the dev project (two real accounts) for the live two-user check (section 9, "Not verified").

## 2. Tables and views

All have RLS on. Clients hold `select` only.

| Object | Columns (beyond obvious keys) | Read rule |
|---|---|---|
| `households` | `name` (1-60), `timezone` (IANA), `created_by` | members |
| `household_members` | `role` (`owner`, `member`), `display_name` (1-40), `joined_at`; **unique `user_id`** (one household per user in v2: drop `household_members_user_id_key` to allow more) | members of the household |
| `household_invites` | `expires_at` (7 days), `used_by`, `used_at`, `revoked_at`; `code_hash` is a SHA-256 of the normalised code and **has no select grant** | members (hash column excluded: `select *` fails, list the columns) |
| `chores` | `title`, `notes`, `room`, `category`, `severity` (`low`, `normal`, `high`), `status`, `due_on` (date), `repeat_unit` + `repeat_every` (day 1-365, week 1-52, month 1-12; a repeat needs `due_on`), `repeat_of` (unique), `created_by`, `assignee_id`, `completed_by/at`, `completion_note`, `verified_by/at`, `reopen_reason`, `reopened_at`, `cancelled_at`, `created_at`, `updated_at` | members |
| `chore_events` | `event` (`created`, `claimed`, `assigned`, `unassigned`, `started`, `done`, `verified`, `reopened`, `needs_pro`, `cancelled`), `actor_id`, `assignee_id`, `created_at`; no free text | members |
| `chore_photos` | `kind` (`before`, `after`, `progress`), `storage_path` (unique, checked shape), `uploaded_by`; composite key to the chore so the household always matches | members |
| view `my_household` | `household_id, name, timezone, my_role, my_display_name, member_count, has_chores`; one row, or none before the first household | caller's own |
| view `chore_board` | every `chores` column plus `urgency_band` (`'urgent'`, `'soon'` or null), `urgency_rank` (0, 1, 2), `is_overdue`, `can_check` (`status = 'done'` and `completed_by` is not the caller). **The score is never exposed.** | members |
| view `household_fair_share` | `household_id, user_id, display_name, completed_30d`; every current member (0 included); done or verified in the last 30 days; counts only | members |

Categories: safety `gas`, `electrical_hazard`, `water_leak_active`, `smoke_co_detector`, `broken_lock`; spreads `leak`, `roof`, `gutter`, `mold`; everyday `plumbing`, `electrical`, `appliance`, `heating_cooling`, `walls_paint`, `floors`, `doors_windows`, `yard_garden`, `cleaning`, `pests`, `other` (default). Adding one is a one-line constraint change (Wren asks, Ada does).

Urgency (01 section 3.1): safety 40; spreads or high severity 20 (once); overdue 0-20 linearly over 14 days; age 0-10 over 60 days. 80+ urgent, 50-79 soon, plus two v2 floors: a safety category is at least `soon`, and safety with `severity = 'high'` is `urgent`. Only active jobs get a band. "Today" is the household's timezone.

Board order (the data layer does this): `urgency_rank`, then `due_on` (nulls last), then `created_at`.

## 3. Household and invite RPCs

All `security definer`, `search_path = ''`, `auth.uid()` required, execute for `authenticated` only (revoked from `public` and `anon`).

| RPC | Who | Result | Notes |
|---|---|---|---|
| `create_household(p_name, p_timezone, p_display_name)` | signed in | household id | caller becomes `owner`; `already_in_household` if they have one; timezone checked against `pg_timezone_names` |
| `set_display_name(p_household_id, p_name)` | member | nothing | own row only |
| `create_invite(p_household_id)` | member | one row `{code, expires_at}` | the **plain code is returned once**, `XXXXX-XXXXX` (10 characters, 50 bits); revokes the household's other live invites; `household_full` at 8 members; `limit_reached` past 10 in 24 h |
| `revoke_invite(p_household_id)` | member | nothing | revokes the live invite |
| `redeem_invite(p_code, p_display_name)` | signed in | JSON, **returned not raised** | `{ok:true, household_id, household_name}` or `{ok:false, error}`; see below |
| `leave_household(p_household_id)` | member | `{household_deleted, new_owner}` | unfinished jobs go back to the board (`unassigned` events); the only owner leaving hands the role to the longest-standing member; the **last member may leave only if there are no jobs** (then the household is deleted), else `not_allowed` |
| `remove_member(p_household_id, p_user_id)` | **owner** | nothing | **addition to ADR 0005**, see section 10 |

`redeem_invite` outcomes: `too_many_attempts` (+ `retry_after_seconds`; 5 failures in 15 minutes; checked first and not recorded), `bad_input` (display name; not recorded), `invalid_code` (**wrong, expired, used and revoked all look the same**; recorded), `household_full`, `already_in_household` (the caller is in a household with other members or any job; an **empty household of their own is deleted** and the redeem continues). Outcomes are returned, not raised, so the failed-attempt row commits (an exception would roll it back). The code is accepted in any case, with spaces or hyphens, `O` as `0`, `I` or `L` as `1`.

Invite link: `https://<main-host>/app/join/#code=XXXXX-XXXXX`. The fragment never reaches the server, logs or `Referer`.

## 4. Job RPCs

Each locks the chore row (`private.chore_for_update`: membership check, then `select ... for update`), so two people tapping at once get `bad_state` for the second. "Creator" is `created_by`, or any member once the creator has left. "Checker" is any current member **except `completed_by`**. Active = `open`, `assigned`, `in_progress`, `reopened`, `needs_pro`.

| RPC | Who | From | To and side effects | Event |
|---|---|---|---|---|
| `create_chore(p_household_id, p_title, p_id?, p_notes?, p_room?, p_category?, p_severity?, p_due_on?, p_repeat_unit?, p_repeat_every?, p_assignee_id?)` | member | none | `open`, or `assigned` with an assignee (a member). `p_id` makes a retry idempotent. `limit_reached` past 500 active | `created` |
| `update_chore(p_id, p_title, p_category, p_severity, p_notes?, p_room?, p_due_on?, p_repeat_unit?, p_repeat_every?)` | creator or assignee | active | details only, all fields replaced | none |
| `claim_chore(p_id)` | member | active, no assignee | `assigned` to caller | `claimed` |
| `assign_chore(p_id, p_assignee_id)` | creator or assignee | active | member given: `assigned`; null: `open` | `assigned` / `unassigned` |
| `start_chore(p_id)` | assignee | `assigned`, `reopened` | `in_progress` | `started` |
| `complete_chore(p_id, p_photo_path, p_note?)` | assignee, or any member if unassigned | active | `done`; adds the `after` photo row; sets `completed_by/at` (assignee = caller if none); **`verified` at once only if the household has one member**; creates the next occurrence of a repeating job | `done` (+ `verified`) |
| `verify_chore(p_id)` | checker | `done` | `verified` | `verified` |
| `reopen_chore(p_id, p_reason)` | checker | `done` only (**never `verified`**) | `reopened`; keeps assignee and photos; clears `completed_by/at`; reason 1-300 characters | `reopened` |
| `mark_needs_pro(p_id)` | member | `open`, `assigned`, `in_progress`, `reopened` | `needs_pro` | `needs_pro` |
| `cancel_chore(p_id)` | creator | active | `cancelled`; ends a repeat series | `cancelled` |
| `add_chore_photo(p_id, p_kind, p_photo_path)` | member | active | `before` or `progress` photo row; same path again returns the same id; `after` only via `complete_chore` | none |

Photo path rule (RPCs and Storage policy agree): `household/{household_id}/chore/{chore_id}/{uuid}.webp|.jpg`, lower-case uuids, inside **this** chore's folder, the object must exist in the bucket and (where Storage records it) be uploaded by the caller; otherwise `photo_missing`.

Repeats: created **on done** (not verify), once (`unique repeat_of`), same details and rule, `created_by` = original creator, assignee carried over, `due_on` = old due date stepped by the rule until it is after today in the household's timezone. A reopen and second completion makes no second one.

## 5. Errors

`error.message` is the code; PostgREST puts the SQLSTATE in `error.code`. Screens use `DataError.code` from the data layer.

| Code | SQLSTATE | Meaning, and what the screen does |
|---|---|---|
| `not_authenticated` | 28000 | no session; go to login |
| `not_found` | P0002 | missing **or not your household** (same answer on purpose); go back to the board |
| `not_allowed` | 42501 | you are a member but this action is not yours (for example checking your own completion); also RLS and Storage refusals |
| `bad_state` | P0001 | someone acted first or the status doesn't allow it; refresh the job |
| `bad_input` | 22023 | a value was refused (length, category, repeat range, date, unknown assignee) |
| `photo_missing` | P0001 | the photo object is not in Storage, is not yours, or is for another job; upload again |
| `limit_reached` | P0001 | 10 photos, 500 active jobs, or 10 invites a day |
| `already_in_household`, `household_full` | P0001 | `create_household` raises the first; `create_invite` raises the second; `redeem_invite` returns both |
| `not_deployed` (client) | PGRST202, 42P01 | migrations not run on this project: show "Hearthlist is being updated" |
| `network_error` (client) | none | offline or unreachable: v2 refuses writes offline |

## 6. Storage

- Bucket `chore-photos`: private, 3 MB, `image/webp` and `image/jpeg`.
- Policies on `storage.objects` (exactly two): **read** for members of the household in path segment 2; **upload** for members when segment 4 is a chore of that household and still active. **No update (so no upsert), no delete**: members cannot delete or replace photos in v2.
- Members **view with `download()` and an object URL**, not signed URLs (`createPhotoLoader` does this and revokes the URLs on close).
- **CSP for Nico:** `img-src 'self' data: blob:` (blob: is also the local preview of the picked photo). **Do not add the Supabase host to `img-src`.** `connect-src` already needs the exact host for supabase-js. No `createSignedUrl` is used anywhere.
- Orphans: if an upload succeeds and the RPC then fails, the object stays (no delete). Rare; clean-up comes with account deletion (mine, before G4). Photos of a household that has jobs can't be removed by SQL; v2 does not delete households that have jobs.
- Pros: no policy yet (pro access is still held, ADR 0002 section 9 row c).

## 7. Front-end data layer: `site/app/js/data/`

Every function takes a supabase-js client (publishable key + the member's session) first. Plain ES modules; `index.mjs` re-exports all. Errors are `DataError` with `.code` (section 5). Expected outcomes of `redeemInvite` are returned.

| Module | Exports |
|---|---|
| `errors.mjs` | `DataError`, `ERROR_CODES`, `toDataError`, `unwrap`, `callRpc`, `run` |
| `households.mjs` | `getMyHousehold`, `listMembers`, `createHousehold` (timezone from `browserTimezone()`), `setDisplayName`, `leaveHousehold`, `removeMember`, `browserTimezone` |
| `invites.mjs` | `createInvite`, `revokeInvite`, `listInvites`, `redeemInvite`, `inviteLink`, `readInviteFromHash`, `normalizeInviteCode`, `formatInviteCode` |
| `chores.mjs` | `listBoard`, `getChore`, `listEvents`, `createChore`, `updateChore`, `claimChore`, `assignChore`, `startChore`, `completeChore`, `verifyChore`, `reopenChore`, `markNeedsPro`, `cancelChore`, `groupBoard` (pure), `newChoreId`, `CATEGORIES`, `STATUSES`, `ACTIVE_STATUSES`, `SAFETY_CATEGORIES`, `REPEAT_UNITS`, `SEVERITIES` |
| `photos.mjs` | `uploadChorePhoto`, `addChorePhoto`, `attachPhoto`, `listChorePhotos`, `downloadPhoto`, `createPhotoLoader`, `buildPhotoPath`, `isPhotoPath`, `BUCKET`, `MAX_PHOTO_BYTES` |
| `fair-share.mjs` | `getFairShare` |
| `profile.mjs` | unchanged (v1) |

Photo flow for a screen: `createChore` (pass `id: newChoreId()` so a retry is safe) -> `attachPhoto({kind:'before'})`; to finish: `uploadChorePhoto` -> `completeChore(id, {photoPath, note})`. Resizing and re-encoding (long edge 1600 px, WebP, JPEG when the browser returns PNG) happens in the browser **before** these calls and is not in this layer.

Offline (ADR 0005 section 7): reads can come from the app's cache; every write function above will fail with `network_error`; the data layer queues nothing.

## 8. Harness needs (Quinn)

The test harness must emulate what Supabase provides and the migrations rely on. `supabase/tests/support/supabase-stubs.sql` is a working example (PGlite):
- Roles `anon` and `authenticated`; **default privileges granting execute on new functions in `public` (and `private`) to both**, as Supabase does. Without that, the revoke-from-anon tests cannot fail.
- `auth.users (id uuid)` and `auth.uid()` reading `request.jwt.claim.sub`. Each request runs `set local role authenticated` plus `set_config('request.jwt.claim.sub', <uuid>, true)` inside a transaction.
- `storage.buckets (id, name, public, file_size_limit, allowed_mime_types)` and `storage.objects (bucket_id, name, owner_id text default <sub>)` with RLS enabled and `select, insert, update, delete` granted to `authenticated`. Policies only use `bucket_id` and `name`; the RPCs read `owner_id`.
- `pg_timezone_names` (PGlite has it), `sha256()`, `gen_random_uuid()` and `uuid_send()` (core Postgres 15+). No `pgcrypto`, no `extensions` schema needed.
- Postgres 15+ for `security_invoker` views (PGlite 0.6 is 17).
- A JS mock of supabase-js is **not** enough for these tests: the rules live in SQL. A mock of the data layer's client can reuse `fakeClient` in `supabase/tests/data-layer.test.mjs`, which also checks every RPC name, argument name and selected column against the migrations.

## 9. Tests and what is verified

Run: `node --test supabase/tests/job-board.test.mjs supabase/tests/data-layer.test.mjs` (needs `@electric-sql/pglite`, already in `node_modules`).

- `job-board.test.mjs`, 141 tests on the real migration files: RLS on every table; every definer function pins `search_path`; anon cannot execute any RPC; no client write grants; two-household isolation for tables, views, events, photos and storage; every chore RPC answers `not_found` to another household (and to a missing id); the **transition matrix** (10 actions x 8 statuses); who may do what, including "the completer cannot check their own work" and "verified cannot be reopened"; invites (hash only stored, single use, expired / revoked / reused / wrong all identical, normalisation, brute force lock and recovery, full household, empty-household removal); repeats; urgency score and band boundaries and floors; timezone; fair share; storage path isolation (15 malformed or foreign paths), no object into a finished chore, bucket settings; event log; re-running the migrations.
- `data-layer.test.mjs`, 17 tests: contract with the migrations, invite helpers, error mapping, photo loader, board grouping.
- **Mutation checks** (each makes the suite fail): chore lock without membership check; storage upload without the active-chore check; failed attempts not recorded; hash column granted; anon revoke removed; completer allowed to verify. The suite also caught a real bug while I wrote it: `not (creator or assignee = uid)` is NULL when there is no assignee, so the guard let any member through on `assign_chore` and `update_chore`; fixed with `coalesce(..., false)`.
- **Not verified here** (needs a hosted project; owner or Quinn on the dev project): the real `auth` and `storage` schemas (owner_id name and type, whether the `postgres` role may read `storage.objects` from a definer function); `show server_version` is 15+; PostgREST role switching and the exact HTTP status of each error; `download()` through the real bucket policy; true concurrency (two simultaneous claims); a real `pg_timezone_names` list; the SQL editor accepting `create policy ... on storage.objects`. A pgTAP port for `supabase test db` is not written.

## 10. Where this differs from ADR 0005 (for Theo and the owner)

1. **`remove_member(p_household_id, p_user_id)` is added** (owner only). The ADR gives every member equal rights, which leaves no way to remove a partner who has moved out, and they would keep seeing the home's jobs and photos. One function, easy to drop.
2. **Invite code generator:** `gen_random_uuid()` bytes instead of `extensions.gen_random_bytes`. Same strength (50 bits, uniform), no `pgcrypto` dependency, runs the same in the test harness.
3. **Argument order** of `create_chore` and `update_chore`: required arguments first (PostgREST uses names, so callers are not affected). `update_chore` requires `p_category` and `p_severity` so a call cannot silently reset them.
4. **Fair share is the 30-day view only**, as the ADR says; the task brief's `fair_share(household, days)` RPC is not built.
5. **Storage policy count:** two (read, upload), as the ADR describes, not "four".
6. **`create_invite` is allowed to any member and `leave_household` takes no delete flag**, per the ADR; the brief's owner-only invite and `p_delete_if_last` are dropped.
7. `private.is_member` is the helper name (ADR and skill); no `private.is_household_member`.
8. `complete_chore` also works from `needs_pro` (ADR: "active"); `mark_needs_pro` has no way back except `assign_chore(null)` by the creator or assignee (reaches `open`).

Open points for the owner or Vera: Postgres version and `owner_id` (section 1); no photo delete means an orphaned object after a failed RPC; the last member with jobs cannot leave (deliberate until account deletion exists); `redeem_invite` is limited per user, not per IP, so many throw-away accounts could try more codes (Confirm email stays on; 50 bits with one live invite per household; Supabase Auth's CAPTCHA before launch limits sign-ups).
