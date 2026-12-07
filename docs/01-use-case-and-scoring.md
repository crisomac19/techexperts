# 01 · Use case and scoring

Research date: December 2026. Read [hearthlist-product-document.md](hearthlist-product-document.md) first: the household repair app described here **is the Hearthlist app**, which the landing page in `site/` markets. The build plan in [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md) lists the APIs.

> **About "beach day".** The research brief asked how to "score a beach day from the API fields". That line comes from a reused template (a weather/beach app) and does not fit a home repair app. This doc does the same kind of work for Hearthlist instead: two scores built from real API and database fields, each with its sources:
> 1. a **task urgency score**, which orders the household job board and decides how hard reminders push;
> 2. a **pro match score**, which ranks nearby pros from Google Places fields when nobody in the household can do the job.
>
> If a real "beach day" feature was meant, say so and it gets its own doc.
>
> **Decided (D4 in [decisions.md](decisions.md)): no rip-current proxy.** No score stands in for a safety signal we don't have; a job's safety category comes from the household (AI may only suggest it).

## 1. The use case in one paragraph

People who live together (the "Jessica" avatar: couples and households, often first-time owners of older homes) keep a shared list of things to fix: a running toilet, dead bulbs, paint touch-ups. Anyone can add a job with a photo. The job is assigned or claimed, the assignee gets notified and reminded, and the status is tracked. When the job is done, the person who created it is notified and gets after-photos as evidence. If nobody in the household can or wants to do it, the household requests quotes from local pros. Pros see the photos, send a quote, do the work and record completion, with photos, in the app.

Product facts that already exist in the product document and must stay consistent:

- One shared job board; reminders go to **whoever claimed the job**, not the person who always remembers (Feature 1).
- Snap-to-Task: photo to task in one tap, with photo history over time (Feature 4).
- Pro Match with upfront estimates; pros are described as **vetted, license-checked where required and background-checked** (Feature 3). Google ratings alone do **not** satisfy that promise (see 3.4).
- "DIY or Call a Pro?" guidance; cost ranges must be sourced and dated (Feature 5).
- Pricing is per household, not per seat; whether pros are paid through Hearthlist is still undecided (Pricing FAQ).

## 2. Core flows

### 2.1 Household job

```
create (title, room, photo, category) ─► open
open ─► assigned (assignee set by creator) or claimed (member takes it)
assigned/claimed ─► in_progress ─► done (after-photo required, note optional)
done ─► verified (creator acknowledges) or reopened (with a reason)
any ─► needs_pro (nobody can do it) ─► pro flow below
```

Notifications per transition:

| Event | Who is told | Channel order (user preferences decide) |
|---|---|---|
| Job assigned or claimed | Assignee | Push, then email |
| Due soon / overdue | Assignee only | Push; SMS only for high urgency and only if opted in |
| Job done | Creator | Push with a link into the app; after-photo shown in-app |
| Reopened | Assignee | Push |
| Quote received, job booked, pro finished | Creator (and assignee, if any) | Push and email |

Keep photos out of push payloads. Send a link to the job; the app loads the photo through a short-lived signed URL (build-plan rule 5: photos are private).

### 2.2 Pro job

```
needs_pro ─► quote_requested (household picks up to N pros; photos shared with those pros only)
quote_requested ─► quoted (one or more quotes: amount, notes, valid until)
quoted ─► booked (household accepts one quote; others expire)
booked ─► pro_done (pro uploads completion photos and notes)
pro_done ─► verified (household confirms) ─► paid (if payments run through Hearthlist)
```

The build plan stores one `quote` on `jobs`. Several pros can quote the same job, so [03-architecture.md](03-architecture.md) proposes a separate `quotes` table. The Backend agent owns that decision.

## 3. Scores

### 3.1 Task urgency score (0 to 100)

Inputs come from the app's own tables (see the data model in [03-architecture.md](03-architecture.md)), not from an external API.

| Signal | Field(s) | Points | Why |
|---|---|---|---|
| Safety category | `chores.category` in {gas, electrical hazard, active water leak, smoke/CO detector, broken lock} | 40 if yes | Safety first; the product document's "DIY or Call a Pro?" guidance already carries safety notes |
| Damage spreads | `chores.category` in {leak, roof, gutter, mold} **or** `severity = high` | 20 | Water damage grows while it waits; the photo history exists to show whether "that stain is actually growing" |
| Overdue | `now - due_at` | 0 to 20, linear over 14 days overdue | A missed due date should rise up the list |
| Snoozed reminders | count of `reminders` sent with no status change | 0 to 10 (2 per ignored reminder) | Repeated snoozing signals friction; offer "call a pro?" |
| Age | `now - created_at` | 0 to 10, linear over 60 days | Old small jobs should not disappear |

`urgency = min(100, sum)`. Bands: **80+ urgent** (top of the board, reminder daily, offer "get a pro" right away), **50 to 79 soon** (reminder every 3 days), **under 50 normal** (weekly digest).

These weights are **design choices to tune**, not an industry standard; nothing in the research supports exact numbers. Log score, band and outcome (done, snoozed, sent to a pro) to PostHog and adjust the weights with real data. Never show the number to users; show the band ("Urgent", "Soon").

### 3.2 Pro match score from Google Places (0 to 100)

Places API (New) Nearby Search or Text Search returns candidate businesses. Fields used, as documented by Google:

