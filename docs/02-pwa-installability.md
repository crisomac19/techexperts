# 02 · Making the app installable (iPhone and Android), and when to go native

Research date: December 2026. Main sources: MDN's PWA guides, WebKit's blog, Chrome for Developers, Android Developers, Apple's App Review Guidelines, Capacitor and OneSignal docs (links at the end).

## 1. Summary

- Hearthlist can ship as a **Progressive Web App on Netlify** and be installed on Android and iPhone without app stores.
- **Android** (Chrome and Samsung Internet) installs it as a real app (WebAPK) and can show an install prompt.
- **iPhone** (iOS/iPadOS 16.4+) installs it only through **Share → Add to Home Screen**. There is no install prompt event, so the app has to show its own instructions.
- **Push notifications on iPhone work only after the app is installed to the Home Screen and opened from there**, and permission must be requested from a user tap. Reminders are the core of this product, so the onboarding flow has to get people to install on iOS.
- **Recommendation:** build the PWA first. Add a Play Store listing later via a Trusted Web Activity if wanted. Reach for **Capacitor** only if (a) iOS users don't install and push reach is poor (measure it), or (b) you need an App Store presence. A wrapper must add real native value to pass Apple review.

## 2. What makes it installable

### 2.1 Chromium browsers (Chrome, Edge, Samsung Internet), per MDN

The page must be served over **HTTPS** (or localhost) and link a web app manifest that has:

- `name` or `short_name`
- `icons` including **192px** and **512px** sizes
- `start_url`
- `display` and/or `display_override` set to `standalone`, `fullscreen` or `minimal-ui`
- `prefer_related_applications` absent or `false`

A service worker is **not** required for installability ([MDN: Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)). Hearthlist still needs one, for push and offline.

On Android, only **Chrome with Google Play services** and **Samsung Internet** install a PWA as a WebAPK, a real app in the launcher and app settings. The manifest's `description` and `screenshots` appear in the richer install dialog on Android only (same MDN page). `beforeinstallprompt` lets the app show its own "Install" button on Chromium; it is **not** supported on iOS.

### 2.2 iPhone and iPad

- Since iOS/iPadOS **16.4**, sites can be added to the Home Screen from the **Share menu** in Safari and in third-party browsers (Chrome, Edge, Firefox, Orion) ([WebKit: Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); MDN).
- An installed web app opens like any other app, outside the browser UI, if the manifest asks for `standalone` display.
- Add `<link rel="apple-touch-icon" href="...">` for the Home Screen icon. OneSignal's iOS checklist lists it with the manifest and `display: standalone`.
- **Web Push** works in Home Screen web apps from 16.4, through the standard Push API, Notifications API and service worker. No Apple Developer Program membership is needed ([WebKit: Safari 16.4 features](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/)).
- **Badging API:** a Home Screen web app can set an app-icon badge (e.g. the number of open jobs assigned to me). Permission comes with the notification permission (same source).
- **Declarative Web Push** (newer WebKit) can show a notification from the push payload alone, without the service worker running JavaScript ([WebKit: Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)). It is useful for reliability; support status per iOS version needs checking at build time.
- OneSignal's docs: iOS shows the permission prompt **only after the visitor opens the Home Screen icon and taps a subscribe button**. A Home Screen *bookmark* that opens in the browser cannot subscribe ([OneSignal: Web push for iOS](https://documentation.onesignal.com/docs/en/web-push-for-ios), [Add to Home Screen guide](https://documentation.onesignal.com/docs/en/getting-your-audience-to-add-to-home-screen)).

### 2.3 Other browsers

Firefox on desktop does not install from a manifest. Safari on macOS 17+ has File → Add to Dock (MDN).

## 3. The manifest for Hearthlist

The landing page stays at `/`. The app lives under `/app/` so its scope doesn't swallow the marketing site (see [03-architecture.md](03-architecture.md)).

```json
{
  "id": "/app/",
  "name": "Hearthlist",
  "short_name": "Hearthlist",
  "description": "Your household's shared repair list, with reminders and local pros.",
  "start_url": "/app/?source=pwa",
  "scope": "/app/",
  "display": "standalone",
  "background_color": "#F4F6F8",
  "theme_color": "#1E3A5F",
  "icons": [
    { "src": "/app/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/app/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/app/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/app/screens/board.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow", "label": "Shared job board" }
  ]
}
```

Colors are the design tokens from the product document (Deep Navy `#1E3A5F`, Light Gray `#F4F6F8`). Serve it as `/app/manifest.webmanifest` and link it only from app pages. Screenshots must be real app screens, not mockups presented as real (content-integrity rule).

## 4. Service worker plan

