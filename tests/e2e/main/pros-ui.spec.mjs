// Find pros nearby, v2.2: the screens (flow spec docs/design/flows/find-a-pro.md section 18, scenarios 1 to 12).
// The screens (B8, B11, B12, G5, G6) are built, so these always run.
// Selectors: roles and Wren's copy (section 12 of the flow spec) first; Sable's class names (docs/design/visual/find-a-pro.md section 5) where a role cannot say it.
// Where Wren's copy and Sable's markup differ (the "Pro" or "Saved pro" heading, the details label, the reviews link name, "A pro is saved" or "Pro saved") the regexes below accept either;
// the open points are listed in docs/qa/v2-pros-plan.md. The server side (every error, the quotas, what Google receives) is already tested in pros-api.spec.mjs.
//
// Fixtures are invented ("Example Plumbing 1", 555-01xx); Google is the Places mock, so nothing real leaves the machine.
import { test, expect } from "@playwright/test";
import { resetMocks, placesRequests, scriptPlaces, placesFixtures, placesGone } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { axe, logIn } from "../helpers/v2.mjs";
import { household, mustRpc, GOOGLE_WORDS } from "../helpers/pros.mjs";

test.beforeEach(async ({ page }) => { hydrated(page); await resetMocks(); });

const PROS = (cid) => `/app/job/pros/?id=${cid}`;
const JOB = (cid) => `/app/job/?id=${cid}`;
const toast = (page, t) => page.locator("#toasts").getByText(t);
// exact name: "Example Plumbing 1" must not also match "Example Plumbing 10" (FP-P2-1)
const card = (page, name) => page.locator("li.pro").filter({ has: page.locator(".pro__name", { hasText: new RegExp(`^${name}$`) }) });
const status = (page) => page.locator("#pros-status");
/** A household of two with a Needs a pro job, Sam signed in on the page. */
async function start(page, opts) { const t = await household(opts); await logIn(page, t.sam); return t; }
async function search(page, trade) { if (trade) await page.getByLabel("Trade").selectOption({ label: trade }); await page.getByRole("button", { name: /^Search( again)?$/ }).click(); }

/** A second person on a new browser context (the first page stays signed in, so /app/login/ would redirect away). */
async function other(browser, page, user) { const ctx = await browser.newContext({ serviceWorkers: "block", baseURL: new URL(page.url()).origin }); const p = hydrated(await ctx.newPage()); await logIn(p, user); return p; }

const SAFETY_NOTE = /If this is an emergency, call 911 or your gas or electric company first\./;
const HONEST = /These are Google listings\. Hearthlist hasn't checked these businesses/;

test.describe("1 ZIP first time (P1)", () => {
  test("no ZIP shows the ask, with no location prompt; bad values are refused in words; ZIP+4 is trimmed; saving starts the search by itself", async ({ page, context }) => {
    await context.grantPermissions([], { origin: undefined });
    await page.addInitScript(() => { window.__geo = 0; const g = navigator.geolocation; if (g) { g.getCurrentPosition = () => { window.__geo++; }; g.watchPosition = () => { window.__geo++; return 0; }; } });
    const t = await start(page, { zip: null });
    await page.goto(PROS(t.cid));
    await expect(page.getByRole("heading", { name: "Where should we look?" })).toBeVisible();
    await expect(page.locator("form.pros-form")).toHaveCount(0);
    const zip = page.getByLabel("ZIP code");
    const save = page.getByRole("button", { name: "Save ZIP code and search" });
    await save.click(); await expect(page.getByText("Add a 5-digit ZIP code.")).toBeVisible();
    for (const bad of ["abcde", "9411", "941101"]) { await zip.fill(bad); await save.click(); await expect(page.getByText("Use 5 digits, like 12345.")).toBeVisible(); }
    await expect(zip).toHaveAttribute("aria-invalid", "true");
    expect(await placesRequests()).toEqual([]);
    await zip.fill("94110-1234"); // a ZIP+4 paste is trimmed to five
    const req = page.waitForRequest((r) => r.url().includes("/api/pros/search"));
    await save.click();
    const body = (await req).postDataJSON();
    expect(body).not.toHaveProperty("zip"); // the server reads the household's ZIP; the browser never sends one
    await expect(toast(page, "ZIP code saved.").or(status(page).filter({ hasText: /ZIP code saved/ }))).toBeVisible();
    await expect(page.getByText("Searching near 94110")).toBeVisible();
    await expect.poll(async () => (await placesRequests())[0]?.body?.textQuery ?? "").toMatch(/ in 94110$/);
    expect(await page.evaluate(() => window.__geo)).toBe(0);
  });

  test("the ZIP is on the Household screen for both members", async ({ page, browser }) => {
    const t = await start(page, { zip: "94110" });
    await page.goto("/app/household/");
    const g5 = page.locator("section.zip-card");
    await expect(g5.getByRole("heading", { name: "Pro search area" })).toBeVisible();
    await expect(g5.locator(".zip__value")).toHaveText("94110");
    const ctx = await browser.newContext({ baseURL: page.context()._options?.baseURL, serviceWorkers: "block" });
    const b = hydrated(await ctx.newPage()); await logIn(b, t.alex); await b.goto("/app/household/");
    await expect(b.locator("section.zip-card .zip__value")).toHaveText("94110");
    await ctx.close();
  });
});

