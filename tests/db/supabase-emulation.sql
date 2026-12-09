-- Test-only emulation of what a hosted Supabase project already provides (Quinn, tests/db).
-- NEVER copy this into supabase/migrations: the real project has its own roles, auth and storage schemas.
-- Mirrors, as closely as is cheap: the roles and their grants, default privileges on public (the part that
-- makes a forgotten REVOKE or a forgotten RLS ENABLE visible), auth.uid()/jwt()/role() driven by the same
-- settings PostgREST sets per request, auth.users/sessions/mfa_factors with the columns our migrations read,
-- and storage.buckets/objects with storage.foldername()/filename()/extension().
-- There is deliberately NO service_role: the project has no secret key (docs/decisions.md D11, D17).

create role anon nologin noinherit;
create role authenticated nologin noinherit;
-- PostgREST connects as `authenticator` and switches to anon/authenticated per request.
create role authenticator nologin noinherit;
grant anon, authenticated to authenticator;

create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated;

-- Hosted Supabase: public is usable by the API roles (default privileges are set at the end of this file).
grant usage on schema public to anon, authenticated;

-- ---------- auth ----------
create schema auth;
grant usage on schema auth to anon, authenticated;

create type auth.factor_type as enum ('totp', 'webauthn', 'phone');
create type auth.factor_status as enum ('unverified', 'verified');

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  is_anonymous boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  banned_until timestamptz,
  deleted_at timestamptz
);
create unique index users_email_key on auth.users (lower(email));

create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  not_after timestamptz,
  aal text default 'aal1'
);

create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  friendly_name text,
  factor_type auth.factor_type not null,
  status auth.factor_status not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  secret text
);

-- Same bodies as the hosted project: claims come from the per-request settings PostgREST sets.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;
create function auth.email() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')
  )::text
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;
grant execute on function auth.uid(), auth.role(), auth.email(), auth.jwt() to anon, authenticated;
-- Clients get no direct access to auth.users / sessions / mfa_factors (no grant), as on the hosted project.

-- ---------- storage ----------
create schema storage;
grant usage on schema storage to anon, authenticated;

create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
alter table storage.buckets enable row level security;

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  -- The hosted Storage API fills owner_id with the caller's sub on upload; the default emulates that for tests that
  -- insert rows directly as a user (tests/mocks/storage-pglite.mjs sets it explicitly).
  owner_id text default coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  user_metadata jsonb,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant all on storage.buckets, storage.objects to anon, authenticated;

create function storage.foldername(name text) returns text[] language plpgsql as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
create function storage.filename(name text) returns text language plpgsql as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end
$$;
create function storage.extension(name text) returns text language plpgsql as $$
declare _parts text[]; _filename text;
begin
  select string_to_array(name, '/') into _parts;
  select _parts[array_length(_parts, 1)] into _filename;
  return reverse(split_part(reverse(_filename), '.', 1));
end
$$;
grant execute on function storage.foldername(text), storage.filename(text), storage.extension(text) to anon, authenticated;

-- Default privileges, set LAST so only the migrations' objects are affected.
-- Hosted Supabase grants ALL on new tables/functions/sequences in `public` to anon and authenticated. Whether it also
-- does so outside `public` is unverified (docs/security/v1-review-platform.md P1-5), so this emulation takes the worst
-- case and applies it everywhere: a migration that forgets to REVOKE from anon fails the contract tests here
-- instead of passing by luck. Schema USAGE is still needed to reach an object, as on the real thing.
alter default privileges grant all on tables to anon, authenticated;
alter default privileges grant all on functions to anon, authenticated;
alter default privileges grant all on sequences to anon, authenticated;
