# Example 3: the guards every Netlify Function uses

`createGuard({ env, createClient, allowedOrigins })` returns one wrapper per endpoint class (wrapper form: the handler is the first argument; ADR 0002 §4 writes the same guards as `requireUser(req)` and `requireConsoleAdmin(req, { approve })`) (ADR 0002 §8, review §6):

| Class | Wrapper | What it checks |
|---|---|---|
| public | `publicRoute(h)` | No token. `Origin` on state-changing requests only. Reads no env var. |
| user | `requireUser(h)` | Role `user` or `super_admin` |
| super_admin | `requireConsoleAdmin(h, { approve })` (same guard as `requireRole("super_admin", h)`) | Role `super_admin` plus `aal2`, the primary sign-in (`amr` password or oauth) under 12 h old, and the session-liveness RPC on every request. `{ approve: true }` adds a `totp` entry at most 5 min old and one `getUser()` |
| machine | `requireMachine(h)` | HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET` (at least 32 chars), at most 5 min skew, constant-time compare. Not a user token |

For user and super_admin routes, in order:

1. `Origin` must be in this site's own list (`originsFor(env)`: the site `URL`, plus `localhost:8888` only when `CONTEXT=dev`). A POST with a missing or foreign `Origin` gets 403 before any token work.
2. Identity only from `Authorization: Bearer`; a cookie, query string or body token is a 401.
3. `auth.getClaims` on a client built from the **publishable key only** (local JWKS check; the project must use asymmetric ES256 keys, A22), then `iss`, `aud`, `role`, `is_anonymous` and `exp`. Any miss is 401.
4. `profiles.role` read through a second client that carries the caller's token, so RLS decides what the caller sees. Wrong role, no row, or an error is 403, all with one body.
5. Console only: `mfa_required`, `session_too_old` and `fresh_mfa_required` codes appear only after steps 3 and 4 passed, so a plain user learns nothing. A signed-out session or a failed `getUser` is 401.

The guard reads only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` on user and super_admin routes, and refuses a key that starts `sb_secret_`.

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/03-function-auth-guard/*.test.mjs
```

Verified 2026-12-07 on Node 22: 26 of 26 tests pass. They cover every deny path first (no token, malformed, cookie-only, expired, wrong `iss` or `aud`, anon role, anonymous user, no profile, foreign Origin, aal1, 13-hour sign-in, signed-out session, stale TOTP, failed `getUser`), then the allow paths, an env `Proxy` that records every variable read (a dummy `SUPABASE_SECRET_KEY` is present so a leak would show), and the machine HMAC cases. Mutation check: six deliberate breaks (skip `aal2`, skip the liveness result, skip `iss`, skip `is_anonymous`, skip the fresh-TOTP limit, skip the 12 h limit) were each caught by one test.

Not verified: real `@supabase/supabase-js`. The adapter is the `createClient` import and the calls named in the file header (`auth.getClaims`, `auth.getUser`, `rpc("session_is_live")`, and `.from("profiles").select("role").eq("id", ...).maybeSingle()` through a client created with `global.headers.Authorization`). Open on real Supabase (review section 15): the shape of `amr` (`method` and `timestamp` fields are as the JWT-fields page documents them), whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a definer function can read `auth.sessions` (T-SESS-1), whether `getUser` rejects a signed-out session (T-TOK-4). `session_is_live` is a placeholder name until Ada defines the RPC. The optional `CONSOLE_ADMIN_USER_IDS` list (A33) is not implemented here. The fake RLS only imitates the `profiles` select policy; Ada's migration needs its own test.
