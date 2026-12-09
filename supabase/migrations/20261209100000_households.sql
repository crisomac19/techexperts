-- Hearthlist v2, migration 1 of 3: households, members, invites. Shape: docs/adr/0005-v2-job-board.md.
-- Spec and run order: docs/api/data-job-board.md. Security change (RLS, grants, security definer): needs security-expert review.
--
-- OWNER: run in the Supabase SQL editor, in this order, dev project first, then production:
--   1. 20261209100000_households.sql   2. 20261209100100_chores.sql   3. 20261209100200_chore_photos_storage.sql
-- Safe to re-run: tables use IF NOT EXISTS, functions CREATE OR REPLACE, policies are dropped and recreated,
-- grants are idempotent. A re-run never alters an existing table's columns (forward-only).
-- The SQL editor runs the whole script as one transaction, so a failure leaves nothing half-applied.
-- No Supabase secret key and no service_role: every write is a security definer RPC that checks auth.uid().

do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found: this must run on a Supabase project.';
  end if;
  if current_setting('server_version_num')::int < 150000 then
    raise exception 'Postgres 15 or later is required (views with security_invoker). Found %.', current_setting('server_version');
  end if;
  if to_regclass('public.profiles') is null then
    raise notice 'public.profiles not found: run 20261208090000_profiles.sql and the two after it on this project. Continuing: nothing here depends on it.';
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
  timezone   text not null default 'UTC',  -- IANA name, validated by create_household against pg_timezone_names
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
-- v2: one household per user (ADR 0005 section 1). Drop this index to allow several; nothing else changes.
-- It also serves the policies that filter on user_id.
create unique index if not exists household_members_user_id_key on public.household_members (user_id);

-- The plaintext code is shown once to its creator and never stored: only a SHA-256 hash of the normalised code.
create table if not exists public.household_invites (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code_hash    bytea not null unique,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  used_by      uuid references auth.users (id) on delete set null,
  used_at      timestamptz,
  revoked_at   timestamptz,
  check (expires_at > created_at)
);
create index if not exists household_invites_household_idx on public.household_invites (household_id, created_at);

-- Failed redeem attempts for the brute-force limit. Private schema, no grants; only definer code touches it.
create table if not exists private.invite_attempts (
  user_id      uuid not null,
  attempted_at timestamptz not null default now()
);
create index if not exists invite_attempts_user_idx on private.invite_attempts (user_id, attempted_at);
alter table private.invite_attempts enable row level security;
revoke all on table private.invite_attempts from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Private helpers (schema not exposed through the API)
-- ---------------------------------------------------------------------------------------------
create or replace function private.is_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = h and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_owner(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = h and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

-- Trim, require 1..max characters, refuse control characters. Raises bad_input (22023).
create or replace function private.clean_text(p_val text, p_max int) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_val, ''));
begin
  if char_length(v) < 1 or char_length(v) > p_max or v ~ '[[:cntrl:]]' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  return v;
end
$$;

-- 10 characters from a 32-letter alphabet (no I, L, O, U) = 50 bits, shown as XXXXX-XXXXX.
-- Bits come only from the random positions of the uuid (ADR 0005 section 11.2): whole bytes 6 and 8 are skipped, so
-- neither the version nor the variant bits are ever used. Source: gen_random_uuid() (a strong RNG in core Postgres, so no pgcrypto is needed). Bytes 6 and 8 of a v4 uuid
-- hold fixed bits and are skipped. 256 mod 32 = 0, so there is no modulo bias.
create or replace function private.new_invite_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  v text := '';
  i int := 0;
begin
  while char_length(v) < 10 loop
    if i not in (6, 8, 22, 24) then
      v := v || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
    end if;
    i := i + 1;
  end loop;
  return substr(v, 1, 5) || '-' || substr(v, 6, 5);
end
$$;

