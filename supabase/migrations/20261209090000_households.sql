-- Hearthlist v2, migration 1 of 3: households, members, invites.
-- Spec: docs/api/data-job-board.md. Security change (RLS, grants, security definer): needs security-expert review.
--
-- OWNER: run in the Supabase SQL editor, in this order:
--   1. this file   2. 20261209090100_chores.sql   3. 20261209090200_chore_photos_storage.sql
-- Dev/preview project first, then production. Safe to re-run: tables use IF NOT EXISTS, functions use
-- CREATE OR REPLACE, policies are dropped and recreated, grants are idempotent. Forward-only: a re-run
-- never alters an existing table's columns. The SQL editor runs the whole script as one transaction,
-- so a failure leaves nothing half-applied.
-- No Supabase secret key, no service_role: every write goes through a security definer RPC that checks
-- auth.uid(), or through a user-scoped RLS policy.

do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found: this must run on a Supabase project.';
  end if;
  if to_regclass('public.profiles') is null then
    raise notice 'public.profiles not found: run supabase/migrations/20261208090000_profiles.sql (and the two after it) on this project first. Continuing: nothing here depends on it.';
  end if;
end
$pre$;

create schema if not exists private;  -- not exposed through the API

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table if not exists public.households (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);
-- The primary key leads with household_id; policies and RPCs also filter on user_id.
create index if not exists household_members_user_id_idx on public.household_members (user_id);

-- Invite codes are shown once to the creator and stored only as a SHA-256 hash of the normalised code.
create table if not exists public.household_invites (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code_hash    text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  used_by      uuid references auth.users (id) on delete set null,
  used_at      timestamptz,
  revoked_at   timestamptz,
  check (expires_at > created_at)
);
create index if not exists household_invites_household_id_idx on public.household_invites (household_id);

-- Failed redeem attempts, for the brute-force limit. Private schema, no grants, only definer code touches it.
create table if not exists private.invite_attempts (
  user_id      uuid not null,
  attempted_at timestamptz not null default now()
);
create index if not exists invite_attempts_user_idx on private.invite_attempts (user_id, attempted_at);
alter table private.invite_attempts enable row level security;
revoke all on table private.invite_attempts from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------
-- v2 allows one household per user. The schema stays many-to-many; this is the only place to change.
create or replace function private.max_households_per_user() returns int
language sql immutable set search_path = '' as $$ select 1 $$;

create or replace function private.is_household_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = h and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_household_owner(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = h and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

-- Trim, require 1..max characters, refuse control characters. Raises 22023 with the given code.
create or replace function private.clean_text(p_val text, p_max int, p_err text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_val, ''));
begin
  if char_length(v) < 1 or char_length(v) > p_max or v ~ '[[:cntrl:]]' then
    raise exception '%', p_err using errcode = '22023';
  end if;
  return v;
end
$$;

-- 16 characters from a 32-letter alphabet (no I, L, O, U) = 80 bits, from gen_random_uuid() (a strong RNG).
-- Bytes 6 and 8 of a v4 uuid hold fixed bits, so they are skipped. 256 mod 32 = 0, so there is no modulo bias.
create or replace function private.new_invite_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  v text := '';
  i int := 0;
begin
  while char_length(v) < 16 loop
    if i not in (6, 8, 22, 24) then
      v := v || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
    end if;
    i := i + 1;
  end loop;
  return substr(v, 1, 4) || '-' || substr(v, 5, 4) || '-' || substr(v, 9, 4) || '-' || substr(v, 13, 4);
end
$$;

-- Accept any case, spaces, dashes; read O as 0 and I or L as 1 (people mistype by hand).
create or replace function private.normalize_invite_code(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011');
$$;

create or replace function private.invite_hash(p_normalized text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_normalized, 'UTF8')), 'hex');
$$;

