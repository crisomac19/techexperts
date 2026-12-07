---
name: google-maps-policy
description: "Google Maps Platform rules for Hearthlist's pro finder: Places API (New) fields and the SKUs they trigger, field masks, free monthly caps, no caching except place IDs, attribution and review display rules, and the pro match score. Use when calling Places or Geocoding or showing Google data."
metadata:
  roster-id: S12
---

# Google Maps Platform: Places for finding pros

Details and sources: `docs/01-use-case-and-scoring.md` §3.

## Billing
- A request is billed at the **highest SKU among the fields in its field mask**. Always send `X-Goog-FieldMask` with only what you need.
- `businessStatus` → Pro SKU. `rating`, `userRatingCount`, opening hours, phone, website → **Enterprise** SKU.
- Free usage per SKU per month (since March 2025): Essentials 10,000, Pro 5,000, **Enterprise 1,000**. Reset monthly.

## Storage and display policy
- **Don't cache or store** Places content. **Place IDs may be stored indefinitely**: keep `place_id`, re-fetch details to show them.
- On a map → it must be a Google Map. Without a map → show the Google logo near the data, plus any third-party attributions returned.
- Reviews: show the author's name near each review; recommended: tell users Google doesn't verify reviews.
- The app needs public Terms and a Privacy Policy that reference Google's terms.

## Keys
Server key (API-restricted) in functions only; browser key restricted by HTTP referrer, used only for the Maps JavaScript map.

## Pro match score (0 to 100)
Filter: operational, within radius, trade type matches. Then: Bayesian-adjusted rating (0–50, m = 20), distance (0–20), review volume (0–10), open now for urgent jobs (+10), Hearthlist-verified (+10). Show Google's rating as Google's.

## Never
Call Places from the browser with the server key; call a result "vetted" (see `content-integrity`); scrape Google pages.
