# Local mocks (Quinn, ADR 0003 sections 4 to 6)

Plain `node:http`, no dependencies of their own. All bind `127.0.0.1` only. Never imported by `site/`, `console-site/` or `netlify/` (`static.test.mjs` checks). No real key anywhere: the seeded password and every token are generated at run time.

| Mock | Port | File |
|---|---|---|
| Supabase (GoTrue + PostgREST slice) | 54321 | `supabase.mjs` |
| Anthropic Messages API | 54331 | `anthropic.mjs` |
| GitHub contents and Git database | 54332 | `github.mjs` |

Self-tests: `node --test tests/mocks` (the folder has an `index.js` because Node 22 does not expand directories; `npm test` also runs the `*.test.mjs` files by glob). They need `@supabase/supabase-js@2.120.0` (`npm install --no-save` until it is a devDependency) and the repo's `@anthropic-ai/sdk`.

## Supabase mock

- ES256 tokens, JWKS at `/auth/v1/.well-known/jwks.json`; claims `iss=<url>/auth/v1`, `aud=authenticated`, `role`, `aal`, `amr [{method,timestamp}]` (newest first), `session_id`, `is_anonymous`.
- `/auth/v1`: `token` (password, pkce, refresh_token), `authorize?provider=google` (302 to `redirect_to?code=`; unknown `redirect_to` falls back to the Site URL like GoTrue; `login_hint=<email>` picks the user; `mock_google=deny` returns `?error=access_denied`), `signup`, `recover`, `verify` (`token_hash` or email + 6-digit `token`), `logout` (scope global/local/others), `user` (GET, PUT), `factors` (enroll, challenge, verify, DELETE).
- TOTP: real RFC 6238 (SHA-1, 30 s, 6 digits, one step of skew), one fixed secret for every enrolment: `TEST_TOTP_SECRET` (the RFC 6238 test secret). Use `lib/totp.mjs` to compute codes.
- `/rest/v1`: `GET profiles` (own row, keyed on the bearer's `sub`; writes are 403 `42501`; anon 401), `rpc/session_is_live`, `rpc/my_mfa_factors` (no arguments allowed). PostgREST ignores session liveness, as the real one does.
- Only `sb_publishable_` apikeys are accepted; secret-prefixed, JWT-shaped and missing keys get 401. The request log records the key kind, never the value.
- Seed (`GET /__mock/seed`): `user`, `admin` (super_admin, password + verified TOTP), `oauthAdmin` (super_admin, Google only, verified TOTP: its session has `oauth` in `amr`), `noProfile` (no `profiles` row). Ids are fixed (`SEED_IDS`).
- Control (`/__mock/...`): `seed`, `reset`, `requests`, `emails?to=` (confirmation/recovery token_hash and OTP), `mint` (craft a token: `user`, `aal`, `amr`, `exp`, `iat`, `iss`, `aud`, `role`, `is_anonymous`, `foreign` (signed by another key), `session:"dead"`), `profiles/:id` (POST `{role}`, DELETE: role changes "in SQL"), `sessions/:id/kill`, `factors/:id` (DELETE).

Approximations (not verified against hosted Supabase): anti-enumeration sign-up answers 200 with an identical shape and sends no mail for a known address; `PUT /user` with a password needs `aal2` when the user has a verified factor, and unenrolling a verified factor needs `aal2` (real GoTrue behaviour unconfirmed); refresh reuse has no grace window; `session_is_live` and `my_mfa_factors` follow `docs/api/data-profiles.md` sections 10 and 11, not a real database.

## Anthropic mock

`POST /v1/messages`, JSON or SSE (`message_start`, `content_block_*`, `message_delta`, `message_stop`, `ping`). Accepts `x-api-key` or `Authorization: Bearer` (SDK 1.17 sends the latter). Default script: a tool_result in the last message gives a text end_turn; `propose_change` offered and a change word in the last user text gives a `tool_use` turn with `DEFAULT_PROPOSAL` (`{title, summary, files:[{path:"docs/mock-note.md", action:"create", content}]}`, the shape in `docs/04-agent-console.md` section 5); otherwise `Mock reply from <model>.`. `GET /__mock/requests` returns model, system, messages, tools, tool_choice, max_tokens, stream. `POST /__mock/script` `{rules:[{match:{model,userIncludes,systemIncludes,toolResult},respond:{text,tool_use,stop_reason,error:{status,type,message},stream_error},times}], proposal}`; `POST /__mock/reset`; `DELETE /__mock/requests`.

## GitHub mock

Contents API served read-only from the repo root (never `.git`, `node_modules`, `.env*`), overlaid with mock commits. `GET git/ref/heads/main`, `GET git/commits/:sha`, `POST git/blobs|trees|commits`, `PATCH git/refs/heads/main` (fast-forward only; non-ff and every `force: true` give 422). Needs an `Authorization` header; the log records only whether one was sent. `GET /__mock/commits` lists commits with `landed`, files (path, status, content) and message; `GET /__mock/requests` shows the PATCH body (`force`); `POST /__mock/move-main {path, content}` simulates someone else pushing (makes a proposal stale); `POST /__mock/reset`.

## Google Places mock (v2.2 Find pros nearby, ADR 0006 section 7)

`tests/mocks/google-places.mjs` on `127.0.0.1:54333` (shifted by `QA_PORT_OFFSET`). `POST /v1/places:searchText` and `GET /v1/places/{id}`. It needs `X-Goog-Api-Key` and `X-Goog-FieldMask` (400 without them) and refuses **any mask that is not exactly one of the two in the ADR** (a widened, narrowed, reordered or `*` mask is a 400), so a mask change breaks every test; the two masks are written out in the mock as an independent copy and `google-places.test.mjs` checks they equal the constants in `netlify/lib/places.mjs`. Only the masked fields come back. The search body may hold only what Hearthlist sends. Requests are recorded at `GET /__mock/requests` (kind, mask, `maskOk`, `keyPresent`, body, place id; never the key).

Fixtures are invented ("Example Plumbing 1", `555-01xx`, `example.test`). Sets: `mixed` (default: a full place, no rating, no phone, no website, CLOSED_PERMANENTLY, third-party attributions, a maps link not on a Google host, a `javascript:` website, one review, 1,204 reviews; 8 of 10 reach the screen), `clean10`, `one`, `none`. Choose with `POST /__mock/fixtures {set}` or a keyword in the search words (`fixture-clean`, `fixture-one`, `fixture-none`). Place ids use only letters, digits, `_` and `-`. `ChIJgone` and unknown ids are 404 NOT_FOUND; `POST /__mock/gone {ids}` adds more.

Failures: `POST /__mock/script {mode, only?, times?, delayMs?}` with `mode` `429` (RESOURCE_EXHAUSTED), `403` (PERMISSION_DENIED), `500`, `badjson`, `bad_body`, `timeout` (waits `delayMs`, default 10 s); `null` clears it. `POST /__mock/reset`. The runner sets `DEV_GOOGLE_PLACES_URL` and a **dummy** `GOOGLE_MAPS_API_KEY` in the scratch `.env` only (never a real key). Helpers for specs: `placesRequests`, `scriptPlaces`, `placesFixtures`, `placesGone` in `tests/e2e/helpers/mock.mjs`.

The mock is not Google: it cannot tell us the real place-id character set, the billed SKU or the real 429 body. `tests/live/places-live-check.mjs` does that, once, by hand, with a real key (never in CI).

## Runner

`node tests/local/run.mjs main|console [--check] [--probe-context] [--keep]`, see `tests/local/README.md`.

## Storage mock: stricter than hosted Storage (JB-P2-2)

The Storage layer (`storage-pglite.mjs`) sniffs the uploaded bytes and refuses a body whose real format does not match the declared content type (for example HTML bytes declared as `image/jpeg` gets 415). Hosted Supabase Storage checks only the declared content type against `allowed_mime_types` and does not sniff, so on the hosted service a member using a raw client can store any bytes under `image/jpeg`. A green upload test here therefore proves nothing about hosted content sniffing. The defence in the app is on the read side (the data layer must accept only `image/webp` or `image/jpeg` blobs, T-JB-P2-2) and photos are only ever shown through `blob:` URLs in `<img>`.

## OneSignal mock (v2.3 Job notifications, ADR 0007 section 2)

`tests/mocks/onesignal.mjs` on `127.0.0.1:54334` (shifted by `QA_PORT_OFFSET`), reached through `DEV_ONESIGNAL_URL`. `POST /notifications?c=push` only. It **rejects any body that is not exactly the nine fields of ADR 0007 section 2** (`app_id`, `target_channel`, `include_aliases.external_id`, `headings.en`, `contents.en`, `url`, `web_push_topic`, `ttl`, `idempotency_key`), any auth that is not `Key <rest key>`, text with braces, control, bidi or zero-width characters, a link that is not https `/app/job/?id=<uuid>`, a topic that does not match the link and kind, and heading or body that disagree with the kind (`assigned` or `done`). The same `idempotency_key` returns the same id with `deduped: true`. The request log never stores the key.

Control: `GET /__mock/requests` (each request with `valid` and `errors`), `GET /__mock/deliveries`, `POST /__mock/script {mode, times?, delayMs?}` with `mode` `no_subscribers`, `invalid_aliases`, `400`, `401`, `403`, `429`, `500`, `badjson`, `delay`; `POST /__mock/reset`. Self-test: `onesignal.test.mjs` (includes a contract test against the real `sendPush` and `buildAlertText`).

`netlify dev` cannot serve `/api/notify` itself in this stack (its `URL` is http, and `notify.mjs` needs an https `URL` for the job link), so the notify e2e specs replay the browser's request into the real handlers inside the Playwright worker (`tests/e2e/helpers/notify.mjs`). The OneSignal web SDK is a stub served for the CDN path; the real SDK has only been exercised by hand (`tests/live/notify-live-check.mjs`).
