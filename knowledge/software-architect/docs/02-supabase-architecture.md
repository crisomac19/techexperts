# Supabase architecture

Sources (fetched 2026-12-07, from the supabase/supabase docs source):
- https://supabase.com/docs/guides/getting-started/architecture
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security

## What the docs say

- Each project is a set of services behind an API gateway, all talking to **one Postgres instance**:
  - **Postgres** is "the core of Supabase"; "We do not abstract the Postgres database".
  - **Auth (GoTrue):** "A JWT-based API for managing users and issuing access tokens", integrated with Row Level Security.
  - **PostgREST:** "turns your Postgres database directly into a RESTful API".
  - **Realtime:** WebSockets for presence, broadcast and database changes.
  - **Storage:** "S3-compatible object storage service that stores metadata in Postgres".
  - **Edge Functions** (Deno), plus `pg_meta` and `pg_graphql`.
- Keys: the publishable key is for anything you ship and only reaches what RLS allows; the secret key bypasses RLS and "must never leave your control". **Hearthlist uses no secret key** (owner rule, 2026-12-07; `docs/adr/0002-supabase-auth-and-roles.md` §3 and §9).
- Every table in an exposed schema needs RLS; grants and policies are separate checks.

## What this means for Hearthlist

- **The browser talks to Supabase directly** (publishable key + the user's session) for ordinary reads and writes of its own household's data. RLS is the security boundary, so every table design starts from its policies (owned by `data-auth-engineer`).
- **Netlify Functions** handle everything that needs a provider secret or calls a third party: Stripe, Places, Resend, Twilio, push, Claude. They talk to Supabase **as the caller** (publishable key plus the caller's access token), so RLS still applies. Work that used to cross households with the secret key is done differently: `security definer` RPCs called with the caller's token (notify fan-out), Storage policies (pro photos), or Supabase Cron with an HMAC-signed hook that sends IDs only (reminders). ADR 0002 §8 and §9 list each case. Superseded: the earlier line that functions use the secret key for signed URLs and scheduled reminders.
- Supabase Edge Functions are **not used** (decision D2: Netlify Functions are the only server code), so there is one place for secrets and one deploy.
- Storage metadata is in Postgres, so photo access is governed by the same RLS model (`storage.objects` policies).
- Realtime is optional; household lists can start with refetch-on-focus and add Realtime later if needed (record as an ADR if adopted).
