# Example 2: forgot password, set a new password, log out

URLs (Wren's flow spec §2, screens S5 and S6): `/app/forgot` and `/app/reset`, served as `site/app/forgot/index.html` and `site/app/reset/index.html`; code uses the trailing-slash form (`/app/reset/`). See example 1's README for why.

- `requestPasswordReset` calls `resetPasswordForEmail(email)`. The result is the same for any address, because the docs say Supabase doesn't reveal whether an account exists. It passes no `redirectTo`: the email template builds the link from the Site URL, `{{ .SiteURL }}/app/reset/?token_hash={{ .TokenHash }}&type=recovery`, so a link opened in any browser works (the docs' `token_hash` + `verifyOtp` template, `docs/02`) and the reset page needs no extra allow-list entry.
- `startRecovery` runs on `/app/reset/`: removes the token from the address bar, then `verifyOtp({ token_hash, type: "recovery" })`. Success is `recovery_ready`; anything else is `link_expired`. We keep that state ourselves: the docs don't say whether `verifyOtp` fires `PASSWORD_RECOVERY`.
- `submitNewPassword` calls `updateUser({ password })` only in that state and checks the length first: **12 characters** (Vera A39). Wren's spec says 8 and shows no confirm field; Vera's ruling wins on length, and there is no confirm field here either (Show password replaces it).
- `abandonRecovery` signs out this device if the person leaves without saving (Wren S6).
- `logOut` calls `signOut({ scope: "local" })`. The default scope is `global`, which signs the user out of every device (supabase-js reference, see `docs/05`).

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/02-reset-password-flow/*.test.mjs
```

Verified 2026-12-07 on Node 22: 11 of 11 tests pass, against a fake of `supabase.auth`.

Not verified: real emails, a real recovery session, whether `verifyOtp` emits `PASSWORD_RECOVERY`, the project's real password rules, or error codes (for example "new password must differ"; the module reports one generic `failed`). Test with a real mailbox at G1.
