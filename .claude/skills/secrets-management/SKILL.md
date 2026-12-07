---
name: secrets-management
description: "Hearthlist secrets rules: which keys are secret vs public, where each lives (Netlify env vars, Functions scope), rotation, never logging or committing, secret-pattern scanning of diffs, and what to do on a leak. Use whenever code, config, docs or a proposal touches a key, token or password."
metadata:
  roster-id: S18
---

# Secrets management

## Where secrets live
Netlify environment variables, **Functions scope only**, marked secret. Never in the repo, `netlify.toml`, front-end code, logs, push payloads, error messages or Agent Console responses. Local dev: `.env` (gitignored).

## Secret vs public
| Secret (functions only) | Public (OK in the browser) |
|---|---|
| `ANTHROPIC_API_KEY` (a different key and spend limit per site), `GOOGLE_MAPS_SERVER_KEY`, `ONESIGNAL_REST_API_KEY`, `RESEND_API_KEY`, `TWILIO_*`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CLOUDINARY_API_SECRET`, `CONSOLE_GITHUB_TOKEN` (console site only), `NETLIFY_BUILD_HOOK_URL`, `SUPABASE_HOOK_SECRET` (name to confirm; HMAC key for database-to-Netlify hooks, at least 32 random bytes) | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), `ONESIGNAL_APP_ID`, `STRIPE_PUBLISHABLE_KEY`, `GOOGLE_MAPS_BROWSER_KEY` (referrer-restricted), `SENTRY_DSN`, `POSTHOG_KEY` |

## No Supabase secret key, ever (owner rule, Vera V4)
No `sb_secret_` key, legacy `service_role` key, legacy JWT secret or imported signing key exists in the repo, the browser or any Netlify env var; disable the legacy `anon` and `service_role` keys once nothing uses them. Google's OAuth client secret and the CAPTCHA secret live only in the Supabase dashboard. The console password and session secret are gone. Optional: `CONSOLE_ADMIN_USER_IDS` (not secret, but only the owner may change it). Full table: review §16.

## Scan for these patterns (block in diffs, proposals and responses)
`sk-ant-`, `github_pat_`, `ghp_`, `AKIA[0-9A-Z]{16}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `sk_live_`, `rk_live_`, `whsec_`, `sb_secret_` (block anywhere), JWTs whose payload has `"role":"service_role"`. `sb_publishable_` is allowed only through public config.

## Rotation
GitHub token ≤ 90 days. Others: on staff/agent change, on suspicion, and yearly. After changing an env var, redeploy.

## On a leak
1. Revoke/rotate at the provider **first**. 2. Update the Netlify env var and redeploy. 3. Remove from code; history rewriting doesn't un-leak a pushed key. 4. Check provider logs for misuse. 5. Record it in `docs/security/incidents.md`.
