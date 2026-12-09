// v2.1: the primary action of a sheet sits in a footer pinned to the bottom, so it stays in reach while the sheet scrolls.
// Phone only (390x844). Role and label selectors; the footer is the one place with the Save button.
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { ORIGIN } from "../helpers/env.mjs";
import { axe, makeUser, logIn, createHousehold, makeInvite, adminSql, restoreSchema, joinWithCode, addJob, openJob, card } from "../helpers/v2.mjs";

test.beforeEach(async ({ page }, info) => { test.skip(info.project.name !== "phone-chromium", "phone layout only"); hydrated(page); await resetMocks(); });

/** The sheet slides in; measure only once the animation has finished. */
const settled = (dialog) => dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished.catch(() => {}))));

const SHORT = { width: 390, height: 420 }; // short enough that every sheet scrolls, so these are real scroll cases

/** The element of the sheet that scrolls (the dialog itself, per board.css), or null when nothing overflows. */
const scroller = (dialog) => dialog.evaluate((d) => (d.scrollHeight > d.clientHeight + 1 ? "dialog" : null));

/** The sheet really scrolls (positive control), and the button is on screen and inside the sheet at the top, in the middle and at the end. */
async function expectPinned(page, dialog, button, { label }) {
  await settled(dialog);
  expect(await scroller(dialog), `${label}: the sheet must overflow, or this is not a scroll case`).toBe("dialog");
  const inView = async (where) => {
    await expect(button, where).toBeVisible();
    const [b, d, vh] = await Promise.all([button.boundingBox(), dialog.boundingBox(), page.evaluate(() => window.innerHeight)]);
    expect(b.y, `${where}: below the top of the screen`).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height, `${where}: above the bottom of the screen`).toBeLessThanOrEqual(vh + 0.5);
    expect(b.y, `${where}: inside the sheet (top)`).toBeGreaterThanOrEqual(d.y - 0.5);
    expect(b.y + b.height, `${where}: inside the sheet (bottom)`).toBeLessThanOrEqual(d.y + d.height + 0.5);
  };
  await dialog.evaluate((d) => { d.scrollTop = 0; });
  await inView(`${label} at scrollTop 0`);
  const rest = await dialog.evaluate((d) => d.scrollHeight - d.clientHeight);
  await dialog.evaluate((d) => { d.scrollTop = (d.scrollHeight - d.clientHeight) / 2; });
  await inView(`${label} half way`);
  await dialog.evaluate((d) => { d.scrollTop = d.scrollHeight; });
  expect(await dialog.evaluate((d) => d.scrollTop), `${label}: it did scroll`).toBeGreaterThan(0);
  expect(rest).toBeGreaterThan(0);
  await inView(`${label} at the end`);
  // The one primary button is in the footer, not in the top bar.
  await expect(dialog.locator(".sheet__bar").getByRole("button", { name: /^(Save|Mark done|Reopen)$/ })).toHaveCount(0);
  await expect(dialog.locator(".sheet__footer").getByRole("button", { name: /^(Save|Mark done|Reopen)$/ })).toHaveCount(1);
  // WCAG 2.4.11: the last field, focused, is not hidden behind the footer.
  const last = dialog.locator("input:not([type=file]):not([type=hidden]), textarea, select").last();
  if (await last.count()) {
    await last.focus();
    const [f, ft] = await Promise.all([last.boundingBox(), dialog.locator(".sheet__footer").boundingBox()]);
    expect(f.y + f.height, `${label}: the focused field is clear of the footer`).toBeLessThanOrEqual(ft.y + 0.5);
  }
}

async function openAddJob(page) {
  await page.goto("/app/");
  await page.getByRole("button", { name: "Add job" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a job" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("Add a job: with More details open, Save stays in view while the sheet scrolls (390x844 and short)", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  const sheet = await openAddJob(page);
  await sheet.getByText("More details").click();
  // At 390x844 the form fits even with More details open, so the case that must scroll is the short viewport.
  await page.setViewportSize(SHORT);
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Save" }), { label: "Add a job" });
});

test("Add a job: at 390x844 (no scroll needed) Save is still in the footer and in view", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  const sheet = await openAddJob(page);
  await settled(sheet);
  await expect(sheet.locator(".sheet__footer").getByRole("button", { name: "Save" })).toBeVisible();
  const [b, vh] = await Promise.all([sheet.getByRole("button", { name: "Save" }).boundingBox(), page.evaluate(() => window.innerHeight)]);
  expect(b.y + b.height).toBeLessThanOrEqual(vh + 0.5);
});

