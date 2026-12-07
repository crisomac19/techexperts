# Supabase JWTs, signing keys and JWKS

Sources (fetched 2026-12-07, GitHub docs source):
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/signing-keys

## What the docs say

- Two systems sign JWTs: the **legacy** shared JWT secret, and **signing keys** (asymmetric: ES256 P-256, RS256 RSA-2048; Ed25519 "coming soon"; HS256 "not recommended for production").
- With an asymmetric key, "JWT validation is fast and does not involve Auth server", and revocation is automatic through the discovery endpoint. Migration starts with **Migrate JWT secret** on the dashboard's JWT signing keys page and causes no downtime. Don't revoke the old secret until at least one access-token lifetime plus 15 minutes has passed. Check that no code verifies against the legacy secret directly.
- Discovery endpoint: `GET https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`, returns only public keys, and returns **no keys** if the project isn't using asymmetric signing keys. Cached by Supabase's edge for 10 minutes; client libraries may cache in memory for another 10; "this multi-level cache is cleared every 20 minutes". Don't cache longer in your app. Supabase's own products don't rely on that cache.
- Verifying yourself, with `jose`: `createRemoteJWKSet(new URL(<jwks url>))` and `jwtVerify(jwt, JWKS)`.
- If the project uses an HS256 shared secret, the docs advise verifying "directly with the Auth server": `GET /auth/v1/user` with the `apikey` header (publishable key) and `Authorization: Bearer <JWT>`; HTTP 200 means valid. They "strongly recommend against" verifying with the shared secret, and warn the call "can be slow" from far-away edge locations.
- You cannot extract the private key or shared secret of a signing key (only the legacy secret can be extracted). Minting your own JWTs isn't what the system is for.
- If your backend can't reach the discovery endpoint, you can copy the public keys into the app and load them at startup.

## What this means for Hearthlist

- Ask the owner to migrate to asymmetric signing keys (ES256) before G1, so `getClaims` verifies locally. Then the function guard needs no secret of any kind: the publishable key and the public JWKS are enough.
- If the project stays on HS256 for now, `getClaims` falls back to the Auth server (`docs/05`); the guard still works, only slower. Never put the JWT secret in Netlify: functions must not be able to mint or locally verify with a shared secret.
- Netlify Functions are short-lived, so the JWKS cache won't last long between cold starts. That is fine at our volume; revisit only if function latency shows it in Sentry.
- After a key rotation, wait the cache window (20 minutes) before treating old tokens as rejected, and before revoking.
- Our default is `getClaims` through supabase-js, not hand-rolled `jose` verification: less code to get wrong. Use `jose` only if the Supabase client can't be used.
