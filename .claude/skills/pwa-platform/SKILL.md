---
name: pwa-platform
description: "Hearthlist PWA mechanics: the /app/ manifest and installability fields, the scoped service worker and caching strategies, update flow, IndexedDB offline outbox, camera capture input, Badging API and push handling. Use when building or changing the manifest, service worker, offline behaviour or install features."
metadata:
  roster-id: S23
---

# PWA platform

Research and sources: `docs/02-pwa-installability.md`.

## Manifest (`/app/manifest.webmanifest`)
`id: "/app/"`, `name`/`short_name: "Hearthlist"`, `start_url: "/app/?source=pwa"`, `scope: "/app/"`, `display: "standalone"`, `background_color: "#F4F6F8"`, `theme_color: "#1E3A5F"`, icons 192 and 512 + a 512 maskable, real-screen `screenshots`. Plus `<link rel="apple-touch-icon">` in the HTML.
Chromium install needs: HTTPS, name/short_name, 192 + 512 icons, start_url, display, `prefer_related_applications` not true. A service worker isn't required to install, but we need one for push and offline.

## Service worker (`/app/sw.js`, scope `/app/`)
| Request | Strategy |
|---|---|
| App shell | precache with a versioned cache; delete old caches on `activate` |
| `/api/*`, Supabase | network only; offline banner on failure |
| Job list | network first; fall back to IndexedDB copy |
| Signed photo URLs | don't cache beyond expiry; never in a shared cache |
Registration: the app's only `navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" })` call lives in `site/app/js/core/register-sw.mjs`, and `site/app/js/core/**` is never console-writable (ADR 0003 §7). Worker sources in the CSP are full URLs (a path-only source is blocked by Chromium).
Update flow: new worker waits; show "Update available → Reload"; then `skipWaiting()`. Serve `sw.js` with `Cache-Control: no-cache`.

## Offline outbox
New jobs/status changes made offline go to an IndexedDB outbox and are sent when online (`online` event or next launch). Don't rely on Background Sync.

## Camera
`<input type="file" accept="image/*" capture="environment">`; resize and convert to WebP on device; strip EXIF.

## Push and badge
`push` → `showNotification` with a link; `notificationclick` → focus/open `/app/jobs/<id>`. `navigator.setAppBadge(n)` where supported.

## Keep platform code swappable
Camera, push and share behind `js/lib/*.js` so a Capacitor version can replace them later.