-- Any case, spaces, hyphens; O is read as 0 and I or L as 1.
create or replace function private.normalize_invite_code(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011');
$$;

create or replace function private.invite_hash(p_normalized text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(p_normalized, 'UTF8'));
$$;

-- Removes a member and hands their unfinished jobs back to the board. Called only by definer RPCs.
create or replace function private.detach_member(p_household uuid, p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  -- JB-R1: take the household lock first (lock order: households by id, then invites), so an invite being created by
  -- the leaving member finishes before this runs, and one that starts after it sees they are no longer a member.
  perform 1 from public.households where id = p_household for update;
  if to_regclass('public.chores') is not null then
    -- each job handed back to the board gets an 'unassigned' event (chore_events exists from migration 2)
    with moved as (
      update public.chores
         set assignee_id = null,
             status = case when status in ('assigned', 'in_progress', 'reopened') then 'open'::public.chore_status else status end,
             updated_at = now()
       where household_id = p_household
         and assignee_id = p_user
         and status in ('assigned', 'in_progress', 'reopened', 'needs_pro')
      returning id, household_id)
    insert into public.chore_events (chore_id, household_id, actor_id, event)
    select m.id, m.household_id, (select auth.uid()), 'unassigned' from moved m;
  end if;
  -- JB-1: codes are shared inside a household, so a person who leaves or is removed may know the live one. Revoke every
  -- live invite of the household, or they could walk back in with it. The remaining members make a new one.
  update public.household_invites
     set revoked_at = now()
   where household_id = p_household and used_at is null and revoked_at is null;
  delete from public.household_members where household_id = p_household and user_id = p_user;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Row level security: clients read only. Every write is an RPC below.
-- ---------------------------------------------------------------------------------------------
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;

revoke all on table public.households, public.household_members, public.household_invites from anon, authenticated;
grant select on table public.households to authenticated;
grant select on table public.household_members to authenticated;
-- Invites: members may read their household's invites, but never the hash.
grant select (id, household_id, created_by, created_at, expires_at, used_by, used_at, revoked_at)
  on table public.household_invites to authenticated;

drop policy if exists "households: members read" on public.households;
create policy "households: members read" on public.households for select to authenticated
  using ( private.is_member(id) );

drop policy if exists "household_members: members read" on public.household_members;
create policy "household_members: members read" on public.household_members for select to authenticated
  using ( private.is_member(household_id) );

drop policy if exists "household_invites: members read" on public.household_invites;
create policy "household_invites: members read" on public.household_invites for select to authenticated
  using ( private.is_member(household_id) );
-- Deliberately no insert, update or delete policy and no such grant on any of the three tables.

-- ---------------------------------------------------------------------------------------------
-- RPCs: security definer, search_path '', auth.uid() checked, execute only for authenticated.
-- Error messages are fixed codes (SQLSTATE in brackets): not_authenticated [28000], not_allowed [42501],
-- not_found [P0002], bad_input [22023], bad_state / limit_reached / photo_missing [P0001].
-- ---------------------------------------------------------------------------------------------
create or replace function public.create_household(p_name text, p_timezone text, p_display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_name := private.clean_text(p_name, 60);
  p_display_name := private.clean_text(p_display_name, 40);
  p_timezone := coalesce(nullif(btrim(p_timezone), ''), 'UTC');
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone) then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if exists (select 1 from public.household_members m where m.user_id = v_uid) then
    raise exception 'already_in_household' using errcode = 'P0001';
  end if;
  insert into public.households (name, timezone, created_by) values (p_name, p_timezone, v_uid) returning id into v_id;
  insert into public.household_members (household_id, user_id, role, display_name) values (v_id, v_uid, 'owner', p_display_name);
  return v_id;
end
$$;

create or replace function public.set_display_name(p_household_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_name := private.clean_text(p_name, 40);
  update public.household_members set display_name = p_name where household_id = p_household_id and user_id = v_uid;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end
$$;

-- Any member. One live invite at a time (the others are revoked), at most 10 a day, none when the household is full.
-- Returns the plain code once.
create or replace function public.create_invite(p_household_id uuid) returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_code text;
  v_exp timestamptz;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- JB-5a: serialise with other invite creations and redeems on this household (one live invite, member cap).
  -- Lock order everywhere: households (by id), then invites.
  perform 1 from public.households h where h.id = p_household_id for update;
  -- JB-R1: membership may have ended while we waited for the lock (leave or remove); check again now that we hold it.
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if (select count(*) from public.household_members m where m.household_id = p_household_id) >= 8 then
    raise exception 'household_full' using errcode = 'P0001';
  end if;
  if (select count(*) from public.household_invites i
       where i.household_id = p_household_id and i.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  update public.household_invites i set revoked_at = now()
   where i.household_id = p_household_id and i.used_at is null and i.revoked_at is null and i.expires_at > now();
  v_code := private.new_invite_code();
  insert into public.household_invites (household_id, code_hash, created_by)
  values (p_household_id, private.invite_hash(private.normalize_invite_code(v_code)), v_uid)
  returning household_invites.expires_at into v_exp;
  return query select v_code, v_exp;
end
$$;

create or replace function public.revoke_invite(p_household_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.household_invites i set revoked_at = now()
   where i.household_id = p_household_id and i.used_at is null and i.revoked_at is null;
end
$$;

-- Outcomes are RETURNED, not raised: a failed attempt must be recorded, and an exception would roll the record back.
--   {ok:true, household_id, household_name}
--   {ok:false, error: too_many_attempts (+retry_after_seconds) | invalid_code | already_in_household | household_full | bad_input}
-- Wrong, expired, used and revoked codes give the same invalid_code. A caller whose own household has only them in it
-- and no chores has that empty household deleted, then joins.
create or replace function public.redeem_invite(p_code text, p_display_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_display_name, ''));
  v_hash bytea;
  v_norm text;
  v_hid uuid;
  v_hname text;
  v_fails int;
  v_wait int;
  v_mine uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  delete from private.invite_attempts where attempted_at < now() - interval '1 day';
  select count(*), coalesce(greatest(1, ceil(extract(epoch from (min(attempted_at) + interval '15 minutes' - now())))::int), 1)
    into v_fails, v_wait
    from private.invite_attempts a
   where a.user_id = v_uid and a.attempted_at > now() - interval '15 minutes';
  if v_fails >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts', 'retry_after_seconds', v_wait);
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 40 or v_name ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;

  v_norm := private.normalize_invite_code(p_code);
  if char_length(v_norm) = 10 then
    v_hash := private.invite_hash(v_norm);
    select i.household_id into v_hid from public.household_invites i
     where i.code_hash = v_hash and i.used_at is null and i.revoked_at is null and i.expires_at > now();
  end if;
  if v_hid is not null then
    -- JB-5b: lock the household being joined and the caller's own one, in id order, then re-check the invite under the
    -- lock. A join racing the auto-delete of an empty household now waits and finds the household gone or no longer empty.
    select m.household_id into v_mine from public.household_members m where m.user_id = v_uid;
    perform 1 from public.households h where h.id in (v_hid, v_mine) order by h.id for update;
    v_hid := null;
    select i.household_id into v_hid from public.household_invites i
     where i.code_hash = v_hash and i.used_at is null and i.revoked_at is null and i.expires_at > now()
       for update;
  end if;
  if v_hid is null then
    insert into private.invite_attempts (user_id) values (v_uid);
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  if (select count(*) from public.household_members m where m.household_id = v_hid) >= 8 then
    return jsonb_build_object('ok', false, 'error', 'household_full');
  end if;

  select m.household_id into v_mine from public.household_members m where m.user_id = v_uid;
  if v_mine is not null then
    if v_mine = v_hid
       or exists (select 1 from public.household_members m where m.household_id = v_mine and m.user_id <> v_uid)
       or exists (select 1 from public.chores c where c.household_id = v_mine) then
      return jsonb_build_object('ok', false, 'error', 'already_in_household');
    end if;
    delete from public.households where id = v_mine;  -- their empty household (cascades their membership)
  end if;

  insert into public.household_members (household_id, user_id, role, display_name) values (v_hid, v_uid, 'member', v_name);
  update public.household_invites set used_by = v_uid, used_at = now()
   where code_hash = v_hash and used_at is null;
  -- JB-4: the failure counter is NOT cleared on success; rows age out after a day.
  select h.name into v_hname from public.households h where h.id = v_hid;
  return jsonb_build_object('ok', true, 'household_id', v_hid, 'household_name', v_hname);
end
$$;

-- The leaver's active jobs go back to the board; if the only owner leaves, the longest-standing member becomes owner.
-- The last member may leave only when the household has no chores (then it is deleted): SQL cannot delete Storage objects.
create or replace function public.leave_household(p_household_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_others int;
  v_new_owner uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  -- JB-9: check membership BEFORE locking, so a stranger cannot lock a household they merely know the id of.
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform 1 from public.households h where h.id = p_household_id for update;
  select m.role into v_role from public.household_members m where m.household_id = p_household_id and m.user_id = v_uid;
  if v_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;  -- removed while we waited for the lock
  select count(*) into v_others from public.household_members m where m.household_id = p_household_id and m.user_id <> v_uid;

  if v_others = 0 then
    if exists (select 1 from public.chores c where c.household_id = p_household_id) then
      raise exception 'not_allowed' using errcode = '42501';  -- "Deleting a household comes later"
    end if;
    delete from public.households where id = p_household_id;
    return jsonb_build_object('household_deleted', true);
  end if;

  if v_role = 'owner'
     and not exists (select 1 from public.household_members m where m.household_id = p_household_id and m.user_id <> v_uid and m.role = 'owner') then
    select m.user_id into v_new_owner from public.household_members m
     where m.household_id = p_household_id and m.user_id <> v_uid order by m.joined_at, m.user_id limit 1;
    update public.household_members set role = 'owner' where household_id = p_household_id and user_id = v_new_owner;
  end if;
  perform private.detach_member(p_household_id, v_uid);
  return jsonb_build_object('household_deleted', false, 'new_owner', v_new_owner);
end
$$;

-- ===== remove_member: AWAITING OWNER ACCEPTANCE (ADR 0005 section 11.1). Isolated: to drop it, delete this function, its
-- two revoke/grant lines below and the word "remove_member" in the final notice; nothing else depends on it. =====
-- The OWNER can remove another member, so a partner who has moved out stops seeing the home's jobs and photos.
-- Their active jobs return to the board with one 'unassigned' event each, and every live invite is revoked (JB-1).
create or replace function public.remove_member(p_household_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.is_owner(p_household_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_user_id = v_uid then raise exception 'bad_input' using errcode = '22023'; end if;
  if not exists (select 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_user_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.detach_member(p_household_id, p_user_id);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Supabase grants execute to anon by default, so revoke it by name.
-- ---------------------------------------------------------------------------------------------
revoke all on function private.is_member(uuid) from public, anon;
revoke all on function private.is_owner(uuid) from public, anon;
revoke all on function private.clean_text(text, int) from public, anon, authenticated;
revoke all on function private.new_invite_code() from public, anon, authenticated;
revoke all on function private.normalize_invite_code(text) from public, anon, authenticated;
revoke all on function private.invite_hash(text) from public, anon, authenticated;
revoke all on function private.detach_member(uuid, uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.is_owner(uuid) to authenticated;

revoke all on function public.create_household(text, text, text) from public, anon;
revoke all on function public.set_display_name(uuid, text) from public, anon;
revoke all on function public.create_invite(uuid) from public, anon;
revoke all on function public.revoke_invite(uuid) from public, anon;
revoke all on function public.redeem_invite(text, text) from public, anon;
revoke all on function public.leave_household(uuid) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.create_household(text, text, text) to authenticated;
grant execute on function public.set_display_name(uuid, text) to authenticated;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.redeem_invite(text, text) to authenticated;
grant execute on function public.leave_household(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

-- Hardening (Quinn F-2): the signup trigger function is not callable by clients. Guarded: the profiles migrations may be absent.
do $hard$
begin
  if to_regprocedure('private.handle_new_user()') is not null then
    revoke execute on function private.handle_new_user() from public, anon, authenticated;
  end if;
  -- Quinn F-3: same for the profiles role-lock trigger function.
  if to_regprocedure('private.profiles_lock_columns()') is not null then
    revoke execute on function private.profiles_lock_columns() from public, anon, authenticated;
  end if;
end
$hard$;

do $done$
begin
  raise notice 'Hearthlist migration 1 of 3 applied: households, household_members, household_invites and 7 RPCs (6 from ADR 0005 plus remove_member).';
  raise notice 'Next: run 20261209100100_chores.sql, then 20261209100200_chore_photos_storage.sql.';
end
$done$;
