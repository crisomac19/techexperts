// v2.1: the primary action of a sheet sits in a footer pinned to the bottom, so it stays in reach while the sheet scrolls.
// Phone only (390x844). Role and label selectors; the footer is the one place with the Save button.
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { makeUser, logIn, createHousehold, addJob, openJob } from "../helpers/v2.mjs";

test.beforeEach(async ({ page }, info) => { test.skip(info.project.name !== "phone-chromium", "phone layout only"); hydrated(page); await resetMocks(); });

/** The sheet slides in; measure only once the animation has finished. */
const settled = (dialog) => dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished.catch(() => {}))));

/** After scrolling the sheet to its end, the button is on screen and inside the sheet's own visible rect. */
async function expectPinned(page, dialog, button) {
  await settled(dialog);
  await dialog.evaluate((d) => { d.scrollTop = d.scrollHeight; d.querySelectorAll("*").forEach((el) => { if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight; }); });
  await expect(button).toBeVisible();
  const [b, d, vh] = await Promise.all([button.boundingBox(), dialog.boundingBox(), page.evaluate(() => window.innerHeight)]);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height).toBeLessThanOrEqual(vh + 0.5);
  expect(b.y).toBeGreaterThanOrEqual(d.y - 0.5);
  expect(b.y + b.height).toBeLessThanOrEqual(d.y + d.height + 0.5);
  // And it is the one Save button, not in the top bar.
  await expect(dialog.locator(".sheet__bar").getByRole("button", { name: /^(Save|Mark done)$/ })).toHaveCount(0);
  await expect(dialog.locator(".sheet__footer").getByRole("button", { name: /^(Save|Mark done)$/ })).toHaveCount(1);
}

test("Add a job: Save stays in view when the sheet is scrolled to the bottom", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await page.goto("/app/");
  await page.getByRole("button", { name: "Add job" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a job" });
  await expect(sheet).toBeVisible();
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Save" }));
});

test("Mark done: the button stays in view when the sheet is scrolled to the bottom", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await addJob(page, "Patch the porch step");
  await openJob(page, "Patch the porch step");
  await page.getByRole("button", { name: "Mark done" }).click();
  const sheet = page.getByRole("dialog", { name: "Mark done" });
  await expect(sheet).toBeVisible();
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Mark done" }));
});
