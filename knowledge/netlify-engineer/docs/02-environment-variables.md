# Environment variables in functions

Source (fetched 2026-12-07): Environment variables and serverless functions: https://docs.netlify.com/build/functions/environment-variables/

## What the docs say

- Set variables in the Netlify UI, CLI or API, and read them in functions with `process.env.NAME`. Scheduled and background functions can read them too.
- **Variables declared in `netlify.toml` are not available to functions.**
- Scopes: on **Pro and above** you can choose scopes; the variable's scope must include **Functions**. On Free, variables apply to all scopes.
- Values are fixed **at deploy time**. Every deploy, including Deploy Previews and branch deploys, uses the values set when it was deployed. **To apply a changed value, deploy again.**
- Read-only variables available at runtime: `URL` (main site address), `SITE_NAME`, `SITE_ID`. These can't be overridden.
- In Lambda compatibility mode, the total size of all variables is capped at 4 KB. The modern handler doesn't have that limit.
- On credit-based plans, AI Gateway variables can be set automatically. Hearthlist uses its own `ANTHROPIC_API_KEY` instead, per CLAUDE.md.

## Hearthlist variables

| Name | Used by | Secret? |
|---|---|---|
| `ANTHROPIC_API_KEY` | chat, console | yes |
| `GITHUB_TOKEN` | console approve and read | yes |
| `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET` | console auth | yes |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (service role) | functions only | URL no, key yes |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `TWILIO_*`, `ONESIGNAL_REST_API_KEY`, `GOOGLE_MAPS_SERVER_KEY` | integrations | yes |

- Public keys the front end needs (the Supabase publishable or anon key, the OneSignal app ID) are not env-var secrets. They're written into a small `site/app/config.js`.
- Runbook line: "Changed a key? Trigger a redeploy (Deploys, then Trigger deploy) or it won't take effect."
- Functions fail closed when a variable is missing: log the variable's *name* (never its value) and return 500 (see `examples/02-function-handler-test`).
