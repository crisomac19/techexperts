# Example 2: forgot password, update password, log out

- `requestPasswordReset` calls `resetPasswordForEmail` with `redirectTo` set to our update-password page. The result is the same for any address, because the docs say Supabase doesn't reveal whether an account exists.
- `watchPasswordRecovery` listens with `onAuthStateChange` for `PASSWORD_RECOVERY`, which Supabase emits instead of `SIGNED_IN` when the user arrives from a recovery link.
- `submitNewPassword` calls `updateUser({ password })` only after that event, and checks length and the confirmation first.
- `logOut` calls `signOut({ scope: "local" })`. The default scope is `global`, which signs the user out of every device (supabase-js reference, see `docs/05`).

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/02-reset-password-flow/*.test.mjs
```

Verified 2026-12-07 on Node 22: 7 of 7 tests pass, against a fake of `supabase.auth`.

Not verified: real emails, a real recovery session, or the project's password rules. Two things the docs leave open and the test doesn't settle:
- With client-only PKCE the code verifier lives in the browser that asked for the reset, so opening the email on a different device may fail to exchange. The docs' alternative is an email template that sends `token_hash` and a `verifyOtp` call (`docs/02`). Test it with a real mailbox at G1 before choosing.
- Exact error codes (for example for "new password must differ") aren't on the fetched pages, so the module reports one generic `failed` instead of matching them.
