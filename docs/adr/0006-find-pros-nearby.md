# 0006 v2.2 "Find pros nearby": Google Places Text Search behind a guarded function, place IDs only on the job

Status: proposed
Date: 2026-12-09, amended the same day for the owner's answers (D31) and Vera's review `docs/security/v2.2-review-find-a-pro.md` (FP-1, FP-2, FP-3, FP-7). Author: software-architect (Theo). Needs: owner acceptance.

## Context

The owner chose, on 2026-12-09, to build "Find pros nearby" instead of the full marketplace. From a job in **Needs a pro**, a household member searches real local businesses on Google by the job's trade and the household's ZIP code. They call or text a business themselves, then can save the one they picked on the job so their partner sees it. There are no payments, no booking, no pro accounts and no chat. Nothing may be called "vetted", "background-checked" or "licensed": these are Google listings, not businesses Hearthlist has checked (CLAUDE.md content integrity; [01 §3.4](../01-use-case-and-scoring.md)).

Constraints:
- Static PWA plus Netlify Functions, no other servers; Supabase for data (D2, D3). Netlify Free plan (D5). Both code rate-limit rules on the main site are already used, by `/api/chat` and `/api/public-config`.
- Publishable key only, and functions query Supabase **as the caller** (D11). Clients only read tables. Every write is a single-purpose `security definer` RPC with a fixed error vocabulary ([ADR 0005](0005-v2-job-board.md) §2).
- Approve auto-publishes `main` (D23), so every review happens before the push, and migrations run before the front end ships.
- Pro photo access stays held (D15 row c). This feature shows no photos to anyone outside the household, so it does not touch that hold.
- Dev overrides are gated by `devBaseUrl()`, which allows exactly two names today (D26, [ADR 0003](0003-v1-scope-local-mocks.md) §2).
- The `/app/*` CSP is `'self'` plus the Supabase host in `connect-src`, `img-src 'self' data: blob:`, `font-src 'self'` (`netlify.toml`). `Permissions-Policy` sets `geolocation=()`.

