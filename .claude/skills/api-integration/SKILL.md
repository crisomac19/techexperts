---
name: api-integration
description: "Patterns for Hearthlist third-party integrations behind Netlify Functions: one module per provider, field masks, timeouts, retries with backoff, idempotency, webhook signature checks, test and sandbox modes, quotas and costs. Use when calling or adding OneSignal, Resend, Twilio, Google Maps, Stripe, Cloudinary, PostHog or Sentry."
metadata:
  roster-id: S11
---

# Third-party API integration

## Structure
- `netlify/lib/providers/<provider>.mjs`: a small client (base URL, auth header from env, timeouts, error mapping).
- Functions call providers through these modules, never with ad-hoc `fetch` code.

## Rules
1. **Secret keys only in functions** (`secrets-management`). Public keys go out through `/api/public-config`.
2. **Timeouts** on every call (`AbortSignal.timeout(8000)` typical) and a total budget under the function limit.
3. **Retries** only for 429 and 5xx, with exponential backoff and jitter (max 3), honouring `Retry-After`. Never retry a 4xx validation error.
4. **Idempotency** for anything that sends or charges: Stripe `Idempotency-Key`; for messages, record a sent flag before/after sending so a retry doesn't double-send.
5. **Webhooks** read the raw body and verify the provider's signature before parsing; reject on failure; respond fast.
6. **Test mode first**: Stripe test keys, Twilio trial/test credentials, OneSignal test users. No real messages or money without the owner's sign-off (build-plan rule 8).
7. **Least data**: send providers only what they need; no photos or addresses in push payloads.
8. **Costs and quotas**: know each provider's free allowance; log usage counts; alert before the free cap.
9. **Errors**: map provider errors to plain messages for users; log provider codes for us.

## Providers and env vars
OneSignal (`ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`), Resend (`RESEND_API_KEY`), Twilio (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_FROM`), Google Maps (`GOOGLE_MAPS_SERVER_KEY`, `GOOGLE_MAPS_BROWSER_KEY`), Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY`), Cloudinary (optional), Sentry and PostHog (public keys).

Each integration gets an API note in `docs/api/` (`specs-and-api-notes`).
