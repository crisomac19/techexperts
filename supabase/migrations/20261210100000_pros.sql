-- Hearthlist v2.2 "Find pros nearby", migration 1 of 1: household ZIP, one saved pro per job, and the two quota gates the
-- Netlify functions call before they go to Google. Shape: docs/adr/0006-find-pros-nearby.md section 4. Spec: docs/api/data-pros.md.
-- Security change (RLS, grants, security definer): needs security-expert review.
--
-- OWNER: run in the Supabase SQL editor, dev project first, then production, AFTER the three 20261209 migrations and
-- BEFORE the front end that uses it is pushed to main (D23) and before GOOGLE_MAPS_API_KEY is added.
-- Safe to re-run: IF NOT EXISTS, CREATE OR REPLACE, policies dropped and recreated, grants idempotent. Forward-only: nothing
-- is dropped except the old chore_events check (replaced by a wider one) and policies this file recreates.
-- Do NOT re-run 20261209100100_chores.sql after this file: its create-or-replace of my_household has fewer columns than
-- the view now has, and Postgres refuses to drop a view column. Re-run this file instead (it recreates the view).
-- The SQL editor runs the whole script as one transaction, so a failure leaves nothing half-applied.
-- No Supabase secret key and no service_role: every write is a security definer RPC that checks auth.uid().
-- Google rule (ADR 0006 section 3): only the place ID is stored. No name, phone, address, rating or coordinates anywhere.

do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found: this must run on a Supabase project.';
  end if;
  if to_regclass('public.households') is null or to_regclass('public.chores') is null or to_regclass('public.chore_events') is null then
    raise exception 'The v2 job board is missing: run 20261209100000_households.sql and 20261209100100_chores.sql first.';
  end if;
  if to_regprocedure('private.chore_for_update(uuid)') is null or to_regprocedure('private.log_event(uuid, uuid, text, uuid)') is null then
    raise exception 'The v2 job board helpers are missing: run 20261209100100_chores.sql first.';
  end if;
end
$pre$;

-- ---------------------------------------------------------------------------------------------
-- households.zip: US five-digit only (no ZIP+4, no street, no coordinates). Null until a member sets it.
-- ---------------------------------------------------------------------------------------------
alter table public.households add column if not exists zip text;
do $zip$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.households'::regclass and conname = 'households_zip_check') then
    alter table public.households add constraint households_zip_check check (zip ~ '^[0-9]{5}$');
  end if;
end
$zip$;

-- ---------------------------------------------------------------------------------------------
-- chore_pros: one saved pro per job. Our own facts only (who, when) plus the place ID.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.chore_pros (
  chore_id     uuid primary key,
  household_id uuid not null,
  -- Google place ID: the only Google value we may store. The character set is unverified (ADR 0006 section 4); the live
  -- contract check confirms it with real IDs and this check is widened if needed.
  place_id     text not null check (char_length(place_id) between 1 and 512 and place_id ~ '^[A-Za-z0-9_-]+$'),
  saved_by     uuid references auth.users (id) on delete set null,
  saved_at     timestamptz not null default now(),
  -- the saved pro's household must be the job's household
  constraint chore_pros_chore_fk foreign key (chore_id, household_id)
    references public.chores (id, household_id) on delete cascade
);
create index if not exists chore_pros_household_idx on public.chore_pros (household_id);

-- The new events. actor_id only: no place ID and no name in an event.
alter table public.chore_events drop constraint if exists chore_events_event_check;
alter table public.chore_events add constraint chore_events_event_check check (event in
  ('created', 'claimed', 'assigned', 'unassigned', 'started', 'done', 'verified', 'reopened', 'needs_pro', 'cancelled',
   'pro_saved', 'pro_removed'));

-- Quota log for the two _begin RPCs. Private schema, no grants, no ZIP, query or place ID. No identity column on purpose:
-- hosted Supabase grants new sequences to clients by default, and there is nothing here a client needs to count.
create table if not exists private.pro_lookups (
  user_id      uuid not null references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  kind         text not null check (kind in ('search', 'details')),
  at           timestamptz not null default now()
);
create index if not exists pro_lookups_user_idx on private.pro_lookups (user_id, kind, at);
create index if not exists pro_lookups_household_idx on private.pro_lookups (household_id, kind, at);
alter table private.pro_lookups enable row level security;
revoke all on table private.pro_lookups from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row level security: clients read only.
-- ---------------------------------------------------------------------------------------------
alter table public.chore_pros enable row level security;
revoke all on table public.chore_pros from anon, authenticated;
grant select on table public.chore_pros to authenticated;
drop policy if exists "chore_pros: members read" on public.chore_pros;
create policy "chore_pros: members read" on public.chore_pros for select to authenticated
  using ( private.is_member(household_id) );
