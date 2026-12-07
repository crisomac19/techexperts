# Example 2: a pro gets a photo through a short-lived signed URL

The `chore-photos` bucket is private, and pros have no RLS read on it (example 01). When a pro opens a job, the app calls a Netlify Function that:

1. verifies the caller's Supabase access token (`getClaims`), or answers 401;
2. accepts only paths shaped `household/{uuid}/chore/{uuid}/{name}.webp` (no `..`, no leading slash, no other types);
3. asks the database **as the user**, so RLS decides whether that chore and a `jobs` row linking it to this pro exist, and checks that the chore's household matches the path;
4. only then uses the secret-key storage client to `createSignedUrl(path, 300)`, returning it with `Cache-Control: no-store`.

It answers 404 for "not yours" and "doesn't exist" alike, so it doesn't reveal which. The secret key is used for exactly one call, after the user-scoped checks.

Why 300 seconds: signed URLs can't be revoked one by one (Supabase Storage docs, see `docs/02`), so keep them short and make a new one per view.

Run:

```bash
node --test knowledge/data-auth-engineer/examples/02-pro-signed-photo-url/*.test.mjs
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass, against fakes that behave like the example 01 policies.

Not verified: real `supabase-js` calls (`auth.getClaims`, `storage.createSignedUrl`) against a live or local Supabase project. The adapter lines in the file header show how the injected `deps` are built.
