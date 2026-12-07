# Supabase password auth, email confirmation and password reset

Sources (fetched 2026-12-07; GitHub docs source and the rendered page):
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/reference/javascript/auth-signup (and `auth-signinwithpassword`, `auth-resetpasswordforemail`, `auth-updateuser`; the reference was read from one rendered page, see `docs/05`)

## What the docs say

- Email and password sign-in is on by default. Whether users must confirm their email before signing in is a project setting (**Confirm email**): "On hosted Supabase projects, this is true by default. On self-hosted projects or in local development, this is false by default."
- `signUp({ email, password })` with **Confirm email** on returns a `user` but a `null` `session`; with it off, both. The confirmation link's destination is `options: { emailRedirectTo }` (shown in the passwords guide); it must be on the redirect allow list, and without it the user goes to the **Site URL** (default `localhost:3000`).
- `signUp` for an existing confirmed user: with both Confirm email and Confirm phone on, "an obfuscated/fake user object is returned"; if either is off, the error `User already registered` is returned. So the sign-up screen must not promise that an address is new.
- `signInWithPassword` "may get back an error message that will not distinguish between the cases where the account does not exist or that the email/phone and password combination is wrong or that the account can only be accessed via social sign-in". Show one message for all of them.
- Two flows for email links: implicit and PKCE. "The implicit flow is the default in JavaScript and Dart"; PKCE is for server-side auth. Client-only code must opt in with `flowType: 'pkce'` (`docs/04`).
- Password reset, two steps: `resetPasswordForEmail(email, { redirectTo })` sends the link; after the user lands back on your page with a session, `updateUser({ password })` sets the new one. The change-password page "should be accessible only to authenticated users". Supabase emits `PASSWORD_RECOVERY` (instead of `SIGNED_IN`) when the user arrives from a recovery link.
- "To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists": with no account it sends nothing and returns without error.
- For the server-side PKCE variant the docs change the email templates to link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password` and call `verifyOtp({ token_hash, type })` in a token-exchange endpoint. **Hearthlist differs (owner's canonical URL list, 2026-12-07):** the templates use `{{ .RedirectTo }}`, never `{{ .SiteURL }}`; the confirmation lands on `/app/auth/callback/` and the recovery link on `/app/reset/` (console: `/reset/`); there is no `/auth/confirm` and no `update-password` page.
- Email sending: "The Supabase platform comes with a default email-sending service for you to try out", rate limited and best effort. "For production use, you should consider configuring a custom SMTP server." Locally, the CLI catches every Auth email in Mailpit.

## What this means for Hearthlist

- Keep **Confirm email** on. Sign-up shows "Check your email to confirm" whether the address was new or not.
- Log-in, sign-up and forgot-password copy never says whether an account exists (Wren owns the words).
- Browser client: `flowType: 'pkce'`. Reset and sign-up redirects go to pages under `/app/` that are on the allow list (`docs/04`).
- Open question for G1: with client-only PKCE the verifier is stored in the browser that asked for the reset, so a link opened on another device may not exchange. The docs' `token_hash` plus `verifyOtp` template avoids that. Test both with a real mailbox and choose. Our reading, not a statement from the page.
- Before real users: custom SMTP (Resend is already in the stack) so confirmation and reset emails aren't capped by the built-in sender. Ask the owner; this is a dashboard change.
- Password length and strength rules are project settings in the dashboard, not code. See `examples/02-reset-password-flow/` for the client side.
