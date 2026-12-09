// Playwright for the v1 specs. One site at a time (ADR 0003 section 6): the runner serves it on :8888
// with the mocks behind it.
//
//   SITE=main    npx playwright test -c tests/playwright.config.mjs      (tests/e2e/main, tests/security/main-*)
//   SITE=console npx playwright test -c tests/playwright.config.mjs      (tests/e2e/console, tests/security/console-*)
//
// Needs NETLIFY_BIN (netlify-cli 27) and a Chromium (PLAYWRIGHT_BROWSERS_PATH). Set PW_NO_SERVER=1 to use a
// site you already started with `node tests/local/run.mjs <site>`. WebKit is not available here, so the phone
// project is Chromium with an iPhone viewport, touch and user agent; real-iPhone checks stay on the device list.
import { defineConfig, devices } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = process.env.SITE === "console" ? "console" : "main";

const iphoneUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

export default defineConfig({
  testDir: here,
  testMatch: SITE === "console"
    ? ["e2e/console/**/*.spec.mjs", "security/console-*.spec.mjs"]
    : ["e2e/main/**/*.spec.mjs", "security/main-*.spec.mjs"],
  fullyParallel: false,
  workers: 1, // the mocks hold shared state; tests reset it
  retries: 0,
  reporter: [["list"]],
  timeout: 45_000,
  expect: { timeout: 8_000 },
  outputDir: path.join(os.tmpdir(), "hearthlist-pw-results"),
  use: {
    baseURL: `http://localhost:${8888 + (Number.parseInt(process.env.QA_PORT_OFFSET ?? "0", 10) || 0)}`,
    trace: "off",
    serviceWorkers: "block", // app-logic specs must see every request; PWA specs opt in
    locale: "en-US",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "phone-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        screen: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent: iphoneUA,
      },
    },
  ],
  webServer: process.env.PW_NO_SERVER
    ? undefined
    : {
        command: `node tests/local/run.mjs ${SITE}`,
        cwd: path.resolve(here, ".."),
        url: `http://localhost:${8888 + (Number.parseInt(process.env.QA_PORT_OFFSET ?? "0", 10) || 0)}/`,
        timeout: 240_000,
        reuseExistingServer: false,
        gracefulShutdown: { signal: "SIGINT", timeout: 15_000 },
      },
});
