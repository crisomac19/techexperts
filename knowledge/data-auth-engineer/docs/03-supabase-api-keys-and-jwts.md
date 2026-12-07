# Supabase API keys and JWTs

Sources (fetched 2026-12-07, from the supabase/supabase docs source):
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/getting-started/architecture

## What the docs say

- Two kinds of key:
  - **Publishable key** (`sb_publishable_...`): for anything you ship (browser, mobile app). "Anyone can read it, so it only reaches what Row Level Security allows."
  - **Secret key** (`sb_secret_...`): for anything you control (server, function, cron job). "It bypasses Row Level Security, so it must never leave your control."
- Legacy keys: `anon` (legacy publishable) and `service_role` (legacy secret) are long-lived JWTs starting `eyJ`. Creating new keys doesn't revoke them; both systems work until you disable the legacy keys in Settings > API Keys. "If a tool, tutorial, or AI assistant tells you to copy a long key that begins with `eyJ`, it was written for the legacy keys."
- A user's session is a JWT. Claims include `sub` (user id), `role` (`authenticated` or `anon`), `exp`, `iss`. Appending `/.well-known/jwks.json` to `iss` gives the public keys to verify it.
- `supabase.auth.getClaims()` verifies JWTs issued by Supabase Auth. Inside Postgres, `auth.uid()` and `auth.jwt()` read the verified claims of the current request.

## What this means for Hearthlist

- `site/app/` ships only `SUPABASE_URL` and the publishable key. Both are public by design; RLS is the protection.
- **Owner rule (2026-12-07): no Supabase secret key at all.** No `sb_secret_...` key, no legacy `service_role` key and no legacy JWT secret in the repo, the browser or any Netlify env var. The project needs no secret keys if nothing uses them (API keys page). Disable the legacy `anon` and `service_role` keys once nothing uses them. This supersedes the earlier plan that kept `SUPABASE_SECRET_KEY` in Functions for reminders and webhooks.
- Netlify env vars are `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (replacing `SUPABASE_ANON_KEY`).
- A function that acts for a user verifies the user's access token (`getClaims()`, which needs asymmetric signing keys to avoid a network call) and then queries with that token, so RLS applies. `function-auth-guard` has the full rules.
- Work that has no user token (scheduled reminders, notify fan-out, Stripe webhook, account deletion) uses single-purpose `security definer` functions, Supabase Cron with signed hooks, or the caller's own token: ADR 0002 §8 to §9 and the review §10. Each `security definer` function needs security-expert review.
- Superseded: any example below or elsewhere that builds a client from `SUPABASE_SECRET_KEY`.
