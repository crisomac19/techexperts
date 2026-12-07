# Example 2: a pro gets a photo through a short-lived signed URL, with no secret key

Rewritten 2026-12-07 for the owner's rule (publishable key only, never the secret key; ADR 0002 §8c). The first version signed with a secret-key storage client. Now the function signs **as the caller**, and a Storage policy decides.

The `chore-photos` bucket is private. Example 01's migration gives pros no read on it, so a real project needs one more `storage.objects` SELECT policy: a pro may read a photo of a chore linked to them by an active `jobs` row (Storage policies govern `createSignedUrl` too, see `docs/02`). Not in example 01 yet; Ada adds it with the migration and a deny test. When a pro opens a job, the app calls a Netlify Function that:

1. verifies the caller's Supabase access token with the publishable key (the app guard in `netlify/lib/auth`), or answers 401;
2. accepts only paths shaped `household/{uuid}/chore/{uuid}/{name}.webp` (no `..`, no leading slash, no other types);
3. asks the database **as the user**, so RLS decides whether that chore and a `jobs` row linking it to this pro exist, and checks that the chore's household matches the path;
4. only then calls `createSignedUrl(path, 300)` on the **caller's own storage client**, returning it with `Cache-Control: no-store`. If the Storage policy refuses, there is no URL.

It answers 404 for "not yours" and "doesn't exist" alike, so it doesn't reveal which.

Open point (Vera, review §12b, row ADR 0002): a pro's own client can also call `createSignedUrl` directly and choose a longer expiry, so a pro could keep a URL for a photo they may already see after a quote ends. Not accepted for production until a maximum signed-URL lifetime is verified, or photos are fetched with the authenticated `download()` call (no URL at all). This example shows the 300 s function path only.

Why 300 seconds: signed URLs can't be revoked one by one (Supabase Storage docs, see `docs/02`), so keep them short and make a new one per view.

Run:

```bash
node --test knowledge/data-auth-engineer/examples/02-pro-signed-photo-url/*.test.mjs
```

Verified 2026-12-07 on Node 22: 6 of 6 tests pass, against fakes that behave like the example 01 policies plus the new storage policy.

Not verified: the storage policy itself (not written yet), and real `supabase-js` calls (`auth.getClaims`, `storage.createSignedUrl`) against a live or local Supabase project. The adapter lines in the file header show how the injected `deps` are built.
