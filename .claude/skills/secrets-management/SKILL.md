---
name: secrets-management
description: "Hearthlist secrets rules: which keys are secret vs public, where each lives (Netlify env vars, production-context values only), rotation, never logging or committing, secret-pattern scanning of diffs, and what to do on a leak. Use whenever code, config, docs or a proposal touches a key, token or password."
metadata:
  roster-id: S18
---

# Secrets management

## Where secrets live
Netlify environment variables, marked secret, each with a **Production-context value only** (Deploy Previews and Branch deploys left unset; check at every env change, T-ENV-1). The Free plan can't scope a variable to Functions, so every variable is visible to the build, and a fork pull request controls its own build (A48, V9). Set `NPM_FLAGS=--ignore-scripts` on both sites. Never in the repo, `netlify.toml`, front-end code, logs, push payloads, error messages or Agent Console responses. Local dev: `.env` (gitignored).

## Secret vs public
| Secret (server side only) | Public (OK in the browser) |
|---|---|
| `ANTHROPIC_API_KEY` (a different key and spend limit per site), `GOOGLE_MAPS_SERVER_KEY`, `ONESIGNAL_REST_API_KEY`, `RESEND_API_KEY`, `TWILIO_*`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CLOUDINARY_API_SECRET`, `GITHUB_TOKEN` (console site only; D28 replaced `CONSOLE_GITHUB_TOKEN`), `NETLIFY_BUILD_HOOK_URL`, `SUPABASE_HOOK_SECRET` (name to confirm; HMAC key for database-to-Netlify hooks, at least 32 random bytes) | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), `ONESIGNAL_APP_ID`, `STRIPE_PUBLISHABLE_KEY`, `GOOGLE_MAPS_BROWSER_KEY` (referrer-restricted), `SENTRY_DSN`, `POSTHOG_KEY` |

## No Supabase secret key, ever (owner rule, Vera V4)
No `sb_secret_` key, legacy `service_role` key, legacy JWT secret or imported signing key exists in the repo, the browser, any Netlify env var **or any Supabase Edge Function** (never, anywhere; D17); disable the legacy `anon` and `service_role` keys once nothing uses them. Google's OAuth client secret and the CAPTCHA secret live only in the Supabase dashboard. The console password and session secret are gone. Optional: `CONSOLE_ADMIN_USER_IDS` (not secret, but only the owner may change it). Full table: review §16.

## Scan for these patterns (block in diffs, proposals and responses)
`sk-ant-`, `github_pat_`, `ghp_`, `AKIA[0-9A-Z]{16}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `sk_live_`, `rk_live_`, `whsec_`, `sb_secret_` (block anywhere), JWTs whose payload has `"role":"service_role"`. `sb_publishable_` is allowed only through public config.

## Rotation
GitHub token ≤ 90 days. Others: on staff/agent change, on suspicion, and yearly. After changing an env var, redeploy.

## On a leak
1. Revoke/rotate at the provider **first**. 2. Update the Netlify env var and redeploy. 3. Remove from code; history rewriting doesn't un-leak a pushed key. 4. Check provider logs for misuse. 5. Record it in `docs/security/incidents.md`.

## Local mock runs (ADR 0003 §3-4)
Use dummy values (`sb_publishable_local-mock`, a fake `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`), never a real key. Every Anthropic client passes an explicit `apiKey` and `baseURL`, so no env or profile fallback can send the real key elsewhere. `GITHUB_TOKEN` is a name other tools read unasked: keep `NPM_FLAGS=--ignore-scripts`, Production-only values and no build plugins on the console site.