test("Mark done: the button stays in view while the sheet scrolls", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await addJob(page, "Patch the porch step");
  await openJob(page, "Patch the porch step");
  await page.getByRole("button", { name: "Mark done" }).click();
  const sheet = page.getByRole("dialog", { name: "Mark done" });
  await expect(sheet).toBeVisible();
  await page.setViewportSize(SHORT);
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Mark done" }), { label: "Mark done" });
});

test("Your name: Save stays in view while the sheet scrolls", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await page.goto("/app/account/");
  await page.getByRole("button", { name: "Edit name" }).click();
  const sheet = page.getByRole("dialog").first();
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ width: 390, height: 300 });
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Save" }), { label: "Your name" });
});

/** Sam and Alex in one household; Alex finishes a job so that Sam can reopen it. */
async function reopenSheet(page, browser) {
  const sam = await makeUser("sam"), alex = await makeUser("alex");
  await logIn(page, sam);
  await createHousehold(page, { name: "Our home", me: "Sam" });
  const { code } = await makeInvite(page);
  const ctx = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block", viewport: page.viewportSize() ?? undefined });
  const b = hydrated(await ctx.newPage());
  await logIn(b, alex);
  await joinWithCode(b, code, "Alex");
  await b.waitForURL((u) => u.pathname === "/app/");
  await addJob(page, "Patch the porch step");
  await b.goto("/app/");
  await card(b, "Patch the porch step").getByRole("button", { name: /^Claim/ }).click();
  await openJob(b, "Patch the porch step");
  await b.getByRole("button", { name: "Mark done" }).click();
  const d = b.getByRole("dialog", { name: "Mark done" });
  const { gpsJpeg, jpegFile } = await import("../helpers/v2.mjs");
  await d.getByLabel("Choose photo").setInputFiles(await jpegFile(await gpsJpeg(b, { w: 800, h: 600 })));
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(b.getByText("Done by you.")).toBeVisible();
  await openJob(page, "Patch the porch step");
  await page.getByRole("button", { name: "Reopen" }).click();
  const sheet = page.getByRole("dialog", { name: "Reopen this job" });
  await expect(sheet).toBeVisible();
  return { sheet, ctx };
}

test("Reopen: the button stays in view while the sheet scrolls", async ({ page, browser }) => {
  const { sheet, ctx } = await reopenSheet(page, browser);
  await page.setViewportSize(SHORT);
  await expectPinned(page, sheet, sheet.getByRole("button", { name: "Reopen" }), { label: "Reopen" });
  await ctx.close();
});

// axe with the footer, light and dark. The helper settles animations first (a fading dialog gives false contrast readings).
for (const scheme of ["light", "dark"]) {
  test(`axe: Add a job, Mark done and Your name sheets with the footer (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    let sheet = await openAddJob(page);
    await sheet.getByText("More details").click();
    await axe(page, `Add a job, footer, ${scheme}`);
    await page.setViewportSize(SHORT);
    await axe(page, `Add a job, footer, short viewport, ${scheme}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await addJob(page, "Axe sheet job");
    await openJob(page, "Axe sheet job");
    await page.getByRole("button", { name: "Mark done" }).click();
    sheet = page.getByRole("dialog", { name: "Mark done" });
    await sheet.getByRole("button", { name: "Mark done" }).click(); // the error state is on screen too
    await axe(page, `Mark done, footer, with its error, ${scheme}`);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.goto("/app/account/");
    await page.getByRole("button", { name: "Edit name" }).click();
    await axe(page, `Your name, footer, ${scheme}`);
    await page.keyboard.press("Escape");
  });
}

for (const scheme of ["light", "dark"]) {
  test(`axe: the Reopen sheet with the footer and its error (${scheme})`, async ({ page, browser }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { sheet, ctx } = await reopenSheet(page, browser);
    await axe(page, `Reopen, footer, ${scheme}`);
    await sheet.getByRole("button", { name: "Reopen" }).click(); // empty note: the error state
    await expect(sheet.getByText("Add a short note so the next person knows what's left.")).toBeVisible();
    await axe(page, `Reopen, footer, with its error, ${scheme}`);
    await ctx.close();
  });
}

