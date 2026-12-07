---
name: ios-android-platforms
description: "How iPhone and Android treat Hearthlist as an installed web app: Add to Home Screen on iOS 16.4+, no beforeinstallprompt on iOS, push only from the installed app after a tap, WebAPK on Android, install UX, and when a Trusted Web Activity or Capacitor wrapper is warranted. Use for install flows, push enablement, device testing and native-wrapper decisions."
metadata:
  roster-id: S24
---

# iOS and Android behaviour

Sources: `docs/02-pwa-installability.md` (MDN, WebKit, OneSignal, Android Developers, Apple App Review 4.2).

## iPhone / iPad
- Install only via **Share → Add to Home Screen** (Safari and, since 16.4, Chrome, Edge, Firefox, Orion). No `beforeinstallprompt`: show our own instructions.
- Opens standalone if the manifest says so.
- **Web Push only in the installed app** (16.4+), permission asked after a user tap; no Apple Developer account needed.
- Badging API granted with notification permission.
- Detect installed: `matchMedia('(display-mode: standalone)').matches`.

## Android
- Chrome with Google Play services and Samsung Internet install a WebAPK (real launcher app). `beforeinstallprompt` lets us show an Install button.
- Manifest `description` and `screenshots` show in the richer install sheet.
- Push works in the browser too.

## Install UX
Not installed on iOS → short card with the Share icon: "Install Hearthlist to get reminders". After install → explain reminders → "Turn on reminders" button. Always offer email reminders. Track install and opt-in rates per platform.

## Native wrappers
- **Play Store listing** → Trusted Web Activity (Bubblewrap/PWABuilder; Digital Asset Links).
- **App Store listing, or iOS push for people who won't install** → Capacitor, adding real native value (Apple 4.2: not a repackaged website).
- Decision today: PWA only. Revisit if iOS install/push numbers are poor.
