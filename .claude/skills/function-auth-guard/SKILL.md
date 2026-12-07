---
name: function-auth-guard
description: "How every Hearthlist Netlify Function proves who is calling and which role they have: Origin check, Authorization Bearer token verified with the Supabase publishable key only (getClaims), role read from profiles through a client carrying the caller's token so RLS applies, deny by default, uniform 401 and 403, never the secret key. Use when writing or reviewing any function, especially the Agent Console and chat functions that only super_admin may use."
metadata:
  roster-id: S34
---

# Function auth guard

Owner: **supabase-auth-engineer**. Code: `netlify/lib/auth/**` (imported read-only by `netlify/functions/*`, including the console functions of **agent-console-engineer**). Run-tested model: `knowledge/supabase-auth-engineer/examples/03-function-auth-guard/`. Reviewed by **security-expert** (veto). Role rows and RLS: **data-auth-engineer**.

## Rule
Every function does this on every request, before reading its body or touching any other service. A function is public only if `docs/api/auth.md` lists it as an exception with a reason the owner approved (candidates to settle: the landing page's `/api/chat`, and provider webhooks, which verify a signature instead). Unlisted means guarded; a guard that wasn't wired is a bug found by the test below.

1. **Origin.** `POST`/`PUT`/`PATCH`/`DELETE` need an `Origin` equal to one allowed origin (production, previews we trust, `http://localhost:8888`). Missing or foreign: 403. Never `Access-Control-Allow-Origin: *`.
2. **Token.** `Authorization: Bearer <access token>`. Missing or malformed: 401. Publishable and secret keys are not user tokens and don't go in this header.
3. **Verify** with a client made from `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` only: `auth.getClaims(jwt)`. Error, no `sub`, or `role` not `authenticated`: 401. (With asymmetric signing keys this checks the public JWKS; with the HS256 secret it asks the Auth server. Same call either way.) Don't decode a token and trust it; don't use `getSession()` on the server.
4. **Role.** A second client with `global.headers.Authorization = Bearer <jwt>` reads `profiles.role` where `id = sub`. RLS then decides what the caller may see. Role not equal to the required one, or no row, or any error: 403.
5. **Handler** runs last, with `{ user: { id, role }, db }`. Use `db` for the user's data so RLS keeps applying.

## Roles
`super_admin` only for: the Agents page data, chatting with agents, Approve (and propose), every `netlify/functions/console*`. The required role is a mandatory argument of the guard. There is no default role and no "any signed-in user" shortcut for console routes. Other functions name the role they need explicitly (`user` for the app). The role is never taken from the request body, a header, `user_metadata` or a cookie.

## Responses
One 401 body and one 403 body for the whole app (`{"error":"unauthorized"}` and `{"error":"forbidden"}`), `Cache-Control: no-store`. "No profile", "wrong role" and "role lookup failed" look identical. Misconfiguration is 500 `server_error`, logged without values.

## Never
- Read `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or the JWT secret in `netlify/lib/auth/**`, or pass a secret key to the guard's clients. The test records every env read and fails on any secret name.
- Check the role from a cached claim in a long-lived token when a demotion must bite immediately: read `profiles` each time.
- Log tokens, `Authorization` headers, codes or emails. Log the status and a request id.
- Put the guard in the browser as the only check, or in `site/`.

## Rate limits and the kill switch
A 401/403 flood is cheap to send. Rate limit per IP in code (`netlify-functions`). The console's `CONSOLE_ENABLED` switch stays separate and is checked in addition, not instead.

## Done when (tests, `node --test`, mocks)
Missing token 401; bad token 401; `anon`-role token 401; role `user` 403; `super_admin` 200; no profile same 403 as wrong role; foreign Origin 403; guard reads only the two public variables; handler never runs on a deny. Add a test that every function file under `netlify/functions/` that handles `/api/agents`, chat-with-agents or Approve is wrapped by the guard. Ask **qa-engineer** to add the two-user RLS case with Ada's migration.
