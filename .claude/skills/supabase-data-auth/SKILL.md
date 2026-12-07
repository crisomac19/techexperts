---
name: supabase-data-auth
description: "Hearthlist data layer on Supabase: schema ownership, tables, row-level security patterns, private photo storage with signed URLs, auth roles for homeowners and pros, migrations, and RLS tests. Use for any table, policy, bucket, auth or data-access change."
metadata:
  roster-id: S10
---

# Supabase: data, auth and storage

Owner: **data-auth-engineer** (the only agent that writes migrations). Others request changes via their Handoff block with table, fields and reason.

## Tables (build plan + docs/03-architecture.md §7)
`profiles`, `households`, `household_members` (household_id, user_id, role), `chores`, `chore_photos`, `reminders`, `notification_prefs`, `pros` (incl. `place_id`), `jobs`, `quotes`, `payments`, optional `audit_events`.

## RLS: on for every table from day one
Membership check pattern:
```sql
create function public.is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members m
                 where m.household_id = h and m.user_id = auth.uid());
$$;
create policy "members read chores" on chores for select using (is_member(household_id));
create policy "members write chores" on chores for insert with check (is_member(household_id));
```
Pros: a pro sees a chore and its photos only when a `jobs` row links that chore to them (`jobs.pro_id = auth.uid()`).

## Storage
- One **private** bucket `chore-photos`; path `household/{household_id}/chore/{chore_id}/{uuid}.webp`.
- Storage policies mirror the table policies; serve with short-lived signed URLs (about 15 minutes).
- Strip EXIF location before upload (product document, asset rules).

## Auth
Roles: homeowner (default) and pro (set by the pro sign-up flow, never by the client alone). Allow password managers, paste and magic links (WCAG 3.3.8).

## Keys
Anon key: browser, safe with RLS. **Service-role key bypasses RLS**: Netlify Functions only, after verifying the caller.

## Migrations and tests
- `supabase/migrations/<timestamp>_<name>.sql`, forward-only, reviewed by security-expert.
- Every migration ships with RLS tests in `supabase/tests/`: user B can't select, update or delete household A's rows or photos; a pro sees only linked jobs.

## Plan
Free plan: 500 MB database, 2 projects, **pauses after a week of low activity**; Pro ($25/month) never pauses. Move to Pro before real households use it.
