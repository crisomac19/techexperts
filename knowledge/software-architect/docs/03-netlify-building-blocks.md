# Netlify building blocks and their limits

Sources (fetched 2026-12-07; full notes in `knowledge/netlify-engineer/docs/`):
- https://docs.netlify.com/build/functions/overview/
- https://docs.netlify.com/build/functions/configuration/
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/functions/scheduled-functions/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/

## What the docs say (the numbers that shape designs)

| Building block | Limit that matters |
|---|---|
| Synchronous function | 60 s execution, 6 MB buffered request/response payload (binary bodies are Base64, about 4.5 MB effective) |
| Streaming response | 20 MB stream body |
| Background function (`config.background`, or the legacy `-background` name) | 15 min; the caller gets an empty 202 at once; request payload 256 KB; no streaming |
| Scheduled function (`config.schedule`) | 30 s; cron; can't also have a `path` |
| Netlify Blobs | Eventual consistency by default (updates visible everywhere within 60 s); `consistency: "strong"` per store or read; conditional writes (`onlyIfNew`, `onlyIfMatch`) |
| Rate limiting | Code rules via `config.rateLimit`; the Free plan allows 2 rules |

- Handlers are web-standard: `export default async (req, context) => Response`, `export const config = { path, method, rateLimit, ... }`.

## What this means for Hearthlist

- Anything that may run past 60 s (multi-step agent runs, bulk notifications) is a background function that writes progress to Blobs, and the client polls (`long-running-jobs` skill).
- Updated 2026-12-07 (no Supabase secret key, ADR 0002 §8a and §9): a Netlify scheduled function can no longer read every household's reminders, so the recommended reminder tick runs in Supabase: Supabase Cron (`pg_cron`) runs a `security definer` function that claims due reminders, then `pg_net` POSTs IDs only, HMAC-signed, to a machine endpoint (`/api/hooks/reminders`) that sends the push. A Netlify scheduled function (30 s budget) remains an option only if the owner grants an exception or the tick needs no cross-household read. The owner decides (ADR 0002 open question 2); `pg_cron` and `pg_net` on the Free plan are unverified.
- Only two code rate-limit rules per project on Free. The console login rule no longer exists (no console password; Supabase Auth limits sign-in itself). Spend one on `/api/chat`, keep one for the next public endpoint, and protect others with in-function counters in Blobs. The console is a separate Netlify site with its own 2 rules.
- Blobs hold transient state only (runs, proposals, counters). Household data lives in Supabase.
