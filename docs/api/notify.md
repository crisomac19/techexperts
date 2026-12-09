# notify  (owner: api-integration-expert)
Two user routes for v2.3 "Job notifications" (ADR 0007, D33, D34; Vera's conditions in `docs/security/v2.3-review-notifications.md`). Code: `netlify/functions/notify.mjs` + `netlify/lib/notify-common.mjs`, `netlify/functions/notify-token.mjs`, provider `netlify/lib/onesignal.mjs`, text `netlify/lib/notify-text.mjs`. OneSignal facts: `docs/api/onesignal-notes.md`. Database side: `docs/api/data-notify.md` (Ada).
Auth (both): Supabase session, `Authorization: Bearer <access token>`, `requireUser`. Same-origin only (guard). Every response: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`.

## POST /api/notify
Input: JSON object, at most 1 KB: `{ "chore_id": "<lower-case uuid>", "event": "assigned" | "done" }`. Any other field is ignored (`recipients`, `title`, `url` change nothing). The browser sends it after the job change succeeded, with `fetch(..., { keepalive: true })`.
Order of checks (each before the next, nothing claimed by an early refusal): guard, method, `NOTIFY_ENABLED`, keys, body, RPC, OneSignal.
1. Not POST: 405 `method_not_allowed`, `Allow: POST`.
2. `NOTIFY_ENABLED === "false"` (exact): 503 `unavailable`. Unset means on.
3. `ONESIGNAL_APP_ID` (UUID), `ONESIGNAL_REST_API_KEY` (printable, no spaces) and `URL` (https origin) valid, else 500 `{ "error": "server_error", "reason": "not_configured" }`; the names are logged, never values.
4. Body valid, else 400 `bad_input`.
5. `db.rpc("notify_begin", { p_chore_id, p_event })` as the caller, 5 s timeout. It returns recipients, `idempotency_key`, `title`, `actor_name`; nothing from the body feeds the message.
6. No recipients: 200 `{ "result": "ok" }`, no OneSignal call.
7. ONE OneSignal call, 8 s timeout, no retry.
Output (success): **200 `{ "result": "ok" }` for every non-error outcome** (sent, nobody to tell, opted out, nobody subscribed). Vera NT-SEC-4 (b): the caller can't learn who has an alert off. The detail goes only to the log field `skip` (`self`, `opted_out`, `stale`, `no_recipients`, `already_sent`, `recipient_limit`, `no_subscribers`).
Errors: `{ "error": code }`.
| Status | code | Browser |
|---|---|---|
| 400 | `bad_input` | drop the pending entry |
| 401, 403 | `unauthorized`, `forbidden` | drop |
| 404 | `not_found` (no such job or not your household) | drop |
| 409 | `no_event` (no matching event by you in the last 10 minutes) | drop |
| 429 | `rate_limited` + `retry_after_seconds`, `Retry-After` | drop, no retry |
| 503 | `unavailable` (kill switch) | drop |
| 502 | `upstream_error`: OneSignal 429, 5xx, another 4xx except 401/403, network failure, unreadable body | keep for the next-load retry |
| 504 | `upstream_timeout` (8 s) | keep for the next-load retry |
| 500 | `server_error` (not configured, RPC failure or bad shape, OneSignal 401/403 logged `onesignal_auth`) | drop |
Limits: function well under 60 s (5 s RPC + 8 s OneSignal). No `config.rateLimit` (both Free-plan rules are used elsewhere); the RPC limits are 20 per person per hour and 60 per household per day (Ada may tighten per NT-SEC-4 c).
Side effects: one claim row in `private.notify_sends` (in the RPC); one OneSignal message.

### The OneSignal request (`netlify/lib/onesignal.mjs`)
`POST {base}/notifications?c=push`, `base = devBaseUrl("DEV_ONESIGNAL_URL") ?? "https://api.onesignal.com"` (dev override only under `CONTEXT=dev` on loopback; D34). Headers: `Authorization: Key <App API key>` (not Basic, not Bearer), `Content-Type: application/json`. `redirect: "error"`. Body, exactly these nine fields:
```json
{ "app_id": "<ONESIGNAL_APP_ID>", "target_channel": "push",
  "include_aliases": { "external_id": ["<recipient uuid>"] },
  "headings": { "en": "Ana gave you a job" }, "contents": { "en": "Clean the gutters" },
  "url": "https://<site>/app/job/?id=<chore uuid>", "web_push_topic": "assigned:<chore uuid>",
  "ttl": 86400, "idempotency_key": "<uuid from notify_begin>" }
```
One request per event with every recipient in it. Answers: 200 with an `id` is sent (even with `errors.invalid_aliases`); 200 without an `id` means nobody is subscribed (not an error, the `errors` text is never matched or logged); 429/5xx/timeout are not retried here (OneSignal asks for 100 s between attempts) and are retried only by the browser's next-load retry with the same key, which OneSignal deduplicates for 30 days.
Text (Wren section 9): `assigned` = `{Name} gave you a job` / `{Job title}`; `done` = `{Name} finished a job` / `{Job title}. Review it.` Clean-up (NT-SEC-5 b): NFC; braces, C0/C1 controls, bidi controls, zero-width characters and line/paragraph separators removed; whitespace collapsed; name cut at 40 and falls back to `Someone`; title falls back to `A job`, and is cut at a word boundary so that **the title including its closing "…" is at most 100 code points** (Wren's 100 + 12 arithmetic; she and Quinn please confirm).
Logs: one JSON line `fn, rid, status, ms, event, recipients (count), onesignal_http, skip, reason`. Never an id, recipient, title, name, key, idempotency key, header, body or error text. `rid` is Netlify's request id, or short hex.
Env read: `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`, `NOTIFY_ENABLED`, `URL` (plus `CONTEXT` and `DEV_ONESIGNAL_URL` through `devBaseUrl`). Never the identity key. Test: `tests/functions/notify.test.mjs` records the reads.
Example: `POST /api/notify {"chore_id":"3333...","event":"done"}` gives `200 {"result":"ok"}`.

## POST /api/notify/token
Auth: `requireUser`. Input: none (the body and query are not read; the external id is the guard's verified user id, never input).
Output: 200 `{ "token": "<jwt>", "expires_in": 3540 }`. Header `{"alg":"ES256","typ":"JWT"}`; claims **exactly** `iss` (App ID), `iat`, `exp` (seconds, `iat + 3540`), `identity.external_id`. Verified against OneSignal's identity-verification page on 2026-12-09: `iss`, `exp` (at most 1 hour ahead, seconds) and `identity.external_id` are required; ES256 only. `exp` is 59 minutes, not 60, so clock skew can't push it past OneSignal's one-hour limit (ADR said 3600; harmless difference). The browser keeps the token in memory only and calls `OneSignal.login(userId, token)`; on `userJwtInvalidated` it asks again.
Errors: 405; 503 `unavailable` (kill switch, before the key is read); 500 `{ "error": "server_error", "reason": "not_configured" }` when `ONESIGNAL_APP_ID` or `ONESIGNAL_IDV_PRIVATE_KEY` is missing or invalid (fail closed: the app then does not call `login`); 401/403 from the guard.
Key: `ONESIGNAL_IDV_PRIVATE_KEY` = the downloaded PEM **base64-encoded on one line** (one format only; a raw PEM is refused). Must be an EC `prime256v1` private key. Production context only, main site only. Signed with `node:crypto` (`dsaEncoding: "ieee-p1363"`), no new dependency.
Logs: `fn, rid, status, ms, reason`. Never the token, key or user id. Env read: `ONESIGNAL_APP_ID`, `ONESIGNAL_IDV_PRIVATE_KEY`, `NOTIFY_ENABLED`.
Side effects: none, no outbound call.

## Open items (live check, owner)
- `web_push_topic` = `assigned:<uuid>` (45 characters, has `:`). OneSignal documents a 64-character maximum and no alphabet; RFC 8030 limits a Topic to 32 base64url characters. If a test send shows failed delivery, change `webPushTopic()` in `onesignal.mjs` (one line) to a 22-character base64url hash of `kind:chore_id`, or use `collapse_id` (NT-SEC-12). Also unverified: that a newer topic replaces an already-displayed alert on iOS.
- `idempotency_key`, `web_push_topic` and `ttl` are plain body fields in OneSignal's reference with no plan restriction; the pricing page says API send access is unlimited on Free. Not provable without a real send (no sandbox).
- The v16 page SDK: `OneSignalSDK.page.js` is a 1 KB loader that injects `OneSignalSDK.page.es6.js?v=160901` from the same CDN host (version 160901 is past the 160900 identity-verification minimum). That bundle adds, only when used: a stylesheet from `https://onesignal.com/sdks/web/v16/` (bell and slidedown UI), `cdnjs.cloudflare.com` scripts (email/SMS slidedown only), `media.onesignal.com` images (blocked-permission help) and `onesignal.com/api/v1/` (legacy Safari). The native prompt path (`Notifications.requestPermission()`, no bell, no slidedown) needs only `cdn.onesignal.com` and `api.onesignal.com`; the Report-Only run confirms.
- OneSignal renders push `headings`, `contents` and the launch URL as Liquid (their personalization page lists them as supported fields), so braces are removed.
Changed: 2026-12-09 first version (card N3).