-- Removes a member and hands their unfinished jobs back to the board. Called only by definer RPCs.
create or replace function private.detach_member(p_household uuid, p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if to_regclass('public.chores') is not null then
    update public.chores
       set assigned_to = null,
           status = case when status in ('assigned', 'in_progress', 'reopened') then 'open' else status end,
           updated_at = now()
     where household_id = p_household
       and assigned_to = p_user
       and status in ('assigned', 'in_progress', 'reopened', 'needs_pro');
  end if;
  delete from public.household_members where household_id = p_household and user_id = p_user;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Row level security: read-only for clients. Every write is an RPC below.
-- ---------------------------------------------------------------------------------------------
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;

revoke all on table public.households, public.household_members, public.household_invites from anon, authenticated;
grant select on table public.households to authenticated;
grant select on table public.household_members to authenticated;
-- Invites: the owner may list them, but never the hash column.
grant select (id, household_id, created_by, created_at, expires_at, used_by, used_at, revoked_at)
  on table public.household_invites to authenticated;

drop policy if exists "households: members read" on public.households;
create policy "households: members read" on public.households for select to authenticated
  using ( private.is_household_member(id) );

drop policy if exists "household_members: members read" on public.household_members;
create policy "household_members: members read" on public.household_members for select to authenticated
  using ( private.is_household_member(household_id) );

drop policy if exists "household_invites: owner read" on public.household_invites;
create policy "household_invites: owner read" on public.household_invites for select to authenticated
  using ( private.is_household_owner(household_id) );
-- Deliberately no insert, update or delete policy and no such grant on any of the three tables.

-- ---------------------------------------------------------------------------------------------
-- RPCs (security definer, search_path '', auth.uid() checked, execute only for authenticated)
-- Errors: message is a machine code. 28000 not_authenticated, 42501 forbidden, P0002 not_found,
-- 22023 invalid input, P0001 state conflicts.
-- ---------------------------------------------------------------------------------------------
create or replace function public.create_household(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_name := private.clean_text(p_name, 60, 'invalid_name');
  p_display_name := private.clean_text(p_display_name, 40, 'invalid_display_name');
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if (select count(*) from public.household_members m where m.user_id = v_uid) >= private.max_households_per_user() then
    raise exception 'already_in_household' using errcode = 'P0001';
  end if;
  insert into public.households (name, created_by) values (p_name, v_uid) returning id into v_id;
  insert into public.household_members (household_id, user_id, role, display_name)
  values (v_id, v_uid, 'owner', p_display_name);
  return v_id;
end
$$;

create or replace function public.set_display_name(p_household uuid, p_display_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_display_name := private.clean_text(p_display_name, 40, 'invalid_display_name');
  update public.household_members set display_name = p_display_name
   where household_id = p_household and user_id = v_uid;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end
$$;

-- Owner only. Returns the plain code exactly once; only its hash is stored.
create or replace function public.create_invite(p_household uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text;
  v_id uuid;
  v_exp timestamptz;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_household_owner(p_household) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from public.household_members m where m.household_id = p_household) >= 8 then
    raise exception 'household_full' using errcode = 'P0001';
  end if;
  if (select count(*) from public.household_invites i
       where i.household_id = p_household and i.used_at is null and i.revoked_at is null and i.expires_at > now()) >= 5 then
    raise exception 'too_many_invites' using errcode = 'P0001';
  end if;
  v_code := private.new_invite_code();
  insert into public.household_invites (household_id, code_hash, created_by)
  values (p_household, private.invite_hash(private.normalize_invite_code(v_code)), v_uid)
  returning id, expires_at into v_id, v_exp;
  return jsonb_build_object('invite_id', v_id, 'code', v_code, 'expires_at', v_exp);
end
$$;

create or replace function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select household_id into v_h from public.household_invites where id = p_invite;
  if v_h is null or not private.is_household_owner(v_h) then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.household_invites set revoked_at = now()
   where id = p_invite and used_at is null and revoked_at is null;
end
$$;

-- Outcomes are RETURNED, not raised: a failed attempt must be counted, and an exception would roll the count back.
-- {ok:true, household_id} | {ok:false, error: invite_invalid | too_many_attempts | already_in_household | household_full}
-- Wrong, expired, used and revoked codes all give the same invite_invalid, so a guesser learns nothing.
create or replace function public.redeem_invite(p_code text, p_display_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_norm text;
  v_inv public.household_invites%rowtype;
  v_fails int;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_display_name := private.clean_text(p_display_name, 40, 'invalid_display_name');
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 1));

  delete from private.invite_attempts where attempted_at < now() - interval '1 day';
  select count(*), coalesce(greatest(1, ceil(extract(epoch from (min(attempted_at) + interval '15 minutes' - now())))::int), 1)
    into v_fails, v_wait
    from private.invite_attempts
   where user_id = v_uid and attempted_at > now() - interval '15 minutes';
  if v_fails >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts', 'retry_after_seconds', v_wait);
  end if;

  v_norm := private.normalize_invite_code(p_code);
  if char_length(v_norm) = 16 then
    select * into v_inv from public.household_invites
     where code_hash = private.invite_hash(v_norm) for update;
  end if;
  if v_inv.id is null or v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    insert into private.invite_attempts (user_id) values (v_uid);
    return jsonb_build_object('ok', false, 'error', 'invite_invalid');
  end if;

  if (select count(*) from public.household_members m where m.user_id = v_uid) >= private.max_households_per_user() then
    return jsonb_build_object('ok', false, 'error', 'already_in_household');
  end if;
  if (select count(*) from public.household_members m where m.household_id = v_inv.household_id) >= 8 then
    return jsonb_build_object('ok', false, 'error', 'household_full');
  end if;

  insert into public.household_members (household_id, user_id, role, display_name)
  values (v_inv.household_id, v_uid, 'member', p_display_name);
  update public.household_invites set used_by = v_uid, used_at = now() where id = v_inv.id;
  delete from private.invite_attempts where user_id = v_uid;
  return jsonb_build_object('ok', true, 'household_id', v_inv.household_id);
end
$$;

-- Leave. The last member must confirm that the household (and its jobs and photo rows) is deleted.
-- Delete the photo files from Storage BEFORE that call (a sole member may; see migration 3).
-- If the only owner leaves and others remain, the member who joined first becomes owner.
create or replace function public.leave_household(p_household uuid, p_delete_if_last boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_others int;
  v_new_owner uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform 1 from public.households where id = p_household for update;
  select role into v_role from public.household_members where household_id = p_household and user_id = v_uid;
  if v_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select count(*) into v_others from public.household_members where household_id = p_household and user_id <> v_uid;

  if v_others = 0 then
    if not coalesce(p_delete_if_last, false) then raise exception 'last_member' using errcode = 'P0001'; end if;
    delete from public.households where id = p_household;  -- cascades members, invites, chores, photo rows
    return jsonb_build_object('household_deleted', true);
  end if;

  if v_role = 'owner'
     and not exists (select 1 from public.household_members where household_id = p_household and user_id <> v_uid and role = 'owner') then
    select user_id into v_new_owner from public.household_members
     where household_id = p_household and user_id <> v_uid order by joined_at, user_id limit 1;
    update public.household_members set role = 'owner' where household_id = p_household and user_id = v_new_owner;
  end if;
  perform private.detach_member(p_household, v_uid);
  return jsonb_build_object('household_deleted', false, 'new_owner', v_new_owner);
end
$$;

-- Owner removes another member (a partner who has moved out must not keep seeing the home's photos).
create or replace function public.remove_member(p_household uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_household_owner(p_household) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user = v_uid then raise exception 'use_leave_household' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.household_members where household_id = p_household and user_id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.detach_member(p_household, p_user);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Supabase grants execute to anon by default, so revoke it by name.
-- ---------------------------------------------------------------------------------------------
revoke all on function private.max_households_per_user() from public, anon;
revoke all on function private.is_household_member(uuid) from public, anon;
revoke all on function private.is_household_owner(uuid) from public, anon;
revoke all on function private.clean_text(text, int, text) from public, anon, authenticated;
revoke all on function private.new_invite_code() from public, anon, authenticated;
revoke all on function private.normalize_invite_code(text) from public, anon, authenticated;
revoke all on function private.invite_hash(text) from public, anon, authenticated;
revoke all on function private.detach_member(uuid, uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_household_member(uuid) to authenticated;
grant execute on function private.is_household_owner(uuid) to authenticated;

revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.set_display_name(uuid, text) from public, anon;
revoke all on function public.create_invite(uuid) from public, anon;
revoke all on function public.revoke_invite(uuid) from public, anon;
revoke all on function public.redeem_invite(text, text) from public, anon;
revoke all on function public.leave_household(uuid, boolean) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.set_display_name(uuid, text) to authenticated;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.redeem_invite(text, text) to authenticated;
grant execute on function public.leave_household(uuid, boolean) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

do $done$
begin
  raise notice 'Hearthlist migration 1 of 3 applied: households, household_members, household_invites, 7 RPCs.';
  raise notice 'Next: run 20261209090100_chores.sql, then 20261209090200_chore_photos_storage.sql.';
end
$done$;