| Request | Strategy |
|---|---|
| App shell (HTML, CSS, JS, fonts, icons) | Precache on install with a versioned cache name; delete old caches on `activate` |
| `/api/*` (Netlify Functions) and Supabase REST | Network only; show an offline banner on failure |
| Job list (read) | Network first, fall back to the last copy kept in IndexedDB |
| Photos (signed URLs) | Don't cache past the URL's expiry; never put another household's photos in a shared cache |
| New job created offline | Save to IndexedDB "outbox" and send when back online / next launch. Don't depend on Background Sync being available in every browser |

The service worker's scope must be `/app/`: register `/app/sw.js` so it can't control the landing page. Push handling (`push` and `notificationclick` events) lives in the same worker. If OneSignal is used, its worker file must be hosted at the path its docs require.

## 5. Camera and photos without native code

`<input type="file" accept="image/*" capture="environment">` opens the rear camera on phones that support `capture`; others fall back to the picker ([MDN: capture](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture)). That covers Snap-to-Task and completion evidence. Resize on the device before upload (canvas or `createImageBitmap`) to keep uploads fast. Store originals in a private bucket.

## 6. Install UX on iOS (where most friction is)

1. Detect iOS Safari or another iOS browser and `display-mode: standalone` (`matchMedia('(display-mode: standalone)')`).
2. If not installed: show a short card. "Install Hearthlist to get reminders: tap Share, then Add to Home Screen". Include the system share icon and a dismiss option.
3. After install, on first launch: explain why reminders matter, then a **"Turn on reminders"** button that calls `Notification.requestPermission()` / subscribes. Never prompt on page load.
4. Always offer **email** (Resend) as a fallback channel. People who never install still get reminders.
5. Track install rate and push opt-in per platform (PostHog). These numbers decide the Capacitor question.

## 7. When a native wrapper is worth it

| Need | PWA enough? | Option |
|---|---|---|
| Install on Android, push, camera, offline | Yes | PWA |
| Listing in Google Play | Yes, wrapped | **Trusted Web Activity** (Bubblewrap or PWABuilder): full-screen Chrome showing the PWA; needs Chrome 72+ and Digital Asset Links, and the PWA must meet install criteria ([Android Developers: TWA](https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities)) |
| Listing in the Apple App Store | No | **Capacitor** (native shell around the same web code, with native plugins). Apple guideline **4.2 Minimum Functionality**: an app must be "elevated beyond a repackaged website", and 4.2.2 rejects "web clippings" ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)) |
| iOS push for people who won't install to the Home Screen | No | Capacitor + native push (APNs/FCM via `@capacitor/push-notifications`) |
| Local notifications scheduled on-device, background geolocation, deep OS integration | No | Capacitor plugins (`@capacitor/local-notifications`, `@capacitor/geolocation`, `@capacitor/camera`) ([Capacitor](https://capacitorjs.com/), [Push Notifications plugin](https://capacitorjs.com/docs/apis/push-notifications)) |

Capacitor reuses the same HTML/CSS/JS, so a PWA built now isn't wasted. Keep platform calls (camera, push, share) behind small wrapper modules, `app/lib/camera.js` and `app/lib/push.js`, so a native implementation can be swapped in later.

This answers the build plan's open question "Phone app, web app, or both? This decides Expo vs plain web": **plain web (PWA) now**, Capacitor later if the numbers say so. Expo (React Native) would mean a second codebase.

## 8. Checks before calling it installable

- Chrome DevTools → Application → Manifest shows no errors and an install option appears (desktop Chrome and Android).
- Android: install, open from the launcher, receive a test push, open the job from the notification.
- iPhone (16.4+, ideally the latest iOS too): Add to Home Screen from Safari **and** from Chrome; open from the icon; enable reminders; receive a test push; badge updates.
- Lighthouse's PWA category is **deprecated** (Chrome's docs mark PWA audits deprecated in favor of the updated installability criteria). Use Lighthouse for performance and accessibility, and the manual checks above for installability. See [05-testing-and-accessibility.md](05-testing-and-accessibility.md).

## Sources

- MDN: [Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), [Web app manifest](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest), [Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API), [capture attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture)
- WebKit: [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [WebKit features in Safari 16.4](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/), [Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)
- OneSignal: [Web push for iOS](https://documentation.onesignal.com/docs/en/web-push-for-ios), [Getting your audience to Add to Home Screen](https://documentation.onesignal.com/docs/en/getting-your-audience-to-add-to-home-screen)
- Chrome: [Lighthouse installable-manifest audit](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest) and the PWA-audit deprecation notes on the neighbouring Lighthouse PWA pages
- Android: [Trusted Web Activities](https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities)
- Apple: [App Review Guidelines 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)
- Capacitor: [capacitorjs.com](https://capacitorjs.com/), [Push Notifications API](https://capacitorjs.com/docs/apis/push-notifications)

## Not yet verified

- Which iOS version first supports Declarative Web Push, and whether OneSignal uses it.
- OneSignal's note on a change in how iOS 26 opens Home Screen sites (the excerpt was cut off). Re-read that page before writing the iOS install card.
- Background Sync support across iOS browsers (assumed absent, so the design doesn't rely on it).
