import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const JOBS = [
  { id: 1, title: "Replace HVAC filter", due_on: "Dec 9", assignee: "Sam" },
  { id: 2, title: "Clean dryer vent", due_on: "Dec 14", assignee: "Jessica" },
];

test.beforeEach(async ({ page }) => {
  // Never hit a real Supabase project in e2e: mock the REST call with seed-shaped data.
  await page.route("https://demo.supabase.co/rest/v1/jobs*", (route) => route.fulfill({ json: JOBS }));
});

test("lists open jobs and marks one done", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Jobs" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("2 open jobs");
  await page.getByRole("button", { name: "Mark done: Clean dryer vent" }).click();
  await expect(page.getByRole("status")).toHaveText("Clean dryer vent marked done.");
  await expect(page.getByRole("list", { name: "Open jobs" }).getByRole("listitem")).toHaveCount(1);
});

test("shows a recoverable message when the API fails", async ({ page }) => {
  await page.unroute("https://demo.supabase.co/rest/v1/jobs*");
  await page.route("https://demo.supabase.co/rest/v1/jobs*", (route) => route.fulfill({ status: 503, body: "" }));
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText(/Couldn't load jobs/);
});

test("no WCAG 2.x A/AA violations axe can detect", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("2 open jobs");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  await testInfo.attach("accessibility-scan-results", { body: JSON.stringify(results, null, 2), contentType: "application/json" });
  expect(results.violations).toEqual([]);
});
