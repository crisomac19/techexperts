// Start failures (offline or 5xx config says Couldn't start; only a 404 says This page isn't available). Written by Ines (W4-IC), moved here by Quinn.
import { test, expect } from "@playwright/test";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
const MSG = "Couldn't start. Check your connection and try again.";
for (const [name, how] of [["offline", (r) => r.abort("internetdisconnected")], ["500", (r) => r.fulfill({ status: 500, json: { error: "server_error" } })]]) {
  test(`config ${name}: every page says couldn't start, not "isn't available"`, async ({ page }) => {
    await page.route("**/api/console/config", how);
    for (const path of ["/login/", "/forgot/"]) {
      await page.goto(path);
      await expect(page.getByRole("alert").filter({ hasText: MSG })).toBeVisible();
      await expect(page.getByText("This page isn't available")).toHaveCount(0);
    }
    await page.goto("/reset/?token_hash=abc&type=recovery");
    await expect(page.getByRole("heading", { name: "Hearthlist can't start right now" })).toBeVisible();
    await expect(page.getByText(MSG)).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Hearthlist can't start right now" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expectNoAxeViolations(page, "start failed");
    await page.unroute("**/api/console/config");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL(/\/login\//);
  });
}
test("config 404: S9 on every page", async ({ page }) => {
  await page.route("**/api/console/config", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  for (const path of ["/", "/login/", "/forgot/", "/reset/?token_hash=abc&type=recovery"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This page isn't available" })).toBeVisible();
  }
});
test("login retries the start on the next submit", async ({ page }) => {
  let fail = true;
  await page.route("**/api/console/config", (r) => (fail ? r.abort("internetdisconnected") : r.continue()));
  await page.goto("/login/");
  await expect(page.getByRole("alert").filter({ hasText: MSG })).toBeVisible();
  fail = false;
  await page.getByLabel("Email").fill("nobody@example.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-123");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).not.toContainText(MSG);
});
