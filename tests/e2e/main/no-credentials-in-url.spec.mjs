// B2 (Juno): a form submitted before the page's script has run must never put a credential in the address bar.
// Was a bug: without method="post" a native submit became GET /app/login/?email=...&password=... Fixed in sw 1.0.3
// (method="post" and submit buttons disabled until the script arms the forms). The scripts are blocked here to make
// the race deterministic. The test.fail() marker was removed when the fix landed; this now guards it.
import { test, expect } from "@playwright/test";
import { seed } from "../helpers/env.mjs";
import { resetMocks } from "../helpers/mock.mjs";

const SECRET = "a-long-enough-pass";
const PAGES = [
  { path: "/app/login/", fill: async (p) => { await p.getByLabel("Email").fill(seed().users.user.email); await p.getByLabel("Password", { exact: true }).fill(SECRET); }, submit: /^Log in$/ },
  { path: "/app/signup/", fill: async (p) => { await p.getByLabel("Email").fill("new@hearthlist.test"); await p.getByLabel("Password", { exact: true }).fill(SECRET); }, submit: /^Create account$/ },
  { path: "/app/forgot/", fill: async (p) => { await p.getByLabel("Email").fill(seed().users.user.email); }, submit: /^Send reset link$/ },
];

test.beforeEach(async () => { await resetMocks(); });

for (const { path, fill, submit } of PAGES) {
  test(`${path}: submitting before the scripts run never puts a credential in the URL (B2)`, async ({ page }) => {
    await page.route("**/app/js/**", (r) => r.abort()); // the page never hydrates
    await page.goto(path);
    await fill(page);
    // Submit by every means a person has before the script has run: Enter in a field, and a click if the button is enabled.
    await page.keyboard.press("Enter");
    const btn = page.getByRole("button", { name: submit });
    if (await btn.isEnabled()) await btn.click({ noWaitAfter: true });
    else await expect(btn).toBeDisabled(); // armed only by the script
    await page.waitForLoadState("load");
    const url = page.url();
    expect(url, "the address bar").not.toMatch(/password=|passwd=|token|[?&]pw=/i);
    expect(url).not.toContain(SECRET);
    // an email in the URL is also unwanted (history, referrer, logs)
    expect(url).not.toMatch(/[?&]email=/i);
  });
}
