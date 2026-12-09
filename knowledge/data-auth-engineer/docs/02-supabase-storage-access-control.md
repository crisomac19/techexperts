# Supabase Storage access control and signed URLs

Sources (fetched 2026-12-07, from the supabase/supabase docs source):
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/storage/buckets/fundamentals
- https://supabase.com/docs/guides/storage/serving/downloads

## What the docs say

- "By default Storage does not allow any uploads to buckets without RLS policies." Access is granted with RLS policies on `storage.objects`.
- Policies on `storage.objects` control every file operation: upload, download, list, move, copy, update, delete and **creating signed URLs**, in private and public buckets alike.
- Upload needs `INSERT` only. Overwriting with `upsert` also needs `SELECT` and `UPDATE`.
- Helpers: `storage.foldername(name)` returns the path's folders as an array (1-based), so `(storage.foldername(name))[1]` is the first folder. `owner_id` holds the uploader's user id (`auth.jwt()->>'sub'`).
- Example from the docs (uploads only into a folder named after the user):
  ```sql
  create policy "Allow authenticated uploads" on storage.objects for insert to authenticated
  with check ( bucket_id = 'my_bucket_id' and (storage.foldername(name))[1] = (select auth.jwt()->>'sub') );
  ```
- Bucket operations need policies on `storage.buckets` only when clients call bucket methods.
- Buckets are private by default. In a private bucket the only ways to download are the `download` method with the user's JWT (RLS decides) or a **signed URL**. In a public bucket "anyone with a file's public URL can download it" and Storage skips access control for serving.
- `createSignedUrl(path, expiresInSeconds)` returns a time-limited URL. "You can't revoke individual signed URLs": to invalidate one, delete, move or rename the object; to revoke all, rotate the project's URL signing key.

## What this means for Hearthlist

- One **private** bucket, `chore-photos`. Path: `household/{household_id}/chore/{chore_id}/{uuid}.webp`, so `(storage.foldername(name))[2]` is the household id.
- Policies (select, insert, delete) check `bucket_id = 'chore-photos'` and `private.is_household_member(((storage.foldername(name))[2])::uuid)`. No `update` policy: photos are replaced by uploading a new object, so `upsert` stays off.
- **Household members view photos with `download()` and `URL.createObjectURL`, never signed URLs** (ADR 0005 §6, review JB-11). The session travels in a header, so no token sits in a URL, and the main-site CSP `img-src` is `'self' data: blob:` with no Supabase host.
- Pro photo access is **held** (ADR 0002 §9 row c). If it is built: pros read a photo only through a signed URL that a Netlify Function makes after checking the `jobs` link. Keep expiry short (300 seconds for in-app display).
- Because signed URLs can't be revoked one by one, deleting a photo means deleting the object, and a leak of many URLs means rotating the signing key.
- Strip EXIF on the device before upload (privacy skill).
