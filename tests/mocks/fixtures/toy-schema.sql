-- A TOY schema used only to test the mock's PostgREST/Storage layer (not Ada's schema). Applied after the real migrations.
create table public.toy_homes (id uuid primary key default gen_random_uuid(), name text not null);
create table public.toy_members (home_id uuid not null references public.toy_homes on delete cascade, user_id uuid not null references auth.users on delete cascade, primary key (home_id, user_id));
create table public.toy_jobs (id uuid primary key default gen_random_uuid(), home_id uuid not null references public.toy_homes on delete cascade,
  title text not null, status text not null default 'open', due_on date, done boolean not null default false, created_at timestamptz not null default now());
alter table public.toy_homes enable row level security; alter table public.toy_members enable row level security; alter table public.toy_jobs enable row level security;
revoke all on public.toy_homes, public.toy_members, public.toy_jobs from anon, authenticated;
grant select on public.toy_homes, public.toy_members to authenticated;
grant select, insert, update on public.toy_jobs to authenticated;
create function private.toy_member(h uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.toy_members m where m.home_id = h and m.user_id = (select auth.uid())) $$;
revoke all on function private.toy_member(uuid) from public, anon; grant execute on function private.toy_member(uuid) to authenticated;
create policy r on public.toy_homes for select to authenticated using (private.toy_member(id));
create policy r on public.toy_members for select to authenticated using (private.toy_member(home_id));
create policy r on public.toy_jobs for select to authenticated using (private.toy_member(home_id));
create policy i on public.toy_jobs for insert to authenticated with check (private.toy_member(home_id));
create policy u on public.toy_jobs for update to authenticated using (private.toy_member(home_id)) with check (private.toy_member(home_id));
create function public.toy_create_home(p_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare h uuid; begin
  if auth.uid() is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  insert into public.toy_homes (name) values (p_name) returning id into h;
  insert into public.toy_members values (h, auth.uid()); return h; end $$;
revoke all on function public.toy_create_home(text) from public, anon; grant execute on function public.toy_create_home(text) to authenticated;
create function public.toy_counts(p_ids uuid[]) returns table (home_id uuid, n bigint) language sql stable set search_path = '' as
$$ select j.home_id, count(*) from public.toy_jobs j where j.home_id = any(p_ids) group by 1 $$;
grant execute on function public.toy_counts(uuid[]) to authenticated;
create function public.toy_ping() returns void language sql as $$ select 1 $$;
revoke all on function public.toy_ping() from public, anon; grant execute on function public.toy_ping() to authenticated;
create view public.toy_board with (security_invoker = true) as select j.*, case when j.status = 'open' then 0 else 1 end as rank from public.toy_jobs j;
grant select on public.toy_board to authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('toy-photos', 'toy-photos', false, 1000, array['image/jpeg']);
create policy "toy photos select" on storage.objects for select to authenticated using (bucket_id = 'toy-photos' and private.toy_member(((storage.foldername(name))[1])::uuid));
create policy "toy photos insert" on storage.objects for insert to authenticated with check (bucket_id = 'toy-photos' and private.toy_member(((storage.foldername(name))[1])::uuid));
