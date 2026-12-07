# Supabase: a profiles table linked to auth.users, filled by a trigger

Source (fetched 2026-12-07, GitHub docs source):
- https://supabase.com/docs/guides/auth/managing-user-data

## What the docs say

- "For security, the Auth schema is not exposed in the auto-generated API." To read user data through the API, create your own table in `public`, protect it with RLS, grant only the needed privileges, and reference `auth.users` with `on delete cascade`.
- The docs' example: `create table public.profiles (id uuid not null references auth.users on delete cascade, first_name text, last_name text, primary key (id));`. Only reference primary keys of Supabase-managed tables: "Primary keys are guaranteed not to change", other columns "may change at any time".
- A trigger creates the row at signup:
  - `create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$ begin insert into public.profiles (id, ...) values (new.id, ...); return new; end; $$;`
  - `create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();`
  - "If the trigger fails, it could block signups, so test your code thoroughly." With `search_path = ''` every name needs its schema (`public.profiles`), or sign-up fails with `Database error saving new user`.
- "Don't insert the profile from the client after sign-up. The trigger already creates it, and the table has no insert policy."
- With RLS on and no policies, `anon` and `authenticated` can't read or change any row. Own-row policies use `(select auth.uid()) = id`, and the update policy has both `using` and `with check`.
- `signUp` accepts `options.data` (user metadata) at sign-up.

## What this means for Hearthlist

- Ada writes the migration (table, trigger, policies, column grants). It lives in `supabase/migrations/`, which the auth engineer does not edit.
- **The trigger must not copy a role from the sign-up request.** `options.data` becomes `raw_user_meta_data`, which the user controls; a trigger that did `role = new.raw_user_meta_data ->> 'role'` would let anyone register as `super_admin`. The trigger inserts `id` (and maybe a display name) only, and `role` takes its column default `user`. Our reading of the pattern; ask Vera to confirm in the G1 review and Ada to test it ("sign up with `data: { role: 'super_admin' }`, expect `user`").
- Google sign-ins create `auth.users` rows too, so the same trigger covers both ways in.
- Trigger failures block sign-up. Ada's migration test must include a real insert into `auth.users` and check the profile row appears.
- The first `super_admin` is the owner's own account, set once by SQL after the owner has signed up. The runbook for that goes in `docs/auth/` (auth engineer) and the SQL itself comes from Ada.
- Deleting an auth user removes the profile (cascade). Household rows that reference users are Ada's decision.
