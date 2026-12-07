# OneSignal web push

Source (fetched 2026-12-07): https://documentation.onesignal.com/docs/en/web-push-setup

## What the docs say

- Web push requires:
  - an HTTPS site;
  - being able to add the OneSignal service worker to your site;
  - "A single origin that follows the same-origin policy";
  - user permission;
  - a supported browser (Chrome, Firefox, Safari, Edge).
- Users can't subscribe in incognito or private browsing. Some browsers limit prompts or require a user gesture.
- **iOS:** web push works "starting with iOS 16.4+" after you add a `manifest.json` and users add the site to their Home Screen. "iOS does not show the permission prompt until the user adds your site to their Home Screen."
- Subdomains are separate origins: "each subdomain requires its own" setup.

## What this means for Hearthlist

- Hearthlist's app already has its own service worker at `/app/sw.js`. Using OneSignal means merging its worker script into ours (one worker per scope), coordinated with `mobile-pwa-expert`, or choosing plain VAPID web push instead. That choice is an ADR for `software-architect`.
- The push opt-in appears only inside the installed app, after the user taps "Turn on reminders" (Wren's iOS install and push journey).
- The OneSignal REST API key is a secret (Netlify env var); only the OneSignal app ID goes in front-end code.
