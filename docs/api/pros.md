# pros  (owner: api-integration-expert)
Find pros nearby, v2.2 (ADR 0006, card P3). Two functions, one provider module.
Files: `netlify/functions/pros-search.mjs`, `netlify/functions/pros-saved.mjs`, `netlify/lib/places.mjs` (Google client, trade table, mapping), `netlify/lib/pros-common.mjs` (shared flow).
Tests: `tests/functions/pros-places.test.mjs`, `tests/functions/pros-functions.test.mjs`.

| | Search | Saved pro |
|---|---|---|
| Path | `POST /api/pros/search` | `POST /api/pros/saved` |
| Auth | `requireUser` (guard class "user"): `Authorization: Bearer <Supabase access token>` | same |
| Body (JSON, at most 1 KB) | `chore_id`, `trade`, `details?` | `chore_id` |
| Database call (as the caller) | `pro_search_begin(p_chore_id)` returns the household ZIP | `pro_details_begin(p_chore_id)` returns the saved `place_id` |
| Google call | Text Search (New), Enterprise SKU | Place Details (New), Enterprise SKU |
| Success | `200 { "results": [ Pro, ... ] }` (0 to 10) | `200 { "pro": Pro }` |

Every response, errors included: `Content-Type: application/json`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`. No CORS headers. The browser calls only these two same-origin paths; no Google host is ever contacted from the browser.

## Input
`chore_id`: lower-case UUID. `trade`: one of the keys below. `details` (search only, optional): NFC-normalised, trimmed, runs of spaces collapsed, at most 60 characters after that, only letters, digits, space and `' - & , .`. Anything else in the body is ignored. **The ZIP and the place ID are never read from the body** (a `zip` or `place_id` field has no effect). Wrong input is `400 bad_input` before any database or Google call.

Trades (labels are Wren's; the browser preselects from the job's category):

| `trade` | Google query phrase | `includedType` sent | Job categories |
|---|---|---|---|
| `plumber` | plumber | `plumber` | `plumbing`, `leak`, `water_leak_active`, `gas` |
| `electrician` | electrician | `electrician` | `electrical`, `electrical_hazard` |
| `hvac` | HVAC contractor | none | `heating_cooling` |
| `roofer` | roofing contractor | `roofing_contractor` | `roof` |
| `gutter` | gutter cleaning | none | `gutter` |
| `mold` | mold remediation | none | `mold` |
| `locksmith` | locksmith | `locksmith` | `broken_lock` |
| `appliance_repair` | appliance repair | none | `appliance` |
| `painter` | house painter | `painter` | `walls_paint` |
| `flooring` | flooring contractor | none | `floors` |
| `windows_doors` | window and door repair | none | `doors_windows` |
| `landscaper` | landscaper | none | `yard_garden` |
| `house_cleaning` | house cleaning service | none | `cleaning` |
| `pest_control` | pest control | none | `pests` |
| `handyman` | handyman | none | `smoke_co_detector`, `other` |

