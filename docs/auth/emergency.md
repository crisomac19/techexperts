# Emergency: stop the console now  (owner steps, ruling A21)

Use when you suspect the console account, an agent proposal or the console token is being abused, or a bad commit shipped. Fastest first. Do not skip ahead to step 3 because it feels thorough: steps 1 and 2 are instant.

Placeholders: `<uuid>` is the console account's user id (Supabase, Authentication, Users).

1. **Take the role away.** Supabase SQL editor, production project. Run Ada's demote statement (`docs/api/data-profiles.md` section 4). It takes effect on the next request, because every console function reads the role from the table, not from the token. Existing sessions stay signed in but are refused (403).
2. **Revoke the GitHub token.** GitHub, Settings, Developer settings, fine-grained tokens, delete the one named for the console (`CONSOLE_GITHUB_TOKEN`). This is instant, and it also covers old deploy permalinks, which keep the variable values they were deployed with (A46). Without it the console cannot commit to `main`.
3. **Turn the console off.** Netlify, the **console** site, Environment variables: set `CONSOLE_ENABLED` to anything other than `true` (or delete it) in the Production context, then deploy again (variables apply on the next deploy). Then delete or lock old console deploys in Netlify, since each has a permanent URL. Check afterwards: `curl -s -o /dev/null -w '%{http_code}\n' https://<console-host>/api/console/config` should print `404`. Two things to verify once, not to assume: that a manual "Trigger deploy" is not skipped by the site's `ignore` command (T-KILL-2), and that an old permalink also answers 404 (T-KILL-3). **(unverified)** If the deploy is skipped, step 3 silently does nothing: rely on steps 1 and 2 and tell netlify-engineer.
4. **A bad commit already shipped.** Netlify, the **main** site, Deploys: publish the last good deploy. Then revert the bad commit in Git yourself (agents do not commit unless you ask). Also check the console site's last deploys.
5. **End the account's sessions.** If the password or the token may be known to someone else: reset the password (`console-password-reset.md`), which signs out the other sessions, or use the dashboard's sign-out for the user **(unverified menu)**.
6. **A secret may have been shown anywhere.** Rotate it at its provider first, then update the Netlify variable and redeploy, then remove it from code (`secrets-management` skill, "On a leak"). A Supabase secret key must not exist at all; if you find one, delete it in the dashboard.
7. **Write it down.** Date, what you saw, which steps you ran. Give it to security-expert for `docs/security/incidents.md` (I do not write there).

To bring the console back: set `CONSOLE_ENABLED=true`, re-create a token with the smallest scope (one repository, Contents read and write), set it as `CONSOLE_GITHUB_TOKEN` on the console site only, redeploy, then promote the account again through `console-account.md` step 4 once you are sure who held the session.

What this does not cover: the main site's ordinary users. For a compromised ordinary account the lever is Supabase's own user sign-out or deletion in the dashboard; the guards re-read the role and re-verify the token on every request, so a deleted user stops at the next call.
