# Console password reset: the order  (owner steps)

Rule: review Q12. On the console origin the order is **reset link, then TOTP code, then new password, then sign out the other sessions**, whatever Supabase itself enforces. A reset link alone is therefore never enough to change this password. Whether Supabase refuses `updateUser({ password })` at `aal1` for an account with a verified factor is **(unverified)**: test T-MFA-5. The console runs the TOTP step anyway.

When: you forgot the console password, or you think it leaked. If you also lost the authenticator, read `totp-recovery.md` first.

1. Open `https://<console-host>/forgot/` (not the main site's page), enter the dedicated address, send.
2. Open the email. The link must begin `https://<console-host>/reset/?token_hash=`. If the host is anything else, do not click; see `smtp-and-email-templates.md` section C and `emergency.md`.
3. The page verifies the link (`type=recovery`). An expired or used link shows one generic message: ask again. Links are single-use.
4. **Enter the 6-digit code** from your authenticator. A wrong code does not change anything.
5. Set the new password (12 characters or more; paste from your password manager is allowed), save it in the password manager.
6. The page calls `signOut({ scope: "others" })` to end every other session of this account, then signs this device out too. Log in again at `/login/` with the new password and the code.
7. Check: other browsers or devices that were logged in to the console are now logged out (the session-liveness check returns false on their next request, so the console shows "session ended").
8. If you did not start this reset, treat it as an incident: go to `emergency.md` step 1 first, then change the mailbox's own password and 2-step verification.

Nothing in this flow needs the Supabase dashboard. If the page cannot complete, the owner can set a new password in the dashboard (Authentication, Users, the account) **(unverified menu)**, then log in normally.
