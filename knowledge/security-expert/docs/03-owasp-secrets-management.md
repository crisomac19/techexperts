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
| `ANTHROPIC_API_KEY` | Netlify env var (Functions scope where the plan allows) | On leak or yearly; a Claude Console spend limit caps damage |
| `GITHUB_TOKEN` (fine-grained PAT) | Netlify env var | Expires at most every 90 days (owner calendar reminder) |
| `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET` | Netlify env var | Rotating the session secret logs everyone out (kill switch) |
| `SUPABASE_SERVICE_ROLE_KEY` / secret key | Netlify env var | Functions only; never in `site/` |
| Supabase publishable/anon key, VAPID public key | Front-end code | Public by design; RLS protects the data |

- Netlify note: variables declared in `netlify.toml` are **not** available to functions, and they'd be committed anyway. Use the UI or CLI.
- The Agent Console scans every proposed diff for secret patterns before showing Approve (`examples/03-secret-scan/`).
