-- Hearthlist v2, migration 2 of 3: chores, chore_photos, the chore RPCs, the urgency band and the two views.
-- Shape: docs/adr/0005-v2-job-board.md sections 1 to 4. Run AFTER 20261209100000_households.sql.
-- Safe to re-run (IF NOT EXISTS, CREATE OR REPLACE, policies dropped and recreated). Forward-only.
-- Security change (RLS, grants, security definer): needs security-expert review.

do $pre$
begin
  if to_regclass('public.households') is null or to_regclass('public.household_members') is null then
    raise exception 'Run 20261209100000_households.sql first.';
  end if;
  if to_regclass('storage.objects') is null then
    raise exception 'Supabase Storage is not available on this project (storage.objects is missing).';
  end if;
end
$pre$;

do $enum$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where n.nspname = 'public' and t.typname = 'chore_status') then
    create type public.chore_status as enum
      ('open', 'assigned', 'in_progress', 'done', 'verified', 'reopened', 'needs_pro', 'cancelled');
  end if;
end
$enum$;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table if not exists public.chores (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references public.households (id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 120),
  notes           text check (char_length(notes) <= 1000),
  room            text check (room is null or char_length(btrim(room)) between 1 and 40),
  category        text not null default 'other' check (category in (
                    'gas', 'electrical_hazard', 'water_leak_active', 'smoke_co_detector', 'broken_lock',
                    'leak', 'roof', 'gutter', 'mold',
                    'plumbing', 'electrical', 'appliance', 'heating_cooling', 'walls_paint', 'floors',
                    'doors_windows', 'yard_garden', 'cleaning', 'pests', 'other')),
  severity        text not null default 'normal' check (severity in ('low', 'normal', 'high')),
  status          public.chore_status not null default 'open',
  due_on          date,
  repeat_unit     text check (repeat_unit in ('day', 'week', 'month')),
  repeat_every    smallint,
  repeat_of       uuid references public.chores (id) on delete set null,
  created_by      uuid references auth.users (id) on delete set null,
  assignee_id     uuid references auth.users (id) on delete set null,
  completed_by    uuid references auth.users (id) on delete set null,
  completed_at    timestamptz,
  completion_note text check (char_length(completion_note) <= 500),
  verified_by     uuid references auth.users (id) on delete set null,
  verified_at     timestamptz,
  reopen_reason   text check (char_length(reopen_reason) between 1 and 300),
  reopened_at     timestamptz,
  cancelled_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint chores_repeat_pair check ((repeat_unit is null) = (repeat_every is null)),
  -- ADR 0005 section 10 Q6: day 1-365, week 1-52, month 1-12
  constraint chores_repeat_range check (repeat_unit is null
    or (repeat_unit = 'day' and repeat_every between 1 and 365)
    or (repeat_unit = 'week' and repeat_every between 1 and 52)
    or (repeat_unit = 'month' and repeat_every between 1 and 12)),
  constraint chores_repeat_needs_due check (repeat_unit is null or due_on is not null),
  constraint chores_id_household_key unique (id, household_id)
);
create index if not exists chores_household_status_idx on public.chores (household_id, status);
create index if not exists chores_household_due_idx on public.chores (household_id, due_on);
create index if not exists chores_assignee_idx on public.chores (assignee_id) where assignee_id is not null;
create index if not exists chores_completed_idx on public.chores (household_id, completed_by, completed_at) where completed_by is not null;
-- One next occurrence per completed chore (ADR 0005 section 4).
create unique index if not exists chores_repeat_of_key on public.chores (repeat_of);

create table if not exists public.chore_photos (
  id           uuid primary key default gen_random_uuid(),
  chore_id     uuid not null,
  household_id uuid not null,
  kind         text not null check (kind in ('before', 'after', 'progress')),
  storage_path text not null unique check (storage_path ~
    '^household/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/chore/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'),
  uploaded_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  -- the photo's household must be the chore's household
  constraint chore_photos_chore_fk foreign key (chore_id, household_id)
    references public.chores (id, household_id) on delete cascade
);
create index if not exists chore_photos_chore_idx on public.chore_photos (chore_id);
create index if not exists chore_photos_household_idx on public.chore_photos (household_id);

