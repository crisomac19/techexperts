# OWASP: secrets management

Source (fetched 2026-12-07): https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html

## What the cheat sheet says

- Centralize storage, provisioning, auditing and rotation. Apply **least privilege** to every secret: scope each one to the exact operations it needs.
- Automate rotation where possible. Rotation frequency should match the credential's privilege. Where a service accepts two live credentials, rotate in phases (add the new one, migrate, revoke the old one).
- Detect leaks: scan code, commits and CI logs for secret patterns, both pre-commit and in the pipeline. Treat any secret that appears in a repo, log or ticket as **compromised: rotate it, don't just delete it**.
- Keep secrets out of logs, error messages and URLs.

## What this means for Hearthlist

| Secret | Where it lives | Rotation |
|---|---|---|
| `ANTHROPIC_API_KEY` | Netlify env var, Production-context value only (the Free plan can't scope to Functions; A48) | On leak or yearly; a Claude Console spend limit caps damage |
| `GITHUB_TOKEN` (fine-grained PAT; D28 replaced `CONSOLE_GITHUB_TOKEN`) | Netlify env var on the **console site only**, Production-context value only (A48) | Expires at most every 90 days (owner calendar reminder) |
| ~~`CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`~~ | **Removed 2026-12-07** | Replaced by Supabase sign-in with MFA (review §1). Ending a session now means signing the user out in Supabase, or setting `profiles.role` back to `user` in SQL |
| ~~`SUPABASE_SERVICE_ROLE_KEY` / secret key~~ | **Removed 2026-12-07** | Owner rule, review V4: no Supabase secret key, legacy `service_role` key or legacy JWT secret anywhere. Disable the legacy keys in Supabase |
| `SUPABASE_HOOK_SECRET` (name to confirm) | Netlify env var, and Supabase Vault | HMAC key for database-to-Netlify hooks, at least 32 random bytes (review §10) |
| Supabase publishable key (`sb_publishable_...`), OneSignal app ID | Front-end code | Public by design; RLS protects the data. Env var `SUPABASE_PUBLISHABLE_KEY` replaces `SUPABASE_ANON_KEY` |

- Netlify note: variables declared in `netlify.toml` are **not** available to functions, and they'd be committed anyway. Use the UI or CLI.
- The Agent Console scans every proposed diff for secret patterns before showing Approve (`examples/03-secret-scan/`).
