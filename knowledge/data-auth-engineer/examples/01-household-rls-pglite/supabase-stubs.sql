-- Test-only stand-ins for what a real Supabase project already provides.
-- Never put this file in a migration: Supabase has its own roles, auth schema and storage schema.
create role anon nologin;
create role authenticated nologin;

create schema auth;
-- Mirrors how Supabase reads the verified JWT: the request's claims are set per transaction.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;

create schema storage;
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  owner_id text default current_setting('request.jwt.claim.sub', true),
  unique (bucket_id, name)
);
-- Same behaviour as Supabase's helper: the folders of a path, without the file name.
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, delete on storage.objects to authenticated;
