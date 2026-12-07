---
name: privacy
description: "Privacy rules for Hearthlist household data: photos, addresses, names and phone numbers; private storage and signed URLs; what pros can see; minimal push payloads, logs and analytics; EXIF stripping; Places data limits; deletion. Use when handling, showing, logging or sending any personal or household data."
metadata:
  roster-id: S21
---

# Privacy

## Data classes
| Class | Examples | Rules |
|---|---|---|
| Household private | photos, job notes, address, member names | Members only; pros only for jobs sent to them |
| Contact | email, phone | Owner of the data + providers that send messages |
| Location | household lat/lng | Stored on the household's own profile; used for pro search radius only |
| Third-party | Google Places details | Not stored (place ID only) |

## Rules
1. Photos: private bucket, signed URLs (~15 min), EXIF location stripped on device before upload.
2. Pros see a job's photos only after the household requests a quote from them; access ends when the quote expires or is declined (RLS + storage policy).
3. Push, SMS and email bodies: no photos, addresses or phone numbers; link into the app.
4. Logs and Sentry: no names, emails, phones, addresses, tokens or photo URLs. Use IDs.
5. PostHog: IDs and event names only; no free text from jobs.
6. Deleting a household deletes its rows and photos (and tells providers to forget contacts where they support it).
7. Collect the minimum: no birthdays, no precise device location tracking.
8. Privacy Policy and Terms must exist before real users (also required by Google Maps terms).
