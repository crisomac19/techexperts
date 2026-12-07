# Supabase API keys: publishable, secret and legacy

Source (fetched 2026-12-07, GitHub docs source):
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/functions/auth-headers (rendered page, "Updated Nov 20, 2026")

This repeats the core of `knowledge/data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md` so the auth engineer doesn't depend on another agent's folder. Where they differ, report it.

## What the docs say

- Four key types: **publishable** `sb_publishable_...` (low privilege, "safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code"), **secret** `sb_secret_...` (elevated, "only use in backend components", "bypassing Row Level Security"), and the legacy JWT keys `anon` and `service_role`.
- "Publishable and secret keys are short strings, not JWTs. If a tool, tutorial, or AI assistant tells you to copy a long key that begins with `eyJ`, it was written for the legacy keys."
- "Send publishable and secret keys on the `apikey` header, not on `Authorization: Bearer`." The user's session JWT goes in `Authorization`; "reserve `Authorization` for user tokens". A handler can't verify an API key as a JWT.
- "A secret key bypasses RLS only when the request carries no user access token. If the request carries one, it runs under the RLS policies of that signed-in user, even when the client library was initialized with a secret key." (RLS page.)
- Platform `verify_jwt` is for Supabase Edge Functions. It does not apply to Netlify Functions, which is why our guard does the check itself.

## What this means for Hearthlist

- The browser and the auth guard use `SUPABASE_URL` and the publishable key only. Both are public by design; RLS and the role check are the protection.
- The secret key is not part of the auth feature at all. The owner's goal says "never the secret key". Auth code, `site/app/js/auth/**` and `netlify/lib/auth/**`, must not read `SUPABASE_SECRET_KEY` (or the legacy `SUPABASE_SERVICE_ROLE_KEY`). The guard example asserts that with a recording env.
- The secret key's other uses (scheduled reminders, webhooks) stay with their owners and are not guarded by this module.
- Naming: our docs mention `SUPABASE_ANON_KEY` in places. Use `SUPABASE_PUBLISHABLE_KEY` for the new key; the orchestrator should align the older mentions. Both names mean "the public key", not a secret.
- No build step, so the browser gets the URL and publishable key from a committed config file or a public-config function (the architect's call, `docs/adr/`).
