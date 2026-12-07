-- Hearthlist migration sketch: households, members, chores, jobs and the chore-photos bucket policies.
-- Pattern from https://supabase.com/docs/guides/database/postgres/row-level-security
create schema private;  -- not exposed through the API

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  primary key (household_id, user_id)
);
-- The primary key leads with household_id, so policies filtering on user_id need their own index.
create index household_members_user_id_idx on public.household_members (user_id);

create table public.chores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  done boolean not null default false
);
create index chores_household_id_idx on public.chores (household_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  chore_id uuid not null references public.chores (id) on delete cascade,
  pro_id uuid not null
);
create index jobs_chore_id_idx on public.jobs (chore_id);
create index jobs_pro_id_idx on public.jobs (pro_id);

-- Security definer helpers: they read household_members without RLS recursion.
-- search_path = '' so every name must be schema-qualified.
create function private.is_household_member(hid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = (select auth.uid())
  )
$$;
create function private.is_linked_pro(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    where j.chore_id = cid and j.pro_id = (select auth.uid())
  )
$$;
-- household/{household_id}/chore/{chore_id}/{file}: returns null for any other shape.
create function private.household_from_path(object_name text) returns uuid
language plpgsql immutable set search_path = '' as $$
declare parts text[] := storage.foldername(object_name);
begin
  if array_length(parts, 1) <> 4 or parts[1] <> 'household' or parts[3] <> 'chore' then
    return null;
  end if;
  return parts[2]::uuid;
exception when invalid_text_representation then
  return null;
end
$$;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- 1. Enable RLS. 2. Revoke the default grants. 3. Grant back only what is needed.
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.chores enable row level security;
alter table public.jobs enable row level security;
revoke all on public.households, public.household_members, public.chores, public.jobs from anon, authenticated;
grant select on public.households, public.household_members, public.jobs to authenticated;
grant select, insert, update, delete on public.chores to authenticated;
-- Households and memberships are created by a Netlify Function (secret key), so no client insert here.

create policy "Members read their household" on public.households for select to authenticated
  using ( (select private.is_household_member(id)) );
create policy "Members read their household's members" on public.household_members for select to authenticated
  using ( (select private.is_household_member(household_id)) );

create policy "Members and linked pros read chores" on public.chores for select to authenticated
  using ( private.is_household_member(household_id) or private.is_linked_pro(id) );
create policy "Members add chores" on public.chores for insert to authenticated
  with check ( private.is_household_member(household_id) );
create policy "Members update chores" on public.chores for update to authenticated
  using ( private.is_household_member(household_id) )
  with check ( private.is_household_member(household_id) );  -- can't move a chore into another household
create policy "Members delete chores" on public.chores for delete to authenticated
  using ( private.is_household_member(household_id) );

create policy "Members and the pro read jobs" on public.jobs for select to authenticated
  using ( pro_id = (select auth.uid()) or private.is_household_member(
    (select c.household_id from public.chores c where c.id = chore_id)) );

-- Private bucket chore-photos. No update policy, so upsert is off: replace = new object.
create policy "Members upload chore photos" on storage.objects for insert to authenticated
  with check ( bucket_id = 'chore-photos'
    and private.is_household_member(private.household_from_path(name)) );
create policy "Members read chore photos" on storage.objects for select to authenticated
  using ( bucket_id = 'chore-photos'
    and private.is_household_member(private.household_from_path(name)) );
create policy "Members delete chore photos" on storage.objects for delete to authenticated
  using ( bucket_id = 'chore-photos'
    and private.is_household_member(private.household_from_path(name)) );
-- Pros get photos only through short-lived signed URLs made by a Netlify Function after it checks jobs.
