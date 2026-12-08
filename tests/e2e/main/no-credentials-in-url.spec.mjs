// B2 (Juno): a form submitted before the page's script has run must never put a credential in the address bar.
// Today the auth forms have no method="post", so a native submit becomes GET /app/login/?email=...&password=...
// The scripts are blocked here to make the race deterministic. test.fail() marks the known bug: while it exists this
// test is "expected to fail" and the run stays green; when Juno's fix lands it becomes an unexpected pass and the
// run goes red, which is the cue to delete the test.fail() line (the test itself then guards the fix).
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
    test.fail(true, "B2: forms have no method=post, so a native GET submit leaks the password (Juno, site/app/login/index.html:33)");
    await page.route("**/app/js/**", (r) => r.abort()); // the page never hydrates
    await page.goto(path);
    await fill(page);
    await page.getByRole("button", { name: submit }).click();
    await page.waitForLoadState("load");
    const url = page.url();
    expect(url, "the address bar").not.toMatch(/password=|passwd=|token|[?&]pw=/i);
    expect(url).not.toContain(SECRET);
    // an email in the URL is also unwanted (history, referrer, logs)
    expect(url).not.toMatch(/[?&]email=/i);
  });
}
