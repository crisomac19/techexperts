# Owner runbooks for sign-in  (owner: supabase-auth-engineer)

Status: written 2026-12-07 before any project exists. Nothing here has been run against a real Supabase, Google Cloud, Resend or Netlify account. Steps marked **(unverified)** come from documentation I could not re-check or from menus that move; trust what the screen shows over my wording, and tell me what differs.

These are the owner's steps. No agent does them, and the Agent Console cannot edit this folder (review A43).

Placeholders until the owner creates the sites and projects: `<main-host>`, `<console-host>`, `<main-site-name>`, `<project-ref>` (production Supabase), `<dev-project-ref>` (dev and preview Supabase).

Single sources, linked and not copied:
- URLs and redirect lists: `docs/api/auth.md` section 1.
- Every dashboard setting (password length, MFA, SMTP limits, rate limits, signing-key row, CAPTCHA, Pro-only rows): `docs/api/data-auth-settings.md`.
- The SQL that promotes and demotes `super_admin`: `docs/api/data-profiles.md` section 4.

## Order of work

| # | Runbook | Do it when |
|---|---|---|
| 1 | `signing-keys.md` | Right after creating each Supabase project, before any function is tested |
| 2 | `supabase-providers-and-redirects.md` | After 1; the Google part needs 3 |
| 3 | `google-cloud-oauth.md` | After the main site has its host |
| 4 | `smtp-and-email-templates.md` | Before any real sign-up |
| 5 | `console-account.md` | After the console site is deployed with `CONSOLE_ENABLED=true` and the pages `/login/`, `/forgot/`, `/reset/` exist |
| later | `console-password-reset.md`, `totp-recovery.md`, `emergency.md` | When needed. Read `emergency.md` once now so you know where it is |

Two Supabase projects (owner decision 6): production (real data) and dev/preview (synthetic data only). Repeat steps 1, 2 and 4 on both unless a step says production only. Region: the same as the Netlify Functions region; confirm the value in both dashboards.

Pro plan before any real household signs up (decision 8): leaked-password protection and session limits need it (`docs/api/data-auth-settings.md` rows 5 and 17).
