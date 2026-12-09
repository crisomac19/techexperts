-- Hearthlist v2, migration 3 of 3: the private chore-photos bucket and its storage policies.
-- Shape: docs/adr/0005-v2-job-board.md section 6. Run AFTER 20261209100100_chores.sql.
-- Safe to re-run. Security change (storage policies): needs security-expert review.
--
-- Path: household/{household_id}/chore/{chore_id}/{uuid}.webp or .jpg
-- Members read through the supabase-js download() call (no signed URL, no Supabase host in img-src).
-- No update policy (so upsert is off) and no delete policy: members cannot delete photos in v2.

do $pre$
begin
  if to_regclass('public.chores') is null then raise exception 'Run 20261209100100_chores.sql first.'; end if;
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise exception 'Supabase Storage is not available on this project.';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'storage' and table_name = 'objects' and column_name in ('owner_id', 'created_at')) < 2 then
    raise exception 'storage.objects needs the columns owner_id and created_at for the upload caps. Stop and tell the developer.';
  end if;
end
$pre$;

-- JB-3: an upload needs no RPC call, so the policy itself caps what one account can store. At most 12 objects per chore
-- folder (10 photo rows plus 2 retries) and at most 60 objects per uploader in 24 hours. Counted by a definer helper because
-- the count must not depend on what RLS lets the caller see.
create or replace function private.upload_within_caps(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from storage.objects o
      where o.bucket_id = 'chore-photos'
        and starts_with(o.name, 'household/' || private.photo_path_household(p_name)::text
                                || '/chore/' || private.photo_path_chore(p_name)::text || '/')) < 12
    and
    (select count(*) from storage.objects o
      where o.bucket_id = 'chore-photos' and o.owner_id = (select auth.uid())::text
        and o.created_at > now() - interval '24 hours') < 60;
$$;
revoke all on function private.upload_within_caps(text) from public, anon;
grant execute on function private.upload_within_caps(text) to authenticated;

-- Private bucket, 3 MB, WebP or JPEG only. Re-running resets these to the values below.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chore-photos', 'chore-photos', false, 3145728, array['image/webp', 'image/jpeg'])
on conflict (id) do update
   set public = false,
       file_size_limit = excluded.file_size_limit,
       allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chore-photos: members read" on storage.objects;
create policy "chore-photos: members read" on storage.objects for select to authenticated
  using ( bucket_id = 'chore-photos' and private.is_member(private.photo_path_household(name)) );

-- Upload only into a chore of your own household that is still active, within the caps (JB-3). Malformed paths give null and are refused.
drop policy if exists "chore-photos: members upload" on storage.objects;
create policy "chore-photos: members upload" on storage.objects for insert to authenticated
  with check ( bucket_id = 'chore-photos'
               and private.is_member(private.photo_path_household(name))
               and private.chore_is_active_in(private.photo_path_household(name), private.photo_path_chore(name))
               and private.upload_within_caps(name) );

-- Remove any older policy of ours that allowed more than this (none exist yet; kept for re-runs after edits).
drop policy if exists "chore-photos: members delete" on storage.objects;
drop policy if exists "chore-photos: members update" on storage.objects;

do $done$
begin
  raise notice 'Hearthlist migration 3 of 3 applied: bucket chore-photos (private, 3 MB, webp/jpeg), 2 storage policies (read, upload with caps: 12 objects per job, 60 per person per day).';
  raise notice 'Check on this project: select column_name from information_schema.columns where table_schema = ''storage'' and table_name = ''objects'' and column_name = ''owner_id'';  (expect 1 row)';
  raise notice 'Check: show server_version;  (expect 15 or higher)';
end
$done$;