-- One row per transition, written only inside the RPCs. No free text (the reopen reason stays on chores).
create table if not exists public.chore_events (
  id           bigint generated always as identity primary key,
  chore_id     uuid not null,
  household_id uuid not null,
  actor_id     uuid references auth.users (id) on delete set null,
  event        text not null check (event in ('created', 'claimed', 'assigned', 'unassigned', 'started', 'done',
                                              'verified', 'reopened', 'needs_pro', 'cancelled')),
  assignee_id  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint chore_events_chore_fk foreign key (chore_id, household_id)
    references public.chores (id, household_id) on delete cascade
);
-- Hosted Supabase grants ALL on new sequences to anon and authenticated; the identity sequence must not be usable by clients.
revoke all on sequence public.chore_events_id_seq from public, anon, authenticated;
create index if not exists chore_events_chore_idx on public.chore_events (chore_id, created_at);
create index if not exists chore_events_household_idx on public.chore_events (household_id);

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------
-- Storage path: household/{household_id}/chore/{chore_id}/{uuid}.webp|.jpg (lower-case uuids). Null for any other shape.
create or replace function private.photo_path_parts(p_path text) returns text[]
language sql immutable set search_path = '' as $$
  select regexp_match(p_path,
    '^household/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/chore/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:webp|jpg)$');
$$;
create or replace function private.photo_path_household(p_path text) returns uuid
language sql immutable set search_path = '' as $$
  select (private.photo_path_parts(p_path))[1]::uuid;
$$;
create or replace function private.photo_path_chore(p_path text) returns uuid
language sql immutable set search_path = '' as $$
  select (private.photo_path_parts(p_path))[2]::uuid;
$$;
create or replace function private.photo_path_ok(p_path text, p_household uuid, p_chore uuid) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(private.photo_path_household(p_path) = p_household and private.photo_path_chore(p_path) = p_chore, false);
$$;

-- Storage insert policy: the chore must exist in that household and still be active.
create or replace function private.chore_is_active_in(p_household uuid, p_chore uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chores c
    where c.id = p_chore and c.household_id = p_household
      and c.status in ('open', 'assigned', 'in_progress', 'reopened', 'needs_pro'));
$$;

-- Does the uploaded object exist (and, where Storage has owner_id, did the caller upload it)?
-- Created dynamically so a project without storage.objects.owner_id still gets a working function (with a notice).
do $obj$
declare v_sql text;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'storage' and table_name = 'objects' and column_name = 'owner_id') then
    v_sql := $f$
      create or replace function private.photo_object_ok(p_path text, p_uid uuid) returns boolean
      language sql stable security definer set search_path = '' as $b$
        select exists (select 1 from storage.objects o
                        where o.bucket_id = 'chore-photos' and o.name = p_path and o.owner_id = p_uid::text)
      $b$ $f$;
  else
    -- JB-6: fail closed. Without owner_id we cannot tell who uploaded an object, and a weaker function would let a member
    -- attach another member's upload as their own. Stop here; the owner checks the Storage schema (API note section 1).
    raise exception 'storage.objects.owner_id not found: cannot check who uploaded a photo. Stop and tell the developer; nothing was applied.';
  end if;
  execute v_sql;
end
$obj$;

