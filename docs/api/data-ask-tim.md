# data-ask-tim: the Ask Tim question ledger and the ask_tim_begin RPC  (owner: data-auth-engineer)

Path / table: `private.ask_tim_uses` (private); RPC `public.ask_tim_begin(p_chore_id uuid default null)`; private helper `private.ask_tim_wait(uuid, uuid)`. Migration `supabase/migrations/20261215100000_ask_tim.sql`. Source: D38 and D39 (`docs/decisions.md`) and [ADR 0008](../adr/0008-ask-tim.md) section 3, which this follows. Pattern: [data-pros.md](data-pros.md), [data-notify.md](data-notify.md).
Auth: Supabase access token; publishable key only. No secret key, no `service_role`. `/api/tim` calls `ask_tim_begin` **as the caller** (`db.rpc("ask_tim_begin", ...)` with the caller's token), after the guard, the kill switch and input validation, and **before** the Claude call.
Input: `p_chore_id uuid` (optional). Nothing else: the browser never supplies job text.
Output: see section 2.
Errors: **raised** (message = fixed code): `not_authenticated` [28000]. Everything else is **returned** as `{ok:false, error}` so the caller can map it: `no_household`, `not_found`, `rate_limited` (+ `retry_after_seconds`). Execute for `anon` is refused (42501).
Limits: **10 questions per person per rolling hour, 30 per person per rolling 24 hours, 60 per household per rolling 24 hours** (D39 item 4). The 600-character and 10-per-chat limits are the function's, not the database's.
Side effects: a successful call inserts one `private.ask_tim_uses` row and deletes this household's rows older than 2 days; a refused call writes nothing.
Changed: 2026-12-15 first version (card T6), aligned with ADR 0008 section 3. Written and tested on PGlite and, for the races, on a real local Postgres; **not yet run on a hosted Supabase project**; **security-expert review pending**. 2026-12-15 T32: endpoint named `/api/tim`; `ask_tim_wait` made `security invoker` (F-6, F-7).

## 1. What is stored, and what is not

`private.ask_tim_uses`: `id` (uuid, random), `user_id` (not null, cascade on account delete), `household_id` (not null, cascade on household delete), `used_at`. RLS on, no policy, no grant, no sequence. **No question, no answer, no chore id, no job text** (D39 item 4: nothing stored on the server). Rows live 2 days.

## 2. `ask_tim_begin`

`security definer`, `search_path = ''`, `auth.uid()` required, execute for `authenticated` only (revoked from `public` and `anon`). Order: the caller's household, then the household row lock, then the chore check, then the caps, then the insert. The helper `private.ask_tim_wait` is `security invoker` (T32, review F-7): it runs with the rights of `ask_tim_begin`'s owner when called from there, and clients have no execute on it.

| Answer | When | What the function does |
|---|---|---|
| `{ok:true, job:null}` | no chore id given | go on to Claude with a general question |
| `{ok:true, job:{title, room, category}}` | the chore is in the caller's household and not cancelled | put **these** fields in the prompt, never client text. `room` may be null |
| `{ok:false, error:"no_household"}` | the caller is in no household | 403 `{error:"no_household"}`; the page sends them to `/app/start/` |
| `{ok:false, error:"not_found"}` | a chore id that is missing, in another household, or cancelled (one answer for all) | 404, no Claude call |
| `{ok:false, error:"rate_limited", retry_after_seconds}` | a cap is reached; the seconds are how long until the oldest counted use ages out of the window that blocks (the longest if several; at least 1) | 429 with `Retry-After` |

**A person with no household may not use Tim** (ADR 0008 section 3). `no_household` is answered before any lock is taken, even when a chore id is sent, and nothing is recorded. (An earlier draft of this note let such people ask general questions; the ADR overrides it.)

**Counted before the Claude call.** `ok:true` means the use row is already committed: a failed, refused or abandoned answer still counts, because it still costs us. The function must not call `ask_tim_begin` again to retry a failed Claude call unless it means to spend another question. This differs from `pro_*_begin`, which records only successes. Refusals (`no_household`, `not_found`, `rate_limited`) write nothing.

**The chore lookup is the isolation check.** It runs under the household lock, against the caller's own household only. A chore of another household is indistinguishable from a missing or cancelled one, and none of its text is returned. The chore check runs before the caps, so a cap refusal never reveals whether a chore id exists.

**Lock.** The household row (`for no key update`, the ADR 0005/0006 lock order), then membership is read again. Concurrent calls by one person, and two members racing for the household's last slot, both count exactly. A person with no household takes no lock. The clean-up of old rows is household-wide and happens only on a successful call; a person's old rows go with their household or account (cascade) or at the household's next successful question.

Window arithmetic uses `now()` (the transaction start); windows roll, they do not reset at midnight. Limits are SQL constants in `private.ask_tim_wait`: changing them is a migration and an owner decision.

## 3. Cost bound

At the caps, one account costs at most 30 questions a day; a household at most 60 (Rafa's estimate for Sonnet: about $0.012 a question, about $0.36 a person-day, $0.72 a household-day at the caps). A new account can ask immediately; the test-account gate (D39 item 3) is the function's, not this migration's.

## 4. Tests

`node --test supabase/tests/ask-tim.test.mjs` (35 tests, PGlite, the real migration files, deny next to allow) and `node --test supabase/tests/ask-tim-concurrency.test.mjs` (3 tests on a real local Postgres with two connections; reported SKIPPED, never passed, if none can start). They cover: RLS on, no grant, no policy, no sequence, no readable or writable ledger for clients and anon; RPC definer with empty `search_path`, anon and public refused, helper security invoker with empty `search_path` and not callable; anon refused and a null `auth.uid()` raised; the exact ledger columns (no text, `household_id` not null); a member with and without a chore; the job text coming from the table after an edit; another household's chore, a missing chore and a cancelled chore give the same `not_found` and count nothing; done, checked and needs-a-pro chores are allowed; a person in no household and a person who left get `no_household` (with or without a chore id) and nothing is recorded; caps at the boundary (10th allowed and 11th refused, 30th and 31st, 60th and 61st), rolling windows, the `retry_after_seconds` value, other members and households unaffected, refusals spend nothing; cascade on household and account; the 2-day clean-up touches only the caller's household; the migration run three times; the missing-job-board message. Races: one person at the 10th slot gives exactly one allowed; two members at the household's 60th slot give exactly one allowed; a person with no household takes no lock while a member waits for it.
Mutants the suite catches (scratch copies): no household lock (the races fail), an hourly cap of 11 (the cap tests fail).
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
Then the live two-user check on the dev project: user A in household H1 and user C in another household. As A, `select public.ask_tim_begin();` returns `{"ok": true, "job": null}`; with a job id of A's household it returns that job's title, room and category; with a job id of C's household it returns `{"ok": false, "error": "not_found"}` and `select count(*) from private.ask_tim_uses` (as the owner) did not grow for that call. An account in no household gets `{"ok": false, "error": "no_household"}`, with or without a chore id. To see a cap without ten real calls, as the owner insert 10 rows for A (`insert into private.ask_tim_uses (user_id, household_id) select '<A>', '<H1>' from generate_series(1,10);`), then A's next call returns `rate_limited` with `retry_after_seconds` near 3600; delete those test rows afterwards (`delete from private.ask_tim_uses where user_id = '<A>';`).
