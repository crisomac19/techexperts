# OneSignal web push

Sources (fetched 2026-12-07):
- https://documentation.onesignal.com/docs/en/web-push-setup
- https://documentation.onesignal.com/docs/en/onesignal-service-worker
- https://documentation.onesignal.com/docs/en/web-push-for-ios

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

- **Service worker:** a file whose only line is `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");`. "Only one service worker can be active at a given scope." For a PWA, OneSignal recommends a dedicated subdirectory that never serves pages, e.g. `/push/onesignal/`, set with `serviceWorkerPath` and `serviceWorkerParam: { scope }` in `OneSignal.init()` (Custom Code setup). "Keeping service workers in separate files with separate scopes is simpler to maintain"; combining (`importScripts` of both in one file) is the alternative. Choose a permanent path: changing it later needs a migration.
- **iOS:** the manifest needs `display: "standalone"` (iOS 16.4–18); there is no `beforeinstallprompt`. Call `OneSignal.Notifications.requestPermission()` or `OneSignal.Slidedown.promptPush()` from the tap handler: "A request that runs on page load, or after a timer, is not a user gesture, and iOS does not show the dialog."

## What this means for Hearthlist

- **Decision D8: Hearthlist uses OneSignal.** Its worker goes in `site/push/onesignal/OneSignalSDKWorker.js` (scope `/push/onesignal/`); `/app/sw.js` stays ours. If a real-iPhone test at G2 shows the Home Screen app at `/app/` can't subscribe that way, combine both in `/app/sw.js` with `importScripts`.
- Sending: `POST` to OneSignal's REST API from a Netlify Function, targeting users by external ID (the Supabase user UUID set with `OneSignal.login()`). Read the REST API reference for the exact endpoint and body before building; it wasn't fetched for these notes.
- When the app's CSP is written, it must allow OneSignal's script and API hosts (list them from OneSignal's docs then; not checked here).
- The push opt-in appears only inside the installed app, after the user taps "Turn on reminders" (Wren's iOS install and push journey).
- The OneSignal REST API key is a secret (Netlify env var); only the OneSignal app ID goes in front-end code.
