# data-pros: household ZIP and one saved pro per job  (owner: data-auth-engineer)

Path / table: `public.households.zip`, `public.chore_pros`, `private.pro_lookups` (private); view `my_household` (gains `zip`); 5 RPCs: `set_household_zip`, `save_chore_pro`, `remove_chore_pro`, `pro_search_begin`, `pro_details_begin`. Shape: [ADR 0006](../adr/0006-find-pros-nearby.md) section 4 (proposed). Builds on [data-job-board.md](data-job-board.md).
Auth: Supabase access token; publishable key only. No secret key, no `service_role`. RLS and `security definer` RPCs decide everything. The two `_begin` RPCs are called by the Netlify functions **as the caller** (`db.rpc(...)` with the caller's token), never with a privileged key.
Input: clients read `chore_pros` and write only through the RPCs. No client has insert, update or delete on any of these objects.
Output: `save_chore_pro` returns the `chore_pros` row; `set_household_zip` and `remove_chore_pro` return nothing; the two `_begin` RPCs return a JSON object (below).
Errors: ADR 0005 codes (see data-job-board.md section 5) for the raised ones; the `_begin` RPCs **return** their failures (section 3).
Limits: search 10 per user per hour and **15 per household per day**; saved-pro details 60 per user per day and **20 per household per day** (ADR 0006 section 2, with the household caps lowered from 30 and 100 by the orchestrator for the test-accounts phase, review FP-3: one household must not use up the project's Google daily cap of 30 per method; the household cap binds first, the user limits stay as a backstop). One saved pro per job. Place ID 1 to 512 characters of `A-Z a-z 0-9 _ -`.
Side effects: `save_chore_pro` and `remove_chore_pro` write one `chore_events` row each (`pro_saved`, `pro_removed`; actor only, **no place ID**); a `_begin` call that answers `ok:true` writes one row to `private.pro_lookups`.
Changed: 2026-12-10 first version (card P1). Migration written and tested on PGlite; **not yet run on a hosted Supabase project**.

## 1. What is stored, and what is not

Google's terms forbid saving business names, phones and ratings (ADR 0006 section 3). The database holds **only the place ID**, plus our own facts: who saved it and when. The ZIP is household-private: members read it; Google receives it inside the search text, from the function, with no user identity. `private.pro_lookups` holds only `(user_id, household_id, kind, at)`: no ZIP, no query, no place ID. Nothing here is logged with a ZIP or place ID by the database either (events carry the actor only).

## 2. Tables and the view

| Object | Columns | Read rule |
|---|---|---|
| `households.zip` | `text`, null until set; check `zip ~ '^[0-9]{5}$'` (US five digits only: no ZIP+4, street or coordinates) | members (the existing `households` select policy) |
| `chore_pros` | `chore_id` (pk, one pro per job), `household_id` (composite FK `(chore_id, household_id)` to `chores`, cascade), `place_id`, `saved_by` (null if the user is deleted), `saved_at` | members of the household |
| `private.pro_lookups` | `user_id`, `household_id` (both cascade), `kind` (`search` or `details`), `at`; no grants, RLS on, no sequence | nobody (the definer RPCs only) |
| view `my_household` | the seven v2 columns, then **`zip`** (last; still `security_invoker`) | caller's own |
| `chore_events.event` | adds `pro_saved`, `pro_removed` | members (existing policy) |

## 3. RPCs

All `security definer`, `search_path = ''`, `auth.uid()` required, execute for `authenticated` only (revoked from `public` and `anon`).

| RPC | Who | Job status | Result | Event |
|---|---|---|---|---|
| `set_household_zip(p_household_id, p_zip)` | any member (owner question 4, default) | any | nothing. `null` clears. A value that is not five digits (after trimming spaces) is `bad_input`; not your household is `not_found`. Last writer wins | none |
| `save_chore_pro(p_chore_id, p_place_id)` | any member | `needs_pro` only (else `bad_state`) | the `chore_pros` row. Inserts, or replaces the saved pro ("change" is a second save). The same place again is a no-op (no second event). Bad place ID shape or length is `bad_input` | `pro_saved` |
| `remove_chore_pro(p_chore_id)` | any member | active: `open`, `assigned`, `in_progress`, `reopened`, `needs_pro` (else `bad_state`) | nothing. No saved pro is `bad_state` | `pro_removed` |
| `pro_search_begin(p_chore_id)` | any member | `needs_pro` | `jsonb`, below | none |
| `pro_details_begin(p_chore_id)` | any member | any | `jsonb`, below | none |

Not your household and a missing id are both `not_found` (no existence oracle). `save_chore_pro` and `remove_chore_pro` lock the chore row first (`private.chore_for_update`), as every chore RPC does.

**The two `_begin` RPCs return, they do not raise**, so a recorded attempt commits (the same reason as `redeem_invite`). Check `ok`:

```
pro_search_begin  -> {"ok": true,  "zip": "94110"}
                  |  {"ok": false, "error": "not_found" | "bad_state" | "zip_missing" | "rate_limited", "retry_after_seconds": 1234}
pro_details_begin -> {"ok": true,  "place_id": "ChIJ..."}
                  |  {"ok": false, "error": "not_found" | "bad_state" | "rate_limited", "retry_after_seconds": 1234}
```

- `retry_after_seconds` appears only with `rate_limited`: seconds until the oldest counted lookup ages out of the window that is full (the longer wait when both the user and household windows are full). At least 1.
- `bad_state` for `pro_search_begin`: the job is not `needs_pro`. For `pro_details_begin`: no pro is saved.
- `zip_missing`: the household has no ZIP; the screen asks for it (`set_household_zip`).
- **The ZIP and the place ID always come from the database.** Neither RPC takes either as input, so a function cannot be made to search an arbitrary ZIP. **The place ID is different (FP-2):** `save_chore_pro` stores any well-formed ID a member sends, so a member can look up any place within the quotas; the ID comes from the database only in the sense that it is the one the household saved. The quotas, not the RPC, bound that.
- Only an `ok:true` answer is recorded; a refused or failed call is not, so a refusal does not extend the wait.
- Each call takes a `for no key update` lock on the household row first (lock order: households, then the rest, as ADR 0005), so the household counts are exact under concurrent callers. Each call also deletes **its household's** rows older than 2 days.
- Callable from the browser too. That is harmless: a caller can only spend their own household's quota and read a ZIP or place ID their household can already read.

## 4. Status interaction (ADR 0006 section 4)

Saving or removing never changes the job's status. Search and save need `needs_pro`. When the job moves on, the saved pro stays as a record of who was called. Remove works while the job is active; on `done`, `verified` and `cancelled` the saved pro is read-only. To change the pro after leaving `needs_pro`, a member marks the job Needs a pro again (`mark_needs_pro` allows it from open, assigned, in progress and reopened). Deleting the job or the household cascades to `chore_pros`. Leaving a household keeps its saved pros (they belong to the job).

## 5. Front-end data layer: `site/app/js/data/pros.mjs`

Re-exported by `index.mjs`. Every function takes a supabase-js client first; errors are `DataError` with `.code`.

| Function | Does |
|---|---|
| `setHouseholdZip(client, { householdId, zip })` | `set_household_zip`; `zip: null` clears |
| `getChorePro(client, choreId)` | the `chore_pros` row as `{ choreId, householdId, placeId, savedBy, savedAt }`, or `null`. **The row only**: the business details come from `POST /api/pros/saved` |
| `listChorePros(client, householdId)` | every saved pro of the household (for "Pro saved" marks on the board), place IDs only |
| `saveChorePro(client, { choreId, placeId })` | `save_chore_pro`; returns the row |
| `removeChorePro(client, choreId)` | `remove_chore_pro` |
| `isZip(value)`, `isPlaceId(value)` | pure checks that mirror the database checks, so a screen can refuse early |

`getMyHousehold` now also returns `zip` (string or `null`). There is **no** browser wrapper for the `_begin` RPCs: only the functions call them.

## 6. Run order for the owner (SQL editor, dev project first, then production)

Production has run the three 20261209 migrations. Order for v2.2, per ADR 0006 section 8 (D23: `main` auto-publishes, so the database comes first):

1. **Run `supabase/migrations/20261210100000_pros.sql`** whole in the SQL editor: dev project first, check it, then production. It runs as one transaction and prints two `NOTICE` lines. It is safe to run again. It stops with a clear message if the job-board migrations are missing. Nothing in it changes existing rows; `households.zip` starts empty.
2. Then add `GOOGLE_MAPS_API_KEY` in Netlify as ADR 0006 section 6 says (Nico's runbook), and redeploy.
3. Then the front end ships.

**Do not re-run `20261209100100_chores.sql` after step 1.** Its `create or replace view my_household` has fewer columns than the view now has and Postgres refuses to drop a view column. To reset anything, re-run `20261210100000_pros.sql`, which recreates the view with `zip` last.

Checks after running (each should match):
```sql
select column_name from information_schema.columns where table_schema = 'public' and table_name = 'households' and column_name = 'zip';  -- 1 row
select count(*) from pg_policies where schemaname = 'public' and tablename = 'chore_pros';                                              -- 1
select pg_get_constraintdef(oid) from pg_constraint where conname = 'chore_events_event_check';                                         -- lists pro_saved and pro_removed
select has_function_privilege('anon', 'public.pro_search_begin(uuid)', 'execute');                                                       -- false
select has_table_privilege('authenticated', 'private.pro_lookups', 'select');                                                            -- false
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and prosecdef and not ('search_path=""' = any (coalesce(proconfig, '{}')));                                   -- no rows
select attname from pg_attribute where attrelid = 'public.my_household'::regclass and attnum > 0 order by attnum;                         -- ends with zip
```
Then the live two-user check on the dev project: user A sets the ZIP and marks a job Needs a pro; user B (same household) sees the ZIP; a third account in another household cannot read `chore_pros`.

No profile, role or `super_admin` change is part of this migration.

## 7. Tests

`node --test supabase/tests/pros.test.mjs` (52 tests, PGlite, the real migration files) and the pros block of `supabase/tests/data-layer.test.mjs`. They cover, deny next to allow: RLS on both tables; grants (select only; nothing on `private.pro_lookups`; no sequence); the five RPCs definer with empty `search_path` and not executable by anon; `set_household_zip` for owner, member, other household, no household, anon, and `9411`, `94110-1234`, `abcde`, empty, inner spaces, six digits, non-ASCII digits; save in every status; the place ID shape and 512 limit; replace and same-place retry; events with no place ID; remove in every status; both quotas at the boundary (search: 10th per user ok, 11th refused, 15 per household; details: 20th per household ok, 21st refused), per-user and per-household windows, kind separation, aging out, the longer wait, the 2-day clean-up, cascade; cross-household `not_found` everywhere; composite-FK; and three runs of the migration with data kept. Mutants that the suite catches: save without the `needs_pro` check, remove without the active check, search without the membership check, a limit of 11, anon execute, a delete grant, no same-place no-op, `private.pro_lookups` left granted.
**Not verified here:** true concurrency of the household lock (needs a real Postgres: Quinn's `tests/db/concurrency.test.mjs`); the real hosted `auth` schema and PostgREST role switching; the place ID character set against real IDs (the live check, ADR 0006 section 7).
