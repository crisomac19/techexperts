# Environment variables in functions

Source (fetched 2026-12-07): Environment variables and serverless functions: https://docs.netlify.com/build/functions/environment-variables/

## What the docs say

- Set variables in the Netlify UI, CLI or API, and read them in functions with `process.env.NAME`. Scheduled and background functions can read them too.
- **Variables declared in `netlify.toml` are not available to functions.**
- Scopes: on **Pro and above** you can choose scopes; the variable's scope must include **Functions**. On Free, variables apply to all scopes, so the build can read them: give every secret a **Production-context value only** (Deploy Previews and Branch deploys unset) and set `NPM_FLAGS=--ignore-scripts` (A48, V9).
- Values are fixed **at deploy time**. Every deploy, including Deploy Previews and branch deploys, uses the values set when it was deployed. **To apply a changed value, deploy again.**
- Read-only variables available at runtime: `URL` (main site address), `SITE_NAME`, `SITE_ID`. These can't be overridden.
- In Lambda compatibility mode, the total size of all variables is capped at 4 KB. The modern handler doesn't have that limit.
- On credit-based plans, AI Gateway variables can be set automatically. Hearthlist uses its own `ANTHROPIC_API_KEY` instead, per CLAUDE.md.

## Hearthlist variables

| Name | Used by | Secret? |
|---|---|---|
| `ANTHROPIC_API_KEY` | chat, console | yes |
| `GITHUB_TOKEN` | console approve and read; **console site only** | yes |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) | every function that verifies a user, and the browser config | no (public by design) |
| `SUPABASE_HOOK_SECRET` (name to confirm) | machine hooks from Supabase, only if the owner accepts ADR 0002 §9 | yes |
| `CONSOLE_ENABLED` | console site only (`"true"`; unset on the main site) | no |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `TWILIO_*`, `ONESIGNAL_REST_API_KEY`, `GOOGLE_MAPS_SERVER_KEY` | integrations | yes |

- **Updated 2026-12-07 (owner rule, `docs/security/auth-and-console-review.md` §16):** there is **no** Supabase secret or `service_role` key in Netlify, and `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` are removed (the console signs in with Supabase Auth). `SUPABASE_PUBLISHABLE_KEY` replaces `SUPABASE_ANON_KEY` and `SUPABASE_SECRET_KEY`. There are two Netlify sites, main and console, each with its own env vars: `ANTHROPIC_API_KEY` is a different key with its own spend limit on each, and `GITHUB_TOKEN` (the console token) exists only on the console site. (D28, 2026-12-08: `GITHUB_TOKEN` replaced the earlier name `CONSOLE_GITHUB_TOKEN`; code reads `GITHUB_TOKEN` only.) The `DEV_ANTHROPIC_BASE_URL` and `DEV_GITHUB_API_URL` overrides (ADR 0003) are for local runs only and are never set in Netlify.
- Public keys the front end needs (the Supabase publishable key, the OneSignal app ID) are not env-var secrets. The front end gets them from `GET /api/public-config` (a function that returns the Supabase URL, the publishable key and other public IDs; nothing is committed), per `system-architecture` and `docs/03-architecture.md`. An earlier draft of this note said a committed `site/app/config.js`; that is superseded.
- Runbook line: "Changed a key? Trigger a redeploy (Deploys, then Trigger deploy) or it won't take effect."
- Functions fail closed when a variable is missing: log the variable's *name* (never its value) and return 500 (see `examples/02-function-handler-test`).
