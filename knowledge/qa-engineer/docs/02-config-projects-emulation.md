# Playwright: configuration, projects, device emulation

Sources (fetched 2026-12-07):
- Test configuration: https://playwright.dev/docs/test-configuration
- Emulation: https://playwright.dev/docs/emulation
- BrowserContext API (setOffline, serviceWorkers): https://playwright.dev/docs/api/class-browsercontext

## What the docs say

- `playwright.config` holds:
  - `testDir`, `fullyParallel`;
  - `retries` (the docs use `process.env.CI ? 2 : 0`);
  - `use: { baseURL, trace: 'on-first-retry' }`;
  - `projects` (one per browser or device);
  - `webServer`, to start the app before the tests.
- Device profiles: `...devices['iPhone 15']` or `...devices['Pixel 8']` set the user agent, viewport, screen, `deviceScaleFactor`, `isMobile`, `hasTouch` and `defaultBrowserType`. iPhone profiles default to **WebKit**. When you override `isMobile`, set it **after** spreading `devices[...]`. `isMobile` isn't supported in Firefox.
- Other emulation options:
  - `locale`, `timezoneId`;
  - `permissions` (`context.grantPermissions(['notifications'])`) and `geolocation`;
  - `colorScheme` (`'light' | 'dark' | 'no-preference'`), `reducedMotion`, `forcedColors`;
  - `offline: true`, or `context.setOffline(true)` at runtime. Offline affects navigations, `fetch` and XHR. WebSocket behavior varies, and WebRTC isn't affected.
  - `javaScriptEnabled: false`, for a progressive-enhancement check.

## What this means for Hearthlist

Projects:

| Project | Profile | Why |
|---|---|---|
| `iphone` | `devices['iPhone 15']` on WebKit | Jessica's main device. Safari is the iOS engine. |
| `android` | `devices['Pixel 8']` on Chromium | Install prompt and WebAPK paths |
| `desktop` | `devices['Desktop Chrome']` | Console and landing page |
| `dark-reduced` | iPhone plus `colorScheme: 'dark'` and `reducedMotion: 'reduce'` | Late-night use; motion safety |

- `timezoneId` in tests must match the household's time zone, so reminder times are deterministic.
- **This environment only has Chromium installed.** Run the `iphone` project on Chromium with the iPhone profile here (`defaultBrowserType` overridden). Run real WebKit in CI, and on real devices before release. A Chromium run is **not** evidence of iOS Safari behavior.
