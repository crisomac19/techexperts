---
name: supabase-data-auth
description: "Hearthlist data layer on Supabase: schema ownership, tables, row-level security patterns, private photo storage with signed URLs, the profiles table and its locked role (user or super_admin), migrations, and RLS tests. Use for any table, policy, bucket, auth or data-access change."
metadata:
  roster-id: S10
---

# Supabase: data, auth and storage

Owner: **data-auth-engineer** (the only agent that writes migrations). Others request changes via their Handoff block with table, fields and reason.

## Tables (build plan + docs/03-architecture.md §7)
`profiles`, `households`, `household_members` (household_id, user_id, role), `chores`, `chore_photos`, `reminders`, `notification_prefs`, `pros` (incl. `place_id`), `jobs`, `quotes`, `payments`, optional `audit_events`.

## RLS: on for every table from day one
Membership check pattern. A `security definer` helper lives in a **private schema** (not exposed through the API), pins `search_path = ''`, schema-qualifies every name, and has execute revoked from `public` and `anon` (A31):
```sql
create schema if not exists private;
create function private.is_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.household_members m
                 where m.household_id = h and m.user_id = (select auth.uid()));
$$;
revoke execute on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;
grant usage on schema private to authenticated;
create policy "members read chores" on public.chores for select using (private.is_member(household_id));
create policy "members write chores" on public.chores for insert with check (private.is_member(household_id));
```
Pros: a pro sees a chore and its photos only when a `jobs` row links that chore to them (`jobs.pro_id = auth.uid()`).

## Storage
- One **private** bucket `chore-photos`; path `household/{household_id}/chore/{chore_id}/{uuid}.webp`.
- Storage policies mirror the table policies; serve with short-lived signed URLs (about 15 minutes).
- Strip EXIF location before upload (product document, asset rules).

## Roles (three different things)
- `profiles.role`: `user` (default) or `super_admin`. Platform role, one row per `auth.users` row, created by the signup trigger, which inserts only `id` and never reads a role from request metadata. Clients read their own row and can never write `role`: no update grant, no update policy, and a trigger lock. The owner sets `super_admin` in the SQL editor, only for a confirmed account with a verified TOTP factor. Spec: `docs/api/data-profiles.md`.
- Household role: `household_members.role` (per household).
- Pro status: a `pros` row, not a profile role.

Sign-in flows, the browser auth module and the function guards belong to **supabase-auth-engineer** (`supabase-auth-flows`, `function-auth-guard`). Allow password managers and paste (WCAG 3.3.8).

## Keys
Browser and functions use the project URL and the **publishable key**; RLS decides access. **No secret key or `service_role` key exists in our code or config** (owner rule). Cross-household work: a single-purpose `security definer` function (`search_path = ''`, `auth.uid()` checked in the body, execute revoked from `public` and `anon`), or a policy that lets the caller's own token do it. Any migration touching `profiles`, grants, `security definer` or `auth` gets a security-expert review.

## Migrations and tests
- `supabase/migrations/<timestamp>_<name>.sql`, forward-only, reviewed by security-expert.
- Every migration ships with RLS tests in `supabase/tests/`: user B can't select, update or delete household A's rows or photos; a pro sees only linked jobs.

## Plan
Free plan: 500 MB database, 2 projects, **pauses after a week of low activity**; Pro ($25/month) never pauses. Move to Pro before real households use it.
