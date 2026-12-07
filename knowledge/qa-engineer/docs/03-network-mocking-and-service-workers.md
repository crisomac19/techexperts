# Playwright: network mocking and service workers

Sources (fetched 2026-12-07):
- Mock APIs: https://playwright.dev/docs/mock
- Network: https://playwright.dev/docs/network
- BrowserContext API: https://playwright.dev/docs/api/class-browsercontext

## What the docs say

- `page.route(glob, handler)` or `context.route(...)` intercept requests. A handler can:
  - `route.fulfill({ json })` or `route.fulfill({ status, body })`;
  - `route.abort()`;
  - `route.continue({ headers })`;
  - modify the real response with `route.fetch()` and then `fulfill({ response, json })`.
- `routeFromHAR` replays recorded traffic.
- Glob patterns: `*/**/api/v1/fruits` matches any origin.
- **Service workers hide requests from routing.** "`BrowserContext.route` will not intercept requests intercepted by Service Worker." When network events seem missing, create the context with `serviceWorkers: 'block'`. Mock Service Worker (MSW) has the same problem, since it adds its own service worker.
- `context.serviceWorkers()` lists the workers. `context.waitForEvent('serviceworker')` waits for one to register.
- `context.setOffline(true)` emulates offline (see 02).

## What this means for Hearthlist

Two kinds of tests, kept apart:

1. **App-logic tests** mock Supabase and `/api/*` with `page.route` and use **`serviceWorkers: 'block'`**, so every request is visible and mockable.
2. **PWA tests** (offline shell, update flow) let the service worker run, with `serviceWorkers: 'allow'`, the default, and assert on what the user sees after `setOffline(true)`. Don't mix in `page.route` mocks here: requests the worker handles bypass them.

- Mock `https://*.supabase.co/rest/v1/*` with fixture JSON built from the seed data. Never call the real project in e2e (test mode only, no real messages).
- Example: `examples/01-e2e-phone-axe/` covers app logic with mocks; `mobile-pwa-expert/examples/02-offline-shell` covers the PWA side.
