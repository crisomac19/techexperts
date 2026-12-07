# Twilio Verify: phone verification

Source (fetched 2026-12-07): https://www.twilio.com/docs/verify/api/verification

## What the docs say

- Start a verification: `POST https://verify.twilio.com/v2/Services/{ServiceSid}/Verifications` with `To` (E.164 phone number or email) and `Channel` (`sms`, `call`, `email`, `whatsapp`, `sna`, `rcs`, or `auto`).
- A verification's `status` is one of `pending`, `approved`, `canceled`, `max_attempts_reached`, `deleted`, `failed`, `expired`.
- `Locale` resolves automatically from the phone number's country code for SMS, WhatsApp and calls, falling back to English.
- Optional programmable rate limits (`RateLimits`) keyed by names you define on the Service.
- **Trial accounts** must verify any non-Twilio phone number they send to first.
- Checking the code the user typed is a separate resource, the Verification Check API (https://www.twilio.com/docs/verify/api/verification-check; not fetched for these notes, read it before building the check step).

## What this means for Hearthlist

- Phone verification is only for pros (optional for households). `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_VERIFY_SID` live in Netlify env vars.
- Our own rate limit sits in front: per user and per phone number per hour (Netlify rate-limit rule plus a counter), because SMS costs money.
- Treat only `approved` as success. Show plain copy for `expired` and `max_attempts_reached` ("That code expired. Send a new one?").
- While on a trial account, only the owner's verified numbers work, which matches the "no messages to real people without sign-off" rule.
