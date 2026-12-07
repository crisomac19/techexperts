---
name: supabase-auth-flows
description: "Hearthlist browser sign-in with Supabase Auth: email and password sign up with confirmation, log in, log out, forgot password and update-password, Continue with Google (signInWithOAuth with PKCE and exchangeCodeForSession), the redirect URL allow list for production, deploy previews and localhost:8888, session storage and onAuthStateChange. Use when building or reviewing any login, sign-up, logout, password reset or Google sign-in screen or its callback."
metadata:
  roster-id: S33
---

# Supabase Auth flows (browser)

Owner: **supabase-auth-engineer**. Code in `site/app/js/auth/**`; runbooks in `docs/auth/`; API note `docs/api/auth.md`. Reference notes and run-tested examples: `knowledge/supabase-auth-engineer/`. Schema, `profiles` and RLS belong to **data-auth-engineer**: request changes, don't write them.

## Client (one per page)
```js
createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "pkce", detectSessionInUrl: false } })
```
- Only the project URL and the **publishable** key. Never `SUPABASE_SECRET_KEY`, never a legacy `service_role` or `eyJ...` key. They are not in `site/`, not in `js/auth/`.
- PKCE on purpose: supabase-js defaults to the implicit flow. `detectSessionInUrl: false` so the callback page is the only code that exchanges `?code=` (valid 5 minutes, once).
- Leave `autoRefreshToken` and `persistSession` at their defaults. Don't add your own refresh timer or copy tokens into cookies, IndexedDB or the service worker cache.

## Flows
| Flow | Calls | Rules |
|---|---|---|
| Sign up | `signUp({ email, password, options: { emailRedirectTo } })` | Confirm email stays on: `user` comes back, `session` is null, show "Check your email". Same screen whether the address is new or not. |
| Log in | `signInWithPassword` | One error message for wrong password, no account and social-only account. |
| Log out | `signOut({ scope: "local" })` | The default scope is `global` (every device). Offer "Sign out everywhere" separately. On error, still clear local state. |
| Forgot password | `resetPasswordForEmail(email, { redirectTo: <origin>/app/update-password.html })` | Same "If that address has an account, we sent a link" answer for any address. |
| Update password | wait for `onAuthStateChange` event `PASSWORD_RECOVERY`, then `updateUser({ password })` | No recovery session: show "link expired" and a way to ask again. Never call `updateUser` on a plain `SIGNED_IN`. |
| Google | `signInWithOAuth({ provider: "google", options: { redirectTo } })` | `redirectTo` is `<origin>/app/auth/callback.html?next=/app/...`. The callback exchanges once, removes `?code=` from the URL, shows one generic error, and checks `?error=` first. |

`?next=` accepts only a plain path under `/app/` (no scheme, no `//`, no backslash). Anything else goes to `/app/`.

## Redirect allow list (owner enters it in the Supabase dashboard)
Site URL = the production app URL. Add only: `<prod>/app/**`; deploy previews `https://deploy-preview-*--<site>.netlify.app/app/**`; `http://localhost:8888/app/**`. No bare `**`. Wildcard `*` doesn't cross `.` or `/`; `**` does. Remove localhost from the production project at launch. Real hostnames come from `docs/deployment-netlify.md`.

## Google setup (owner; steps in `docs/auth/`)
Web application OAuth client. Authorized JavaScript origins: the app's origin only (no path), plus `http://localhost:8888` while developing. Authorized redirect URI: the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback`. Default scopes only (`openid`, email, profile). Client ID and secret go in the Supabase Google provider page, never in the repo or Netlify.

## Session and UI
- Show signed-in state from `onAuthStateChange` (`INITIAL_SESSION`, `SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`). Keep callbacks quick; `SIGNED_IN` fires on tab refocus.
- `getSession()` is local storage, fine for UI. For anything that decides access, the server verifies the token (`function-auth-guard`).
- A hidden button is not access control. The Agents page checks the role in the UI for tidiness, and every function checks it again.
- The role comes from `profiles`, read with the user's own session. The browser can read it; it can never change it.

## Screens must meet
`accessibility-wcag22` accessible authentication (paste allowed in password fields, `autocomplete="username"` / `current-password` / `new-password`, no cognitive tests), visible focus, labelled errors in a live region. Copy is Wren's, in the brand voice, and never claims an account exists or doesn't. Don't write "sign in" claims on the landing page until it's live (`content-integrity`).

## Never
Log or display tokens, codes or emails in console output or analytics (`privacy`). Put the user's role in `user_metadata`. Edit `supabase/**`.