The same table is exported as `TRADES`, `tradeForCategory(category)` and `TRADE_KEYS` from `netlify/lib/places.mjs`; the browser has its own copy (Juno), kept in step by hand.
Google types (checked 2026-12-09 against [Place types, Table A](https://developers.google.com/maps/documentation/places/web-service/place-types), "Last updated 2026-11-19 UTC"): `plumber`, `electrician`, `roofing_contractor`, `locksmith` and `painter` are Table A types (usable as `includedType`). Table A has no type for HVAC, gutters, mold, appliance repair, flooring, windows and doors, landscaping, house cleaning, pest control or handyman work. `general_contractor` exists only in Table B (responses), so it can't filter a request. `strictTypeFiltering` is `false`, so the type biases and never empties the list.
`textQuery` is `"{phrase} {details} in {zip}"`, with no details part when empty. Body to Google: `textQuery`, `pageSize: 10`, `regionCode: "us"`, `languageCode: "en"`, plus `includedType` and `strictTypeFiltering: false` for the five typed trades. One page, `nextPageToken` is never followed.

## Pro (output object)
```json
{ "place_id": "ChIJ...", "name": "Example Plumbing 1", "area": "Mission District, San Francisco",
  "rating": 4.7, "rating_count": 213, "phone_display": "(415) 555-0100", "phone_href": "+14155550100",
  "website": "https://example.test/p1", "maps_url": "https://maps.google.com/?cid=1",
  "attributions": [{ "provider": "Example Source", "provider_uri": "https://source.example/" }] }
```
- Always present: `place_id`, `name`, `maps_url`, `attributions` (an array, possibly empty). Everything else may be missing: `area`, `rating`, `rating_count`, `phone_display`, `phone_href`, `website`. `provider_uri` may be missing on an attribution.
- `rating` is a number 0 to 5 and `rating_count` an integer. They are Google's: show them as "4.7 on Google" with the Google Maps attribution (ADR 0006 section 5).
- `phone_href` is `+` and digits (from `internationalPhoneNumber`); build `tel:` and `sms:` links from it. `phone_display` is for showing.
- `website` is only an `http:` or `https:` URL of at most 2,048 characters. `maps_url` is only an `https:` URL on a `google.com` host ("View on Google Maps"). Open external links with `rel="noopener noreferrer"`.
- There is no score, rank, badge or distance. Order is Google's. Closed businesses (`CLOSED_PERMANENTLY`, `CLOSED_TEMPORARILY`) and places without an id, name or valid Maps link are dropped. Nothing else from Google passes through (no coordinates, full address, reviews, photos, hours, business status, types).
- **Google content may not be stored.** Keep results in page memory only; drop them when the sheet closes. Only `place_id` may be stored (it goes through Ada's `save_chore_pro`). Not in `localStorage`, IndexedDB or the service-worker cache.

## Errors
Body `{ "error": code }`. Only 429 adds `retry_after_seconds` (integer seconds, at least 1) and a `Retry-After` header. The "not configured" 500 adds `reason`.

| Status | `error` | When | What the screen does |
|---|---|---|---|
| 400 | `bad_input` | validation (or body over 1 KB, not a JSON object) | client bug; don't retry |
| 401 | `unauthorized` | guard: no or bad token | sign in again |
| 403 | `forbidden` | guard: wrong site or role; or the database raised `not_allowed` | sign in again |
| 404 | `not_found` | no such job, or not your household (one answer) | back to the board |
| 405 | `method_not_allowed` | not POST (header `Allow: POST`) | client bug |
| 409 | `bad_state` | search: the job isn't Needs a pro. saved: no pro saved | refresh the job |
| 409 | `zip_missing` | search: the household has no ZIP | ask for the ZIP |
| 410 | `place_gone` | saved only: Google no longer knows the saved place ID | "This business isn't on Google Maps any more"; offer Remove |
| 429 | `rate_limited` | our quota (search 10 per user per hour and 15 per household per day; saved 60 per user per day and 20 per household per day (Ada's FP-3 change in the migration; the RPC is the source of truth)) | say when to try again |
| 500 | `server_error` | with `"reason": "not_configured"`: `GOOGLE_MAPS_API_KEY` is unset. UI: **"Pro search isn't set up yet"**. Without a reason: database error, or our Google key refused (403) | "Something went wrong." |
| 502 | `upstream_error` | Google 4xx (other than the cases here), 5xx, network failure or an unreadable body | Try again |
| 503 | `unavailable` | `PROS_ENABLED` is exactly `"false"`, or Google answers 429 (our daily cap) | "Finding pros is paused. Try again tomorrow." |
| 504 | `upstream_timeout` | Google took longer than 8 s | Try again |

The browser should give up at 12 s. Worst case server time is 5 s (database) plus 8 s (Google), inside the 60 s limit.
Deviation from the ADR table, for Theo to confirm: the missing-key 500 carries `reason: "not_configured"` so the screen can tell it from other 500s.

## Order of checks (cheap and free first)
Guard (Origin, `Sec-Fetch-Site`, token, role) → method → kill switch → key present → body validation → `pro_*_begin` RPC (checks membership, status, ZIP or saved pro, and records the quota attempt) → Google. A missing key or the kill switch therefore never spends a user's quota or touches Google.

## Where the place ID and the ZIP come from
The ZIP and the place ID come from the database (the `_begin` RPCs), never from the request body, so their **shape** is checked twice: the database regex and `isPlaceId` are both exactly `^[A-Za-z0-9_-]{1,512}$` (no dots or slashes, so nothing can alter the details URL path). That does **not** stop a member choosing which place: `save_chore_pro` accepts any well-formed place ID a member sends (the browser calls it directly), so a signed-in member can look up any place through `/api/pros/saved`. The quotas (60 per user and 20 per household a day) and Google's daily cap bound the cost, and the response is only Google's public data (Vera, FP-2). Optional before real households: allow a save only for an ID returned by that household's recent search (Theo decides).

## The database calls
Made with the guard's `db` client: the project URL plus the **publishable key** and the caller's bearer token, so RLS and membership apply. No secret key exists in this code (a test scans for it). The functions expect these RPCs (Ada, ADR 0006 section 4):
- `pro_search_begin(p_chore_id uuid) returns jsonb`: `{ "ok": true, "zip": "94110" }` or `{ "ok": false, "error": "not_found" | "bad_state" | "zip_missing" | "rate_limited", "retry_after_seconds": 1234 }`. The ZIP must match `^[0-9]{5}$`, else the function answers 500 (it never puts an unchecked value in a query).
- `pro_details_begin(p_chore_id uuid) returns jsonb`: `{ "ok": true, "place_id": "ChIJ..." }` or `{ "ok": false, "error": "not_found" | "bad_state" | "rate_limited", "retry_after_seconds": 1234 }`.
- A raised error with `message` of `not_found`, `not_allowed`, `bad_state`, `bad_input` or `not_authenticated` is mapped to 404, 403, 409, 400, 401. Any other raised error is 500; `PGRST202` or `42P01` is logged as `rpc_not_deployed`.

## Google call
- Search: `POST {base}/v1/places:searchText`. Mask (exact, a constant, pinned by a test):
  `places.id,places.displayName,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.shortFormattedAddress,places.businessStatus,places.attributions`
- Saved: `GET {base}/v1/places/{place_id}`. Mask (exact):
  `id,displayName,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,shortFormattedAddress,attributions`
- Headers: `X-Goog-Api-Key` (from `GOOGLE_MAPS_API_KEY`), `X-Goog-FieldMask`, and `Content-Type` on the POST. Never `*`.
- 8 s timeout (`AbortSignal.timeout(8000)`), **no automatic retry** (each call is billed; the person taps Try again), `redirect: "error"`.
- Base URL: `https://places.googleapis.com`, or `devBaseUrl("DEV_GOOGLE_PLACES_URL")` (only under `CONTEXT=dev` and loopback). `DEV_GOOGLE_PLACES_URL` is in `DEV_NAMES` in `netlify/lib/auth/dev-override.mjs` (Iris, card P2; a name missing from that list makes `devBaseUrl` throw a `TypeError`, and the tests use the real module, so dropping it fails them). Quinn's mock: `DEV_GOOGLE_PLACES_URL=http://127.0.0.1:54333`.
- Google error mapping: 404 or `NOT_FOUND` is `place_gone` on saved and `upstream_error` on search; 429 or `RESOURCE_EXHAUSTED` is `unavailable`; 403 or `PERMISSION_DENIED` is a 500 logged as `google_permission_denied`; anything else is `upstream_error`; timeout is `upstream_timeout`. Only the HTTP status and the `error.status` enum are read from Google's error body, never its message.
- SKUs and cost (ADR 0006 section 1, checked 2026-12-09): Text Search Enterprise and Place Details Enterprise, 1,000 free requests a month each, then $35 and $20 per 1,000. Whether the console bills exactly those SKUs is confirmed only by the live check before production (ADR 0006 section 7).

## Environment variables
`GOOGLE_MAPS_API_KEY` (secret, main site, Production context only; unset means "not configured"), `PROS_ENABLED` (only the exact value `false` turns the feature off), `DEV_GOOGLE_PLACES_URL` (dev only), plus the guard's `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `URL`, `CONTEXT`. Nothing else is read.

## Logging
One JSON line per request: `{ fn, rid, status, ms, google_http?, google_status?, results?, reason? }`. Never the ZIP, `details`, the query, a place ID, a business name or phone, the user id or the household id, the key or Google's error message. A test checks every line. A missing key is logged by name only.

## Limits and cost
Time: at most one RPC and one Google call per request. Rate limits live in the RPCs (above), not in `config.rateLimit` (both Free-plan rules are used by other routes). Behind them, the Google Cloud daily caps (30 Text Search and 30 Place Details requests per day, owner step in ADR 0006 section 6).

## Example
```
POST /api/pros/search
Authorization: Bearer <access token>
{ "chore_id": "3f1b2c4d-0000-4000-8000-000000000001", "trade": "plumber", "details": "leaking kitchen sink" }

200 { "results": [ { "place_id": "ChIJ...", "name": "Example Plumbing 1", "area": "Mission District, San Francisco",
      "rating": 4.7, "rating_count": 213, "phone_display": "(415) 555-0100", "phone_href": "+14155550100",
      "website": "https://example.test/p1", "maps_url": "https://maps.google.com/?cid=1", "attributions": [] } ] }
429 { "error": "rate_limited", "retry_after_seconds": 1834 }
500 { "error": "server_error", "reason": "not_configured" }
```

## Side effects
Search and saved each write one quota row through their `_begin` RPC (counted even when Google then fails, as the ADR specifies). No other rows, no messages, no storage of Google content.

Changed: 2026-12-09 first version (card P3).
