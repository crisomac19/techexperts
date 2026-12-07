# Example 3: the guard every Netlify Function uses

`createGuard({ env, createClient, allowedOrigins })` returns `requireRole(role, handler)`. A guarded function:

1. checks `Origin` (a POST with a missing or foreign `Origin` gets 403 before any token work);
2. reads `Authorization: Bearer <token>` and verifies it with `auth.getClaims` on a client built from the **publishable key only**, answering 401 for a missing, malformed, bad or non-`authenticated` token;
3. reads `profiles.role` through a second client that carries the caller's token, so RLS decides what the caller can see, and answers 403 unless the role equals the required one (a missing profile gets the same 403 as the wrong role);
4. only then runs the handler, passing `{ user, db }`.

Every 401 has one body and every 403 has one body. The guard reads only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, refuses a key that starts `sb_secret_`, and can't be built without a role or an origin list.

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/03-function-auth-guard/*.test.mjs
```

Verified 2026-12-07 on Node 22: 12 of 12 tests pass. Includes: missing token 401, bad token 401, role `user` 403, role `super_admin` 200, and an env `Proxy` that records every variable read and fails if any secret-key variable is read (the dummy `SUPABASE_SECRET_KEY` is present in the env so a leak would show). To check the tests can fail, three deliberate breaks were tried and each was caught: skipping the role check (2 failures), reading the secret key (1), and dropping the Origin check (1).

Not verified: real `@supabase/supabase-js` calls. The adapter is the `createClient` import and the two calls named in the file header (`auth.getClaims`, and a `.from("profiles").select("role").eq("id", ...).maybeSingle()` through a client created with `global.headers.Authorization`). The fake RLS here only imitates the `profiles` policy from `docs/09`; Ada's real migration needs a pgTAP test for it. Whether `getClaims` checks the signature locally or calls the Auth server depends on the project's signing key (`docs/06`).
