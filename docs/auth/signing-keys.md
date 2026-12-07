# Switch a Supabase project to asymmetric signing keys  (owner steps)

Why: our functions verify tokens with `getClaims()`. On an asymmetric (ES256) key this is a local check against public keys. On the legacy shared secret it falls back to a call to the Auth server, limited to 30 per 5 minutes per IP and shared by every function, which would break the console (A22). Settings row: `docs/api/data-auth-settings.md` row 10.

Source: https://supabase.com/docs/guides/auth/signing-keys and https://supabase.com/docs/guides/auth/jwts (summary in `knowledge/supabase-auth-engineer/docs/06-...`). Dashboard path from the docs: `/dashboard/project/<project-ref>/settings/jwt` (JWT signing keys). Button names below are from the docs' wording; **(unverified)** that they read the same today.

Do this on both projects. Takes about 10 minutes of work plus a wait.

1. Open the JWT signing keys page for the project.
2. Choose **Migrate JWT secret**. This is documented as causing no downtime. Supabase creates an asymmetric key and keeps the old secret verifying existing tokens.
3. Make the new asymmetric key the **current** key (the page's "rotate" action) and choose **ES256** (P-256), Supabase's default. RS256 also meets the rule; ES256 is what the docs and our tests assume.
4. Check the public keys exist:
   `curl -s https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`
   You should see at least one key with `"alg":"ES256"` and a `kid`. An empty `keys` list means the project is not on asymmetric keys yet.
5. Check a fresh token. Sign in on the dev site, copy only the first segment of the access token (before the first dot) into a local terminal: `echo '<first-segment>' | base64 -d`. Expect `"alg":"ES256"` and a `kid`. Do not paste a full token anywhere (chat, docs, tickets). **(unverified)** `base64 -d` may need `=` padding added to a segment.
6. Wait at least one access-token lifetime plus 15 minutes (1 hour 15 minutes at the default 1 hour) so tokens signed by the old secret expire. After a rotation, treat the JWKS as cached up to 20 minutes (docs).
7. Only then **revoke** the legacy JWT secret, and later disable the legacy `anon` and `service_role` keys (`docs/api/data-auth-settings.md` row 11). Before revoking, confirm nothing verifies against the legacy secret: our code never does, and no Netlify variable holds it.
8. Never copy the legacy JWT secret out of Supabase, never put it in Netlify, never create a `sb_secret_` key (owner rule; Supabase Edge Functions included, decision 3).

If something breaks after step 7: sign-in fails for everyone with an old session. Sessions refresh onto the new key on their own; if a project was never migrated, functions return 401 for valid users because `getClaims()` cannot verify. Re-run step 4 first.

Result to report to qa-engineer: `alg` and `kid` seen on each project, date, and the JWKS response length (not the keys themselves).
