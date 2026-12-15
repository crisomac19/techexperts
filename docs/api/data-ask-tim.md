# data-ask-tim: the Ask Tim question ledger and the ask_tim_begin RPC  (owner: data-auth-engineer)

Path / table: `private.ask_tim_uses` (private); RPC `public.ask_tim_begin(p_job_id uuid default null)`; private helper `private.ask_tim_wait(uuid, uuid)`. Migration `supabase/migrations/20261215100000_ask_tim.sql`. Source: D38 and D39 (`docs/decisions.md`); Rafa's proposal in `docs/api/ask-tim-notes.md` section 6. Pattern: [data-pros.md](data-pros.md), [data-notify.md](data-notify.md). ADR 0008 (Theo) did not exist when this was written; if it differs, it wins and this note changes.
Auth: Supabase access token; publishable key only. No secret key, no `service_role`. `/api/ask-tim` calls `ask_tim_begin` **as the caller** (`db.rpc("ask_tim_begin", ...)` with the caller's token), after the guard, the kill switch and input validation, and **before** the Claude call.
Input: `p_job_id uuid` (optional). Nothing else: the browser never supplies job text.
Output: see section 2.
Errors: **raised** (message = fixed code): `not_authenticated` [28000]. Everything else is **returned** as `{ok:false, reason}` so the caller can map it. Execute for `anon` is refused (42501).
Limits: **10 questions per person per rolling hour, 30 per person per rolling 24 hours, 60 per household per rolling 24 hours** (D39 item 4). The 600-character and 10-per-chat limits are the function's, not the database's.
Side effects: a successful call inserts one `private.ask_tim_uses` row; a refused call (cap or job) inserts nothing; each call deletes this person's and this household's rows older than 2 days.
Changed: 2026-12-15 first version (card T6). Written and tested on PGlite and, for the races, on a real local Postgres; **not yet run on a hosted Supabase project**; **security-expert review pending**.

## 1. What is stored, and what is not

`private.ask_tim_uses`: `id` (uuid, random), `user_id` (cascade on account delete), `household_id` (null when the person has no household; set null if the household is deleted), `used_at`. RLS on, no policy, no grant, no sequence. **No question, no answer, no job id, no job text** (D39 item 4: nothing stored on the server). Rows live 2 days.

## 2. `ask_tim_begin`

`security definer`, `search_path = ''`, `auth.uid()` required, execute for `authenticated` only (revoked from `public` and `anon`).

| Answer | When | What the function does |
|---|---|---|
| `{ok:true, job:null}` | no job id given | go on to Claude with a general question |
| `{ok:true, job:{title, room, category}}` | the job is in the caller's household | put **these** fields in the prompt, never client text. `room` may be null |
| `{ok:false, reason:"rate_limited", retry_after_seconds}` | a cap is reached; the seconds are how long until the oldest counted use ages out of the window that blocks (the longest if several; at least 1) | 429 with `Retry-After` |
| `{ok:false, reason:"not_found"}` | a job id that is missing **or** in another household **or** the caller has no household (one answer for all) | 404 or 400, no Claude call |

Note the key is `reason`, not `error` as in `notify_begin` (the card asked for it).

**Counted before the Claude call.** `ok:true` means the use row is already committed: a failed, refused or abandoned answer still counts, because it still costs us. The function must not retry a failed Claude call by calling `ask_tim_begin` again unless it means to spend another question. This differs from `pro_*_begin`, which records only successes.

**A person with no household may ask** (decision, recommended by Rafa): general questions are useful before anyone has set up a household, the cost is bounded by the person caps, and Tim reads nothing private for them. They are counted per person only (the household cap is skipped; their rows have `household_id` null). They can never attach a job: any job id gives `not_found`. If the owner would rather require a household, it is one line in the function (`if v_h is null then return not_found`); say so and Ada changes it.

**The job lookup is the isolation check.** The job must be in the caller's own household, read under the caller's locks. A job id from another household is indistinguishable from a missing one, nothing is counted and none of its text is returned. A cap refusal never reveals whether a job id exists (the job check runs first and refuses `not_found`).

**Locks.** A per-person advisory lock (`pg_advisory_xact_lock` on a hash of the user id), then the household row (`for no key update`, the ADR 0005/0006 lock order). Concurrent calls by one person, with or without a household, count exactly; two members racing for the household's last slot also count exactly. Nothing else takes the advisory lock, so there is no cycle; a person never waits for someone else's calls unless they share the household's last slot.

Window arithmetic uses `now()` (the transaction start) and rows in the last hour or day; a window rolls, it does not reset at midnight.

## 3. Cost bound

At the caps, one account costs at most 30 questions a day; a household at most 60 (Rafa's estimate for Sonnet: about $0.012 a question, about $0.36 a person-day, $0.72 a household-day at the caps). A new account can ask immediately; the test-account gate (D39 item 3) is the function's, not this migration's.

## 4. Tests

`node --test supabase/tests/ask-tim.test.mjs` (34 tests, PGlite, the real migration files, deny next to allow) and `node --test supabase/tests/ask-tim-concurrency.test.mjs` (4 tests on a real local Postgres with two connections; reported SKIPPED, never passed, if none can start). They cover: RLS on, no grant, no policy, no sequence, no readable or writable ledger for clients and anon; definer, empty `search_path`, anon and public refused, helper not callable; anon refused and a null `auth.uid()` raised; the exact ledger columns (no text); a member with and without a job; the job text coming from the table after an edit; another household's job and a missing job give the same `not_found` and count nothing; a no-household person may ask but cannot attach a job; a person who left the household; caps at the boundary (10th allowed and 11th refused, 30th and 31st, 60th and 61st), rolling windows, `retry_after_seconds` value, other members and households unaffected, the no-household person on person caps only, refusals spend nothing; cascade and set null; the 2-day purge touches only the caller's and their household's rows; the migration run three times; the missing-job-board message. Races: one person at the 10th slot gives exactly one allowed; the same for a person with no household; two members at the household's 60th slot give exactly one allowed; a person is not blocked by another person's call.
Mutants the suite catches (scratch copies): no locks (3 of 4 races fail), an hourly cap of 11 (4 tests fail).
**Not verified here:** the hosted `auth` schema and PostgREST role switching; behaviour on a hosted project.

## 5. Run order for the owner (SQL editor, dev project first, then production)

Order, per D23 (`main` auto-publishes, so the database comes first): the 20261209 job-board migrations and `20261211100000_notify.sql` must already have run (the migration stops with a clear message if the job board is missing).

1. **Run `supabase/migrations/20261215100000_ask_tim.sql`** whole in the SQL editor: dev project first, check it, then production. One transaction; it prints two `NOTICE` lines. Safe to run again. It adds one private table and two functions; it touches no existing table, view or row.
2. Then the Ask Tim function and front end can ship (the function needs no new database variable; its key is the existing `ANTHROPIC_API_KEY`).

No profile, role or `super_admin` change is part of this migration.

Post-run check (each should match):
```sql
select relrowsecurity from pg_class where oid = 'private.ask_tim_uses'::regclass;                                         -- true
select count(*) from pg_policies where schemaname = 'private' and tablename = 'ask_tim_uses';                            -- 0
select has_table_privilege('authenticated', 'private.ask_tim_uses', 'select');                                           -- false
select has_table_privilege('anon', 'private.ask_tim_uses', 'select');                                                    -- false
select has_function_privilege('anon', 'public.ask_tim_begin(uuid)', 'execute');                                          -- false
select has_function_privilege('authenticated', 'public.ask_tim_begin(uuid)', 'execute');                                 -- true
select has_function_privilege('authenticated', 'private.ask_tim_wait(uuid, uuid)', 'execute');                           -- false
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'private') and p.prosecdef and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))); -- no rows
select attname from pg_attribute where attrelid = 'private.ask_tim_uses'::regclass and attnum > 0 and not attisdropped order by attnum;
                                                                                                                          -- id, user_id, household_id, used_at
```
Then the live two-user check on the dev project: user A in household H1 and user C in another household. As A, `select public.ask_tim_begin();` returns `{"ok": true, "job": null}`; with a job id of A's household it returns that job's title, room and category; with a job id of C's household it returns `{"ok": false, "reason": "not_found"}` and `select count(*) from private.ask_tim_uses` (as the owner) did not grow for that call. An account in no household gets `{"ok": true, "job": null}` and `not_found` for any job id. To see a cap without ten real calls, as the owner insert 10 rows for A (`insert into private.ask_tim_uses (user_id, household_id) select '<A>', '<H1>' from generate_series(1,10);`), then A's next call returns `rate_limited` with `retry_after_seconds` near 3600; delete those test rows afterwards (`delete from private.ask_tim_uses where user_id = '<A>';`).