-- Deliberately no insert, update or delete policy and no such grant: a saved pro changes only through the RPCs.

-- ---------------------------------------------------------------------------------------------
-- my_household gains zip as its LAST column (create or replace may append). Same columns, same order, then zip.
-- ---------------------------------------------------------------------------------------------
create or replace view public.my_household with (security_invoker = true) as
select h.id as household_id, h.name, h.timezone,
       m.role as my_role, m.display_name as my_display_name,
       (select count(*) from public.household_members x where x.household_id = h.id)::int as member_count,
       exists (select 1 from public.chores c where c.household_id = h.id) as has_chores,
       h.zip
  from public.household_members m
  join public.households h on h.id = m.household_id
 where m.user_id = (select auth.uid());
revoke all on public.my_household from anon, authenticated;
grant select on public.my_household to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Private helper: how long until the next lookup of this kind is allowed? 0 = allowed now.
-- Counts rows in the window per user and per household. Called only by the _begin RPCs, after they hold the household lock.
-- ---------------------------------------------------------------------------------------------
create or replace function private.pro_lookup_wait(
  p_kind text, p_user uuid, p_household uuid,
  p_user_limit int, p_user_window interval, p_household_limit int, p_household_window interval) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
  v_at timestamptz;
  v_wait int := 0;
  v_hit boolean := false;
begin
  select count(*) into v_n from private.pro_lookups l
   where l.kind = p_kind and l.user_id = p_user and l.at > now() - p_user_window;
  if v_n >= p_user_limit then
    -- the (n - limit + 1)th oldest row must age out before there is room again
    select l.at into v_at from private.pro_lookups l
     where l.kind = p_kind and l.user_id = p_user and l.at > now() - p_user_window
     order by l.at offset (v_n - p_user_limit) limit 1;
    v_hit := true;
    v_wait := greatest(v_wait, ceil(extract(epoch from (v_at + p_user_window - now())))::int);
  end if;
  select count(*) into v_n from private.pro_lookups l
   where l.kind = p_kind and l.household_id = p_household and l.at > now() - p_household_window;
  if v_n >= p_household_limit then
    select l.at into v_at from private.pro_lookups l
     where l.kind = p_kind and l.household_id = p_household and l.at > now() - p_household_window
     order by l.at offset (v_n - p_household_limit) limit 1;
    v_hit := true;
    v_wait := greatest(v_wait, ceil(extract(epoch from (v_at + p_household_window - now())))::int);
  end if;
  return case when v_hit then greatest(v_wait, 1) else 0 end;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- RPCs: security definer, search_path '', auth.uid() required, membership checked in the body, execute for authenticated only.
-- Errors raised use the ADR 0005 codes: not_authenticated [28000], not_found [P0002], bad_input [22023], bad_state [P0001].
-- ---------------------------------------------------------------------------------------------

