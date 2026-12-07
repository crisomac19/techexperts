# Supabase Auth: overview and sessions

Sources (fetched 2026-12-07; the two pages as markdown from the supabase/supabase docs source on GitHub, `apps/docs/content/guides/...`):
- https://supabase.com/docs/guides/auth
- https://supabase.com/docs/guides/auth/sessions

## What the docs say

- Supabase Auth "makes it easy to implement authentication and authorization". It uses JSON Web Tokens (JWTs) for authentication and Row Level Security (RLS) for authorization. It stores users in Postgres, in a special `auth` schema, which you connect to your own tables "using triggers and foreign key references".
- When you use the Supabase SDKs, "your data requests are automatically sent with the user's Auth Token", and that token "scopes database access on a row-by-row level when used along with RLS policies".
- A session is "the Supabase Auth access token in the form of a JWT, and a refresh token which is a unique string". Access tokens "are designed to be short lived, usually between 5 minutes and 1 hour"; a refresh token "never expires but can only be used once".
- `supabase-js` refreshes for you: `autoRefreshToken` defaults to `true`. A browser app "doesn't need its own refresh" code. Listen for `TOKEN_REFRESHED` with `onAuthStateChange` to react to a new access token.
- Every access token has a `session_id` claim that matches a row in `auth.sessions`.
- Refresh-token reuse detection: a refresh token may be used more than once within a reuse interval (default 10 seconds, "we do not recommend changing this value"), to avoid ending sessions early in legitimate cases.
- Shorter access-token lifetimes mean more refreshes (more load on Auth); the docs suggest a lifetime at least as long as your longest request.

## What this means for Hearthlist

- Browser: one `supabase-js` client per page, session in the library's default storage, auto refresh left on. Don't write our own refresh timer.
- Functions never trust the browser's idea of "signed in". They get the access token in `Authorization: Bearer` and verify it themselves (`docs/05`, `docs/06`).
- Access tokens can't be revoked before they expire (see `docs/05` on `signOut`). Keep the project's access-token lifetime short enough that a removed `super_admin` loses access quickly, and re-read the role from `profiles` on every request instead of putting it in a long-lived claim.
- Not covered here: the owner-only dashboard settings (JWT expiry, session timebox, single session per user). Decide them in the G1 security review.
