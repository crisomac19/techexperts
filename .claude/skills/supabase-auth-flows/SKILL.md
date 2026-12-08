---
name: supabase-auth-flows
description: "Hearthlist browser sign-in with Supabase Auth: email and password sign up with confirmation, log in, log out, forgot password and set-new-password, Continue with Google (PKCE), email links with token_hash and verifyOtp, exact-URL redirect allow-list for production plus a second project for previews and local work, TOTP MFA for super_admin, and the separate console origin. Use when building or reviewing any login, sign-up, logout, password reset, MFA or Google sign-in screen or its callback."
metadata:
  roster-id: S33
---

# Supabase Auth flows (browser)

Owner: **supabase-auth-engineer**. Code in `site/app/js/auth/**` (main site; the console's own sign-in code is agent-console-engineer's, built on the same rules); runbooks in `docs/auth/`; API note `docs/api/auth.md`. Run-tested examples: `knowledge/supabase-auth-engineer/examples/` (01 callback, 02 reset). Rules: `docs/security/auth-and-console-review.md` (Vera) and `docs/adr/0002-supabase-auth-and-roles.md`; they win over this file. Screens and copy: Wren's `docs/design/flows/auth.md`. Schema, `profiles` and RLS belong to **data-auth-engineer**: request changes, don't write them.

## URLs (the owner's canonical list, 2026-12-07; always the trailing slash)
Main site `https://<main-host>`: `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/`.
- `/app/auth/callback/` takes **both** the Google PKCE return (`?code=`) and the email confirmation (`?token_hash=...&type=email`).
- `/app/reset/` takes the recovery link (`?token_hash=...&type=recovery`), then the new-password form.
- There is **no `/app/auth/confirm`** and no `update-password` page.

Console site `https://<console-host>` (its own Netlify site; Option A, the console at the root of its host): `/` (Agents), `/login/`, `/forgot/`, `/reset/` (recovery link, then TOTP, then the new password, Vera Q12). **No Google and no callback on the console.**

**We author each page as a directory index file** (`site/app/login/index.html`, `site/app/auth/callback/index.html`; console: `console-site/login/index.html`) and **always link, redirect and allow-list the trailing-slash form**. Netlify's Pretty URLs setting is deprecated post-processing, so we don't rely on it. Whether the no-slash form also works is unverified: netlify-engineer or QA checks it. Auth screens live in `/app/` so the installed app's scope covers them.

## Client (one per origin)
```js
createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "pkce", detectSessionInUrl: false } })
```
- Only the project URL and the **publishable** key (`sb_publishable_...`). Never a secret key, legacy `service_role` or `eyJ...` key, in `site/` or anywhere.
- PKCE on purpose (supabase-js defaults to implicit, which puts tokens in the URL fragment; forbidden, V5). `detectSessionInUrl: false`: the callback page is the only code that exchanges `?code=` or verifies `?token_hash=`.
- **Console origin:** its own Netlify site, its own client with `storage: window.sessionStorage` and its own `storageKey`, no third-party scripts, a dedicated `super_admin` account that never signs in on the main origin (A12 to A14). The app has no link to it. Google sign-in is **off** on the console (owner decision 7): no callback, no Google authorized origin. CAPTCHA, if used, loads only on `/login/`; MFA and everything after run on `/` (A15).
- Leave `autoRefreshToken` and `persistSession` at defaults (the console client sets `storage` only). No own refresh timer; no tokens in cookies, IndexedDB or the service-worker cache.