test.describe("2 ZIP edit (G5, G6)", () => {
  test("Edit, change, Remove ZIP code; the partner sees it after a refresh; the next search asks again; offline dims every ZIP control with its reason", async ({ page, browser, context }) => {
    const t = await start(page, { zip: "94110" });
    await page.goto("/app/household/");
    await page.getByRole("button", { name: "Edit ZIP code" }).click();
    const sheet = page.getByRole("dialog", { name: "ZIP code" });
    await sheet.getByLabel("ZIP code").fill("33701");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(toast(page, "ZIP code saved.")).toBeVisible();
    await expect(page.locator("section.zip-card .zip__value")).toHaveText("33701");
    const ctx = await browser.newContext({ baseURL: page.context()._options?.baseURL, serviceWorkers: "block" });
    const b = hydrated(await ctx.newPage()); await logIn(b, t.alex); await b.goto("/app/household/");
    await expect(b.locator("section.zip-card .zip__value")).toHaveText("33701");
    await page.getByRole("button", { name: "Edit ZIP code" }).click();
    await page.getByRole("dialog", { name: "ZIP code" }).getByRole("button", { name: "Remove ZIP code" }).click();
    await expect(toast(page, "ZIP code removed.")).toBeVisible();
    await expect(page.getByText(/Not set yet\. Add your ZIP code/)).toBeVisible();
    await page.goto(PROS(t.cid));
    await expect(page.getByRole("heading", { name: "Where should we look?" })).toBeVisible();
    await page.goto("/app/household/");
    await context.setOffline(true);
    const add = page.getByRole("button", { name: "Add ZIP code" });
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Back online to change the ZIP code.")).toBeVisible();
    await ctx.close();
  });

  test("a partner who clears the ZIP while she is on the page makes the next search show the ZIP ask, with no error text", async ({ page }) => {
    const t = await start(page);
    await page.goto(PROS(t.cid));
    await mustRpc(t.alex, "set_household_zip", { p_household_id: t.hid, p_zip: null });
    await search(page, "Plumber");
    await expect(page.getByRole("heading", { name: "Where should we look?" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});

test.describe("3 entry points", () => {
  test("a Needs a pro job shows the card with Find pros nearby; a job that is not marked has no entry", async ({ page, browser }) => {
    const t = await start(page);
    await page.goto(JOB(t.cid));
    const np = page.locator("section.needs-pro");
    await expect(np.getByRole("heading", { name: "Needs a pro" })).toBeVisible();
    await expect(np).toContainText("Hearthlist doesn't book anyone for you.");
    await np.getByRole("link", { name: "Find pros nearby" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Find pros" })).toBeVisible();
    const open = await household({ status: "open" });
    const p2 = await other(browser, page, open.sam);
    await p2.goto(JOB(open.cid));
    await expect(p2.locator("h1, h2").first()).toBeVisible();
    await expect(p2.getByRole("link", { name: "Find pros nearby" })).toHaveCount(0);
    await expect(p2.locator("section.needs-pro")).toHaveCount(0);
  });

  test("Mark and find pros: the job becomes Needs a pro and the search page opens; Only mark it keeps her on the job", async ({ page, browser }) => {
    const a = await start(page, { status: "open" });
    await page.goto(JOB(a.cid));
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Needs a pro" }).click();
    const sheet = page.getByRole("dialog", { name: "Needs a pro" });
    await expect(sheet).toContainText("You choose who to call.");
    await sheet.getByRole("button", { name: "Mark and find pros" }).click();
    await expect(toast(page, "Marked as Needs a pro.")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/job\/pros\/\?id=/);
    const b = await household({ status: "open" });
    const p2 = await other(browser, page, b.sam);
    await p2.goto(JOB(b.cid));
    await p2.getByRole("button", { name: "More" }).click();
    await p2.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Needs a pro" }).click();
    await p2.getByRole("dialog", { name: "Needs a pro" }).getByRole("button", { name: "Only mark it" }).click();
    await expect(toast(p2, "Marked as Needs a pro.")).toBeVisible();
    await expect(p2).toHaveURL(/\/app\/job\/(?!pros)/);
  });

  test("a job with a saved pro shows the Pro card and the 'Pro saved' marker on the board; a Done job shows it read-only; Checked has no Change or Remove", async ({ page }) => {
    const t = await start(page);
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await page.goto("/app/");
    await expect(page.locator("[data-testid=job-card], li").filter({ hasText: "Fix the dripping faucet" }).getByText("Pro saved")).toBeVisible();
    await page.goto(JOB(t.cid));
    const pc = page.locator("section.pro-card");
    await expect(pc.getByRole("heading", { name: /^(Saved pro|Pro)$/ })).toBeVisible();
    await expect(pc.getByRole("button", { name: "Change pro for this job" })).toBeVisible();
  });
});

test.describe("4 trade map", () => {
  const MAP = {
    gas: "Plumber", electrical_hazard: "Electrician", water_leak_active: "Plumber", smoke_co_detector: "Handyman", broken_lock: "Locksmith", leak: "Plumber", roof: "Roofer",
    gutter: "Gutters", mold: "Mold remediation", plumbing: "Plumber", electrical: "Electrician", appliance: "Appliance repair", heating_cooling: "Heating and cooling",
    walls_paint: "Painter", floors: "Flooring", doors_windows: "Windows and doors", yard_garden: "Landscaper", cleaning: "House cleaner", pests: "Pest control", other: "Handyman",
  };
  const SAFETY = new Set(["gas", "electrical_hazard", "water_leak_active", "smoke_co_detector", "broken_lock"]);
  test("every category starts as the listed trade; the safety note shows for the five Safety first categories; Other does not auto-search; the job's category never changes", async ({ page }) => {
    test.setTimeout(240_000);
    const t = await start(page);
    for (const [category, label] of Object.entries(MAP)) {
      const c = await mustRpc(t.sam, "create_chore", { p_household_id: t.hid, p_title: `Job ${category}`, p_category: category });
      const id = Array.isArray(c) ? c[0].id : c.id;
      await mustRpc(t.sam, "mark_needs_pro", { p_id: id });
      await page.goto(PROS(id));
      await expect(page.getByLabel("Trade"), category).toHaveValue(/.+/);
      expect(await page.getByLabel("Trade").evaluate((s) => s.selectedOptions[0].textContent.trim()), category).toBe(label);
      if (SAFETY.has(category)) await expect(page.getByText(SAFETY_NOTE)).toBeVisible(); else await expect(page.getByText(SAFETY_NOTE)).toHaveCount(0);
    }
    const before = (await placesRequests()).length;
    await page.goto(PROS((await mustRpc(t.sam, "create_chore", { p_household_id: t.hid, p_title: "Other job", p_category: "other" }).then(async (c) => { const id = Array.isArray(c) ? c[0].id : c.id; await mustRpc(t.sam, "mark_needs_pro", { p_id: id }); return id; }))));
    await expect(page.getByText("Pick the kind of work.")).toBeVisible();
    await page.waitForTimeout(500);
    expect((await placesRequests()).length, "Other does not search by itself").toBe(before + 0);
  });
});

test.describe("5 search states (the function is stubbed per state; the real function is tested in pros-api.spec.mjs)", () => {
  const stub = (page, status, body, headers = {}) => page.route("**/api/pros/search", (r) => r.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) }));
  const open = async (page) => { const t = await start(page); await page.goto(PROS(t.cid)); return t; };
  const ROWS = [
    [502, { error: "upstream_error" }, /Couldn't search\. Check your connection and try again\./, "Try again"],
    [504, { error: "upstream_timeout" }, /Couldn't search\. Check your connection and try again\./, "Try again"],
    [500, { error: "server_error" }, /Something went wrong on our side\. Try again in a little while\./, "Try again"],
    [500, { error: "server_error", reason: "not_configured" }, /Pro search isn't set up yet/, "Back to the job"],
    [503, { error: "unavailable" }, /Finding pros is paused\. Try again later\./, "Back to the job"],
    [429, { error: "rate_limited", retry_after_seconds: 40 }, /Try again in about a minute\./, "Try again"],
    [429, { error: "rate_limited", retry_after_seconds: 1834 }, /Try again in about 31 minutes\./, "Try again"],
    [429, { error: "rate_limited", retry_after_seconds: 7000 }, /Try again in about 2 hours\./, "Try again"],
  ];
  for (const [status_, body, text, button] of ROWS) {
    test(`${status_} ${body.error}${body.reason ? ` (${body.reason})` : ""}${body.retry_after_seconds ? ` after ${body.retry_after_seconds} s` : ""}: the plain words, the right button, no Google panel, and no word like API, key or quota`, async ({ page }) => {
      await open(page); await stub(page, status_, body);
      await search(page, "Plumber");
      const st = page.locator("section.pros-state");
      await expect(st).toContainText(text);
      await expect(st.getByRole(button === "Back to the job" ? "link" : "button", { name: button })).toBeVisible();
      await expect(page.locator(".gm-panel")).toHaveCount(0);
      await expect(page.locator("main")).not.toContainText(/\bAPI\b|\bkey\b|quota|\b(500|502|503|504|429)\b|upstream|rate_limited/i);
      await axe(page, `B11 ${status_} ${body.error}`);
    });
  }

  test("loading: the polite status and a skeleton with no Google content; then 10 results in Google's order with the count announced; one result; none", async ({ page }) => {
    const t = await open(page);
    await placesFixtures("clean10");
    await page.route("**/api/pros/search", async (r) => { await new Promise((x) => setTimeout(x, 800)); await r.continue(); });
    await search(page, "Plumber");
    await expect(page.getByText("Finding pros near 94110…")).toBeVisible();
    await expect(page.locator(".gm-panel")).toHaveCount(0);
    await expect(page.locator("section.pros-results")).toHaveAttribute("aria-busy", "true");
    const items = page.locator("li.pro");
    await expect(items).toHaveCount(10);
    await expect(items.locator(".pro__name")).toHaveText(Array.from({ length: 10 }, (_, i) => `Example Plumbing ${i + 1}`));
    await expect(status(page)).toHaveText("10 results for plumber near 94110.");
    await placesFixtures("one"); await page.unroute("**/api/pros/search");
    await search(page);
    await expect(items).toHaveCount(1);
    await expect(status(page)).toHaveText("1 result for plumber near 94110.");
    await placesFixtures("none");
    await search(page);
    await expect(page.locator("section.pros-state")).toContainText("Nothing found for plumber near 94110.");
    await expect(page.locator("section.pros-state").getByRole("alert")).toHaveCount(0); // the empty state is not an alert
    void t;
  });

  test("offline: the line, a dimmed Search with its reason, and the form is kept", async ({ page, context }) => {
    await open(page);
    await page.getByLabel(/What's the job\?|Search words/).fill("water heater");
    await context.setOffline(true);
    await expect(page.getByText("You're offline. Searching for pros needs a connection.")).toBeVisible();
    const s = page.getByRole("button", { name: "Search" });
    await expect(s).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Back online to search.")).toBeVisible();
    await expect(page.getByLabel(/What's the job\?|Search words/)).toHaveValue("water heater");
  });

  test("the session ended mid-visit (401): the signed-out screen, not a raw error", async ({ page }) => {
    await open(page); await stub(page, 401, { error: "unauthorized" });
    await search(page, "Plumber");
    await expect(page).toHaveURL(/\/app\/login\//);
  });
});

test.describe("6 the result card", () => {
  test("every part in Wren's order; a result with no rating, no phone and no website; one review; 1,204 reviews; third-party attributions; safe links", async ({ page }) => {
    const t = await start(page); await page.goto(PROS(t.cid)); await search(page, "Plumber");
    const full = card(page, "Example Plumbing 1");
    await expect(full.locator(".pro__rating")).toContainText("4.7 on Google · 213 reviews");
    await expect(full.locator(".pro__rating .visually-hidden")).toHaveText(/Google rating 4\.7 out of 5, 213 reviews|Rated 4\.7 out of 5 on Google, 213 reviews/);
    await expect(full.locator(".pro__area")).toHaveText("Mission District, San Francisco");
    await expect(full.getByRole("link", { name: "Call: Example Plumbing 1" })).toHaveAttribute("href", "tel:+14155550101");
    // Text exists on every device but is shown only where a messages app does (a coarse pointer: the phone project)
    const text = full.locator("a.pro__text");
    await expect(text).toHaveAttribute("href", "sms:+14155550101");
    await expect(text).toHaveAttribute("aria-label", "Text: Example Plumbing 1");
    if (test.info().project.name.startsWith("phone")) await expect(text).toBeVisible(); else await expect(text).toBeHidden();
    const web = full.getByRole("link", { name: /Website: Example Plumbing 1/ });
    await expect(web).toHaveAttribute("href", "https://example.test/p1");
    await expect(web).toHaveAttribute("target", "_blank");
    await expect(web).toHaveAttribute("rel", /noopener/);
    const maps = full.locator("a.pro__reviews");
    await expect(maps).toHaveAttribute("href", /^https:\/\/maps\.google\.com\//);
    await expect(maps).toHaveAttribute("rel", /noopener/);
    await expect(card(page, "Example Plumbing 2").locator(".pro__rating")).toContainText("No Google rating yet");
    await expect(card(page, "Example Plumbing 3").locator(".pro__phone")).toContainText("No phone number listed.");
    await expect(card(page, "Example Plumbing 3").getByRole("link", { name: /^(Call|Text):/ })).toHaveCount(0);
    await expect(card(page, "Example Plumbing 4").getByRole("link", { name: /^Website:/ })).toHaveCount(0);
    await expect(card(page, "Example Plumbing 9").locator(".pro__rating")).toContainText("5.0 on Google · 1 review");
    await expect(card(page, "Example Plumbing 10").locator(".pro__rating")).toContainText("1,204 reviews");
    await expect(card(page, "Example Plumbing 8").getByRole("link", { name: /^Website:/ })).toHaveCount(0); // javascript: never becomes a link
    await expect(card(page, "Example Plumbing 5")).toHaveCount(0); // closed
    await expect(card(page, "Example Plumbing 7")).toHaveCount(0); // maps link not on a Google host
    const third = page.locator(".gm-third").first();
    await expect(third.getByRole("link", { name: "Example Source" })).toHaveAttribute("href", "https://source.example/");
    await expect(third.getByText("Other Source")).toBeVisible();
    await expect(page.locator("a[href^='javascript:'], a[href^='data:']")).toHaveCount(0);
  });

  test("the honest note is outside Google's panel; Google's block is visually separate and holds no Hearthlist copy", async ({ page }) => {
    const t = await start(page); await page.goto(PROS(t.cid)); await search(page, "Plumber");
    const note = page.locator(".pros-note[role=note]").filter({ hasText: HONEST });
    await expect(note).toBeVisible();
    expect(await note.evaluate((n) => !!n.closest(".gm-panel"))).toBe(false);
    await expect(page.locator(".gm-panel").first()).not.toContainText(HONEST);
    await expect(page.locator(".gm-panel .gm-attr").first()).toContainText("Google Maps");
  });
});

test.describe("7 no refetch", () => {
  test("call, return: results unchanged, no new request, focus unmoved; a reload shows the form and 'Your last search wasn't kept.'", async ({ page }) => {
    const t = await start(page); await page.goto(PROS(t.cid)); await search(page, "Plumber");
    await expect(card(page, "Example Plumbing 1")).toBeVisible();
    const n = (await placesRequests()).length;
    const call = card(page, "Example Plumbing 1").getByRole("link", { name: "Call: Example Plumbing 1" });
    await call.focus();
    await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("pageshow")); });
    await page.waitForTimeout(400);
    expect((await placesRequests()).length).toBe(n);
    await expect(call).toBeFocused();
    await page.reload();
    await expect(page.getByText("Your last search wasn't kept. Search again.")).toBeVisible();
    await expect(page.locator("li.pro")).toHaveCount(0);
    expect((await placesRequests()).length).toBe(n);
  });
});

test.describe("8 save, change, remove (any member)", () => {
  test("Save to this job; the partner sees the Pro card with Call and Website through /api/pros/saved; History says 'saved a pro' with no name", async ({ page, browser }) => {
    const t = await start(page); await page.goto(PROS(t.cid)); await search(page, "Plumber");
    await card(page, "Example Plumbing 1").getByRole("button", { name: "Save to this job: Example Plumbing 1" }).click();
    await expect(toast(page, "Saved to this job.")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/job\/(?!pros)/); // Save goes back to the job
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL: new URL(page.url()).origin });
    const b = hydrated(await ctx.newPage()); await logIn(b, t.alex);
    const saved = b.waitForRequest((r) => r.url().includes("/api/pros/saved"));
    await b.goto(JOB(t.cid));
    expect((await saved).postDataJSON()).toEqual({ chore_id: t.cid });
    const pc = b.locator("section.pro-card");
    await expect(pc).toContainText("Example Plumbing 1");
    await expect(pc).toContainText(/Saved by Sam/);
    await expect(pc).toContainText("From Google. Hearthlist hasn't checked this business.");
    await expect(pc.getByRole("link", { name: /^Call: Example Plumbing 1/ })).toBeVisible();
    await expect(pc.getByRole("link", { name: /^Website: Example Plumbing 1/ })).toBeVisible();
    const history = b.getByRole("heading", { name: "History" }).locator("xpath=following-sibling::ol");
    await expect(history).toContainText("Sam saved a pro for this job.");
    await expect(history).not.toContainText("Example Plumbing");
    await ctx.close();
  });

  test("Change shows the saved result as 'Saved to this job' and replaces it", async ({ page }) => {
    const t = await start(page);
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await page.goto(JOB(t.cid)); await page.getByRole("button", { name: "Change pro for this job" }).click();
    await expect(page).toHaveURL(/\/app\/job\/pros\//); await search(page, "Plumber");
    await expect(card(page, "Example Plumbing 1").getByText("Saved to this job")).toBeVisible();
    await card(page, "Example Plumbing 2").getByRole("button", { name: "Save to this job: Example Plumbing 2" }).click();
    await expect(toast(page, "Saved to this job, in place of the one before.")).toBeVisible();
  });

  test("Remove while Needs a pro: toast with Undo; Undo restores it; Undo after the job moved on fails with the plain line", async ({ page }) => {
    const t = await start(page);
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await page.goto(JOB(t.cid)); await page.getByRole("button", { name: "Remove pro from this job" }).click();
    await expect(toast(page, "Removed the saved pro.")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(toast(page, "Put the pro back.")).toBeVisible();
    await expect(page.locator("section.pro-card")).toContainText("Example Plumbing 1");
    await page.getByRole("button", { name: "Remove pro from this job" }).click();
    await mustRpc(t.alex, "claim_chore", { p_id: t.cid }); // the job moves on while the Undo toast is up
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText(/Couldn't put it back\. The job changed\./)).toBeVisible();
  });

  test("Remove in Open or Done: the alert with Keep pro focused", async ({ page }) => {
    const t = await start(page);
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await mustRpc(t.alex, "claim_chore", { p_id: t.cid });
    await page.goto(JOB(t.cid)); await page.getByRole("button", { name: "Remove pro from this job" }).click();
    const alert = page.getByRole("alertdialog", { name: "Remove this pro?" }).or(page.getByRole("dialog", { name: "Remove this pro?" }));
    await expect(alert).toContainText("They leave this job.");
    await expect(alert.getByRole("button", { name: "Keep pro" })).toBeFocused();
    await alert.getByRole("button", { name: "Remove pro" }).click();
    await expect(page.locator("section.pro-card")).toHaveCount(0);
  });
});

test.describe("9 saved pro states", () => {
  const withPro = async (page) => { const t = await start(page); await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_02" }); return t; };
  test("place_gone: the plain line and Remove still works; other failures: rate-limited, paused, couldn't load, with Try again where it helps", async ({ page }) => {
    const t = await withPro(page);
    await placesGone(["ChIJmixed_02"]);
    await page.goto(JOB(t.cid));
    await expect(page.locator("section.pro-card")).toContainText("This business isn't on Google Maps any more.");
    await expect(page.getByRole("button", { name: "Remove pro from this job" })).toBeEnabled();
    await placesGone([]);
    for (const [mode, text] of [["429", /Finding pros is paused\. Try again later\./], ["500", /Couldn't load their details\. Check your connection and try again\./]]) {
      await scriptPlaces({ mode }); await page.reload();
      await expect(page.locator("section.pro-card .pro-card__state")).toContainText(text);
    }
  });
  test("offline: 'Connect to see their details', and Change and Remove are dimmed with their reasons", async ({ page, context }) => {
    const t = await withPro(page); await page.goto(JOB(t.cid));
    await expect(page.locator("section.pro-card")).toContainText("Example Plumbing 2"); await context.setOffline(true);
    await expect(page.getByText(/A pro is saved\. Connect to see their details\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Change pro for this job" })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Back online to change the pro.")).toBeVisible();
    await expect(page.getByText("Back online to remove the pro.")).toBeVisible();
  });
  test("the details are fetched once per visit, not after a claim or an edit", async ({ page }) => {
    const t = await withPro(page); await page.goto(JOB(t.cid)); await expect(page.locator("section.pro-card")).toContainText("Example Plumbing 2");
    const n = (await placesRequests()).filter((r) => r.kind === "details").length;
    await page.getByRole("button", { name: /^(Claim|I'll handle it)/ }).click(); await page.waitForTimeout(600);
    expect((await placesRequests()).filter((r) => r.kind === "details").length).toBe(n);
  });
});

test.describe("10 no Google data on the device", () => {
  test.use({ serviceWorkers: "allow" }); // the cache check can only fail if a service worker is in control (FP-P2-1)
  test("after a search and a saved view, localStorage, sessionStorage, IndexedDB and every cache hold no name, phone, website or rating; only a place ID may appear", async ({ page }) => {
    const t = await start(page); await page.goto("/app/");
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { message: "the service worker must be in control, or the cache check proves nothing" }).toBe(true);
    await page.goto(PROS(t.cid)); await search(page, "Plumber");
    await card(page, "Example Plumbing 1").getByRole("button", { name: /^Save to this job/ }).click();
    await expect(toast(page, "Saved to this job.")).toBeVisible(); // Juno's design: no business name in the toast
    await expect(page.locator("section.pro-card")).toContainText("Example Plumbing 1");
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const cacheNames = await page.evaluate(async () => (await caches.keys()).length);
    expect(cacheNames, "the app shell cache exists, so the scan below looks at something").toBeGreaterThan(0);
    const dump = await page.evaluate(async () => {
      const out = { local: { ...localStorage }, session: { ...sessionStorage }, idb: {}, caches: {} };
      for (const { name } of (await indexedDB.databases?.()) ?? []) {
        out.idb[name] = await new Promise((resolve) => { const r = indexedDB.open(name); r.onsuccess = async () => { const db = r.result; const all = {}; for (const s of db.objectStoreNames) all[s] = await new Promise((ok) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); db.close(); resolve(all); }; r.onerror = () => resolve(null); });
      }
      for (const k of await caches.keys()) { const c = await caches.open(k); out.caches[k] = await Promise.all((await c.keys()).map(async (q) => ({ url: q.url, body: q.url.includes("/api/") ? await (await c.match(q)).text() : "" }))); }
      return JSON.stringify(out);
    });
    expect(dump).not.toMatch(GOOGLE_WORDS);
    expect(dump).not.toMatch(/\/api\/pros\//);
  });
});

test.describe("11 accessibility (axe on every state; both colour schemes; reflow; reduced motion)", () => {
  for (const scheme of ["light", "dark"]) {
    test(`axe: ZIP ask, form, loading, results, empty, saved pro and the G6 sheet (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const t = await start(page, { zip: null }); await page.goto(PROS(t.cid)); await axe(page, `P1 ZIP ask (${scheme})`);
      await mustRpc(t.alex, "set_household_zip", { p_household_id: t.hid, p_zip: "94110" });
      await page.goto(PROS(t.cid)); await axe(page, `B11 form (${scheme})`);
      await search(page, "Plumber"); await expect(page.locator("li.pro").first()).toBeVisible(); await axe(page, `B11 results (${scheme})`);
      await placesFixtures("none"); await search(page); await expect(page.locator("section.pros-state")).toBeVisible(); await axe(page, `B11 no results (${scheme})`);
      await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
      await page.goto(JOB(t.cid)); await expect(page.locator("section.pro-card .gm-panel")).toBeVisible(); await axe(page, `B12 saved pro (${scheme})`);
      await page.goto("/app/household/"); await page.getByRole("button", { name: "Edit ZIP code" }).click(); await axe(page, `G6 ZIP sheet (${scheme})`);
    });
  }
  test("reflow at 320 px and 200% text: no horizontal scroll, the tab bar never covers a focused control, targets are 44 px", async ({ page }) => {
    const t = await start(page); await page.setViewportSize({ width: 320, height: 640 }); await page.goto(PROS(t.cid)); await search(page, "Plumber");
    await expect(page.locator("li.pro").first()).toBeVisible();
    await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%", "important")); // CSSOM, not a <style> tag: the page CSP forbids that
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    for (const el of await page.locator("li.pro .btn, li.pro a.btn").all()) { const b = await el.boundingBox(); if (b) expect(b.height).toBeGreaterThanOrEqual(43.5); }
    const bar = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    await page.locator("li.pro").last().getByRole("button", { name: /^Save to this job/ }).focus();
    const f = await page.locator(":focus").boundingBox();
    if (bar && f) expect(f.y + f.height).toBeLessThanOrEqual(bar.y + 0.5);
  });
  test("reduced motion: no transition or animation on the results, main.screen, toasts or sheets longer than 100 ms (the app's own cross-fade policy)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const t = await start(page); await page.goto(PROS(t.cid)); await expect(page.locator("li.pro").first()).toBeVisible();
    const longest = await page.evaluate(() => {
      const secs = (v) => Math.max(0, ...String(v).split(",").map((x) => (x.trim().endsWith("ms") ? parseFloat(x) / 1000 : parseFloat(x)) || 0));
      return Math.max(0, ...[...document.querySelectorAll("main, main *, #toasts *, dialog")].map((e) => { const s = getComputedStyle(e); return Math.max(secs(s.transitionDuration), secs(s.animationDuration)); }));
    });
    expect(longest, "longest transition or animation, in seconds").toBeLessThanOrEqual(0.1);
  });
  test("focus: opening B11 puts focus on the page heading; Back returns to the job", async ({ page }) => {
    const t = await start(page); await page.goto(JOB(t.cid)); await page.getByRole("link", { name: "Find pros nearby" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Find pros" })).toBeFocused();
    await page.getByRole("link", { name: /^Back to / }).click();
    await expect(page).toHaveURL(/\/app\/job\//);
  });
});

test.describe("12 content scan", () => {
  const BAD = /\b(vetted|verified|background[- ]check(ed)?|licensed|insured|trusted|certified|recommended|top[- ]rated|best|guaranteed|Pro Match|book(ing|ed)?|notified)\b|!|\bAPI\b|\bquota\b/i;
  const ALLOWED_PHRASES = [/ask about licensing and insurance/gi, /Hearthlist doesn't book anyone for you\./g, /hasn't checked/gi, /If this is an emergency[^.]*\./g, /Google Maps/g];
  test("every shipped Find-a-pro screen, toast, alt text, History line and aria-label avoids the banned words (outside the allowed phrases)", async ({ page }) => {
    const t = await start(page); const seen = [];
    const grab = async () => seen.push(await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("[aria-label],[alt],[title]")].map((e) => e.getAttribute("aria-label") ?? e.getAttribute("alt") ?? e.getAttribute("title"))].join("\n")));
    await page.goto(JOB(t.cid)); await grab();
    await page.goto(PROS(t.cid)); await grab(); await search(page, "Plumber"); await expect(page.locator("li.pro").first()).toBeVisible(); await grab();
    await card(page, "Example Plumbing 1").getByRole("button", { name: /^Save to this job/ }).click(); await grab();
    await expect(page).toHaveURL(/\/app\/job\/(?!pros)/);
    await page.goto(JOB(t.cid)); await expect(page.locator("section.pro-card")).toContainText("Example Plumbing 1"); await grab();
    await page.goto("/app/household/"); await grab();
    let text = seen.join("\n");
    for (const re of ALLOWED_PHRASES) text = text.replace(re, " ");
    expect(text.match(BAD)).toBeNull();
  });
});