// Negative control: the same check must FAIL when the footer is not sticky (board.css served with `position: sticky` removed from .sheet__footer).
test("the pinned-footer check can fail: with the footer not sticky, Mark done scrolls out of view", async ({ page }) => {
  await page.route("**/css/board.css*", async (route) => {
    const res = await route.fetch();
    const css = (await res.text()).replace(/(\.sheet__footer \{[^}]*?)position: sticky; bottom: 0;/, "$1position: static;");
    await route.fulfill({ response: res, body: css, headers: { ...res.headers(), "cache-control": "no-store" } });
  });
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await addJob(page, "Patch the porch step");
  await openJob(page, "Patch the porch step");
  await page.getByRole("button", { name: "Mark done" }).click();
  const sheet = page.getByRole("dialog", { name: "Mark done" });
  await expect(sheet).toBeVisible();
  await page.setViewportSize(SHORT);
  await settled(sheet);
  await sheet.evaluate((d) => { d.scrollTop = 0; });
  const b = await sheet.locator(".sheet__footer").getByRole("button", { name: "Mark done" }).boundingBox();
  expect(b.y + b.height, "unpinned, the button starts below the fold").toBeGreaterThan(420);
});

// F1 (Wren): the offline reason sits visibly under the dimmed button inside the footer. The taller footer must still leave a focused field clear (WCAG 2.4.11).
for (const scheme of ["light", "dark"]) {
  test(`offline: the reason line shows under the dimmed Save, the footer stays pinned, a focused field is clear of it, and axe passes (${scheme})`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await logIn(page, await makeUser("sam"));
    await createHousehold(page);
    const sheet = await openAddJob(page);
    await sheet.getByText("More details").click();
    await context.setOffline(true);
    const save = sheet.locator(".sheet__footer").getByRole("button", { name: "Save" });
    await expect(save).toHaveAttribute("aria-disabled", "true");
    const why = sheet.locator(".sheet__footer .btn__why");
    await expect(why).toBeVisible();
    await expect(why).toHaveText(/back online to save/i);
    await expect(save).toHaveAccessibleDescription(/back online to save/i);
    await page.setViewportSize(SHORT);
    await settled(sheet);
    // the reason and the button are both inside the screen at the top and at the end of the scroll
    for (const top of [0, 1e6]) {
      await sheet.evaluate((d, t) => { d.scrollTop = t; }, top);
      const [b, w, vh] = await Promise.all([save.boundingBox(), why.boundingBox(), page.evaluate(() => window.innerHeight)]);
      expect(w.y, "the reason is under the button").toBeGreaterThanOrEqual(b.y + b.height - 1);
      expect(w.y + w.height, "the reason is on screen").toBeLessThanOrEqual(vh + 0.5);
    }
    // 2.4.11: the last field, focused, is clear of the taller footer
    const last = sheet.locator("input:not([type=file]):not([type=hidden]), textarea, select").last();
    await last.focus();
    const [f, ft] = await Promise.all([last.boundingBox(), sheet.locator(".sheet__footer").boundingBox()]);
    expect(f.y + f.height, "focused field is clear of the footer").toBeLessThanOrEqual(ft.y + 0.5);
    await axe(page, `Add a job, offline reason line, ${scheme}`);
  });
}

// "Being updated" (J12 style): the create function is missing, so Save fails once and the footer then shows the visible reason under the dimmed Save.
test.describe("being updated", () => {
  test.afterEach(async () => { await restoreSchema(); });
  test("the footer Save turns off with the being-updated line visible under it, and a focused field stays clear (2.4.11, axe)", async ({ page }) => {
    await logIn(page, await makeUser("sam"));
    await createHousehold(page);
    const sheet = await openAddJob(page);
    await adminSql("do $$ declare r record; begin for r in select oid::regprocedure as f from pg_proc where proname = 'create_chore' and pronamespace = 'public'::regnamespace loop execute 'drop function ' || r.f; end loop; end $$");
    await sheet.getByLabel("What needs doing?").fill("Update attempt");
    await sheet.locator(".sheet__footer").getByRole("button", { name: "Save" }).click();
    const save = sheet.locator(".sheet__footer").getByRole("button", { name: "Save" });
    await expect(save).toHaveAttribute("aria-disabled", "true");
    const why = sheet.locator(".sheet__footer .btn__why");
    await expect(why).toBeVisible();
    await expect(why).toHaveText(/being updated|try again in a little while/i);
    await expect(save).toHaveAccessibleDescription(/little while|being updated/i);
    await page.setViewportSize(SHORT);
    await settled(sheet);
    const first = sheet.getByLabel("What needs doing?");
    await first.focus();
    const [f, ft] = await Promise.all([first.boundingBox(), sheet.locator(".sheet__footer").boundingBox()]);
    expect(f.y + f.height, "focused field is clear of the footer").toBeLessThanOrEqual(ft.y + 0.5);
    await axe(page, "Add a job, being-updated reason line");
  });
});