-- Any member (v2 members are equal; owner question 4, default). null clears it. Anything but five digits is bad_input.
-- No chore event; the last writer wins.
create or replace function public.set_household_zip(p_household_id uuid, p_zip text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_zip is not null then
    p_zip := btrim(p_zip);
    if p_zip !~ '^[0-9]{5}$' then raise exception 'bad_input' using errcode = '22023'; end if;
  end if;
  if p_household_id is null or not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.households set zip = p_zip where id = p_household_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end
$$;

-- Any member, only while the job is Needs a pro. Inserts, or replaces the saved pro ("change" is a second save).
-- Saving the same place again is a no-op (no second event), so a retry after a dropped connection is safe.
create or replace function public.save_chore_pro(p_chore_id uuid, p_place_id text) returns public.chore_pros
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
  r public.chore_pros;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_place_id is null or char_length(p_place_id) not between 1 and 512 or p_place_id !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  c := private.chore_for_update(p_chore_id);
  if c.status <> 'needs_pro' then raise exception 'bad_state' using errcode = 'P0001'; end if;
  select * into r from public.chore_pros p where p.chore_id = c.id;
  if found and r.place_id = p_place_id then return r; end if;
  insert into public.chore_pros (chore_id, household_id, place_id, saved_by, saved_at)
  values (c.id, c.household_id, p_place_id, v_uid, now())
  on conflict (chore_id) do update set place_id = excluded.place_id, saved_by = excluded.saved_by, saved_at = excluded.saved_at
  returning * into r;
  perform private.log_event(c.id, c.household_id, 'pro_saved');
  return r;
end
$$;

-- Any member, while the job is active (open, assigned, in progress, reopened, needs a pro). No saved pro: bad_state.
create or replace function public.remove_chore_pro(p_chore_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_chore_id);
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  delete from public.chore_pros where chore_id = c.id;
  if not found then raise exception 'bad_state' using errcode = 'P0001'; end if;
  perform private.log_event(c.id, c.household_id, 'pro_removed');
end
$$;

-- The functions call this BEFORE a Google Text Search. Outcomes are RETURNED, not raised, so the attempt row commits.
--   {ok:true, zip} | {ok:false, error: not_found | bad_state | zip_missing | rate_limited (+retry_after_seconds)}
-- not_found: no such job or not your household (one answer). bad_state: the job is not Needs a pro.
-- Limits (ADR 0006 section 2): 10 per user per hour, 15 per household per day (FP-3: the household cap
-- is lowered from 30 so one household cannot use up the project's Google daily cap of 30). Only an allowed search is recorded.
-- Lock order: the household row first (ADR 0005), so the household count is exact under concurrency.
create or replace function public.pro_search_begin(p_chore_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
  v_status public.chore_status;
  v_zip text;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select c.household_id into v_h from public.chores c where c.id = p_chore_id;
  if v_h is null or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  perform 1 from public.households h where h.id = v_h for no key update;
  if not found or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select c.status into v_status from public.chores c where c.id = p_chore_id;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status <> 'needs_pro' then return jsonb_build_object('ok', false, 'error', 'bad_state'); end if;
  select h.zip into v_zip from public.households h where h.id = v_h;
  if v_zip is null then return jsonb_build_object('ok', false, 'error', 'zip_missing'); end if;

  delete from private.pro_lookups where household_id = v_h and at < now() - interval '2 days';
  v_wait := private.pro_lookup_wait('search', v_uid, v_h, 10, interval '1 hour', 15, interval '1 day');
  if v_wait > 0 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', v_wait);
  end if;
  insert into private.pro_lookups (user_id, household_id, kind) values (v_uid, v_h, 'search');
  return jsonb_build_object('ok', true, 'zip', v_zip);
end
$$;

-- The functions call this BEFORE a Google Place Details call. Any job status; the place ID always comes from here.
--   {ok:true, place_id} | {ok:false, error: not_found | bad_state (no pro saved) | rate_limited (+retry_after_seconds)}
-- Limits: 60 per user per day, 20 per household per day (FP-3; the household cap binds first, the user limit stays as a backstop).
create or replace function public.pro_details_begin(p_chore_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
  v_place text;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select c.household_id into v_h from public.chores c where c.id = p_chore_id;
  if v_h is null or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  perform 1 from public.households h where h.id = v_h for no key update;
  if not found or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not exists (select 1 from public.chores c where c.id = p_chore_id) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select p.place_id into v_place from public.chore_pros p where p.chore_id = p_chore_id;
  if v_place is null then return jsonb_build_object('ok', false, 'error', 'bad_state'); end if;

  delete from private.pro_lookups where household_id = v_h and at < now() - interval '2 days';
  v_wait := private.pro_lookup_wait('details', v_uid, v_h, 60, interval '1 day', 20, interval '1 day');
  if v_wait > 0 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', v_wait);
  end if;
  insert into private.pro_lookups (user_id, household_id, kind) values (v_uid, v_h, 'details');
  return jsonb_build_object('ok', true, 'place_id', v_place);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Supabase grants execute to anon by default, so revoke it by name.
-- ---------------------------------------------------------------------------------------------
revoke all on function private.pro_lookup_wait(text, uuid, uuid, int, interval, int, interval) from public, anon, authenticated;

revoke all on function public.set_household_zip(uuid, text) from public, anon;
revoke all on function public.save_chore_pro(uuid, text) from public, anon;
revoke all on function public.remove_chore_pro(uuid) from public, anon;
revoke all on function public.pro_search_begin(uuid) from public, anon;
revoke all on function public.pro_details_begin(uuid) from public, anon;
grant execute on function public.set_household_zip(uuid, text) to authenticated;
grant execute on function public.save_chore_pro(uuid, text) to authenticated;
grant execute on function public.remove_chore_pro(uuid) to authenticated;
grant execute on function public.pro_search_begin(uuid) to authenticated;
grant execute on function public.pro_details_begin(uuid) to authenticated;

do $done$
begin
  raise notice 'Hearthlist v2.2 pros migration applied: households.zip, chore_pros, chore_events pro_saved and pro_removed, private.pro_lookups, my_household.zip and 5 RPCs.';
  raise notice 'Next (owner): add GOOGLE_MAPS_API_KEY in Netlify (docs/adr/0006-find-pros-nearby.md section 6), then ship the front end.';
end
$done$;
