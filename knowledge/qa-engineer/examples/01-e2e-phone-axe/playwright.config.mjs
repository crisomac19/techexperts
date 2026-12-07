// Hearthlist e2e config (Playwright docs: test configuration, emulation).
import { defineConfig, devices } from "@playwright/test";

// This sandbox only has Chromium; CI should drop `browserName: "chromium"` so iPhone runs on WebKit.
const phone = { ...devices["iPhone 15"], browserName: "chromium" };

export default defineConfig({
  testDir: "..", // picks up 01-e2e-phone-axe and 02-wcag22-beyond-axe
  testMatch: /.*\.spec\.mjs/,
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry",
    serviceWorkers: "block", // app-logic tests: every request visible to page.route
    timezoneId: "America/New_York",
    locale: "en-US",
  },
  projects: [
    { name: "iphone", use: phone },
    { name: "android", use: { ...devices["Pixel 8"] } },
    { name: "iphone-dark-reduced", use: { ...phone, colorScheme: "dark", reducedMotion: "reduce" } },
  ],
  webServer: {
    command: "npx http-server fixture -p 4173 -s -c-1",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
  },
});
