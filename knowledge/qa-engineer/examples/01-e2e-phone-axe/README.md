# Example 1: phone e2e with mocked Supabase and an axe scan

What it shows, all from the Playwright docs:
- **Projects per device:** `iPhone 15`, `Pixel 8`, and iPhone in dark mode with reduced motion.
- **`webServer`** starts the fixture.
- **`serviceWorkers: 'block'`**, so `page.route` sees every request.
- **Role-based locators and web-first assertions.**
- **Mocked Supabase REST**, plus a failure-path test (503 shows a recoverable message).
- **An axe scan** with WCAG tags up to `wcag22aa`, with results attached to the report.

The fixture page stands in for `site/app/` until that exists. It uses the design tokens: Hearth Teal buttons, a dark mode, 44 px targets and a visible focus ring.

Run:

```bash
npm i -D @playwright/test @axe-core/playwright http-server
cd knowledge/qa-engineer/examples/01-e2e-phone-axe
npx playwright test -c playwright.config.mjs --trace off jobs.spec
```

Verified 2026-12-07 with `@playwright/test` 1.63.0, `@axe-core/playwright` 4.14.1 and Chromium: 9 of 9 tests pass (3 tests × 3 projects).

**Caveat:** the iPhone projects ran on **Chromium** with the iPhone profile, because this sandbox has no WebKit. In CI, remove `browserName: "chromium"` so they run on WebKit. Neither is a substitute for a real iPhone check.
