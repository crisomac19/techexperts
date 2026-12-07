# Example 3: the guards every Netlify Function uses

`createGuard({ env, createClient, allowedOrigins })` returns one wrapper per endpoint class. The canonical form (Vera F7a, accepted): the handler is the first argument and the file exports the result, `export default requireUser(handler)` and `export default requireConsoleAdmin(handler, { approve })`; the handler cannot run unless the guard passes. The one public console route is `export default publicRoute(handler, { console: true })` for `GET /api/console/config`. Status codes: 401 not signed in, bad token or dead session; 403 signed in but wrong role or aal; 404 console disabled or wrong host (ADR 0002 §8, review §6, §17.4):

| Class | Wrapper | What it checks |
|---|---|---|
| public | `publicRoute(h)` | No token. `Origin` on state-changing requests only. Reads no env var. With `{ console: true }` (the config route): the same 404 gate as the console, first |
| user | `requireUser(h)` | Role `user` or `super_admin` |
| super_admin | `requireConsoleAdmin(h, { approve })` (same guard as `requireRole("super_admin", h)`) | 404 gate first (host is this site's own, `CONSOLE_ENABLED === "true"`), then `aal2` **before** the role (A49), role `super_admin`, the primary sign-in (`amr` password or oauth) under 12 h old, and the session-liveness RPC on every request. `{ approve: true }` adds a `totp` entry at most 5 min old and one `getUser()` |
| machine | `requireMachine(h)` | HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET` (at least 32 chars), at most 5 min skew, constant-time compare. Not a user token |

For user and super_admin routes, in order (console routes only: step 0 first, and step 5's `aal2` check sits between steps 3 and 4):

0. **Console only (A46, L4):** 404 unless the request host equals the host of this deploy's own `URL` (`localhost:8888` only when `CONTEXT=dev`) and `CONSOLE_ENABLED` is exactly `"true"`. An old deploy permalink has another host, so it answers 404 whatever env it was built with.
1. `Origin` must be in this site's own list (`originsFor(env)`: the site `URL`, plus `localhost:8888` only when `CONTEXT=dev`). A POST with a missing or foreign `Origin` gets 403 before any token work.
2. Identity only from `Authorization: Bearer`; a cookie, query string or body token is a 401.
3. `auth.getClaims` on a client built from the **publishable key only** (local JWKS check; the project must use asymmetric ES256 keys, A22), then `iss`, `aud`, `role`, `is_anonymous` and `exp`. Any miss is 401.
4. `profiles.role` read through a second client that carries the caller's token, so RLS decides what the caller sees. Wrong role, no row, or an error is 403, all with one body.
5. Console only: `aal2` is checked right after step 3 and before step 4, so any `aal1` caller gets the same 403 `mfa_required` and learns nothing about the account (A49). `session_too_old` and `fresh_mfa_required` appear only after step 4 passed. A signed-out session or a failed `getUser` is 401.

`check-wrappers.mjs` is the static test T-GUARD-1: every file in `netlify/functions-console/` must export, as its single default export, the return value of `requireConsoleAdmin(...)` (the Approve file with a literal `{ approve: true }`), except `config.mjs`, which must be `publicRoute(...)`.

User routes read only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; console routes add `URL`, `CONTEXT` and `CONSOLE_ENABLED` for the gate. The guard refuses a key that starts `sb_secret_`.

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/03-function-auth-guard/*.test.mjs
```

Verified 2026-12-07 on Node 22: 29 guard tests and 5 wrapper-check tests pass (34 of 34). They cover every deny path first (console disabled, wrong host or an old permalink, no token, malformed, cookie-only, expired, wrong `iss` or `aud`, anon role, anonymous user, no profile, foreign Origin, aal1 before the role, 13-hour sign-in, signed-out session, stale TOTP, failed `getUser`), then the allow paths, an env `Proxy` that records every variable read (a dummy secret key, built at run time so no `sb_secret_` literal sits in the repo, is present so a leak would show), and the machine HMAC cases. Mutation check (first six, run before the A46 and A49 changes): six deliberate breaks (skip `aal2`, skip the liveness result, skip `iss`, skip `is_anonymous`, skip the fresh-TOTP limit, skip the 12 h limit) were each caught by one test.

Not verified: real `@supabase/supabase-js`. The adapter is the `createClient` import and the calls named in the file header (`auth.getClaims`, `auth.getUser`, `rpc("session_is_live")`, and `.from("profiles").select("role").eq("id", ...).maybeSingle()` through a client created with `global.headers.Authorization`). Open on real Supabase (review section 15): the shape of `amr` (`method` and `timestamp` fields are as the JWT-fields page documents them), whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a definer function can read `auth.sessions` (T-SESS-1), whether `getUser` rejects a signed-out session (T-TOK-4). `session_is_live` is Ada's RPC from `docs/api/data-profiles.md` §10 (its behaviour on hosted Supabase is T-SESS-1). The optional `CONSOLE_ADMIN_USER_IDS` list (A33) is not implemented here. The fake RLS only imitates the `profiles` select policy; Ada's migration needs its own test.
