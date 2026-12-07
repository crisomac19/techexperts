---
name: observability
description: "Observability for Hearthlist: Sentry error tracking, PostHog product events (installs, push opt-in, job lifecycle, urgency outcomes, pro funnel), Netlify function logs, usage against free-plan limits, and privacy-safe logging. Use when adding logging, metrics, analytics events or investigating production issues."
metadata:
  roster-id: S32
---

# Observability

## Errors: Sentry
Front end (`/app/` on the main site, the console site at the root of its own host) and functions. DSN is public. Scrub personal data (`beforeSend`): no emails, phones, addresses, photo URLs, tokens.

## Product events: PostHog (IDs only, no free text)
`app_install_card_shown`, `app_installed` (platform), `push_permission_prompted`, `push_permission_result` (granted/denied/platform), `job_created` (category, has_photo), `job_claimed`, `job_completed` (with_photo), `job_verified`, `job_reopened`, `reminder_sent` (channel, band), `reminder_outcome` (done/snoozed/pro), `pro_search` (results_count), `quote_requested`, `quote_received`, `quote_accepted`. These answer: is iOS install/push adoption good enough (Capacitor decision), and are urgency weights right.

## Logs: Netlify Functions
Structured one-line JSON: `{ fn, event, status, ms, ids… }`. Never secrets or personal data. Check under Netlify → Logs → Functions.

## Usage watch (Free plans)
Netlify invocations/bandwidth/build minutes; Supabase DB size and activity (pausing); Google Places Enterprise calls vs 1,000 free; OneSignal/Resend/Twilio quotas; Claude spend. Review monthly; alert at 80%.
