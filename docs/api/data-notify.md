# data-notify: job alert switches and the notify_begin RPC  (owner: data-auth-engineer)

Path / table: `public.notification_prefs`, `private.notify_sends` (private); 2 RPCs: `set_notification_prefs`, `notify_begin`; 3 private helpers: `private.notify_eligible`, `private.notify_wait`, `private.notify_under_recipient_cap`. Migration `supabase/migrations/20261211100000_notify.sql`. Shape: [ADR 0007](../adr/0007-job-notifications.md) sections 1, 3 and 4 (proposed). Builds on [data-job-board.md](data-job-board.md).
Auth: Supabase access token; publishable key only. No secret key, no `service_role`. `notify_begin` is called by `netlify/functions/notify.mjs` **as the caller** (`db.rpc("notify_begin", ...)` with the caller's token), never with a privileged key. `set_notification_prefs` is called by the browser.
Input: `notify_begin(p_chore_id uuid, p_event text)`, `p_event` is `assigned` or `done`. `set_notification_prefs(p_push_assigned boolean, p_push_done boolean)`, both required.
Output: see section 3. `set_notification_prefs` returns the stored `notification_prefs` row.
Errors: **raised** (message = fixed code): `not_authenticated` [28000], `bad_input` [22023] (an unknown or null event, a null switch). `notify_begin` **returns** everything else as `{ok:false, error}` so the claim row commits: `not_found`, `no_event`, `rate_limited` (+ `retry_after_seconds`). Execute for `anon` is refused (42501).
Limits: an event must be the caller's own and younger than 10 minutes; **20 alerts per person per rolling hour, 30 per person per rolling 24 hours, 60 per household per rolling 24 hours** (D34 defaults and ADR 0007 section 3, plus the per-person day cap from security review NT-SEC-4 (c)), and **10 per recipient per rolling hour from their household, skipped silently**; at most **3 attempts** per event. Only claims with at least one recipient count toward the limits.
Side effects: a first `notify_begin` for an event inserts one `private.notify_sends` row (also when nobody is left to tell, so the event is settled); a repeat adds 1 to `attempts`; a refused call writes nothing; each call deletes the household's rows older than 2 days. `chore_events` is never written to (it stays append-only).
Changed: 2026-12-11 first version (card N1), with security review conditions NT-SEC-4 (a, c to f) applied (see section 8, deviations from ADR 0007). Migration written and tested on PGlite and, for the races, on a real local Postgres; **not yet run on a hosted Supabase project**.

## 1. What is stored, and what is not

`notification_prefs` is per **account** (D33 item 7, Q2): the two switches follow a person to every device. The browser permission and the OneSignal link are per device and are not stored here. **No row means both alerts on**; the tap that grants permission on a device is the real consent. `private.notify_sends` holds only ids, the alert kind, the recipients' UUIDs, a key, a count and a time. **No title, no name, no text**: those are read from `chores` and `household_members` at the moment of each call. Rows live 2 days.

| Object | Columns | Read rule |
|---|---|---|
| `notification_prefs` | `user_id` (pk, cascade on account delete), `push_assigned` (default true), `push_done` (default true), `updated_at` | the person's own row; `select` grant only |
| `private.notify_sends` | `event_id` (pk, FK `chore_events(id)` cascade), `household_id` (cascade), `actor_id`, `kind` (`assigned`/`done`), `recipients uuid[]`, `idempotency_key uuid` (default `gen_random_uuid()`), `attempts` (1 to 3), `claimed_at`; RLS on, no grants, no sequence | nobody (the definer RPC only) |

## 2. What counts as an event (the schema, confirmed)

| `p_event` | Source row in `chore_events` | Notes |
|---|---|---|
| `assigned` | the newest `assigned` event, or `created` **with** an `assignee_id` (what `create_chore` writes when the job is made for someone) | `claimed` never counts (claiming is not an alert, D33 item 1). `unassigned` never counts. |
| `done` | the newest `done` event | A one-member household also writes `verified`; the job is then no longer `done`, so the answer is `skip: "stale"`. |

Confirmed against `20261209100100_chores.sql`: `create_chore` logs `created` with `p_assignee_id`; `assign_chore` logs `assigned` with the new assignee (or `unassigned`); `claim_chore` logs `claimed`; `complete_chore` logs `done` (and `verified` for a household of one). **One case to know:** when a repeating job is completed, `complete_chore` logs a `created` event for the next occurrence with `assignee_id` = the person who just finished it, and that person is the actor, so asking for `assigned` on it gives `skip: "self"` and nobody is told. That is correct, not a gap.

The "newest" rule is deliberate: if someone else changed the assignment after you, your event is no longer the newest and you get `no_event`; only the person who made the latest change can announce it.

## 3. `notify_begin`

`security definer`, `search_path = ''`, `auth.uid()` required, execute for `authenticated` only (revoked from `public` and `anon`). Runs the cheap checks first with **no lock** (membership, then the event), so a member calling with no event of their own takes no lock (NT-SEC-4 (e)); only then locks the household row (the ADR 0005 lock order) and re-reads the job, so the limits and the claim are exact under concurrency. The event filter is `actor_id = auth.uid()` in SQL, and `chore_events.created_at` is the database default with no client write path (NT-SEC-4 (d); a test asserts it).

Answers (jsonb):

| Answer | When | What the function does |
|---|---|---|
| `{ok:true, recipients:[uuid,...], idempotency_key, title, actor_name}` | a real alert: a first claim, or a repeat (same key, same still-eligible recipients) | one OneSignal call with `idempotency_key`, the text built from `title` and `actor_name` only |
| `{ok:true, recipients:[], skip}` | nothing to send. `skip` is `self` (the assignee is the actor), `stale` (unassigned or reassigned since, the job is finished or cancelled, the assignee left, or the job is no longer `done`), `no_recipients` (nobody else in the household, **or every candidate switched this alert off**: the two are one answer on purpose, NT-SEC-4 (b), so a caller cannot learn who has an alert off; also a repeat where nobody is left), `recipient_limit` (every candidate already had 10 alerts from this household this hour: silent, never a 429), `already_sent` (a 4th attempt, or the event was already settled with nobody) | 200 `{result:"skipped"}`, no OneSignal call |
| `{ok:false, error:"not_found"}` | no such job, or not in your household (one answer for both); a null job id | 404 |
| `{ok:false, error:"no_event"}` | no matching event **by you** in the last 10 minutes | 409 |
| `{ok:false, error:"rate_limited", retry_after_seconds}` | 20 per person per hour, 30 per person per 24 hours or 60 per household per 24 hours reached; the seconds are how long until the oldest counted row ages out (at least 1) | 429 |
| raised `bad_input` | `p_event` is not `assigned` or `done` (checked first, before any row is read) | 400 (the function validates first, so this is a backstop) |

Who gets it (ADR 0007 section 1, D33 items 1 and 7), from `household_members` and the job **as they are now**:

- `assigned`: the event's assignee, if they are still the job's assignee, still a member, and the job is active. Never the actor.
- `done`: the job's creator, if they are a current member other than the actor. If the creator is the actor, or has left, or the account is gone (`created_by` null): every **other** current member. **Never the actor.** Only while the job is still `done`.
- Then minus anyone with the matching switch off (`push_assigned` for `assigned`, `push_done` for `done`). Then minus anyone already at 10 alerts from this household in the last hour (silent). Opt-outs are read at the claim and again on each repeat; a repeat returns the stored recipients **intersected with the current members**, never adding anyone (NT-SEC-4 (a)).

Idempotency: `private.notify_sends` is keyed by the event id. The first call claims it and fixes the recipient set. A repeat inside 10 minutes and under 3 attempts returns the same key (OneSignal then sends at most once) and adds 1 to `attempts`. A skip is also recorded, so the event is settled and a repeat answers `already_sent`. Skips and refusals do not spend any limit.

**No `notify_finish`.** ADR 0007 has none and none was built: the function makes one OneSignal call per attempt, and the attempt count plus OneSignal's own `idempotency_key` are the whole record. The function needs nothing from this table beyond what `notify_begin` returns.

The RPC is callable from the browser too. That reveals only recipient UUIDs, a title and a display name that the caller's household can already read, and it needs a real event by the caller.

## 4. Front-end data layer: `site/app/js/data/notify-prefs.mjs`

Re-exported by `index.mjs`. Every function takes a supabase-js client first; errors are `DataError` with `.code`.

| Function | Does |
|---|---|
| `getNotificationPrefs(client)` | the caller's row as `{ pushAssigned, pushDone }`; **both `true` when there is no row** |
| `setNotificationPrefs(client, { pushAssigned?, pushDone? })` | `set_notification_prefs`; a switch left out keeps its current value (the helper reads the row first; two quick toggles from two devices can race, last write wins); non-booleans and an empty call are `bad_input` before any request; returns what is stored |
| `DEFAULT_NOTIFICATION_PREFS` | `{ pushAssigned: true, pushDone: true }` |

There is **no** browser wrapper for `notify_begin`: only `/api/notify` calls it.

## 5. Run order for the owner (SQL editor, dev project first, then production)

Production has run the three 20261209 migrations and, if v2.2 shipped, `20261210100000_pros.sql`. Order for v2.3, per ADR 0007 (D23: `main` auto-publishes, so the database comes first):

1. **Run `supabase/migrations/20261211100000_notify.sql`** whole in the SQL editor: dev project first, check it, then production. One transaction; it prints two `NOTICE` lines. Safe to run again. It stops with a clear message if the job board is missing. It adds two tables and five functions only; it does not touch `my_household`, `chores`, `chore_events` or any row, and it needs nothing from the pros migration (it simply runs after it).
2. Then add `ONESIGNAL_REST_API_KEY` and the other variables in Netlify (ADR 0007 section 6, Nico's runbook), and redeploy.
3. Then the front end ships.

Checks after running (each should match):
```sql
select count(*) from pg_policies where schemaname = 'public' and tablename = 'notification_prefs';                                    -- 1
select relrowsecurity from pg_class where oid = 'public.notification_prefs'::regclass;                                              -- true
select relrowsecurity from pg_class where oid = 'private.notify_sends'::regclass;                                                   -- true
select has_table_privilege('authenticated', 'private.notify_sends', 'select');                                                       -- false
select has_table_privilege('authenticated', 'public.notification_prefs', 'insert');                                                  -- false
select has_function_privilege('anon', 'public.notify_begin(uuid, text)', 'execute');                                                 -- false
select has_function_privilege('anon', 'public.set_notification_prefs(boolean, boolean)', 'execute');                                 -- false
select has_function_privilege('authenticated', 'private.notify_eligible(uuid[], uuid, text)', 'execute');                            -- false
select has_function_privilege('authenticated', 'private.notify_wait(uuid, uuid)', 'execute');                                        -- false
select has_function_privilege('authenticated', 'private.notify_under_recipient_cap(uuid[], uuid)', 'execute');                       -- false
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'private') and p.prosecdef and not ('search_path=""' = any (coalesce(p.proconfig, '{}')));             -- no rows
select attname from pg_attribute where attrelid = 'public.my_household'::regclass and attnum > 0 order by attnum;                    -- unchanged, still ends with zip
```
(The `search_path` check uses `= any (proconfig)`: `proconfig::text like '%search_path=""%'` never matches, because the array text escapes the quotes.)

Then the live two-user check on the dev project: user A (household H) creates a job for user B; B calls `select public.notify_begin('<job id>', 'assigned')` as themselves and gets `no_event`; A calls it and gets `recipients: [B]` with a key, the title and A's display name; a second call returns the same key; a third-household account gets `not_found`. B turns `push_assigned` off with `select public.set_notification_prefs(false, true)` and the next job A creates for B settles as `no_recipients` (opt-outs are folded into it, NT-SEC-4 (b); Vera N9 corrected this word).

No profile, role or `super_admin` change is part of this migration.

## 6. Hard stop: revoke sessions (owner SQL, NT-SEC-10 (e4))

Step 4 of the hard-stop runbook, only if sessions may have been read (a OneSignal compromise or a misbehaving SDK on the app origin). **To be verified on the dev project first**: this was written from the documented `auth` schema and was not run on a hosted project, and whether the SQL editor's role may delete from `auth.sessions` and how refresh tokens follow are unconfirmed. Run it in the SQL editor, dev project first, then production. **Effect: every person is signed out of every device and must log in again.** Access tokens already issued stay valid until they expire (1 hour at most, see `data-auth-settings.md` row 18); the console also checks the liveness RPC on every request, so the console is cut off at once.

```sql
-- 1. look first
select count(*) as sessions from auth.sessions;
select count(*) as live_refresh_tokens from auth.refresh_tokens where revoked = false;
-- 2. everyone (the default for a suspected leak of stored sessions)
delete from auth.sessions;
-- or only some accounts: delete from auth.sessions where user_id in ('<uuid>', '<uuid>');
-- 3. check: the first number should be 0 (or only the accounts you kept), and no live refresh token should belong to a deleted session
select count(*) as sessions from auth.sessions;
select count(*) as live_refresh_tokens from auth.refresh_tokens where revoked = false;
-- 4. only if live refresh tokens remain after step 3 (the table did not follow the sessions):
-- update auth.refresh_tokens set revoked = true where revoked = false;
```
Then rotate the OneSignal App API key and the identity-verification keys (runbook), and ask people to sign in again. This step changes no table of ours and touches no profile or role.

## 7. Tests

`node --test supabase/tests/notify.test.mjs` (77 tests, PGlite, the real migration files, deny next to allow), `node --test supabase/tests/notify-concurrency.test.mjs` (4 tests on a real local Postgres with two connections; reported SKIPPED, never passed, if none can start) and `node --test supabase/tests/notify-prefs-api.test.mjs` (the browser helpers on a fake client). They cover: RLS and grants on both tables (select only; nothing on `private.notify_sends`; no sequence); both RPCs and both helpers definer with empty `search_path`, anon and public refused; the prefs row (own row only, upsert, nulls, no insert, update or delete, other people and no-household accounts); `notify_begin` for a non-member, a person in no household, a missing job, a null job and anon (all `not_found` or refused, nothing claimed); an unknown event; another member's event, a `claimed` event, a job made without an assignee, the wrong kind, an event at 9, 10 and 11 minutes, the newest-event rule after a reassignment, a re-done job after a reopen; every recipient rule (assigned, self, unassigned, reassigned, assignee left, cancelled; done to the creator, creator finished it, creator left, creator account gone, verified, reopened, household of one, household of two); the repeating-job `created` event; opt-outs folded into no_recipients, independence of the two switches, opt-out at claim and on a repeat; same key on repeats, the 3-attempt cap and `already_sent`, claim older than 10 minutes, 2-day clean-up, cascade; all caps at the boundary (20th and 21st per hour, 30th and 31st per day, 60th and 61st per household, 10th and 11th per recipient), per-person and per-household windows, rolling, skips not counted, empty settled rows not counted, another household unaffected; three runs of the migration with data kept and `my_household` and the events check unchanged. Races: the same event asked twice at once gives one row and one key; two events by one person at the 20th slot give exactly one allowed; two people at the household's 60th slot give exactly one allowed; a caller with no event answers no_event while another call holds the household lock, and a real claim waits.
Mutants the suite catches (run on scratch copies): no household lock (the races fail), a limit of 21, no actor check, the actor left in the "done" recipients.
**Not verified here:** the hosted `auth` schema and PostgREST role switching; behaviour on a hosted project (not run there yet); the app-disable rule at OneSignal (10 times the subscribers in 15 minutes) is bounded by these limits but not exercised.

## 8. Deviations from ADR 0007 (for Theo's text and for Rafa)

All from [the security review](../security/v2.3-review-notifications.md) NT-SEC-4, which the ADR has not yet folded in. The ADR's other §3 and §4 text is built as written.

| ADR 0007 says | The migration does | What Rafa's function should know |
|---|---|---|
| `skip` is one of `self`, `opted_out`, `stale`, `no_recipients`, `already_sent` | `opted_out` is **gone** (merged into `no_recipients`); `recipient_limit` is **new** | Treat any unknown `skip` as a plain skip. `/api/notify` should give one 200 body for every non-error outcome (NT-SEC-4 (b), the function's half) |
| 20 per person per hour, 60 per household per day | plus **30 per person per rolling 24 hours** (a refusal is still `rate_limited` + `retry_after_seconds`) | no change |
| (nothing) | **10 per recipient per rolling hour** from their household, dropped silently; a partly capped alert goes to the rest | `recipients` may be shorter than the candidates; never a 429 |
| §3 step 1 locks the household first | membership and the event are checked **before** the lock | none |
| a repeat returns the same recipients | the stored recipients **intersected with current members** and current opt-outs | a repeat can return fewer recipients, or `skip: "no_recipients"` |
| (nothing) | **no `notify_finish`** | none needed |
