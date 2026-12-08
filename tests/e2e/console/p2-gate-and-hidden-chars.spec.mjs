// Approve gate (P2-13) and hidden characters (P2-14). Written by Ines (W4-IC) and moved here by Quinn; both widths, axe included.
import { test, expect } from "@playwright/test";
import { resetMocks, code, scriptAnthropic, githubCommits } from "../helpers/mock.mjs";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { consoleLogin, openChat, send, approveWithCode } from "../helpers/console.mjs";

const lines = (n, p) => Array.from({ length: n }, (_, i) => `${p} ${i}`).join("\n") + "\n";
const GATED = { title: "Gate check", summary: "Two long new files.", files: [
  { path: "docs/design/flows/w4-big.md", action: "create", content: lines(450, "big") },   // big fold + Show the rest = 2
  { path: "docs/design/flows/w4-long.md", action: "create", content: lines(250, "long") }, // Show the rest = 1
] };

async function review(page, proposal) {
  await scriptAnthropic({ proposal });
  await openChat(page, "Wren");
  await send(page, "Wren", "Please add the notes");
  await expect(page.getByText("Proposal ready")).toBeVisible();
  await page.getByRole("button", { name: "Review proposal" }).click().catch(async () => page.getByRole("link", { name: "Review proposal" }).click());
  await expect(page).toHaveURL(/#\/proposals\/[0-9a-f-]{36}/);
}

test.beforeEach(async ({ page }) => { await resetMocks(); await consoleLogin(page, "admin"); });

test("P2-13: Approve waits for every folded part; Open next; announcements; then approve commits", async ({ page }) => {
  await review(page, GATED);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  const reason = page.getByText("Open all folded parts to approve. 3 left.");
  await expect(reason).toBeVisible();
  await expect(approve).toHaveAttribute("aria-disabled", "true");
  expect(await approve.evaluate((b) => b.disabled)).toBe(false); // focusable, not disabled
  await approve.focus(); await expect(approve).toBeFocused();
  const describedBy = await approve.getAttribute("aria-describedby");
  await expect(page.locator(`#${describedBy}`)).toHaveText("Open all folded parts to approve. 3 left.");
  await expect(page.getByRole("button", { name: "Reject" })).not.toHaveAttribute("aria-disabled", "true");
  await expectNoAxeViolations(page, "P2 gated");

  await approve.click({ force: true }); // aria-disabled: Playwright would wait; a real tap reaches the handler
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const next = page.getByRole("button", { name: "Open next" });
  await expect(next).toBeFocused();
  await approve.focus(); await page.keyboard.press("Enter");
  await expect(next).toBeFocused();

  await next.click(); // the big fold
  await expect(page.getByText("Open all folded parts to approve. 2 left.")).toBeVisible();
  await expect(page.locator(".diff__line:focus")).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "2 left." })).toBeAttached({ timeout: 3000 });
  await page.getByRole("button", { name: /^Show the rest \(250 more lines\)$/ }).click(); // a direct click counts too
  await expect(page.getByText("Open all folded parts to approve. 1 left.")).toBeVisible();
  await next.click();
  await expect(page.getByText("2 files go to main when you approve.")).toBeVisible();
  await expect(next).toBeHidden();
  await expect(approve).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(page.getByRole("status").filter({ hasText: "Everything is open. You can approve." })).toBeAttached({ timeout: 3000 });
  await expect(page.locator(".diff__fold")).toHaveCount(0);
  await expectNoAxeViolations(page, "P2 open");

  await approveWithCode(page, code(undefined, 1));
  await expect(page.getByRole("heading", { name: "Approved", level: 2 })).toBeVisible();
  const { commits } = await githubCommits();
  expect(commits).toHaveLength(1);
  expect(commits[0].files.map((f) => f.path).sort()).toEqual(GATED.files.map((f) => f.path).sort());
});

test("P2-14: hidden characters show as chips in the diff (canonical text altered in the response, client layer only)", async ({ page }) => {
  await page.route("**/api/console/proposals/*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    const p = JSON.parse(body.canonical);
    p.files[0].content = "safe line\nprice = 1‮0 USD\nzero​width and bom﻿\n";
    body.canonical = JSON.stringify(p);
    return route.fulfill({ response: res, json: body });
  });
  await review(page, { title: "Hidden chars", summary: "s", files: [{ path: "docs/design/flows/w4-hidden.md", action: "create", content: "placeholder\n" }] });
  await expect(page.getByText("Hidden character U+202E")).toBeVisible();
  await expect(page.getByText("Hidden character U+200B")).toBeVisible();
  await expect(page.getByText("Hidden character U+FEFF")).toBeVisible();
  await expect(page.getByText("2 lines have hidden characters.")).toBeVisible();
  const text = await page.locator(".diff").innerText();
  expect(text).not.toMatch(/[‪-‮⁦-⁩​-‍⁠﻿]/);
  await expectNoAxeViolations(page, "P2 hidden");
});
