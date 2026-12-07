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
- The secret key is `SUPABASE_SECRET_KEY` in Netlify env vars (Functions scope). It is used only for the few jobs that must cross households (scheduled reminders, Stripe webhooks), and every such function filters by ids it has verified itself.
- Use the new `sb_` keys from day one; disable legacy `anon`/`service_role` keys once nothing uses them.
- A function that acts for a user verifies the user's access token (`getClaims()`) and then queries with that token, so RLS applies, instead of using the secret key.
