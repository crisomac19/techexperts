# supabase-js auth methods

Source (fetched 2026-12-07; the JavaScript reference was read from one rendered page that holds every method):
- https://supabase.com/docs/reference/javascript/auth-signup, `auth-signinwithpassword`, `auth-signout`, `auth-resetpasswordforemail`, `auth-updateuser`, `auth-signinwithoauth`, `auth-exchangecodeforsession`, `auth-getuser`, `auth-getclaims`, `auth-getsession`, `auth-onauthstatechange`, `Initializing`

## What the docs say

| Method | What the reference says that matters to us |
|---|---|
| `createClient(url, key, options)` | `key` is the project's publishable key. Options: `auth.autoRefreshToken`, `auth.persistSession`, `auth.detectSessionInUrl`, `global.headers` ("any additional headers to send with each network request"), `global.fetch`. The API key goes in the `apikey` header; `Authorization` is "reserved for the signed-in user's JWT". |
| `signUp({ email, password, options })` | Creates a user. Confirm email on: `user` returned, `session` null. Existing user: fake user object or `User already registered` (see `docs/02`). "The PKCE flow cannot be used when autoconfirm is enabled." |
| `signInWithPassword({ email, password })` | Errors don't say whether the account exists, the password is wrong, or the account is social-only. |
| `signInWithOAuth({ provider, options })` | Supports PKCE. In a browser it redirects the page. `options.redirectTo` must be on the allow list. |
| `exchangeCodeForSession(authCode)` | Used with `flowType: 'pkce'`. A verifier from another flow or another device makes it fail. |
| `resetPasswordForEmail(email, { redirectTo })` | Sends the link; supports PKCE; emits `PASSWORD_RECOVERY` when the link is opened. |
| `updateUser({ password })` | "The user needs to be signed in first." Also used for email and metadata changes. |
| `signOut({ scope })` | **Default scope is `global`**: "signs the user out of every device". `local` removes the local session and best-effort revokes the refresh token; `others` keeps this one. "There is no way to revoke a user's access token jwt until it expires." Offline with `global`, it errors and keeps the user signed in; fall back to `local`. |
| `getUser(jwt?)` | Network request to the Auth server, so the result "is authentic and can be used to base authorization rules on". "Should always be used when checking for user authorization on the server." |
| `getClaims(jwt?)` | Verifies the JWT and returns its claims. With asymmetric signing keys it verifies locally with WebCrypto against the cached JWKS (`/auth/v1/.well-known/jwks.json`). With a symmetric (HS256) secret, or no WebCrypto, "it always sends a request similar to `getUser()`". "Prefer this method over `getUser`" for speed. May refresh the session first if the token is about to expire. Claims can be customised by the Custom Access Token Hook. |
| `getSession()` | Reads the session from storage. "If using an insecure storage medium, such as cookies or request headers, the user object returned by this function **must not be trusted**." Since asymmetric signing keys, it is "low-level"; prefer `getClaims()` or `getUser()`. |
| `onAuthStateChange(cb)` | Events: `INITIAL_SESSION`, `SIGNED_IN` (can fire often, on tab refocus too), `SIGNED_OUT`, `TOKEN_REFRESHED`, `USER_UPDATED`, `PASSWORD_RECOVERY`. Keep callbacks quick. `SIGNED_OUT` is the place to clean local data. |

## What this means for Hearthlist

- Browser: `createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: false } })`. Log out calls `signOut({ scope: 'local' })`; offering "sign out everywhere" is a separate, labelled button (`global`).
- Functions: take the token from `Authorization: Bearer`, verify with `getClaims(jwt)` (fast when the project uses asymmetric keys, otherwise it behaves like `getUser`), never trust `getSession()` or any client-supplied user object. If the project is still on the HS256 secret, every guarded request costs an Auth round trip; moving to asymmetric keys is a dashboard step for the owner (`docs/06`).
- `getClaims` proves the token is genuine and unexpired. It doesn't prove the account still has a given role: read the role from `profiles` on each request (`docs/09`, `examples/03-function-auth-guard/`).
- The `getUser` page says to use it "when checking for user authorization on the server"; the `getClaims` page says to prefer `getClaims`. Both are documented as verifying the token. Our default is `getClaims`; use `getUser` for any decision that must reflect a session that was revoked a moment ago (our reading: the docs don't state that difference, so test it before relying on it).
- Never send the publishable key as `Authorization: Bearer` (`docs/07`).
- Not on the fetched pages and therefore not relied on: the exact names of auth error codes (`invalid_credentials`, `weak_password` and similar). Show our own generic copy; log `error.status` only.
