# Supabase Row Level Security (RLS)

Sources (fetched 2026-12-07, from the supabase/supabase docs source):
- https://supabase.com/docs/guides/database/postgres/row-level-security

## What the docs say

- "A table in an exposed schema without RLS is readable and writable by any role with a grant on it. Enable RLS on every table in an exposed schema."
- **Two checks:** grants decide whether a role can run an operation on a table at all; policies decide which rows. "Set both for every table you expose." On existing projects a new `public` table starts with every privilege granted to `anon`, `authenticated` and `service_role`. "Adding policies doesn't take those grants back."
- Recipe per table:
  1. `alter table ... enable row level security;` (once on, the publishable key sees nothing until policies exist)
  2. `revoke all on table ... from anon, authenticated;`
  3. grant back only what each role needs;
  4. a test file in `supabase/tests/` asserting allow and deny for select, insert, update, delete, for `anon` and `authenticated`; run `supabase test db` (pgTAP: `plan`, `ok`, `results_eq`, `throws_ok` with SQLSTATE `42501`).
- A policy acts like an added `WHERE` clause. Write `(select auth.uid())` rather than bare `auth.uid()`: "Wrapping the function causes an `initPlan` to be run by the Postgres optimizer", so it runs once per statement instead of once per row. The same applies to security definer helpers, but only when the result doesn't depend on row data.
- `using (...)` filters rows that can be read, updated or deleted; `with check (...)` validates new or changed rows on insert and update.
- `service_role` "bypasses RLS, so keep it server-side".
- **Views bypass RLS** by default (created as the owner). On Postgres 15+ use `with (security_invoker = true)`, or keep views out of exposed schemas.
- **Security definer functions** run as their creator (bypassing RLS). Use them when a policy has to read another table (for example a membership table). Always `set search_path = ''` and schema-qualify every name; keep them in a schema that is not exposed (the docs use `private`).
- **Indexes:** index every column a policy filters on. Only the leading column of a btree index counts, so a membership table keyed `(team_id, user_id)` needs its own index on `user_id`.
- Anonymous *users* (Supabase Auth) use the `authenticated` role, not `anon`. `to anon using (true)` makes rows public to every signed-out visitor.

## What this means for Hearthlist

- Every table in `public` gets: RLS on, grants revoked from `anon` and `authenticated`, grants back to `authenticated` only (Hearthlist has no public data), one policy per operation, and a test file. The test files are part of the same migration change.
- Household access runs through one security definer helper, `private.is_household_member(hid uuid)`, with `search_path = ''`, so policies on `chores`, `chore_photos`, `reminders` don't each re-query `household_members` under RLS.
- `household_members` gets an index on `user_id` (its primary key leads with `household_id`).
- Pros: a policy on `chores` grants select when a `jobs` row links that chore to `(select auth.uid())`. Pros never get insert, update or delete on household tables.
- No views in `public` unless `security_invoker = true`.
- No `service_role` or secret key exists anywhere in our code or config (owner rule, 2026-12-07; this replaces "Netlify Functions env vars only"). Where the old design needed RLS bypass, use a single-purpose `security definer` function (see `docs/api/data-profiles.md` for the pattern).
- See `examples/01-household-rls-pglite/` for a run-tested version of these patterns.

## Postgres detail worth knowing

Source (fetched 2026-12-07): https://www.postgresql.org/docs/current/sql-createpolicy.html ("Policies Applied by Command Type")

- For `UPDATE`, Postgres filters the existing row with the UPDATE policy's `USING` and checks the new row with its `WITH CHECK`. When the statement needs read access (a `WHERE` or `RETURNING` clause that refers to the table's columns), the **SELECT policy's `USING` is also applied to the existing row and to the new row**.
- So a missing `WITH CHECK` can be hidden by a SELECT policy in tests that use `WHERE`. Still write `WITH CHECK` on every update policy; don't rely on the SELECT policy to cover it.
