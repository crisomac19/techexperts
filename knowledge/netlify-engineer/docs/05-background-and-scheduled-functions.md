# Background and scheduled functions

Sources (fetched 2026-12-07):
- Background Functions overview: https://docs.netlify.com/build/functions/background-functions/
- Scheduled Functions: https://docs.netlify.com/build/functions/scheduled-functions/

## Background functions

- Available on credit-based plans **including Free**.
- Turn one on with `config.background = true` (preferred), `[functions.name] background = true` in `netlify.toml`, or the legacy `-background` filename suffix.
- The client immediately gets an empty **202**. The function runs up to **15 minutes**, and its return value is thrown away. Send results somewhere else (Blobs, Supabase).
- **Retries:** if the invocation errors, Netlify retries after 1 minute, then again 2 minutes later. **Handlers must be idempotent.**
- No response streaming. The request payload is capped at 256 KB.

## Scheduled functions

- `config.schedule = "<cron>"` (or `@hourly`, `@daily`, `@weekly`, `@monthly`, `@yearly`; not `@reboot` or `@annually`), or set it in `netlify.toml`. Times are **UTC**.
- The body is JSON `{ next_run }`. They don't take payloads or POST data.
- **30-second limit.** They run only on **published** deploys, can't be called by URL, and can be triggered with "Run now" in the UI or `netlify functions:invoke`. No streaming.
- Available on all plans.

## What this means for Hearthlist

- Console run: the background function writes the "started" event first. It checks a Blobs marker so a retry doesn't redo the work (idempotency), and stops itself at 13 minutes to leave margin.
- Reminder tick (updated 2026-12-07: under the no-secret-key rule the recommended design moves the *selection* into Supabase Cron with an HMAC-signed hook to a Netlify function that only sends; see `knowledge/software-architect/docs/03-netlify-building-blocks.md`. The text below is the earlier design, valid only if the owner grants an exception): a scheduled function every 15 minutes (`*/15 * * * *`, UTC) only *selects* due reminders and hands batches to a background function. 30 s isn't enough to send many pushes.
- Quiet hours are in each household's time zone. Convert from UTC in code.
