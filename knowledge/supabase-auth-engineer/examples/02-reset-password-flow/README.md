# Example 2: forgot password, set a new password, log out

URLs (canonical list, trailing slash always): main site `/app/forgot/` and `/app/reset/`, served as `site/app/forgot/index.html` and `site/app/reset/index.html` (screens S5 and S6); console site, at the root of its own host, `/forgot/` and `/reset/` (pass `origin` and `resetPath: "/reset/"`). There is no `update-password` page. See example 1's README for the slash rule.

- `requestPasswordReset` calls `resetPasswordForEmail(email)`. The result is the same for any address, because the docs say Supabase doesn't reveal whether an account exists. It passes `redirectTo` = this origin's own reset page (`https://<main-host>/app/reset/` or `https://<console-host>/reset/`), and the email template builds the link from it: `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`, never `{{ .SiteURL }}` (A47: a console reset must land on the console, not create the admin's recovery session on the main origin). A link opened in any browser works (the docs' `token_hash` + `verifyOtp` template, `docs/02`). Both reset pages are exact entries on the production redirect allow-list.
- `startRecovery` runs on `/app/reset/`: removes the token from the address bar, then `verifyOtp({ token_hash, type: "recovery" })`. Success is `recovery_ready`; anything else is `link_expired`. We keep that state ourselves: the docs don't say whether `verifyOtp` fires `PASSWORD_RECOVERY`.
- `submitNewPassword` calls `updateUser({ password })` only in that state and checks the length first: **12 characters** (Vera A39). The flow spec also says 12 now (an earlier draft said 8); there is no confirm field here (Show password replaces it).
- `abandonRecovery` signs out this device if the person leaves without saving (Wren S6).
- `logOut` calls `signOut({ scope: "local" })`. The default scope is `global`, which signs the user out of every device (supabase-js reference, see `docs/05`).

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/02-reset-password-flow/*.test.mjs
```

Verified 2026-12-07 on Node 22: 12 of 12 tests pass, against a fake of `supabase.auth`.

Not verified: real emails, a real recovery session, whether `verifyOtp` emits `PASSWORD_RECOVERY`, the project's real password rules, or error codes (for example "new password must differ"; the module reports one generic `failed`). Test with a real mailbox at G1.
