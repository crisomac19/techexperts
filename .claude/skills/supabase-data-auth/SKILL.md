---
name: supabase-data-auth
description: "Hearthlist data layer on Supabase: schema ownership, tables, row-level security patterns, private photo storage, read-only client tables with write-through RPCs, the profiles table and its locked role (user or super_admin), migrations, and RLS tests. Use for any table, policy, bucket, auth or data-access change."
metadata:
  roster-id: S10
---

# Supabase: data, auth and storage

Owner: **data-auth-engineer** (the only agent that writes migrations). Others request changes via their Handoff block with table, fields and reason.

## Tables (build plan + docs/03-architecture.md §7)
Full target: `profiles`, `households`, `household_members` (household_id, user_id, role), `chores`, `chore_photos`, `reminders`, `notification_prefs`, `pros` (incl. `place_id`), `jobs`, `quotes`, `payments`, optional `audit_events`.

**v2 (Phase 2a job board, `docs/adr/0005-v2-job-board.md`) builds only:** `households` (with an IANA `timezone`), `household_members` (`display_name`; one household per user), `household_invites` (`code_hash` only, never the code), `private.invite_attempts`, `chores`, `chore_events`, `chore_photos`, and the views `chore_board`, `household_fair_share`, `my_household`. Not in v2: `reminders`, `notification_prefs`, `pros`, `jobs`, `quotes`, `payments`, a stored urgency column.

## v2 write rules (ADR 0005 §1 to §3)
- **Clients only read.** `select` grants and policies, no insert, update or delete grant on any v2 table.
- **Every write is a `security definer` RPC** (one per action: `create_chore`, `claim_chore`, `complete_chore`, `verify_chore`, household and invite RPCs). Each: `search_path = ''`, `auth.uid()` checked, membership checked in the body, `select ... for update` before the status check, execute revoked from `public` and `anon`. Errors use a fixed vocabulary (`not_found`, `not_allowed`, `bad_state`, `bad_input`, `photo_missing`, `limit_reached`). A new chore field means an RPC signature change, not just a column.
- **`due_on` is a `date`, read with the household's timezone** (`households.timezone`; "today" is `(now() at time zone timezone)::date`). Never a `timestamptz`: it avoids daylight-saving drift in repeats.
- **The urgency band is computed at read time** in `chore_board` (`security_invoker = true`) from `private.urgency_score(...)`. The score is never a column and never shown as a number: the UI gets `urgent`, `soon` or null, plus `urgency_rank` for ordering.
- Every view in `public` is `security_invoker = true` (a test asserts it).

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
- Storage policies mirror the table policies: read for members of the household in path segment 2; upload for members only against an active chore of that household; no update or delete in v2. Cap uploads per chore folder and per user per day (review JB-3).
- **Members view photos with `download()` and an object URL, not signed URLs** (ADR 0005 §6, JB-11). Main-site CSP `img-src` is `'self' data: blob:`; never add the Supabase host to it. Pro photo access stays held (ADR 0002 §9 row c); only that future case uses short signed URLs, with security-expert review.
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
- Every migration ships with RLS tests in `supabase/tests/`: user B can't select, update or delete household A's rows or photos; a pro sees only linked jobs (when pros exist). For v2, one allow and one deny test per RPC, and a client `insert`/`update` on a v2 table is refused.

## Plan
Free plan: 500 MB database, 2 projects, **pauses after a week of low activity**; Pro ($25/month) never pauses. Move to Pro before real households use it.
