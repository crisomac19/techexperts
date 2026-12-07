# 0001 Web push provider for reminders

Status: accepted
Date: 2026-12-07
Deciders: owner (accepted: "if OneSignal is better, then use OneSignal"), software-architect (author)

## Context

Reminders are Hearthlist's core loop. The build plan (`docs/chore-app-agent-build-plan.md`) names OneSignal for push, with Resend for email and Twilio for SMS. An earlier draft of this ADR proposed sending standard Web Push ourselves instead, mainly because OneSignal's service worker would have to be merged with ours. The facts that decide it:

- Hearthlist is a PWA on Netlify with Netlify Functions as the only server code (decision D2). Secrets live only in Netlify env vars.
- The installed app has its own service worker at `/app/sw.js` with scope `/app/`. "Only one service worker can be active at a given scope" (OneSignal service worker docs).
- OneSignal supports PWAs directly: put its worker in "a dedicated subdirectory that never serves pages, such as `/push/onesignal/`", set with `serviceWorkerPath` and `serviceWorkerParam.scope`. Separate files and scopes are "simpler to maintain"; combining both workers with `importScripts` is the documented alternative. So the merge objection doesn't hold.
- iOS 16.4+ shows the permission prompt only in a Home Screen web app, from a tap. That is the same with any provider.
- Doing it ourselves means building subscription storage, signing, retries, expiry cleanup and delivery tracking for a two-person household app before launch.

## Decision

We will use OneSignal for web push. The OneSignal Web SDK runs in the app, and its worker lives at `/push/onesignal/OneSignalSDKWorker.js` with scope `/push/onesignal/`, separate from `/app/sw.js`. Users are linked by an opaque external ID (the Supabase user UUID). Reminders are sent from Netlify Functions through OneSignal's REST API with `ONESIGNAL_REST_API_KEY`, which stays server-side.

## Consequences

- Positive: far less code to build and maintain. OneSignal handles device subscriptions, iOS delivery through APNs, expired devices and delivery stats. This matches the build plan and the existing skills.
- Negative: a third-party script runs in the app, and a vendor receives device data plus our external IDs. That's why only the opaque UUID is sent, never an email, phone or name, and payloads stay minimal. Lock-in risk: moving off OneSignal later means re-subscribing every device.
- Harder: the app's CSP must allow OneSignal's hosts; the worker path is permanent once browsers register it (changing it needs a migration).
- Risk to check: that a Home Screen app at `/app/` subscribes correctly with the worker at `/push/onesignal/`. QA tests it on a real iPhone at G2. If it fails, we combine both workers in `/app/sw.js` with `importScripts`.
- Follow-ups:
  - `mobile-pwa-expert`: SDK init and the "Turn on reminders" tap;
  - `api-integration-expert`: `netlify/lib/push.mjs` and its API note;
  - `netlify-engineer`: cache headers for the worker file;
  - `security-expert`: CSP and data-sharing review;
  - `qa-engineer`: device test.

## Alternatives

- **Standard Web Push with our own VAPID keys.** No vendor and no third-party script, but we would build and run the subscription table, sending, retries and cleanup ourselves. Reconsider if OneSignal's terms, pricing or data handling become a problem.
- **Email-only reminders (Resend).** Kept as the fallback channel: email is slower to act on for a "today" chore.

## Sources

- OneSignal service worker: https://documentation.onesignal.com/docs/en/onesignal-service-worker
- OneSignal web push setup and iOS: https://documentation.onesignal.com/docs/en/web-push-setup and https://documentation.onesignal.com/docs/en/web-push-for-ios
- `docs/decisions.md` (D2, D8), `knowledge/api-integration-expert/docs/06-onesignal-web-push.md`
