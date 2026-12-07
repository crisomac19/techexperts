// WCAG 2.2 checks axe does not fully cover: 2.5.8 target size, 2.4.11 focus not obscured, 2.4.7 focus visible.
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://demo.supabase.co/rest/v1/jobs*", (route) =>
    route.fulfill({ json: Array.from({ length: 12 }, (_, i) => ({ id: i, title: `Job ${i + 1}`, due_on: "Dec 9", assignee: "Sam" })) }));
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("12 open jobs");
});

test("2.5.8: every button and link is at least 44x44 CSS px (WCAG minimum is 24x24)", async ({ page }) => {
  const small = await page.locator("button, a, [role=button]").evaluateAll((els) =>
    els.map((e) => ({ name: e.getAttribute("aria-label") ?? e.textContent.trim(), ...e.getBoundingClientRect().toJSON() }))
       .filter((r) => r.width < 44 || r.height < 44));
  expect(small).toEqual([]);
});

test("2.4.11: keyboard focus is never hidden behind the sticky tab bar", async ({ page }) => {
  const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const box = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
    const insideNav = await page.evaluate(() => !!document.activeElement.closest("nav"));
    if (!insideNav) expect(box.bottom, `focused element ${i} is covered by the tab bar`).toBeLessThanOrEqual(nav.y);
  }
});

test("2.4.7: focused controls show a visible outline", async ({ page }) => {
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  expect(outline).not.toBe("none");
});