-- Appends one event for the caller. Used by every transition RPC; not callable by clients.
create or replace function private.log_event(p_chore uuid, p_household uuid, p_event text, p_assignee uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.chore_events (chore_id, household_id, actor_id, event, assignee_id)
  values (p_chore, p_household, (select auth.uid()), p_event, p_assignee);
$$;

create or replace function private.chore_is_active(p_status public.chore_status) returns boolean
language sql immutable set search_path = '' as $$
  select p_status in ('open', 'assigned', 'in_progress', 'reopened', 'needs_pro');
$$;

-- Creator, or any member once the creator has left the household (ADR 0005 section 2).
create or replace function private.acts_as_creator(c public.chores) returns boolean
language sql stable security definer set search_path = '' as $$
  select c.created_by = (select auth.uid())
      or not exists (select 1 from public.household_members m
                      where m.household_id = c.household_id and m.user_id = c.created_by);
$$;

-- Locks and returns the chore after checking the caller belongs to its household.
-- "Missing" and "not your household" both raise not_found (no existence oracle).
create or replace function private.chore_for_update(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare
  v_h uuid;
  c public.chores;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select h.household_id into v_h from public.chores h where h.id = p_id;
  if v_h is null or not private.is_member(v_h) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into c from public.chores where id = p_id for update;
  return c;
end
$$;

-- Next due date: step from the old due date until it is after today (household timezone).
create or replace function private.next_due_on(p_due date, p_unit text, p_every int, p_today date) returns date
language plpgsql immutable set search_path = '' as $$
declare
  v date := p_due;
  v_step interval := case p_unit
    when 'day' then p_every * interval '1 day'
    when 'week' then p_every * interval '7 days'
    else p_every * interval '1 month' end;
  i int := 0;
begin
  loop
    v := (v + v_step)::date;
    i := i + 1;
    exit when v > p_today or i >= 5000;
  end loop;
  if v <= p_today then v := p_today + 1; end if;
  return v;
end
$$;

-- Urgency (01 section 3.1). Plain invoker functions: the views below call them as the reader.
create or replace function private.urgency_score(p_category text, p_severity text, p_due_on date, p_created_at timestamptz, p_today date) returns int
language sql stable set search_path = '' as $$
  select least(100,
      case when p_category in ('gas', 'electrical_hazard', 'water_leak_active', 'smoke_co_detector', 'broken_lock') then 40 else 0 end
    + case when p_category in ('leak', 'roof', 'gutter', 'mold', 'water_leak_active') or p_severity = 'high' then 20 else 0 end
    + case when p_due_on is not null and p_due_on < p_today
           then floor(least(20.0, 20.0 * (p_today - p_due_on) / 14))::int else 0 end
    + floor(least(10.0, 10.0 * greatest(0, p_today - (p_created_at at time zone 'UTC')::date) / 60))::int);
$$;

-- 'urgent' | 'soon' | null. Only active statuses get a band. Two v2 floors (ADR 0005 section 3, no reminder signal yet):
-- a safety category is at least soon; a safety category with high severity is urgent.
create or replace function private.urgency_band(p_status text, p_category text, p_severity text, p_due_on date, p_created_at timestamptz, p_today date) returns text
language sql stable set search_path = '' as $$
  select case
    when p_status not in ('open', 'assigned', 'in_progress', 'reopened', 'needs_pro') then null
    when p_category in ('gas', 'electrical_hazard', 'water_leak_active', 'smoke_co_detector', 'broken_lock') and p_severity = 'high' then 'urgent'
    when private.urgency_score(p_category, p_severity, p_due_on, p_created_at, p_today) >= 80 then 'urgent'
    when private.urgency_score(p_category, p_severity, p_due_on, p_created_at, p_today) >= 50
      or p_category in ('gas', 'electrical_hazard', 'water_leak_active', 'smoke_co_detector', 'broken_lock') then 'soon'
    else null end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Row level security: clients read only.
-- ---------------------------------------------------------------------------------------------
alter table public.chores enable row level security;
alter table public.chore_photos enable row level security;
alter table public.chore_events enable row level security;
revoke all on table public.chores, public.chore_photos, public.chore_events from anon, authenticated;
grant select on table public.chores to authenticated;
grant select on table public.chore_photos to authenticated;
grant select on table public.chore_events to authenticated;

drop policy if exists "chores: members read" on public.chores;
create policy "chores: members read" on public.chores for select to authenticated
  using ( private.is_member(household_id) );
drop policy if exists "chore_events: members read" on public.chore_events;
create policy "chore_events: members read" on public.chore_events for select to authenticated
  using ( private.is_member(household_id) );
drop policy if exists "chore_photos: members read" on public.chore_photos;
create policy "chore_photos: members read" on public.chore_photos for select to authenticated
  using ( private.is_member(household_id) );
-- No insert, update or delete policy and no such grant: photos and chores change only through the RPCs.

-- ---------------------------------------------------------------------------------------------
-- Views (security_invoker: the reader's RLS applies). The score is never exposed, only the band.
-- ---------------------------------------------------------------------------------------------
create or replace view public.chore_board with (security_invoker = true) as
select c.*,
       b.urgency_band,
       case b.urgency_band when 'urgent' then 0 when 'soon' then 1 else 2 end as urgency_rank,
       (private.chore_is_active(c.status) and c.due_on is not null and c.due_on < t.today) as is_overdue,
       (c.status = 'done' and c.completed_by is distinct from (select auth.uid())) as can_check
  from public.chores c
  join public.households h on h.id = c.household_id
 cross join lateral (select (now() at time zone h.timezone)::date as today) t
 cross join lateral (select private.urgency_band(c.status::text, c.category, c.severity, c.due_on, c.created_at, t.today) as urgency_band) b;

create or replace view public.household_fair_share with (security_invoker = true) as
select m.household_id,
       m.user_id,
       m.display_name,
       (select count(*) from public.chores c
         where c.household_id = m.household_id and c.completed_by = m.user_id
           and c.status in ('done', 'verified') and c.completed_at > now() - interval '30 days')::int as completed_30d
  from public.household_members m;

-- The caller's household (one row, or none before the first household). Counts what RLS lets the caller see.
create or replace view public.my_household with (security_invoker = true) as
select h.id as household_id, h.name, h.timezone,
       m.role as my_role, m.display_name as my_display_name,
       (select count(*) from public.household_members x where x.household_id = h.id)::int as member_count,
       exists (select 1 from public.chores c where c.household_id = h.id) as has_chores
  from public.household_members m
  join public.households h on h.id = m.household_id
 where m.user_id = (select auth.uid());

revoke all on public.chore_board, public.household_fair_share, public.my_household from anon, authenticated;
grant select on public.chore_board, public.household_fair_share, public.my_household to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Chore RPCs. Every one: security definer, search_path '', auth.uid() required, membership checked,
-- the row locked (private.chore_for_update) before its status is read.
-- ---------------------------------------------------------------------------------------------
create or replace function public.create_chore(
  p_household_id uuid, p_title text,
  p_id uuid default null, p_notes text default null, p_room text default null,
  p_category text default 'other', p_severity text default 'normal', p_due_on date default null,
  p_repeat_unit text default null, p_repeat_every int default null, p_assignee_id uuid default null
) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_member(p_household_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  p_title := private.clean_text(p_title, 120);
  if p_id is not null then
    select * into c from public.chores where id = p_id;
    if found then
      -- replay of the same request (e.g. after a dropped connection): return what exists
      if c.household_id = p_household_id and c.created_by = v_uid then return c; end if;
      raise exception 'bad_input' using errcode = '22023';
    end if;
  end if;
  if p_assignee_id is not null and not exists (
       select 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_assignee_id) then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  if (select count(*) from public.chores x where x.household_id = p_household_id and private.chore_is_active(x.status)) >= 500 then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  begin
    insert into public.chores (id, household_id, title, notes, room, category, severity, due_on,
                               repeat_unit, repeat_every, created_by, assignee_id)
    values (coalesce(p_id, gen_random_uuid()), p_household_id, p_title, nullif(btrim(p_notes), ''), nullif(btrim(p_room), ''),
            coalesce(p_category, 'other'), coalesce(p_severity, 'normal'), p_due_on,
            p_repeat_unit, p_repeat_every, v_uid, p_assignee_id)
    returning * into c;
    if p_assignee_id is not null then
      update public.chores set status = 'assigned' where id = c.id returning * into c;
    end if;
  exception when check_violation then
    raise exception 'bad_input' using errcode = '22023';
  end;
  perform private.log_event(c.id, c.household_id, 'created', p_assignee_id);
  return c;
end
$$;

create or replace function public.update_chore(
  p_id uuid, p_title text, p_category text, p_severity text,
  p_notes text default null, p_room text default null, p_due_on date default null,
  p_repeat_unit text default null, p_repeat_every int default null
) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
begin
  c := private.chore_for_update(p_id);
  if not (private.acts_as_creator(c) or coalesce(c.assignee_id = v_uid, false)) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  p_title := private.clean_text(p_title, 120);
  begin
    update public.chores
       set title = p_title, notes = nullif(btrim(p_notes), ''), room = nullif(btrim(p_room), ''),
           category = p_category, severity = p_severity, due_on = p_due_on,
           repeat_unit = p_repeat_unit, repeat_every = p_repeat_every, updated_at = now()
     where id = c.id returning * into c;
  exception when check_violation then
    raise exception 'bad_input' using errcode = '22023';
  end;
  return c;
end
$$;

create or replace function public.claim_chore(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  if not private.chore_is_active(c.status) or c.assignee_id is not null then raise exception 'bad_state' using errcode = 'P0001'; end if;
  update public.chores set assignee_id = (select auth.uid()), status = 'assigned', updated_at = now()
   where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'claimed', c.assignee_id);
  return c;
end
$$;

-- Creator or current assignee. A member (null = back to the board). The new assignee must be a member.
create or replace function public.assign_chore(p_id uuid, p_assignee_id uuid default null) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
begin
  c := private.chore_for_update(p_id);
  if not (private.acts_as_creator(c) or coalesce(c.assignee_id = v_uid, false)) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  if p_assignee_id is not null and not exists (
       select 1 from public.household_members m where m.household_id = c.household_id and m.user_id = p_assignee_id) then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  update public.chores
     set assignee_id = p_assignee_id,
         status = case when p_assignee_id is null then 'open'::public.chore_status else 'assigned'::public.chore_status end,
         updated_at = now()
   where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, case when p_assignee_id is null then 'unassigned' else 'assigned' end, p_assignee_id);
  return c;
end
$$;

create or replace function public.start_chore(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  if c.assignee_id is distinct from (select auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if c.status not in ('assigned', 'reopened') then raise exception 'bad_state' using errcode = 'P0001'; end if;
  update public.chores set status = 'in_progress', updated_at = now() where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'started');
  return c;
end
$$;

-- Done with the after-photo in one step. The assignee, or any member when unassigned. Goes straight to verified only when
-- the completer is the household's only member. Creates the next occurrence of a repeating job.
create or replace function public.complete_chore(p_id uuid, p_photo_path text, p_note text default null) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_self boolean;
  v_today date;
  v_next uuid;
begin
  c := private.chore_for_update(p_id);
  if c.assignee_id is not null and c.assignee_id <> v_uid then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  if v_note is not null and (char_length(v_note) > 500 or v_note ~ '[[:cntrl:]]') then raise exception 'bad_input' using errcode = '22023'; end if;
  if p_photo_path is null or not private.photo_path_ok(p_photo_path, c.household_id, c.id)
     or not private.photo_object_ok(p_photo_path, v_uid) then
    raise exception 'photo_missing' using errcode = 'P0001';
  end if;
  if (select count(*) from public.chore_photos p where p.chore_id = c.id) >= 10 then raise exception 'limit_reached' using errcode = 'P0001'; end if;
  begin
    insert into public.chore_photos (chore_id, household_id, kind, storage_path, uploaded_by)
    values (c.id, c.household_id, 'after', p_photo_path, v_uid);
  exception when unique_violation then
    raise exception 'bad_input' using errcode = '22023';
  end;

  -- Auto-verify only when nobody else can check (a household of one). Otherwise it waits for a checker (ADR 0005 section 10 Q1).
  v_self := (select count(*) from public.household_members m where m.household_id = c.household_id) = 1;
  update public.chores
     set status = case when v_self then 'verified'::public.chore_status else 'done'::public.chore_status end,
         assignee_id = coalesce(assignee_id, v_uid),
         completed_by = v_uid, completed_at = now(), completion_note = v_note,
         verified_by = case when v_self then v_uid end, verified_at = case when v_self then now() end,
         updated_at = now()
   where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'done');
  if v_self then perform private.log_event(c.id, c.household_id, 'verified'); end if;

  if c.repeat_unit is not null then
    select (now() at time zone h.timezone)::date into v_today from public.households h where h.id = c.household_id;
    insert into public.chores (household_id, title, notes, room, category, severity, status, due_on,
                               repeat_unit, repeat_every, repeat_of, created_by, assignee_id)
    values (c.household_id, c.title, c.notes, c.room, c.category, c.severity,
            case when c.assignee_id is null then 'open'::public.chore_status else 'assigned'::public.chore_status end,
            private.next_due_on(c.due_on, c.repeat_unit, c.repeat_every, v_today),
            c.repeat_unit, c.repeat_every, c.id, c.created_by, c.assignee_id)
    on conflict (repeat_of) do nothing
    returning id into v_next;
    -- the new occurrence starts its history with 'created', actor = the person who completed the last one
    if v_next is not null then perform private.log_event(v_next, c.household_id, 'created', c.assignee_id); end if;
  end if;
  return c;
end
$$;

create or replace function public.verify_chore(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  -- checker: any member except whoever completed it
  if c.completed_by is not distinct from (select auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if c.status <> 'done' then raise exception 'bad_state' using errcode = 'P0001'; end if;
  update public.chores set status = 'verified', verified_by = (select auth.uid()), verified_at = now(), updated_at = now()
   where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'verified');
  return c;
end
$$;

create or replace function public.reopen_chore(p_id uuid, p_reason text) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  if c.completed_by is not distinct from (select auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if c.status <> 'done' then raise exception 'bad_state' using errcode = 'P0001'; end if;  -- never from verified
  p_reason := private.clean_text(p_reason, 300);
  update public.chores
     set status = 'reopened', reopen_reason = p_reason, reopened_at = now(),
         completed_by = null, completed_at = null, completion_note = null, updated_at = now()
   where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'reopened');
  return c;
end
$$;

create or replace function public.mark_needs_pro(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  if c.status not in ('open', 'assigned', 'in_progress', 'reopened') then raise exception 'bad_state' using errcode = 'P0001'; end if;
  update public.chores set status = 'needs_pro', updated_at = now() where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'needs_pro');
  return c;
end
$$;

create or replace function public.cancel_chore(p_id uuid) returns public.chores
language plpgsql security definer set search_path = '' as $$
declare c public.chores;
begin
  c := private.chore_for_update(p_id);
  if not private.acts_as_creator(c) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  update public.chores set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = c.id returning * into c;
  perform private.log_event(c.id, c.household_id, 'cancelled');
  return c;
end
$$;

-- A before or progress photo (the after photo only goes in through complete_chore). Returns the photo id; a retry of
-- the same path returns the existing id.
create or replace function public.add_chore_photo(p_id uuid, p_kind text, p_photo_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  c public.chores;
  v_pid uuid;
begin
  c := private.chore_for_update(p_id);
  if p_kind is null or p_kind not in ('before', 'progress') then raise exception 'bad_input' using errcode = '22023'; end if;
  select p.id into v_pid from public.chore_photos p where p.storage_path = p_photo_path and p.chore_id = c.id;
  if v_pid is not null then return v_pid; end if;
  if not private.chore_is_active(c.status) then raise exception 'bad_state' using errcode = 'P0001'; end if;
  if p_photo_path is null or not private.photo_path_ok(p_photo_path, c.household_id, c.id)
     or not private.photo_object_ok(p_photo_path, v_uid) then
    raise exception 'photo_missing' using errcode = 'P0001';
  end if;
  if (select count(*) from public.chore_photos p where p.chore_id = c.id) >= 10 then raise exception 'limit_reached' using errcode = 'P0001'; end if;
  begin
    insert into public.chore_photos (chore_id, household_id, kind, storage_path, uploaded_by)
    values (c.id, c.household_id, p_kind, p_photo_path, v_uid) returning id into v_pid;
  exception when unique_violation then
    raise exception 'bad_input' using errcode = '22023';
  end;
  return v_pid;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------------------------
revoke all on function private.photo_path_parts(text) from public, anon;
revoke all on function private.photo_path_household(text) from public, anon;
revoke all on function private.photo_path_chore(text) from public, anon;
revoke all on function private.photo_path_ok(text, uuid, uuid) from public, anon, authenticated;
revoke all on function private.chore_is_active_in(uuid, uuid) from public, anon;
revoke all on function private.photo_object_ok(text, uuid) from public, anon, authenticated;
revoke all on function private.chore_is_active(public.chore_status) from public, anon;
revoke all on function private.acts_as_creator(public.chores) from public, anon, authenticated;
revoke all on function private.log_event(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function private.chore_for_update(uuid) from public, anon, authenticated;
revoke all on function private.next_due_on(date, text, int, date) from public, anon, authenticated;
revoke all on function private.urgency_score(text, text, date, timestamptz, date) from public, anon;
revoke all on function private.urgency_band(text, text, text, date, timestamptz, date) from public, anon;
-- used inside policies and views, which run as the reader:
grant execute on function private.photo_path_parts(text) to authenticated;
grant execute on function private.photo_path_household(text) to authenticated;
grant execute on function private.photo_path_chore(text) to authenticated;
grant execute on function private.chore_is_active_in(uuid, uuid) to authenticated;
grant execute on function private.chore_is_active(public.chore_status) to authenticated;
grant execute on function private.urgency_score(text, text, date, timestamptz, date) to authenticated;
grant execute on function private.urgency_band(text, text, text, date, timestamptz, date) to authenticated;

revoke all on function public.create_chore(uuid, text, uuid, text, text, text, text, date, text, int, uuid) from public, anon;
revoke all on function public.update_chore(uuid, text, text, text, text, text, date, text, int) from public, anon;
revoke all on function public.claim_chore(uuid) from public, anon;
revoke all on function public.assign_chore(uuid, uuid) from public, anon;
revoke all on function public.start_chore(uuid) from public, anon;
revoke all on function public.complete_chore(uuid, text, text) from public, anon;
revoke all on function public.verify_chore(uuid) from public, anon;
revoke all on function public.reopen_chore(uuid, text) from public, anon;
revoke all on function public.mark_needs_pro(uuid) from public, anon;
revoke all on function public.cancel_chore(uuid) from public, anon;
revoke all on function public.add_chore_photo(uuid, text, text) from public, anon;
grant execute on function public.create_chore(uuid, text, uuid, text, text, text, text, date, text, int, uuid) to authenticated;
grant execute on function public.update_chore(uuid, text, text, text, text, text, date, text, int) to authenticated;
grant execute on function public.claim_chore(uuid) to authenticated;
grant execute on function public.assign_chore(uuid, uuid) to authenticated;
grant execute on function public.start_chore(uuid) to authenticated;
grant execute on function public.complete_chore(uuid, text, text) to authenticated;
grant execute on function public.verify_chore(uuid) to authenticated;
grant execute on function public.reopen_chore(uuid, text) to authenticated;
grant execute on function public.mark_needs_pro(uuid) to authenticated;
grant execute on function public.cancel_chore(uuid) to authenticated;
grant execute on function public.add_chore_photo(uuid, text, text) to authenticated;

do $done$
begin
  raise notice 'Hearthlist migration 2 of 3 applied: chores, chore_photos, chore_events, views chore_board, household_fair_share and my_household, 11 chore RPCs.';
  raise notice 'Next: run 20261209100200_chore_photos_storage.sql.';
end
$done$;
