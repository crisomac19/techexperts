---
name: notifications
description: "Hearthlist notifications: web push (OneSignal), email (Resend) and SMS (Twilio); iOS Home Screen push rules, permission after a tap, reminder cadence by urgency band, quiet hours, preferences, minimal payloads and the scheduled reminder tick. Use for anything that tells a household member or pro something."
metadata:
  roster-id: S14
---

# Notifications

## Who gets what (docs/01-use-case-and-scoring.md §2)
Assigned/claimed → assignee. Due/overdue → assignee only. Done → creator (link to the job; photo shown in-app). Reopened → assignee. Quote received, booked, pro finished → creator (+ assignee).

## Channels
Push first, email fallback; SMS only for urgent jobs and only if opted in. Respect `notification_prefs` and quiet hours in the user's timezone.

## Cadence by urgency band
Urgent (80+): daily, offer "get a pro". Soon (50–79): every 3 days. Normal: weekly digest.

## Web push facts
- iOS/iPadOS 16.4+: push only for web apps **added to the Home Screen and opened from the icon**; the permission prompt appears only after a user tap (WebKit; OneSignal docs).
- Android Chrome: works in the browser and installed.
- Ask for permission only from a "Turn on reminders" button, after explaining why. Never on page load.
- Badging API: show the count of my open jobs on the icon (iOS grants it with notification permission).
- Provider: **OneSignal** (decision D8). Its worker lives at `/push/onesignal/OneSignalSDKWorker.js` with scope `/push/onesignal/`, separate from `/app/sw.js`. Call `OneSignal.Notifications.requestPermission()` (or `OneSignal.Slidedown.promptPush()`) only from the tap handler.
- Link users with `OneSignal.login(<supabase user uuid>)` (external ID); never send email, phone or names as identifiers or tags.
- The REST API key (`ONESIGNAL_REST_API_KEY`) is server-only; the app ID is public.

## Payloads
Title + short text + a link to `/app/jobs/<id>`. No photos, addresses, phone numbers or names of other households.

## Sending
`reminders-tick` (scheduled, ≤30 s): select due, unsent reminders (limit 100), apply quiet hours, send, mark sent; more than fits → hand off to a background function. Make sends idempotent.

## Test mode
OneSignal test users, Resend test domain, Twilio trial. No messages to real people without the owner's sign-off.
