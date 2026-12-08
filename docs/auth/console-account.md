# Create the console account, enroll TOTP, then promote  (owner steps)

Rules this follows: A10, A12, A13, A32, A33, A53, review Q9 and Q11 (`docs/security/auth-and-console-review.md`), owner decision 7. The account is dedicated: it is used only on `https://<console-host>`, never on the main site, and it is not your household account. There is no sign-up screen on the console; you create the account in the Supabase dashboard.

Before you start:
- The console site is deployed with `CONSOLE_ENABLED=true`, and `/login/`, `/forgot/`, `/reset/` exist on `<console-host>`. **Order matters (Ines confirmed, 2026-12-08):** every console page, `/login/`, `/forgot/` and `/reset/` included, first loads `GET /api/console/config`, and that route answers 404 until `CONSOLE_ENABLED=true`. Until then each page shows "This page isn't available" and cannot send or open a reset. So the first password reset (Step 2 here, deployment step 22(b)) comes **after** `CONSOLE_ENABLED=true` (deployment step 22(a), only once Vera has lifted the console veto). Step 1 here is deployment step 21, Step 4b is 21a (it can be done before enabling: it only makes the console safer), Step 3 is 22(c) and Step 4 is 23 in `docs/deployment-netlify.md`. Enabling the console before the role and the allow-list exist is safe: every data route answers 403 until both are in place.
- Production project: signing keys migrated (`signing-keys.md`), SMTP and templates done (`smtp-and-email-templates.md`), redirects set (`supabase-providers-and-redirects.md`), `https://<console-host>/reset/` on the allow-list.
- Ada's migrations (`profiles`, signup trigger, role lock, `session_is_live`) are applied and reviewed.
- A browser profile you use only for the console, a password manager entry for it, and two authenticator apps on two devices (for example your phone and a tablet, or two different apps).
- Use a dedicated mailbox only you control. Never put the address in the repo or a migration.
- **The console account's email must never be a Google account (A53).** Do not use a Gmail or Google Workspace address, or any address that has a Google sign-in, and never press "Continue with Google" with it. Reason: automatic linking by verified email is on, so Google could be linked to the `super_admin` account and put a session of it on the main origin. Pick a mailbox at another provider. The console refuses a session that began with Google, and Ada's promotion block (step 4) refuses an account that has any identity other than `email`, but this rule is the first line.

## Step 1. Create the account in the dashboard

1. Supabase dashboard, production project, Authentication, Users, Add user, create new user **(unverified menu wording)**.
2. Email: the dedicated mailbox. Password: a long random one from your password manager (at least 12 characters, A39). Choose the option that marks the email as confirmed (often "Auto Confirm User") **(unverified label)**. Q9: this meets A32; the test in step 2 then proves the mailbox.
3. Confirm in the Users list that the email is confirmed, that its only provider is Email (no Google), and a `profiles` row exists with role `user` (SQL editor: `select id, role from public.profiles where id = '<uuid-of-the-new-user>';`). If there is no row, the signup trigger did not run: stop and tell Ada.

The project still allows sign-up through the API for anyone (it is shared with the app). That is harmless to the console: a new account is role `user`, and every console call needs `super_admin` plus `aal2`.

## Step 2. Test a password reset from the console origin (A47, T-OAUTH-4)

This proves the mailbox and that a reset link lands on the console, not on the main site.

1. Open `https://<console-host>/forgot/` and enter the dedicated address. If the page says "This page isn't available", `CONSOLE_ENABLED=true` is not live yet (see "Before you start"): stop and enable it first. The same screen can also mean the wrong host, so check the address.
2. Open the email. **Read the link before you click it.** It must start `https://<console-host>/reset/?token_hash=`. If it starts with `<main-host>` or anything else, stop: the template still uses `{{ .SiteURL }}` (`smtp-and-email-templates.md` section C). Do not click it, because that would create the admin's session on the main origin.
3. Click it. The page checks the link, and since no authenticator exists yet it goes straight to "new password". Set a new long random password and save it in the password manager. The page then ends other sessions and sends you to log in.
4. Check the main site: open `https://<main-host>/app/` in the same browser. You must be signed out. The dedicated account must have no session there.

## Step 3. Log in and enroll TOTP

1. Log in at `https://<console-host>/login/` with the new password.
2. The setup screen appears (no authenticator yet). Continue. It shows a QR code and the **setup key** as text.
3. Add the key to **both authenticator apps on both devices now**, by scanning or typing the same setup key into each. Check both show the same 6-digit code.
4. Write the setup key down on paper or another offline medium and keep it somewhere safe that is **not** the password manager holding the console password (one vault must not hold both factors, Q13). Do not photograph it, and do not put it in email or chat.
5. Type the 6-digit code and verify. The screen should say two-step verification is on.
6. Continue. You should now see "This page isn't available". That is expected: the role is not granted yet and the screen must not hint otherwise (Q11).

Why before promotion: if the role landed first, anyone with the account's password at `aal1` could enroll their own factor and reach `aal2` (A10).

Open: the flows spec shows no screen for adding a second, separate authenticator factor later (Q13 asks for one enrolled from an `aal2` session). Until Wren and Ines add it, step 3's two-devices-one-key setup plus the offline key is the recovery plan. See `totp-recovery.md`.

## Step 4. Promote with Ada's guarded block

1. Open the Supabase SQL editor on the production project.
2. Use the promotion block in `docs/api/data-profiles.md` section 4 exactly as written there (do not run a bare `update`; review 17.4, step 23 of the deploy checklist). Replace only the email on its first line. Never commit the real email. It refuses unless exactly one user has that email, the email is confirmed, a verified TOTP factor exists and a `profiles` row exists.
   The block also refuses when the account has any identity whose provider is not `email` (A53, Ada's section 4). If it refuses for that reason, do not edit the block: the address is linked to Google or another provider. Stop, use a different mailbox (steps 1 to 3 again) and tell Vera. Run the block, or its check query, again after any change to the account's factors or identities.
3. Run the check query at the end of that block: expect exactly one `super_admin` row, the one you intended.
4. The block's reading of the real `auth.mfa_factors` columns is **(unverified)** on hosted Supabase: Ada flags it. If it raises "no verified TOTP factor" although you finished step 3, do not edit the block; tell Ada and Vera.

## Step 4b. Allow-list the account on the console site (A33)

Console functions need the role **and** the account's id in an allow-list. Without it every console call returns 403.

1. Copy the account's user id (UUID) from Supabase, Authentication, Users, or from the check query above.
2. Netlify, the **console** site, Environment variables: set `CONSOLE_ADMIN_USER_IDS` to that UUID (several admins: comma-separated). **Production context only**, none on Deploy Previews or Branch deploys. It is not secret, but only you may change it.
3. Deploy the console site again; variables apply on the next deploy. If the variable is unset or empty the console fails closed (403 everywhere except its public config), which is the safe state.

## Step 5. First console visit

1. Reload `https://<console-host>/`. Expect the code screen, then the Agents page.
2. Check once: log out, open `/` in a fresh tab: you start logged out (tab storage only). A second tab does not share the session.
3. Do not share screenshots that show tokens, setup keys or factor IDs.
4. Report to qa-engineer: date, that steps 2 to 5 passed or which failed. Keep the setup key offline; delete any copies.

## Demoting

Use Ada's demote statement in the same section of `docs/api/data-profiles.md`. It takes effect on the next request (the role is read from the table every time). To remove the second lock as well, delete the account's id from `CONSOLE_ADMIN_USER_IDS` on the console site and deploy again. Emptying the variable shuts every console function (403).
