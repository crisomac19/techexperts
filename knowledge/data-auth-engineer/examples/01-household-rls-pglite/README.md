# Example 1: household RLS and chore-photo storage policies, tested

What good looks like for a Hearthlist migration: RLS on, default grants revoked, grants added back per role, one policy per operation, security definer helpers with `search_path = ''`, an index on every column a policy filters by, and a test file that proves allow **and** deny for members, other households, linked pros and signed-out requests.

Files:
- `migration.sql`: the tables (`households`, `household_members`, `chores`, `jobs`), helpers in the unexposed `private` schema, policies, and the `chore-photos` storage policies (path `household/{household_id}/chore/{chore_id}/{file}`).
- `supabase-stubs.sql`: **test-only** stand-ins for what Supabase already has (roles `anon` and `authenticated`, `auth.uid()` reading `request.jwt.claim.sub`, a minimal `storage.objects` and `storage.foldername`). Never part of a real migration.
- `rls.test.mjs`: 9 tests with `node:test` on PGlite (real Postgres compiled to WebAssembly, running in-process). Each check runs as `set local role authenticated` with the user's `sub` set, inside a transaction that is rolled back.

Run (needs `@electric-sql/pglite` installed where you run it):

```bash
node --test knowledge/data-auth-engineer/examples/01-household-rls-pglite/*.test.mjs
```

Verified 2026-12-07 on Node 22 with `@electric-sql/pglite` 0.6.1: 9 of 9 tests pass.

Also checked that the tests catch mistakes: with the storage upload policy reduced to `bucket_id = 'chore-photos'`, the photo test fails. Removing only the `WITH CHECK` on the chores update policy did **not** fail the "can't move a chore" test, because Postgres also applies the SELECT policy to the new row when an `UPDATE` has a `WHERE` clause (see `docs/01`). The test is still correct; the `WITH CHECK` stays as the explicit rule.

Not verified here: the real Supabase `auth` and `storage` schemas, signed URLs, and `supabase test db` with pgTAP. In the repo, the same assertions go into `supabase/tests/*.sql` and run against a local Supabase (`supabase start`).
