-- ALREADY APPLIED on the owner's hosted Supabase project as "Part 1".
-- DO NOT RE-RUN on that project. Still to be run by the owner on the second (dev/preview) project.
-- Source of truth: docs/api/data-profiles.md section 2 (tested, PGlite 48 of 48).
-- Security change (touches profiles / security definer / auth): needs security-expert review sign-off.
-- No promotion SQL lives in any migration: the first super_admin is set by the owner in the SQL editor.
-- Forward-only.

-- Hearthlist: public.profiles (app-wide role), signup trigger, role lock, is_super_admin().
-- Sources: https://supabase.com/docs/guides/auth/managing-user-data
--          https://supabase.com/docs/guides/database/postgres/row-level-security
--          https://supabase.com/docs/guides/database/postgres/column-level-security

create schema if not exists private;  -- not exposed through the API

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 1. RLS on. 2. Take back the default grants. 3. Give back SELECT only.
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
-- No INSERT, UPDATE or DELETE grant for any client role: the table has no safe client-writable column today.

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );
-- Deliberately no insert, update or delete policies.

-- Role lock (second layer): even if someone later grants UPDATE and adds an UPDATE policy,
-- a client session cannot change role, id or created_at.
-- Runs as the caller (security invoker), so current_user is the request's role.
create function private.profiles_lock_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.role is distinct from old.role
       or new.id is distinct from old.id
       or new.created_at is distinct from old.created_at then
      raise exception 'profiles.role, id and created_at cannot be changed by clients'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_lock_columns
  before update on public.profiles
  for each row execute function private.profiles_lock_columns();

-- Signup trigger: one profile per new auth user. Role is never read from metadata.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);  -- role takes its default, 'user'
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Helper for future RLS policies. Security definer so it can read profiles without recursion;
-- it only ever answers about the caller.
create function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'super_admin'
  );
$$;

-- Functions in private: nobody can call the trigger functions; signed-in users can call the helper.
revoke all on function private.profiles_lock_columns() from public;
revoke all on function private.handle_new_user() from public;
revoke all on function private.is_super_admin() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_super_admin() to authenticated;
