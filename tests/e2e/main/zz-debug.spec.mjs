import { test } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
test("dbg", async ({ page }) => {
  hydrated(page); await resetMocks();
  await page.goto("/app/join/#code=ABCDE-FGHJK");
  await page.getByRole("link", { name: /Create account|Sign up/i }).first().click();
  console.log("URL", page.url());
  await page.getByLabel("Email").fill(`newcomer-1@hearthlist.test`);
  await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForTimeout(2500);
  console.log("URL2", page.url());
  console.log((await page.locator("main").innerText()).slice(0, 600));
});
