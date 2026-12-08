# Example 3: the guards every Netlify Function uses

`createGuard({ env, createClient, allowedOrigins })` returns one wrapper per endpoint class. The canonical form (Vera F7a, accepted): the handler is the first argument and the file exports the result, `export default requireUser(handler)` and `export default requireConsoleAdmin(handler, { approve })`; the handler cannot run unless the guard passes. The one public console route is `export default publicRoute(handler, { console: true })` for `GET /api/console/config`. Status codes: 401 not signed in, bad token or dead session; 403 signed in but wrong role or aal; 404 console disabled or wrong host (ADR 0002 §8, review §6, §17.4):

| Class | Wrapper | What it checks |
|---|---|---|
| public | `publicRoute(h)` | No token. `Sec-Fetch-Site` and `Origin` (A54). Reads no env var. With `{ console: true }` (the config route): the same 404 gate as the console, first |
| user | `requireUser(h)` | Role `user` or `super_admin` |
| super_admin | `requireConsoleAdmin(h, { approve })` | 404 gate first (host is this site's own, `CONSOLE_ENABLED === "true"`), cross-site checks, token, `aal2` **before** the role (A49), role `super_admin`, then the caller's `sub` in `CONSOLE_ADMIN_USER_IDS` (A33, fail closed), no `amr` entry may be `oauth` and one must be `password` (A53), the newest password entry under 12 h old, and the session-liveness RPC on every request. `{ approve: true }` adds a `totp` entry at most 5 min old and one `getUser()` |
| machine | `requireMachine(h)` | HMAC-SHA256 over `timestamp.body` with `SUPABASE_HOOK_SECRET` (exactly 64 hex characters, else 500, A51a; the HMAC key is the 32 decoded bytes, `Buffer.from(secret, "hex")`, with Vera's test vector in the tests), at most 5 min skew, constant-time compare. Not a user token |

For user and super_admin routes, in order (console routes only: step 0 first, and step 5's `aal2` check sits between steps 3 and 4):

0. **Console only (A46, L4):** 404 unless the request host equals the host of this deploy's own `URL` (`localhost:8888` only when `CONTEXT=dev`) and `CONSOLE_ENABLED` is exactly `"true"`. An old deploy permalink has another host, so it answers 404 whatever env it was built with.
1. **Cross-site checks (A54), then the Origin rule, 403 before any token work.** `Sec-Fetch-Site`: `same-origin` passes; `none` passes on GET and HEAD only; `same-site`, `cross-site` and any other value are refused; absent lets the Origin rule decide alone. Never applied to machine routes. Then `Origin` must be in this site's own list (`originsFor(env)`: the site `URL`, plus `localhost:8888` only when `CONTEXT=dev`); a POST with a missing or foreign `Origin` is refused.
2. Identity only from `Authorization: Bearer`; a cookie, query string or body token is a 401.
3. `auth.getClaims` on a client built from the **publishable key only** (local JWKS check; the project must use asymmetric ES256 keys, A22), then `iss`, `aud`, `role`, `is_anonymous` and `exp`. Any miss is 401.
4. `profiles.role` read through a second client that carries the caller's token, so RLS decides what the caller sees. Wrong role, no row, or an error is 403, all with one body.
5. Console only: `aal2` is checked right after step 3 and before step 4, so any `aal1` caller gets the same 403 `mfa_required` and learns nothing about the account (A49). After step 4: the allow-list (A33: `CONSOLE_ADMIN_USER_IDS`, comma-separated UUIDs, trimmed, lower-cased; unset, empty or no valid UUID is 403 with the same body as a wrong role), then the sign-in method (A53, Vera §19 a: no `amr` entry may be `oauth`, whatever its age, and one must be `password`; otherwise a plain 403). An empty or invalid list also logs one line with no values. `session_too_old` and `fresh_mfa_required` appear only after those passed. A signed-out session or a failed `getUser` is 401.

**Guard marks (G1).** Every wrapper registers what it returns: it sets `GUARD_MARK` (a symbol) on the function and adds it to a module-private `WeakSet`. `guardInfo(fn)` answers only for registered functions, so copying the symbol onto another function does nothing.

Two checks over the console files, which together are T-GUARD-1:
- `check-wrappers.mjs`, static, a **tripwire** (fast, reads source): every file in `netlify/functions-console/` must export, as its single default export, `requireConsoleAdmin(...)` (the Approve file with a literal `{ approve: true }`), except `config.mjs`, which must be `publicRoute(...)`. T-GUARD-2 additions: no local declaration of a wrapper name, and an optional `guardSpecifier` pins the import path. It is still fooled by a string that eats the real export (review G1 input a).
- `check-runtime.mjs`, **T-GUARD-1b**, the proof: imports every `.mjs` file and asserts `guardInfo(mod.default)` has the right kind (`console`; `public` with `console: true` for the config file; `approve: true` for `approve.mjs`). The test writes the three G1 inputs to a temp folder as failing fixtures.

The shipped guard (`netlify/lib/auth/`) reads the Supabase URL through `supabaseUrl()` and the dev overrides through `devBaseUrl(name)` in `dev-override.mjs` (ADR 0003 §2); this example just reads `SUPABASE_URL`. Use only the three wrappers and `publicRoute` above in functions.

User routes read only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; console routes add `URL`, `CONTEXT` and `CONSOLE_ENABLED` for the gate, and `CONSOLE_ADMIN_USER_IDS` after the role check. The guard refuses a key that starts `sb_secret_`.

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/03-function-auth-guard/*.test.mjs
```

Verified 2026-12-07 on Node 22: 55 of 55 tests pass (43 guard, 7 static wrapper, 5 runtime wrapper; `node --test` over the folder). They cover every deny path first (console disabled, wrong host or an old permalink, `Sec-Fetch-Site` values, no token, malformed, cookie-only, expired, wrong `iss` or `aud`, anon role, anonymous user, no profile, foreign Origin, aal1 before the role, allow-list unset, empty, invalid or not matching, oauth, 13-hour sign-in, signed-out session, stale TOTP, failed `getUser`), then the allow paths, an env `Proxy` that records every variable read (a dummy secret key, built at run time so no `sb_secret_` literal sits in the repo, is present so a leak would show), the machine HMAC cases and the 64-hex hook secret rule. Mutation checks: the first six (skip `aal2`, the liveness result, `iss`, `is_anonymous`, the fresh-TOTP limit, the 12 h limit) were run before the A46 and A49 changes; on 2026-12-07 ten more were each caught: skip the allow-list, skip the oauth refusal (also: only refuse when oauth is the newest entry), key the HMAC with the hex text, drop `Sec-Fetch-Site`, allow `none` on POST, loosen the hook secret to 32 chars, drop the guard mark, drop the UUID filter, lose the `approve` flag in the mark.

Not verified: real `@supabase/supabase-js`. The adapter is the `createClient` import and the calls named in the file header (`auth.getClaims`, `auth.getUser`, `rpc("session_is_live")`, and `.from("profiles").select("role").eq("id", ...).maybeSingle()` through a client created with `global.headers.Authorization`). Open on real Supabase (review section 15): the shape of `amr` (`method` and `timestamp` fields are as the JWT-fields page documents them), whether `mfa.verify()` refreshes the `totp` timestamp (T-MFA-2), whether a definer function can read `auth.sessions` (T-SESS-1), whether `getUser` rejects a signed-out session (T-TOK-4). `session_is_live` is Ada's RPC from `docs/api/data-profiles.md` §10 (its behaviour on hosted Supabase is T-SESS-1). The fake RLS only imitates the `profiles` select policy; Ada's migration needs its own test.
