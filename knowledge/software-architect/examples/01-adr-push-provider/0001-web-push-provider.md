# 0001 Web push provider for reminders

Status: proposed
Date: 2026-12-07
Deciders: owner (accepts), software-architect (author)

## Context

Reminders are Hearthlist's core loop. The build plan (`docs/chore-app-agent-build-plan.md`) names OneSignal for push, with Resend for email and Twilio for SMS. This ADR checks that choice against the PWA we are actually building. The facts that constrain it:

- Hearthlist is a PWA on Netlify with Netlify Functions as the only server code (decision D1). Secrets live only in Netlify env vars.
- The installed app has its own service worker at `/app/sw.js` with scope `/app/` (`mobile-pwa-expert`). A scope has one active service worker.
- OneSignal's web push setup needs its service worker on the same origin, and iOS shows the permission prompt only after the user adds the site to the Home Screen, on iOS 16.4 or later (OneSignal web push setup docs). The same iOS rule applies to any provider.
- Standard Web Push (Push API with VAPID keys) needs no vendor: the browser gives a subscription, our server signs and sends to the browser's push service.
- The scheduled reminder tick has a 30 s budget; bulk sends go to a background function (15 min).

## Decision

We will send web push ourselves with standard Web Push and VAPID keys from a Netlify background function, storing each device's push subscription in a `push_subscriptions` table owned by `data-auth-engineer`. The push handler lives in our existing `/app/sw.js`.

## Consequences

- Positive: no second service worker to merge; no third-party SDK in the app; no per-user data sent to a push vendor; one secret (`VAPID_PRIVATE_KEY`) in Netlify env vars.
- Negative: we build what a vendor gives for free: delivery stats, retries on `429`/`5xx`, and removing subscriptions the push service reports as expired (the Web Push protocol uses `404`/`410` for this; confirm in the sending library's docs before building). We need a small sending library in the function bundle.
- Neutral: iOS rules are unchanged: push only from the installed app, after a tap (Wren's install and push journey).
- Follow-ups: API note for `POST /api/push/subscribe`; RLS on `push_subscriptions` (a user sees only their own devices); a QA test that a gone subscription is deleted.

## Alternatives

- **OneSignal Web SDK (the build plan's choice).** Not chosen for now: its service worker would have to be merged with ours under `/app/`, and it adds a vendor that receives device and user identifiers. Reconsider if we need segmentation or analytics we don't want to build.
- **Email-only reminders (Resend).** Kept as the fallback channel, not the primary one: email is slower to act on for a "today" chore.

## Sources

- OneSignal web push setup: https://documentation.onesignal.com/docs/en/web-push-setup
- Netlify background and scheduled functions: https://docs.netlify.com/build/functions/background-functions/ and https://docs.netlify.com/build/functions/scheduled-functions/
- `docs/decisions.md` (D1), `knowledge/mobile-pwa-expert/docs/02-service-worker-and-caching.md`
