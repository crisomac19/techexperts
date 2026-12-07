# Lost authenticator: recovery  (owner steps)

Rule: review Q13. The plan is prepared **before** anything is lost: a second authenticator and the setup key kept offline, not in the same password manager as the console password (decision 7). Prepared in `console-account.md` step 3. Any factor change on the console account raises the on-screen banner (A11); the acknowledgement is recorded by user id and time (Q14, needs Ada's server-side factor list; until it exists the banner is only a convenience).

## Which case are you in

| You still have | Do this |
|---|---|
| The second device or app with the same key | Log in with its code. Then set up a new second device (below) |
| Only the offline setup key | Install any authenticator app, choose "enter a setup key", type the key from your paper copy. It now shows the same codes. Log in. Move the key to a new app on a new second device |
| Nothing (key lost, both devices lost) | Break-glass, below |

## Set up a replacement second device from a working session

Today's console screens show the setup screen only when no authenticator exists. Adding a separate second factor from an `aal2` session (Q13 asks for it) needs a screen that is not designed yet **(open: Wren and Ines)**. Until it exists, use the setup key: load the offline key into the new device's app and check the code matches the working one. Keep the offline copy; do not make new photographs.

## Break-glass: all authenticators and the key are lost

You need your own Supabase dashboard login, which must itself have 2-step verification on. If it does not, set that up first.

Do the steps in this order. The order matters: while the role is `super_admin` and no factor exists, anyone holding the password could enroll their own factor and reach `aal2` (A10).

1. **Demote first.** Run Ada's demote statement from `docs/api/data-profiles.md` section 4. Effect on the next request: the console refuses the account.
2. **Reset the password** with `console-password-reset.md` if you doubt the password, or from the dashboard **(unverified menu)**. If the password may be known to someone else, do this before step 3.
3. **Remove the factor** in the Supabase dashboard (Authentication, Users, the account, its factors) **(unverified menu and wording)**. Do not delete rows in the `auth` schema with SQL unless Ada has checked that it is safe on hosted Supabase **(unverified)**.
4. Log in at `https://<console-host>/login/`. The setup screen appears (no authenticator). Enroll a new factor on two devices and write the new setup key offline, as in `console-account.md` step 3. Delete the old paper copy.
5. **Promote again** with Ada's guarded block (`console-account.md` step 4; the id stays in `CONSOLE_ADMIN_USER_IDS` unless you removed it, step 4b). It refuses unless the new factor is verified.
6. Note the date and the reason in your own log. Ask Vera whether it belongs in `docs/security/incidents.md`.

Never remove a factor while the account is still `super_admin` unless you are inside this procedure.