| Field | What Google says it is | Billing SKU it triggers |
|---|---|---|
| `id` | Place ID; exempt from caching limits, may be stored indefinitely | lowest |
| `displayName`, `location`, `types`, `primaryType` | Name, coordinates, place types | Pro or lower (check the data-fields table) |
| `businessStatus` | e.g. operational vs closed | **Pro** |
| `rating` | Average rating, `1.0` to `5.0` | **Enterprise** |
| `userRatingCount` | Total number of reviews | **Enterprise** |
| `currentOpeningHours` / `regularOpeningHours` | Opening hours (includes whether it is open now) | **Enterprise** |
| `nationalPhoneNumber`, `websiteUri` | Contact details | **Enterprise** |

Scoring, after filtering:

1. **Filter out** anything whose `businessStatus` is not operational, anything outside the household's service radius, and anything whose `types` do not match the job's trade (plumber, electrician, painter, roofing contractor, locksmith, general contractor and so on; confirm exact type names in Google's place-types table before coding).
2. **Rating with confidence.** A 5.0 from 3 reviews should not beat a 4.7 from 400. Use a Bayesian average: `adjusted = (v / (v + m)) * R + (m / (v + m)) * C`, where `R = rating`, `v = userRatingCount`, `C` = mean rating of this candidate set, `m` = 20 (prior weight, tune later). Points: `(adjusted - 1) / 4 * 50` (0 to 50).
3. **Distance.** Haversine distance from the household's geocoded address to `location`. Points: `20 * (1 - distance / radius)` (0 to 20).
4. **Review volume.** `10 * min(1, log10(v + 1) / log10(201))` (0 to 10; saturates near 200 reviews).
5. **Open now** for urgent jobs only: +10 if open now per `currentOpeningHours`.
6. **Hearthlist signals** (from the `pros` table, once a business has signed up as a pro): +10 if `verified`; later, response time and completed jobs in the app.

`match = min(100, sum)`. Show the top 3 to 5, labelled with Google attribution, and show the Google rating as Google's, not as a Hearthlist rating.

### 3.3 Cost and policy limits on Places data

- **Field masks drive the price.** A request is billed at the highest SKU among the requested fields. `rating`, `userRatingCount` and opening hours put a Nearby Search on the **Enterprise** SKU ([SKU details](https://developers.google.com/maps/billing-and-pricing/sku-details/places), [Nearby Search](https://developers.google.com/maps/documentation/places/web-service/nearby-search)).
- **Free usage caps** (since March 2025, replacing the old $200 credit): 10,000 free calls per SKU per month for Essentials, 5,000 for Pro, **1,000 for Enterprise**. The caps reset monthly ([pricing overview](https://developers.google.com/maps/billing-and-pricing/overview)). So roughly 1,000 rated pro searches a month are free; budget beyond that from the [pricing list](https://developers.google.com/maps/billing-and-pricing/pricing).
- **No caching** of Places content except the place ID. Store `place_id` in the database and re-fetch details when you show them. The score can be computed per request but not stored as a long-lived copy of Google's rating ([policies](https://developers.google.com/maps/documentation/places/web-service/policies)).
- **Attribution.** If results are shown on a map, it must be a Google Map. Without a map, show the Google logo near the data, plus any third-party attributions returned. Reviews need the author's name near them. Google recommends telling users that reviews aren't verified by Google ([policies](https://developers.google.com/maps/documentation/places/web-service/policies)).
- **Terms and privacy policy** must exist and reference Google's terms (same page).
- Call Places **only from a Netlify Function** with a server key; the browser key is only for the Maps JavaScript map display and is restricted to the site's domain (build-plan rule 1).

### 3.4 Places is for finding pros, not vetting them

The product document promises "vetted local pros: license-checked where required, background-checked, and reviewed by real neighbors". A Google rating is none of those. Places supplies **candidates to invite**. A business becomes a bookable Hearthlist pro only after it signs up, verifies its phone (Twilio Verify in the build plan) and passes whatever license or ID checks are decided. That is still an open question in the build plan. Until those checks exist, the UI must not call Places results "vetted". This follows the content-integrity rules in `CLAUDE.md`.

## 4. Optional AI assist

The build plan suggests Gemini to read a photo and suggest the job and trade. The repo already uses Claude (vision-capable) through a Netlify Function. Using Claude avoids a second AI vendor and key. Either way: the model **suggests** category, trade and DIY difficulty; the user confirms; the safety category is never set silently by AI. Decision for the owner (see the open questions in [README.md](README.md)).

## Sources

- Product context: [hearthlist-product-document.md](hearthlist-product-document.md) (Part 4, sections 0, 5 and 8).
- API choices: [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md); directory: [Vibe Coding API Directory](https://mcp-api.netlify.app/) (lists about 4,100 APIs with free limits and setup notes).
- Google: [Place data fields (New)](https://developers.google.com/maps/documentation/places/web-service/data-fields), [Nearby Search (New)](https://developers.google.com/maps/documentation/places/web-service/nearby-search), [Place Details (New)](https://developers.google.com/maps/documentation/places/web-service/place-details) (rating 1.0 to 5.0), [Places SKU details](https://developers.google.com/maps/billing-and-pricing/sku-details/places), [Pricing overview](https://developers.google.com/maps/billing-and-pricing/overview), [Policies and attributions](https://developers.google.com/maps/documentation/places/web-service/policies) (last updated 2026-11-19).

## Not yet verified

- Exact place-type names for each trade: check [Place types](https://developers.google.com/maps/documentation/places/web-service/place-types) before coding the filter.
- Per-call prices above the free caps: read them from the pricing list at build time; they were not copied here.
- The urgency and match weights are untested heuristics.
