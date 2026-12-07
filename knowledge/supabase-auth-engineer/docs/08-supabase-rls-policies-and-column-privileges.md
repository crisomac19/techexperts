# Supabase RLS for profiles: auth.uid(), per-command policies, column privileges

Sources (fetched 2026-12-07, GitHub docs source):
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/postgres/column-level-security

Schema and policies are Ada's (`data-auth-engineer`, and `knowledge/data-auth-engineer/docs/01`). This note is what the auth engineer needs to read her work, request changes and test from the outside.

## What the docs say

- `auth.uid()` "returns the ID of the user making the request", and `null` for any request whose JWT has no `sub` (every `anon` request). Write `(select auth.uid())` so it runs once per statement.
- **Danger:** a policy with `auth.uid() is null or auth.uid() = user_id` "returns every row to any request without a user ID". Don't add the `is null` branch. Add `to authenticated` to keep `anon` out.
- "Write a separate policy for `select`, `insert`, `update`, and `delete`." Policies need grants too: `revoke all ... from anon, authenticated;` then grant back only what each role needs.
- `using` filters existing rows; `with check` validates new or changed rows. In an update policy, `with check` stops a user changing the row's `id` to someone else's.
- `auth.jwt()` reads JWT claims. "Creating an RLS policy that relies on the `user_metadata` claim can create security issues in your application as this information can be modified by authenticated end users." `app_metadata` can't be edited by users, but "a JWT is not always up-to-date": a change shows up only after the token refreshes.
- **Column privileges** (Postgres privileges, not RLS): RLS "doesn't give you control over which columns they can access". `revoke update on table public.t from authenticated; grant update (title, content) on table public.t to authenticated;` makes only those columns writable. Table-level and column-level privileges both count: revoking a column privilege while a table-level one is still granted does nothing. The docs call it "an advanced feature" and suggest, for roles, "RLS policies in combination with a dedicated table for handling user roles". Side effect: restricted roles can't use `select *`; name the columns.
- A secret key "authorizes access through the `service_role` Postgres role, which has the `bypassrls` attribute".

## What this means for Hearthlist

For `public.profiles` (id, role, ...), the shape we ask Ada for (her migration is the real design; ours is a request):
1. `id uuid primary key references auth.users on delete cascade`; `role` with default `user` and a check constraint on the allowed values.
2. RLS on, `revoke all` from `anon` and `authenticated`, then `grant select` to `authenticated`, and `grant update` only on harmless columns (for example `display_name`). Because `role` is never in the column grant, **a user can't change their own role even if an RLS policy would allow the row**. Two locks: the column privilege and an update policy `using ((select auth.uid()) = id) with check ((select auth.uid()) = id)`.
3. One select policy `to authenticated using ((select auth.uid()) = id)`. No insert or delete policy for users: the signup trigger inserts (`docs/09`).
4. `super_admin` is granted only by a database administrator (SQL in the dashboard or a migration), never by an app route. A grant that needs the owner's hand is safer than a button.
5. Role changes to the profiles table go through no browser path. Nothing in `site/` may call `.update({ role })`.
- The role is read from `profiles`, not from `user_metadata`. We also don't put it in `app_metadata` yet: a custom access token hook would put it in the JWT, but then a demotion waits for token refresh. Revisit only with Ada and Vera.
- Tests to ask Ada for (pgTAP, in `supabase/tests/`): as user A, `select` own row works, `select` B's row returns nothing, `update role` fails with 42501, `update display_name` works, `insert` and `delete` fail; as `anon`, everything fails.