## Flows
| Flow | Calls | Rules |
|---|---|---|
| Sign up | `signUp({ email, password })` | **Confirm email and Confirm phone both ON** (phone provider stays off): then an existing address gets the same response shape, so the screen is the same for new and existing (A40). `session` is null: show "Check your email". |
| Confirm link | `signUp` passes `emailRedirectTo` = `https://<main-host>/app/auth/callback/` (no query string); email template `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`; page calls `verifyOtp({ token_hash, type })` | Works in any browser (Mail opens Safari, not the installed app). Allowed types here: `email`, `signup`, `email_change`. One generic error for an expired or used link, with a way to ask again. |
| Log in | `signInWithPassword` | One message for wrong password, no account and social-only account. |
| Log out | `signOut({ scope: "local" })` | Default scope is `global` (all devices); offer "Sign out everywhere" separately. On error still clear local state. |
| Forgot password | `resetPasswordForEmail(email, { redirectTo })`: `https://<main-host>/app/reset/`, or on the console `https://<console-host>/reset/` | Always "If that address has an account, we sent a link". Template `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`, so a console reset lands on the console (A47, T-OAUTH-4). |
| Set new password | on `/app/reset/` (console: `/reset/`, TOTP first, Q12): `verifyOtp({ token_hash, type: "recovery" })`, remember success, then `updateUser({ password })` | Without that state: "link expired" and a way to ask again. Leave without saving: sign out this device. Minimum **12** characters, no composition rules, paste allowed (A39; Wren's draft said 8: Vera wins). |
| Google | `signInWithOAuth({ provider: "google", options: { redirectTo } })` | `redirectTo` = `<origin>/app/auth/callback/` exactly, **no query string**; `next` is kept in `sessionStorage` (`hl.auth.next`) and read once by the callback. Callback exchanges once, strips `?code=`, checks `?error=` first, one generic error. Scopes `openid email profile` only. |
| MFA (super_admin) | enroll `mfa.enroll({ factorType: "totp" })` then `challenge` + `verify`; Approve step-up `challenge` + `verify` again | TOTP only, no SMS (A5). Enroll **before** the owner runs the SQL that grants `super_admin` (A10). The page sends `aal1` users with a factor to the challenge, not an error (A6). Before Approve is active, run a fresh challenge + verify and send the new token (A8). |

**Email templates: every one uses `{{ .RedirectTo }}`, never `{{ .SiteURL }}`** (A47, V1), and every `signUp`, `resetPasswordForEmail` and `signInWithOtp` call passes `emailRedirectTo` or `redirectTo` for its own origin's exact page above.

`next` (from `sessionStorage`; a `?next=` in the URL is ignored) accepts only a plain path under `/app/`: no scheme, no `//`, no backslash, no encoded slash (A36, T-OAUTH-1). The callback sends `Referrer-Policy: no-referrer`.

## Redirect allow-list (owner enters it in the Supabase dashboard)
- **Production project:** Site URL = `https://<main-host>/app/`. Redirect allow-list, **exactly these three and nothing else**: `https://<main-host>/app/auth/callback/`, `https://<main-host>/app/reset/`, `https://<console-host>/reset/`. **No wildcards, no deploy previews, no localhost** (A35, V5, N11).
- **Previews and local work** (second Supabase project, test data only, same region as the Functions): `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**`. Never point a preview at production.
- Google Cloud OAuth client (production): authorized JavaScript origin `https://<main-host>` **only** (no console host, no path); redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`. The client ID and secret go only in the Supabase Google provider page. Steps in `docs/auth/`.

## Project settings to document (owner or Ada applies)
Confirm email ON, Confirm phone ON; custom SMTP (Resend) before real sign-ups; password minimum 12, secure password change and require current password ON, leaked-password protection when on Pro; anonymous sign-ins OFF; automatic linking by verified email ON, manual linking OFF (A37); asymmetric ES256 signing key; CAPTCHA before public launch.

## Session and UI
- Show signed-in state from `onAuthStateChange`; keep callbacks quick (`SIGNED_IN` fires on tab refocus). `getSession()` is fine for UI only; the server decides access (`function-auth-guard`).
- A hidden button is not access control. The role comes from `profiles`, read with the user's own session; the browser can read it, never change it.
- Sign-out clears cached household data and the outbox (Wren).

## Screens must meet
`accessibility-wcag22` accessible authentication (paste allowed, `autocomplete` `email` / `current-password` / `new-password`, no puzzle), visible focus, labelled errors in a live region. Copy is Wren's and never claims an account exists or doesn't. No "log in" claims on the landing page until the app is live (`content-integrity`).

## Never
Log or display tokens, codes or emails (`privacy`). Put the role in `user_metadata`. Edit `supabase/**`. Use a wildcard or preview URL in the production project.
