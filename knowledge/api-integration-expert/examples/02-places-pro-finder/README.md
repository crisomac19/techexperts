# Example 2: Places Nearby Search with a field mask, and the pro match score

`places-pros.mjs`:
- `buildNearbyRequest()` makes the `POST places:searchNearby` request with `X-Goog-Api-Key`, an **explicit** `X-Goog-FieldMask` (never `*`), the radius clamped to 1–50000 m and `maxResultCount: 10`. Urgent jobs add `places.currentOpeningHours` to the mask, so the extra field (and its cost) is asked for only when needed.
- `searchNearby()` calls it with a 5-second timeout (`AbortSignal.timeout`) and doesn't pass Google's error body back to the browser.
- `scorePros()` applies the score from `docs/01-use-case-and-scoring.md` §3.2:
  - it filters on operational, trade type and radius;
  - points: Bayesian rating (m = 20) 0–50, distance 0–20, review volume 0–10, open now +10 (urgent only), Hearthlist-verified +10, capped at 100.
  - It returns Google's rating labelled as Google's and stores nothing but the place ID.

The tests prove:
- the request shape;
- the headers arrive at a local HTTP server standing in for Google;
- a hung server times out;
- a 5.0 rating from 3 reviews ranks below 4.7 from 400;
- closed, distant and wrong-trade places are dropped;
- the bonuses and the 100 cap work.

Run:

```bash
node --test knowledge/api-integration-expert/examples/02-places-pro-finder/*.test.mjs
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass.

Not verified: a live call to Google (needs a key and billing). The response shape follows the Nearby Search docs (`places[]` with `id`, `displayName.text`, `location.latitude/longitude`, `businessStatus`, `types`, `rating`, `userRatingCount`). Confirm trade type names in Google's place-types table before coding.
