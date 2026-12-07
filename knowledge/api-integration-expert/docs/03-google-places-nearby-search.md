# Google Places API (New): Nearby Search and field masks

Source (fetched 2026-12-07): https://developers.google.com/maps/documentation/places/web-service/nearby-search

## What the docs say

- `POST https://places.googleapis.com/v1/places:searchNearby` ("Nearby Search (New) only supports POST requests"). Headers: `Content-Type: application/json`, `X-Goog-Api-Key`, `X-Goog-FieldMask`.
- **Field mask is required:** "There is no default list of returned fields in the response. If you omit the field mask, the method returns an error." `*` returns all fields (the docs show it; use it only while developing). Field masks also avoid "unnecessary processing time and billing charges".
- The fields you ask for set the SKU you pay for:
  - **Nearby Search Pro:** e.g. `places.id`, `places.displayName`, `places.formattedAddress`, `places.location`, `places.businessStatus`, `places.attributions`.
  - **Nearby Search Enterprise:** e.g. `places.rating`, `places.userRatingCount`, `places.nationalPhoneNumber`, `places.websiteUri`.
  - **Enterprise + Atmosphere:** review-type and amenity fields.
- Body:
  - `locationRestriction.circle` with `center {latitude, longitude}` and `radius`. "The radius must be between 0.0 and 50000.0, inclusive. The default radius is 0.0. You must set it ... to a value greater than 0.0."
  - `includedTypes` / `excludedTypes` (and the primary-type variants).
  - `maxResultCount`: "between 1 and 20 (default) inclusive".
  - `rankPreference`: `POPULARITY` (default) or `DISTANCE`.

## What this means for Hearthlist

- The pro finder (`netlify/functions/pros-nearby.mjs`) always sends an explicit mask. Default mask: `places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount` (Enterprise SKU, because the match score needs ratings). Never `*` in production.
- Radius from the household's setting, clamped to 1–50000 m; `maxResultCount` 10.
- Only `place_id` may be stored (google-maps-policy skill); display data is fetched fresh, with Google's attribution shown.
- `GOOGLE_MAPS_API_KEY` is a server key in Netlify env vars, restricted to the Places API.
