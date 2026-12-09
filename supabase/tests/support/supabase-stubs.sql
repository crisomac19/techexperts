-- TEST-ONLY stand-ins for what a real Supabase project already has. Never part of a migration.
-- What the harness must emulate (see docs/api/data-job-board.md, "Harness needs"):
--   roles anon and authenticated; auth.users(id); auth.uid() reading request.jwt.claim.sub;
--   storage.buckets (id, name, public, file_size_limit, allowed_mime_types) and
--   storage.objects (bucket_id, name, owner_id text defaulting to the caller's sub) with RLS on.
create role anon nologin;
create role authenticated nologin;

-- Supabase gives anon and authenticated execute on every new function in public (default privileges), which is why the
-- migrations revoke it by name. Without this line the revoke-from-anon tests could not fail.
alter default privileges in schema public grant execute on functions to anon, authenticated;
create schema if not exists private;
alter default privileges in schema private grant execute on functions to anon, authenticated;

create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner_id text default current_setting('request.jwt.claim.sub', true),
  created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