Google facts, all checked on 2026-12-09 against the live pages (each says "Last updated 2026-11-19 UTC", security guidance 2026-12-08). The pages were read through Firecrawl, because `developers.google.com` is not reachable from this session's network:
- [Text Search (New)](https://developers.google.com/maps/documentation/places/web-service/text-search): `POST https://places.googleapis.com/v1/places:searchText`; `X-Goog-FieldMask` is required and has no default; `textQuery` is required; `pageSize` is 1 to 20 (it replaces `maxResultCount`); `includedType` takes one Table A type, with `strictTypeFiltering`; `regionCode` biases results.
- Field to SKU, the same in Text Search and [Place Details (New)](https://developers.google.com/maps/documentation/places/web-service/place-details): `id` and `attributions` are **IDs Only**. `displayName`, `googleMapsUri`, `shortFormattedAddress` and `businessStatus` are **Pro**. `rating`, `userRatingCount`, `nationalPhoneNumber`, `internationalPhoneNumber` and `websiteUri` are **Enterprise**. "A request is billed at the highest SKU among the fields in its field mask."
- [Pricing](https://developers.google.com/maps/billing-and-pricing/pricing), free usage cap per SKU per calendar month, then the price per 1,000 up to 100,000:

| SKU | Free per month | Then per 1,000 |
|---|---|---|
| Text Search Essentials (IDs Only) | unlimited | — |
| Text Search Pro | 5,000 | $32.00 |
| **Text Search Enterprise** | **1,000** | **$35.00** |
| Nearby Search Enterprise | 1,000 | $35.00 |
| Geocoding | 10,000 | $5.00 |
| Place Details Essentials (IDs Only) | unlimited | — |
| Place Details Pro | 5,000 | $17.00 |
| **Place Details Enterprise** | **1,000** | **$20.00** |

- [Policies](https://developers.google.com/maps/documentation/places/web-service/policies): don't "copy and save business names, addresses, or user reviews". The place ID "is exempt from the caching restrictions. You can therefore store place ID values indefinitely". Latitude and longitude may be cached for up to 30 days. Google's advice is to "store exempt identifiers such as the place ID to fetch fresh details when a user interacts with a place". Without a map, show the Google Maps logo, or the text **Google Maps** when the logo doesn't fit, plus any third-party attributions returned. Reviews and ratings: tell users that Google doesn't verify reviews (recommended). Apps must have public Terms of Use and a Privacy Policy that reference Google's terms.
- [Security guidance](https://developers.google.com/maps/api-security-best-practices): a server key can be restricted by API, and by IP address only when the caller has a fixed IP. "A budget alert notifies you about costs, but it doesn't cap usage"; daily quotas do.

## Decision

### 1. The API: Text Search (New), one call, Enterprise SKU

We will use **Places API (New) Text Search** with a `textQuery` built from the trade and the ZIP code, for example `"plumber in 94110"`. Nearby Search needs a latitude and longitude, so it would need a Geocoding call first and a stored coordinate that has to be deleted after 30 days. That is two calls, one more SKU and a purge job, for the same Enterprise price.

Search field mask, exactly (a constant in `netlify/lib/places.mjs`, pinned by a test):
```
places.id,places.displayName,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.shortFormattedAddress,places.businessStatus,places.attributions
```
The SKU is **Text Search Enterprise**: 1,000 free requests a month, then $35 per 1,000. Enterprise can't be avoided, because `rating`, `userRatingCount`, the phone and `websiteUri` are all Enterprise fields. The Pro and IDs Only fields add nothing to the price, so we take `shortFormattedAddress` (the person can see how near the business is), `businessStatus` (to drop closed businesses) and `attributions` (we must show them). Never `*`.

Request body: `textQuery`, `pageSize: 10`, `regionCode: "us"`, `languageCode: "en"`, and `includedType` (with `strictTypeFiltering: false`) only for trades whose Google type Rafa confirms in [Place types Table A](https://developers.google.com/maps/documentation/places/web-service/place-types). We will make one page per search and never follow `nextPageToken`, because every page is billed.

### 2. Two functions, both `requireUser`, sharing `netlify/lib/places.mjs`

We will add **two** small functions, not one. Showing a saved pro to the partner needs a Place Details call, because §3 forbids storing the name or phone. Each file has one guard export, so the T-GUARD static and runtime checks stay simple.

| Function | Path | Body (JSON, at most 1 KB) | Google call |
|---|---|---|---|
| `netlify/functions/pros-search.mjs` | `POST /api/pros/search` | `chore_id` (uuid), `trade` (a key from the list below), `details` (optional, 0 to 60 characters) | Text Search, mask §1 |
| `netlify/functions/pros-saved.mjs` | `POST /api/pros/saved` | `chore_id` (uuid) | Place Details, mask §3 |

Both: `export default requireUser(handler)`. The guard checks the Origin and `Sec-Fetch-Site`, verifies the token with the publishable key and reads the role. The handler then uses the guard's `db` (caller's token, RLS applies) for everything. Each response has `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex`.

**Input validation, before any RPC or Google call.** `chore_id` must be a lower-case UUID. `trade` must be one of the 15 keys below. `details` is NFC-normalised, trimmed, with runs of spaces collapsed, and may contain only letters, digits, spaces and `' - & , .`. Any other field is ignored. **The ZIP is never read from input**: a `zip` field in the body has no effect (a test proves it).

**Trades** (keys are Rafa's constants; the labels are Wren's). The browser preselects the trade from the job's category; the person can change it.

| Trade key | Query phrase | From categories |
|---|---|---|
| `plumber` | plumber | `plumbing`, `leak`, `water_leak_active`, `gas` |
| `electrician` | electrician | `electrical`, `electrical_hazard` |
| `hvac` | HVAC contractor | `heating_cooling` |
| `roofer` | roofing contractor | `roof` |
| `gutter` | gutter cleaning | `gutter` |
| `mold` | mold remediation | `mold` |
| `locksmith` | locksmith | `broken_lock` |
| `appliance_repair` | appliance repair | `appliance` |
| `painter` | house painter | `walls_paint` |
| `flooring` | flooring contractor | `floors` |
| `windows_doors` | window and door repair | `doors_windows` |
| `landscaper` | landscaper | `yard_garden` |
| `house_cleaning` | house cleaning service | `cleaning` |
| `pest_control` | pest control | `pests` |
| `handyman` | handyman | `smoke_co_detector`, `other` |

`textQuery` = `"{phrase} {details} in {zip}"` (without `details` when it is empty).

**Flow in `pros-search`:**
1. Validate the input.
2. `db.rpc("pro_search_begin", { p_chore_id })` (§4). It checks membership, that the chore is `needs_pro`, that the household has a ZIP, and the quota. It records the attempt and returns `{ ok, zip }` or `{ ok: false, error, retry_after_seconds }`.
3. Call Google with `AbortSignal.timeout(8000)` and **no automatic retry** (each call is billed; the person can tap Try again).
4. Drop results without `id` or `displayName`, and results whose `businessStatus` is `CLOSED_PERMANENTLY` or `CLOSED_TEMPORARILY`. Keep Google's order. There is no Hearthlist score, no "top pick" and no re-ranking: a score would read as a recommendation we can't back.
5. Map each result to the output shape (below). `website` is kept only for an `http:` or `https:` URL of at most 2,048 characters. `maps_url` is kept only for an `https:` URL on a `google.com` host. `phone_href` is `+` and digits taken from `internationalPhoneNumber`; the browser builds `tel:` and `sms:` links from it.

**Flow in `pros-saved`:** validate, then `db.rpc("pro_details_begin", { p_chore_id })` returns `{ ok, place_id }` for the job's saved pro (membership and quota checked). Then `GET https://places.googleapis.com/v1/places/{place_id}` with the §3 mask, the same timeout and mapping. **The place ID comes from the database, never from the request, so its shape is checked. A member chooses which place, and the quotas bound the cost** (FP-2): `save_chore_pro` accepts any well-formed ID a member sends, so a member can get Place Details for a place of their choosing, bounded by the §2 limits and the §6 Google cap. Before real households, `save_chore_pro` may be limited to place IDs returned by that household's recent search (storing returned place IDs is allowed by Google); decided with the limits review at that gate.

**Output** (both functions; `pros-search` returns `{ "results": [ … ] }` with at most 10 items, `pros-saved` returns `{ "pro": { … } }`):
```json
{ "place_id": "ChIJ…", "name": "…", "area": "Mission District, San Francisco",
  "rating": 4.7, "rating_count": 213, "phone_display": "(415) 555-0100", "phone_href": "+14155550100",
  "website": "https://…", "maps_url": "https://maps.google.com/?cid=…",
  "attributions": [{ "provider": "…", "provider_uri": "https://…" }] }
```
Every field except `place_id`, `name` and `maps_url` may be missing.

**Errors** (`{ "error": code }`, plus `retry_after_seconds` on 429):

| Status | Code | When | What the screen does |
|---|---|---|---|
| 400 | `bad_input` | validation | client bug; don't retry |
| 401 / 403 | `unauthorized` / `forbidden` | guard | sign in again |
| 404 | `not_found` | no such job, or not your household (one answer) | back to the board |
| 409 | `bad_state` | search: the job isn't Needs a pro. saved: no pro saved | refresh the job |
| 409 | `zip_missing` | the household has no ZIP | ask for the ZIP (§4) |
| 410 | `place_gone` | Google answers 404 or `NOT_FOUND` for the saved place ID | "This business isn't on Google Maps any more", offer Remove |
| 429 | `rate_limited` | our quota (§2 limits) | show when to try again (`Retry-After` header too) |
| 502 | `upstream_error` | Google 4xx (other than below) or 5xx, or a body we can't parse | Try again |
| 503 | `unavailable` | `PROS_ENABLED` is `"false"`, or Google answers **any** 429 (daily cap or per-minute; FP-7, Rafa's deviation, accepted) | "Finding pros is paused. Try again later." (a per-minute 429 lands here too; Wren may adjust) |
| 504 | `upstream_timeout` | 8 s passed | Try again |
| 500 | `server_error` | `GOOGLE_MAPS_API_KEY` missing: the body adds `"reason": "not_configured"` and the check runs before the RPC, so no quota is spent (FP-7, Rafa's deviation, accepted); RPC error | "Something went wrong." |

A Google 403 `PERMISSION_DENIED` (bad or restricted key) maps to 500 and is logged as `google_permission_denied`, because it is our configuration, not the person's problem.

**Limits, in code** (the Free plan's two platform rules are used). They live in the database, in the same RPCs that check membership, so they are exact per user and per household and survive cold starts. Netlify Blobs would need compare-and-set loops to be exact.
- Search: **10 per user per hour and 15 per household per day.**
- Saved-pro details: **60 per user per day and 20 per household per day.**
- The household limits were lowered for the test-accounts phase (FP-3, orchestrator decision 2026-12-09), so one household can't use up the project-wide Google cap of 30 a day. Before real households, the global caps must be several times the per-household limits; the owner raises them knowingly (D31 item 3).
- Behind both: the Google Cloud daily quotas in §6, which cap total spend.

The client times out at 12 s. Each function makes at most one RPC and one Google call, well inside the 60 s limit.

**Logging.** One line per request: the request id, the route, our status, Google's HTTP status and its `error.status` enum (never Google's error message, which can echo the query), the duration and the result count. **Never** the ZIP, `details`, `textQuery`, a place ID, a business name or phone, the user id or the household id. No line can join a ZIP to a person because neither is logged. A missing key is logged by name only.

**Kill switch.** `PROS_ENABLED`: only the exact value `"false"` turns both functions off (503 `unavailable`, no RPC, no Google call). Unset means on, like `CHAT_ENABLED`.

**Base URL.** `devBaseUrl("DEV_GOOGLE_PLACES_URL") ?? "https://places.googleapis.com"`. This needs a third allowed name in `netlify/lib/auth/dev-override.mjs` (Iris), a D26 amendment (orchestrator, owner) and Vera's review. The double gate is unchanged.

### 3. Google caching terms: store the place ID only; re-fetch on view

We will store **only the place ID**, plus our own facts about the save: who saved it and when. We will not store the name, phone, website, rating, address or coordinates: not in Postgres, `localStorage`, IndexedDB or the service-worker cache, and not in logs or analytics. Search results live in page memory only and are dropped when the sheet closes.

To show a saved pro, the app calls `POST /api/pros/saved`, which runs Place Details with this mask:
```
id,displayName,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,shortFormattedAddress,attributions
```
The SKU is **Place Details Enterprise**: 1,000 free a month, then $20 per 1,000. A Pro-only mask (name and link, 5,000 free, then $17) would hide the phone, which is the point of saving the business, so we don't split it.

It is called **when a member opens the job's detail screen and a pro is saved**, once per screen visit, with the result held in memory for that visit. Board rows show only "Pro saved", with no name, so the board costs nothing. This is acceptable: a household opens a Needs-a-pro job a handful of times. At 100 households with 3 saved pros each and 3 views per job, that is about 900 calls a month, inside the free 1,000; the 30-a-day cap (§6) is the binding limit before that. The rate limits and §6 caps cover abuse.

Offline, the saved pro shows "Pro saved. Connect to see their details."; the place ID may sit in the cached board because it may be stored.

Google advises refreshing place IDs older than 12 months. We will not run a refresh job. A dead ID surfaces as `place_gone` (§2), and the person removes it or picks another.

### 4. Data model (data-auth-engineer)

One migration, `20261209110000_find_pros.sql`, additive, in ADR 0005's style: `security definer`, `search_path = ''`, `auth.uid()` required, membership checked in the body, execute revoked from `public` and `anon` and granted to `authenticated`, the fixed error vocabulary, and one allow and one deny test per RPC.

**`households.zip`**: `text`, nullable, `check (zip ~ '^[0-9]{5}$')`. US five-digit only: no ZIP+4, no street, no coordinates. `my_household` gains `zip` as its last column (`create or replace view` may append a column). **`set_household_zip(p_household_id uuid, p_zip text)`**: **any member**, because v2 members are equal (ADR 0005 §1), and the ZIP is not a secret inside the household. `null` clears it. Anything else that fails the check is `bad_input`. No chore event. There is no table history, so the last writer wins. The owner confirmed any member (D31 item 2).

**`chore_pros`**, one saved pro per job:

| Column | Type | Notes |
|---|---|---|
| `chore_id` | uuid pk | composite FK `(chore_id, household_id)` → `chores (id, household_id)` on delete cascade, as `chore_photos` does |
| `household_id` | uuid not null | for RLS |
| `place_id` | text not null | `check (length(place_id) between 1 and 512 and place_id ~ '^[A-Za-z0-9_-]+$')`. The character set is **unverified**: Quinn's live contract check (§7) confirms it with real IDs, and Ada widens it if needed |
| `saved_by` | uuid | → `auth.users on delete set null` |
| `saved_at` | timestamptz | default `now()` |

RLS: select for `private.is_member(household_id)`; `select` grant only; no client insert, update or delete. A separate table, rather than columns on `chores`, leaves `chore_board`, `update_chore` and every chore RPC signature untouched. It also keeps all Google-derived data in one table we can audit or purge.

**RPCs:**

| RPC | Who | Chore status | Effect | Event |
|---|---|---|---|---|
| `save_chore_pro(p_chore_id, p_place_id)` | any member | `needs_pro` only | Insert, or replace the saved pro ("change" is a second save). Locks the chore with `private.chore_for_update` | `pro_saved` |
| `remove_chore_pro(p_chore_id)` | any member | any active status | Delete the row. No row: `bad_state` | `pro_removed` |
| `pro_search_begin(p_chore_id) returns jsonb` | any member | `needs_pro` | Returns `{ok:true, zip}`, or `{ok:false, error}` with `not_found`, `bad_state`, `zip_missing`, or `rate_limited` plus `retry_after_seconds`. **Returned, not raised**, so the attempt row commits (as `redeem_invite`) | none |
| `pro_details_begin(p_chore_id) returns jsonb` | any member | any | Returns `{ok:true, place_id}`, or `{ok:false, error}` with `not_found`, `bad_state` (no pro saved) or `rate_limited` | none |

- `chore_events.event` gains `pro_saved` and `pro_removed` (check-constraint change). `actor_id` only: **no place ID and no name in the event**. History reads "{Name} saved a pro" and "{Name} removed the saved pro".
- **Quota table `private.pro_lookups`** (`user_id`, `household_id`, `kind` `search` or `details`, `at`). Not exposed; written only by the two `_begin` RPCs. Each `_begin` locks the household row first (ADR 0005's lock order: households, then the rest), so the household counts are exact under concurrency. Each call also deletes its household's rows older than 2 days. No ZIP, query or place ID is stored there.
- **Status interaction.** Saving or removing never changes the job's status. Search and save need `needs_pro`; when the job moves on (claimed, done, checked, cancelled), the saved pro stays as a record of who was called. Remove works while the job is active. On a terminal job (`verified`, `cancelled`) the saved pro is read-only. To change the pro after leaving `needs_pro`, a member marks the job Needs a pro again (`mark_needs_pro` allows it from Open, Assigned, In progress and Reopened).
- The `_begin` RPCs are callable from the browser too. That is harmless: a caller can only spend their own household's quota and read a ZIP or place ID their household can already read.
- Deleting the household or the job cascades to `chore_pros`. Leaving a household keeps the household's saved pros, because they belong to the job.

### 5. Attribution, display and privacy rules (for Wren, Sable and Juno)

1. **Google Maps attribution** on the results list and on the saved-pro card, in the same visual container, at the top or bottom. Use the official logo (16 to 19 px high, from Google's [attribution asset zip](https://developers.google.com/static/maps/documentation/images/Google_Maps_Attribution_Assets.zip), self-hosted under `site/app/`, unmodified, the outlined or plain variant to suit the background, accessible contrast). The fallback is the text `Google Maps` (`translate="no"`, no wrapping, weight 400, 12 to 16 px, colour `#1F1F1F`, `#5E5E5E` or white at 4.5:1 or better). Roboto is optional; Inter is the allowed fallback, so no Google Fonts host is added. Sable picks the logo or text per surface.
2. **Third-party attributions**: if a result carries `attributions`, show each provider name (linked to `provider_uri` when present) next to the Google Maps attribution.
3. **Google content looks separate** from Hearthlist content (a border or a background), and Hearthlist copy never sits inside that container.
4. **Rating** reads as Google's: "4.7 on Google · 213 reviews", plus one line on the list: "Ratings come from Google Maps. Google doesn't verify reviews." We show no review text, so no review-author attribution is needed. If review text is ever added, author attribution and links become mandatory.
5. **Links**: `maps_url` as "View on Google Maps" (the reviews live there), `website`, `tel:` and `sms:`. All external links use `rel="noopener noreferrer"` and open outside the app.
6. **Content integrity.** Never "vetted", "background-checked", "licensed", "insured", "verified", "trusted", "recommended" or "top-rated" for a business. Shown in Google's order, with no badges. One honest line: "Hearthlist hasn't checked these businesses." Safety categories (`gas`, `electrical_hazard`, `water_leak_active`) get an emergency line before the results, worded by Wren with a source link (open question W4).
7. **No map, no geolocation.** `Permissions-Policy: geolocation=()` stays. The search runs on the household ZIP only.
8. **Privacy.** The ZIP is household-private: members read it, Google receives it inside `textQuery` from our server (no user identity, no device location), and it is never logged or sent to analytics. `details` text goes to Google and is stored nowhere. Analytics, when they exist, may record `pro_search` and `pro_saved` events with ids only: never the trade, the ZIP, the query or which business. Hearthlist never learns whether anyone called. The Privacy Policy must say that searches go to Google Maps and link Google's Privacy Policy (D31 item 4).
9. **CSP unchanged.** The browser calls only `/api/pros/*` (same origin). The logo is self-hosted. External links are navigations, not fetches. `netlify.toml` needs no change. The service worker treats `/api/*` as network-only, as it does now.

### 6. What the owner creates

1. A **Google Cloud project** for Hearthlist's server use only (Google advises separate client and server projects), with a **billing account**: Places needs billing even inside the free caps.
2. Enable **Places API (New)** only. Leave the legacy Places API, Geocoding and Maps JavaScript disabled.
3. Create one **API key** with **API restrictions: Places API (New) only**. **Application restrictions: none.** Netlify Functions have no fixed outbound IP, so an IP restriction would break the function, and HTTP-referrer restrictions don't apply to server calls. The protections are therefore: the API restriction, the key existing only in Netlify, the guard and our quotas, Google's daily caps, and rotation on any suspicion.
4. **Daily quota caps** (Google Cloud console, Places API (New), Quotas) on the Text Search and the Place Details methods: **30 requests per day each** (30 × 31 = 930, under the 1,000 free), until the owner raises them (D31 item 3). **Every other Places API (New) method** (Nearby Search, Autocomplete, Place Photos and the rest) gets a daily quota of **0, or the lowest value the console accepts** (FP-1): the API restriction covers every method of the API, and each method has its own quota. Check the Quotas page shows it. **The owner creates the key only after this step.** Monthly check: only Text Search and Place Details show usage. At a cap, Google answers 429 and the app shows "paused".
5. **Budget alerts** on the billing account at $1 and $10. They only notify; the caps in step 4 are what stop the spend.
6. In Netlify, **main site only**: `GOOGLE_MAPS_API_KEY`, **secret, Production context only**, unset in Deploy Previews, Branch deploys and Local development. Then redeploy. Optionally `PROS_ENABLED=false` to ship dark. Never on the console site. No browser Maps key is created.

`docs/03-architecture.md` §5 still calls this variable `GOOGLE_MAPS_SERVER_KEY` and lists a `GOOGLE_MAPS_BROWSER_KEY`. This ADR's name wins: `GOOGLE_MAPS_API_KEY`, with no browser key. I update 03 in a follow-up.

### 7. Testing

- **Mock Google** (Quinn): `tests/mocks/google-places.mjs` on `127.0.0.1:54333`. It serves `POST /v1/places:searchText` and `GET /v1/places/{id}` and rejects a missing `X-Goog-Api-Key` or `X-Goog-FieldMask` with 400 like Google. It **rejects any field mask that differs from the two in this ADR**, so a widened mask fails every test. It records requests (mask, body, never the key) and can be scripted to return 429 `RESOURCE_EXHAUSTED`, 403 `PERMISSION_DENIED`, 404 `NOT_FOUND`, 500, bad JSON and a 10 s delay. Fixtures are invented businesses named "Example Plumbing 1" and so on, with `555-01xx` numbers, so no real business appears in a screenshot. Local runs set `DEV_GOOGLE_PLACES_URL=http://127.0.0.1:54333` with `CONTEXT=dev`.
- **Function and contract tests** (Rafa, `tests/functions/pros-*.test.mjs`; Quinn reviews):
  - the two mask constants equal §1 and §3 exactly;
  - the body has `pageSize: 10` and `regionCode: "us"`;
  - `textQuery` holds the RPC's ZIP, and a `zip` in the request body changes nothing;
  - every row of the §2 error table;
  - no retry on failure;
  - the timeout;
  - the kill switch;
  - a missing key gives 500;
  - captured logs hold no 5-digit ZIP, no `details` text, no place ID and no user or household id;
  - the website and maps URL filters (`javascript:`, `data:` and non-Google hosts are dropped);
  - closed businesses are dropped;
  - `guardInfo(mod.default).kind === "user"` for both files;
  - the functions read only `GOOGLE_MAPS_API_KEY`, `PROS_ENABLED`, `DEV_GOOGLE_PLACES_URL` and the guard's variables.
- **Database tests** (Ada, `supabase/tests/`):
  - allow and deny for each of the four RPCs plus `set_household_zip`;
  - the ZIP check (`9411`, `94110-1234` and `abcde` are refused);
  - save only in `needs_pro`;
  - cross-household denial everywhere (`not_found`);
  - the quotas, exact under two concurrent callers (Quinn's `tests/db/concurrency.test.mjs`);
  - events written with no place ID;
  - a client `insert` into `chore_pros` is refused;
  - `private.pro_lookups` is not readable.
- **End to end** (Quinn, Playwright, phone profile, mocks):
  - set the ZIP, mark Needs a pro, search, see the attribution and the rating line, then save;
  - a second browser context (the partner) opens the job and sees the saved pro through `/api/pros/saved`;
  - remove the saved pro;
  - offline shows "Connect to see their details";
  - `place_gone` offers Remove;
  - a text scan of every Find-a-pro screen finds none of the §5.6 words;
  - axe is clean;
  - no CSP violation is reported.
- **Live check, once, before production** (owner or Quinn with a real key on the dev site via `netlify dev`, not committed):
  - one Text Search and one Place Details with the exact masks;
  - confirm the fields come back, the place ID character set (§4), and that Cloud console billing shows "Text Search Enterprise" and "Place Details Enterprise", not a higher SKU.
  Until then the SKU mapping is verified only against the docs.

### 8. Task split

| Card | Owner | Output | Depends on |
|---|---|---|---|
| P1 | Ada | migration §4, `site/app/js/data/` additions (`setHouseholdZip`, `saveChorePro`, `removeChorePro`, `listChorePros`), `docs/api/data-job-board.md` §11, DB tests | ADR accepted |
| P2 | Iris | add `DEV_GOOGLE_PLACES_URL` to `DEV_NAMES`, with its tests | D26 amendment |
| P3 | Rafa | `netlify/lib/places.mjs`, both functions, `docs/api/pros.md`, `tests/functions/pros-*` | P1 RPC names, P2 |
| P4 | Quinn | mock, fixtures, harness wiring, e2e, live-check script | P3 API note |
| P5 | Wren | `docs/design/flows/find-a-pro.md` (in progress), answers W1 to W8 | this ADR |
| P6 | Sable | attribution and result-card visual spec, logo asset choice | P5 |
| P7 | Juno | screens: ZIP entry, Find a pro sheet, results, saved-pro card, history lines | P1, P3, P5, P6 |
| P8 | Nico | `GOOGLE_MAPS_API_KEY` and `PROS_ENABLED` in `docs/deployment-netlify.md` and the README, the owner runbook for §6; `netlify.toml` stays unchanged | this ADR |
| P9 | Vera | review of P1, P2, P3, P7 and the key setup, before any push | P1 to P8 |

Order on `main` (D23): the owner runs the migration (dev, then production), then adds the key, then the front end ships.

### 9. Open questions for Wren (coordinated here, not in chat)

- **W1** Where the ZIP is set. Recommended: the Household tab, and inline the first time someone taps "Find a pro" with no ZIP. Either is possible: any member may set it.
- **W2** Trade labels and the picker. The list is fixed (§2); the default comes from the category; the person can change it. Adding a trade is a one-line change for Rafa.
- **W3** The optional "What's the job?" text: 60 characters, plain characters only (§2). Keep it or drop it?
- **W4** Emergency line for `gas`, `electrical_hazard` and `water_leak_active`: wording, plus a source link per the content-integrity rule.
- **W5** Result row order. Name, area, Google rating, actions (Call, Text, Website, View on Google Maps), Save. Ten results, no "load more".
- **W6** The saved-pro card states: loading, loaded, offline, `place_gone`, `rate_limited`, `unavailable`.
- **W7** "Change pro" appears only while the job is Needs a pro (§4). Elsewhere, only Remove while active.
- **W8** Replace the v2 line "Pro Match is coming" with this feature's entry point.

## Consequences

- **Easier:** no new server, no stored Google content, no map SDK, no CSP change, no new browser permission. Trust boundaries move only at one point: a new outbound provider behind the existing user guard, using the caller's token.
- **Easier:** the quotas sit beside the membership checks in Postgres, so they are exact and need no Blobs store.
- **Costs:** about $35 per 1,000 searches and $20 per 1,000 saved-pro views past the free 1,000 each per month. With the §6 caps, the worst case at the cap is $0. The price of that cap is that on a busy day, searches pause until tomorrow.
- **Harder:** the partner can't see the saved pro's name offline, or when Google is down. Each view is a billed call; the ADR accepts this to stay inside Google's terms.
- **Harder:** two functions and four RPCs to review. A key with no IP restriction is protected only by secrecy, quotas and the API restriction.
- **Riskier:** Google's results are Google's. A closed, wrong or poor business may appear, and the household may read our listing as an endorsement. The mitigations are the copy rules in §5.6 and Google's order with no score.
- **Riskier:** product facts change when this ships. The product document, `site/index.html` (whose "vetted local pros" promise is still unbuilt) and `netlify/lib/system-prompt.mjs` must be updated together, and never claim vetting.
- **Follow-ups:**
  - the `google-maps-policy` skill's "pro match score" and the api-integration knowledge note's `pros-nearby.mjs` and Nearby Search mask are superseded for v2.2 (agent-builder);
  - 03 §5 and its "Find a pro" section (Theo);
  - G3's "Places search with attribution and field masks" item is met by v2.2; the rest of G3 stays.

## Alternatives

- **Geocoding plus Nearby Search.** Rejected: two calls and a cached coordinate to delete within 30 days, at the same Enterprise price; precision we don't need.
- **Text Search IDs Only (free), then Place Details per result.** Rejected: up to 10 Enterprise Details calls per search instead of one.
- **Text Search Pro (names only), then Enterprise Details when a result is tapped.** Cheaper per search, but the person can't compare ratings or phones in the list, which is the feature.
- **Store the name and phone with the saved pro.** Rejected: Google's terms forbid it ("copy and save business names").
- **The household types its own label for the saved pro.** User-entered text would be allowed, but it duplicates Google's data by hand, and nobody does it. Revisit only if Details costs bite.
- **One function with two routes.** Workable, but a split file keeps one guard per file and simpler tests.
- **Rate limits in Netlify Blobs, or a platform rule.** Rejected: both Free-plan rules are used, and Blobs counters need compare-and-set to be exact.
- **A browser Maps key and a Google Map.** Rejected: CSP and script-src changes for no user need. The owner ruled out a map.
- **Geolocation instead of a ZIP.** Rejected by the owner: a permission prompt and more precise data than the search needs.

## Owner decisions (answered 2026-12-09, D31)

1. **Two endpoints, `/api/pros/search` and `/api/pros/saved`:** accepted (D31 item 7).
2. **Google daily caps:** 30 Text Search and 30 Place Details requests a day, budget alerts at $1 and $10 (D31 item 3). Every other Places API (New) method is capped at 0 or the lowest allowed (FP-1, §6).
3. **Legal gate:** test accounts only until the owner publishes Terms of Use and a Privacy Policy that reference Google's terms. Agents don't write legal text (D31 item 4).
4. **ZIP:** one 5-digit ZIP per household, set by any member; no street address, no location permission (D31 item 2).
5. **Limits:** the per-person limits in §2 are accepted (D31 item 7). The household limits are 15 searches and 20 saved-pro views a day for the test-accounts phase (FP-3).
6. **"Vetted" copy:** reworded now. The landing page, the chat helper's system prompt and the product document stop promising vetted, background-checked or licensed pros until vetting is real (D31 item 5).
7. **Pros entered by hand:** later, not in v2.2 (D31 item 6).
8. **Wren's open questions:** her defaults in `docs/design/flows/find-a-pro.md` §16 are accepted (D31 item 7); they answer W1 to W8 in §9.

Status stays proposed until the owner accepts this ADR.

## Sources

- [docs/decisions.md](../decisions.md) D2, D3, D5, D11, D15 row c, D21, D23, D26, D31; [Vera's review](../security/v2.2-review-find-a-pro.md) FP-1 to FP-10; [ADR 0002](0002-supabase-auth-and-roles.md) §9; [ADR 0003](0003-v1-scope-local-mocks.md) §2; [ADR 0005](0005-v2-job-board.md) §1, §2, §5, §11; [docs/api/data-job-board.md](../api/data-job-board.md); [docs/01-use-case-and-scoring.md](../01-use-case-and-scoring.md) §3.3, §3.4; `netlify.toml`; `netlify/functions/chat.mjs`; `netlify/lib/auth/`.
- Google (all checked 2026-12-09 via Firecrawl; "Last updated 2026-11-19 UTC" unless noted): [Text Search (New)](https://developers.google.com/maps/documentation/places/web-service/text-search), [Place Details (New)](https://developers.google.com/maps/documentation/places/web-service/place-details), [Core services pricing list](https://developers.google.com/maps/billing-and-pricing/pricing), [Places policies and attributions](https://developers.google.com/maps/documentation/places/web-service/policies), [Security guidance](https://developers.google.com/maps/api-security-best-practices) (2026-12-08).
- Not verified here: the Table A type for each trade (Rafa), the place ID character set and the billed SKU in practice (§7 live check), and whether Google's 429 at a daily cap carries `RESOURCE_EXHAUSTED` (the function treats any 429 as `unavailable`, FP-7; the live check confirms the body), and whether the Quotas console accepts 0 per method (FP-1).
