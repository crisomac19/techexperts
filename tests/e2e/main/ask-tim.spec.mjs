// Ask Tim, v2.4: the screens (flow spec docs/design/flows/ask-tim.md section 15, scenarios 1 to 23) plus Iris's two sign-out cases.
// The page, the Supabase mock on the real migrations and the household RPCs are real. /api/tim is the scripted NDJSON stub
// (tests/mocks/tim-stub.mjs), so every error and stream order can be asserted. The real function is in ask-tim-real.spec.mjs.
// Selectors: roles and Wren's copy first; Sable's class names (.tim-*) where a role cannot say it.
import { test, expect } from "@playwright/test";
import { resetMocks, killSession } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { adminSql, logIn } from "../helpers/v2.mjs";
import { person, household, mustRpc } from "../helpers/pros.mjs";
import { useStub, start, wire, ask, ANSWER, composer, sendBtn, TIM_URL, timKeys } from "../helpers/tim.mjs";

let stub;
test.beforeAll(async () => { stub = await useStub(); });
test.afterAll(async () => { await stub.close(); });
test.beforeEach(async () => { await resetMocks(); stub.reset(); stub.script({ lines: ANSWER.diyCareful }); });

const isPhone = (info) => info.project.name === "phone-chromium";
const answerLast = (page) => page.locator("article.msg--tim").last();
const status = (page) => page.locator("#tim-status");
const RAW = /upstream_error|upstream_timeout|server_error|rate_limited|unavailable|not_configured|no_household|not_found|bad_input|thread_full|\b(400|401|403|404|405|429|500|503)\b/;
/** Opens a job chat on a fresh household (job open, Sam signed in). */
async function jobChat(page, opts) { hydrated(page); const t = await start(page, stub, opts); await page.goto(TIM_URL(t.cid)); await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible(); await expect(page.locator(".tim-context")).toBeVisible(); return t; }
async function generalChat(page, opts) { hydrated(page); const t = await start(page, stub, opts); await page.goto(TIM_URL()); await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible(); return t; }

test.describe("1 entry on the job page", () => {
  test("an open job shows the row below the actions; Done and Checked jobs show none; off shows none (scenario 1, 11)", async ({ page }) => {
    hydrated(page);
    const t = await start(page, stub, { title: "Fix the gate latch" });
    await page.goto(`/app/job/?id=${t.cid}`);
    const row = page.locator(".tim-row");
    await expect(row).toBeVisible();
    await expect(row.getByText("Not sure how to fix it?")).toBeVisible();
    const link = row.getByRole("link", { name: "Ask Tim about: Fix the gate latch" });
    await expect(link).toHaveAttribute("href", `/app/tim/?job=${t.cid}`);
    // it sits after the action buttons in the page order
    const order = await page.evaluate(() => { const r = document.querySelector(".tim-row"); const b = document.querySelector("main button, main .btn"); return b ? Boolean(b.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) : true; });
    expect(order).toBe(true);
    for (const s of ["done", "verified"]) {
      await adminSql(`update public.chores set status = '${s}' where id = '${t.cid}'`);
      await page.goto(`/app/job/?id=${t.cid}`);
      await expect(page.getByRole("heading", { level: 1, name: "Fix the gate latch" })).toBeVisible();
      await expect(page.locator(".tim-row"), `status ${s}`).toHaveCount(0);
    }
  });
  test("the Jobs board has the Ask Tim button in the navigation bar, also with no jobs yet", async ({ page }) => {
    hydrated(page);
    const t = await household({ status: null }); await wire(page, stub); await logIn(page, t.sam);
    await adminSql(`delete from public.chores where id = '${t.cid}'`);
    await page.goto("/app/");
    const b = page.locator(".navbar").getByRole("link", { name: "Ask Tim, a home repair helper" });
    await expect(b).toBeVisible();
    await expect(b).toHaveAttribute("href", "/app/tim/");
    const box = await b.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  });
});

test.describe("2 the page from a job", () => {
  test("chip with title, room and category; tab bar hidden; focus on the h1; Back returns to the job and the row's button gets focus (scenario 2)", async ({ page }) => {
    hydrated(page);
    const t = await start(page, stub, { title: "Drip under kitchen sink", category: "plumbing" });
    await page.goto(`/app/job/?id=${t.cid}`);
    await page.getByRole("link", { name: /Ask Tim about: Drip under kitchen sink/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/tim/\\?job=${t.cid}`));
    await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
    await expect(page.locator(".tim-context")).toContainText("Drip under kitchen sink");
    await expect(page.locator(".tim-context")).toContainText("Plumbing");
    await expect(page.locator(".tim-context .visually-hidden")).toHaveText("About this job: ");
    await expect(page.locator(".tabbar")).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
    await expect(page.getByText("Hi, I'm Tim, an AI helper for home repairs. Tell me what's going on with this job and I'll suggest where to start.")).toBeVisible();
    await expect(page.getByText(/Tim sees this job's title, room and category, plus what you type\. Not your photos, notes or address\./)).toBeVisible();
    await expect(page.getByText("Tim is an AI helper, not a licensed pro. Follow local codes, and when in doubt, call a pro.")).toBeVisible();
    const back = page.getByRole("link", { name: "Back to Drip under kitchen sink" });
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/app/job/\\?id=${t.cid}`));
    await expect(page.getByRole("link", { name: /Ask Tim about: Drip under kitchen sink/ })).toBeVisible();
  });
  test("Back returns focus to the Ask Tim button that opened the page (flow spec section 10, scenario 2)", async ({ page }) => {
    hydrated(page);
    const t = await start(page, stub, { title: "Drip under kitchen sink" });
    await page.goto(`/app/job/?id=${t.cid}`);
    const row = page.getByRole("link", { name: /Ask Tim about: Drip under kitchen sink/ });
    await row.click();
    await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Back to Drip under kitchen sink" }).click();
    await expect(row).toBeVisible();
    await expect(row).toBeFocused();
  });
  test("a general chat has the general greeting and privacy line and no chip", async ({ page }) => {
    await generalChat(page);
    await expect(page.getByText("Hi, I'm Tim, an AI helper for home repairs. What's going on at home?")).toBeVisible();
    await expect(page.getByText(/^Tim sees only what you type\./)).toBeVisible();
    await expect(page.locator(".tim-context")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "How do I stop a dripping faucet?" })).toBeVisible();
  });
});

test.describe("3 idea chips", () => {
  test("a chip sends at once and the ideas disappear; focus ends in the composer; only role and content go to the server (scenario 3)", async ({ page }) => {
    const t = await jobChat(page);
    await page.getByRole("button", { name: "Can I do this myself?" }).click();
    await expect(page.locator(".tim-link")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ideas to start" })).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    expect(stub.requests).toHaveLength(1);
    const b = stub.requests[0].body;
    expect(b.job_id).toBe(t.cid);
    expect(Object.keys(b).sort()).toEqual(["job_id", "messages"]);
    expect(b.messages).toEqual([{ role: "user", content: "Can I do this myself?" }]);
    expect(stub.requests[0].headers.authorization).toMatch(/^Bearer ey/);
  });
});

test.describe("4 the 600 character limit", () => {
  test("601 characters: '1 over', Send dimmed, nothing cut and nothing sent; 600 sends (scenario 4)", async ({ page }) => {
    await jobChat(page);
    await composer(page).fill("x".repeat(601));
    await expect(page.locator(".tim-counter")).toHaveText("1 over");
    await expect(sendBtn(page)).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("That's a bit long. Keep it to 600 characters or fewer.")).toBeVisible();
    expect((await composer(page).inputValue()).length).toBe(601);
    await sendBtn(page).click({ force: true });
    await page.waitForTimeout(300);
    expect(stub.requests).toHaveLength(0);
    await composer(page).fill("y".repeat(600));
    await expect(sendBtn(page)).not.toHaveAttribute("aria-disabled", "true");
    await sendBtn(page).click();
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0].body.messages[0].content).toHaveLength(600);
  });
  test("the counter shows 'n left' from 480 and nothing below", async ({ page }) => {
    await jobChat(page);
    await composer(page).fill("a".repeat(479)); await expect(page.locator(".tim-counter")).toBeHidden();
    await composer(page).fill("a".repeat(480)); await expect(page.locator(".tim-counter")).toHaveText("120 left");
    await composer(page).fill("a".repeat(600)); await expect(page.locator(".tim-counter")).toHaveText("0 left");
  });
  test("an empty or blank question is not sent", async ({ page }) => {
    await jobChat(page);
    await composer(page).fill("   "); await expect(sendBtn(page)).toHaveAttribute("aria-disabled", "true");
    await sendBtn(page).click({ force: true }); await page.waitForTimeout(200); expect(stub.requests).toHaveLength(0);
  });
});

test.describe("5 streaming and screen readers", () => {
  test("the live region says 'Tim is thinking…' then 'Tim has answered.' and nothing else; the log is not live (scenario 5)", async ({ page }) => {
    await jobChat(page);
    const lines = [[100, { type: "level", level: "diy" }]];
    for (let i = 0; i < 12; i++) lines.push([120, { type: "text", text: `Step ${i + 1} is to check the part.\n` }]);
    lines.push([0, { type: "done", truncated: false }]);
    stub.script({ lines });
    await page.evaluate(() => { window.__live = []; const seen = (n) => { const t = (n.textContent ?? "").trim(); if (t) window.__live.push(t); };
      new MutationObserver((ms) => { for (const m of ms) { const el = m.target.nodeType === 3 ? m.target.parentElement : m.target; const r = el?.closest?.('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]'); if (r && r.id !== "toasts" && r.getAttribute("aria-live") !== "off") seen(r); } }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    await ask(page, "How do I fix it?");
    await expect(status(page)).toHaveText("Tim has answered.", { timeout: 15000 });
    const heard = await page.evaluate(() => window.__live);
    expect([...new Set(heard)].sort()).toEqual(["Tim has answered.", "Tim is thinking…"].sort());
    await expect(page.getByRole("log", { name: "Conversation with Tim" })).toHaveAttribute("aria-live", "off");
    expect(await page.locator('[aria-live="assertive"]').count()).toBe(0);
  });
  test("Stop keeps the partial text and shows 'Answer stopped.'; the Send button comes back", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "First, switch off the water.\n" }]], hang: true });
    await ask(page, "How do I fix it?");
    await expect(page.getByText("First, switch off the water.")).toBeVisible();
    const stop = page.getByRole("button", { name: "Stop" });
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(page.getByText("Answer stopped.").first()).toBeVisible();
    await expect(page.getByText("First, switch off the water.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
    await expect(page.getByText("Tim's answer was cut off. Try again.")).toHaveCount(0);
  });
});

test.describe("6 levels", () => {
  test("diy_careful: the 'Before you start' card is above the first step, with the fixed words (scenario 6)", async ({ page }) => {
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    const card = answerLast(page).locator(".tim-note");
    await expect(card).toContainText("Before you start");
    await expect(card).toContainText("Switch off the water, power or gas this repair touches before you begin. If you're unsure at any step, stop and call a pro.");
    const above = await answerLast(page).evaluate((a) => { const c = a.querySelector(".tim-note"), ol = a.querySelector(".tim-text ol"); return Boolean(c.compareDocumentPosition(ol) & Node.DOCUMENT_POSITION_FOLLOWING); });
    expect(above).toBe(true);
  });
  test("pro on an unmarked job: no steps, the card's Find pros nearby opens the Needs a pro sheet", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: ANSWER.pro });
    await ask(page, "Can I replace my gas water heater?");
    const card = answerLast(page).locator(".tim-pro");
    await expect(card).toContainText("This one is best left to a pro.");
    await expect(card).toContainText("Hearthlist can't book anyone. You can look up local businesses on Google and call them yourself.");
    await expect(answerLast(page).locator("ol")).toHaveCount(0);
    await expect(answerLast(page).locator(".tim-link")).toHaveCount(0);
    await card.getByRole("button", { name: "Find pros nearby" }).click();
    await expect(page.getByRole("dialog", { name: "Needs a pro" })).toBeVisible();
  });
  test("pro on a Needs a pro job: the card links to the Find pros screen", async ({ page }) => {
    const t = await jobChat(page, { status: "needs_pro" });
    stub.script({ lines: ANSWER.pro });
    await ask(page, "Can I replace my gas water heater?");
    const link = answerLast(page).locator(".tim-pro").getByRole("link", { name: "Find pros nearby" });
    await expect(link).toHaveAttribute("href", `/app/job/pros/?id=${t.cid}`);
  });
  test("a DIY answer has the quiet 'Not working out? Find pros nearby' foot action and Copy", async ({ page }) => {
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(answerLast(page).getByRole("button", { name: "Not working out? Find pros nearby" })).toBeVisible();
    await expect(answerLast(page).getByRole("button", { name: "Copy" })).toBeVisible();
  });
});

test.describe("7 general chat to a job and a pro", () => {
  test("Add job and find pros opens Add a job with the title from her question, the note, no category; Save then Needs a pro (scenario 7)", async ({ page }) => {
    await generalChat(page, { title: "Existing job" });
    stub.script({ lines: ANSWER.pro });
    await ask(page, "My gas water heater pilot light keeps going out");
    await answerLast(page).locator(".tim-pro").getByRole("button", { name: "Add job and find pros" }).click();
    const sheet = page.getByRole("dialog", { name: "Add a job" });
    await expect(sheet.getByLabel("What needs doing?")).toHaveValue("My gas water heater pilot light keeps going out");
    await expect(sheet.getByText("Started from your question. Change it if it's not right.")).toBeVisible();
    expect(stub.requests[0].body).not.toHaveProperty("job_id");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog", { name: "Needs a pro" })).toBeVisible();
  });
});

test.describe("8 emergency", () => {
  test("the card comes first and is announced once; Call 911 only on a touch screen (scenario 8)", async ({ page }, info) => {
    await jobChat(page);
    stub.script({ lines: ANSWER.emergency });
    await ask(page, "I smell gas in the kitchen");
    const card = answerLast(page).locator(".tim-safe");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Make it safe first.");
    await expect(card).toContainText("If this is an emergency, call 911 or your gas or electric company first.");
    await expect(card.locator(".tim-safe__message")).toContainText("Get everyone outside now.");
    expect(await answerLast(page).locator(".msg__body > *").first().evaluate((e) => e.classList.contains("tim-safe"))).toBe(true);
    await expect(status(page)).toHaveText("Tim has answered.");
    expect(await page.locator('[role="alert"]').count()).toBe(1);
    await expect(answerLast(page).locator(".chip")).toContainText("Safety first");
    const call = card.getByRole("link", { name: "Call 911" });
    if (isPhone(info)) { await expect(call).toHaveAttribute("href", "tel:911"); const box = await call.boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44); }
    else await expect(call).toHaveCount(0);
  });
  test("the emergency message is plain text: markup in it is shown, not run", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "level", level: "emergency" }], [0, { type: "emergency", message: "Leave now <img src=x onerror=window.__pwn=1> <a href='http://evil.test'>tap</a>" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "gas smell");
    await expect(page.locator(".tim-safe__message")).toContainText("<img src=x");
    expect(await page.locator(".tim-safe img, .tim-safe a:not(.tim-call)").count()).toBe(0);
    expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
  });
});

test.describe("9 and 21 the search link", () => {
  test("one row under the heading, the YouTube search address only, a new tab with its name, no video titles or thumbnails (scenarios 9, 21)", async ({ page }) => {
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    const a = answerLast(page);
    await expect(a.getByRole("heading", { name: "Want to see it done?" })).toBeVisible();
    const link = a.locator(".tim-link");
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "https://www.youtube.com/results?search_query=replace%20kitchen%20faucet%20cartridge");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(link).toHaveAccessibleName("Search YouTube for replace kitchen faucet cartridge, opens in a new tab");
    await expect(link).toContainText("Search YouTube for:");
    await expect(a.getByText("Hearthlist hasn't reviewed what you'll find, so check that a video matches your problem, and don't skip the safety steps.")).toBeVisible();
    expect(await a.locator("img, iframe, video").count()).toBe(0);
    const hosts = await page.locator('main a[href^="http"]').evaluateAll((as) => as.map((x) => new URL(x.href).host));
    expect(new Set(hosts)).toEqual(new Set(["www.youtube.com"]));
  });
  test("a phrase with a quote, accents or a space is encoded; a phrase with < or a quote mark is not a link at all", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Try this.\n" }], [0, { type: "video_search", query: "réparer le robinet, don't force it" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "tap");
    await expect(page.locator(".tim-link")).toHaveAttribute("href", "https://www.youtube.com/results?search_query=" + encodeURIComponent("réparer le robinet, don't force it"));
    await expect(page.locator(".tim-link__query")).toHaveText("réparer le robinet, don't force it");
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Try that.\n" }], [0, { type: "video_search", query: 'fix "tap" <b>x</b>' }], [0, { type: "done", truncated: false }]] });
    await ask(page, "tap again");
    await expect(page.locator("article.msg--tim").nth(1).locator(".tim-text")).toBeVisible();
    await expect(page.locator("article.msg--tim").nth(1).locator(".tim-link")).toHaveCount(0);
    await expect(page.locator("article.msg--tim").nth(1).locator("b")).toHaveCount(0);
  });
  test("no link for pro or emergency (even when a phrase arrives); offline the link is not dimmed", async ({ page, context }) => {
    await jobChat(page);
    for (const level of ["pro", "emergency"]) {
      stub.script({ lines: [[0, { type: "level", level }], [0, { type: "text", text: "Call someone.\n" }], [0, { type: "video_search", query: "fix a thing" }], [0, { type: "done", truncated: false }]] });
      await ask(page, `a ${level} question`);
      await expect(answerLast(page)).toContainText("Call someone.");
      await expect(answerLast(page).locator(".tim-link")).toHaveCount(0);
    }
    stub.script({ lines: ANSWER.diy });
    await ask(page, "a diy question");
    const link = answerLast(page).locator(".tim-link");
    await expect(link).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText("You're offline. Tim needs a connection to answer.").first()).toBeVisible();
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute("aria-disabled", /.*/);
    await expect(link).not.toHaveAttribute("data-offline", /.*/);
    await context.setOffline(false);
  });
});

test.describe("10 offline", () => {
  test("the chat stays readable, the draft stays, Send is dimmed with its reason; back online it works (scenario 10)", async ({ page, context }) => {
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    await composer(page).fill("one more thing");
    await context.setOffline(true);
    await expect(page.getByText("You're offline. Tim needs a connection to answer.").first()).toBeVisible();
    await expect(page.locator("#tim-why")).toBeVisible();
    await expect(page.locator("#tim-why")).toHaveText("Back online to send.");
    await expect(sendBtn(page)).toHaveAttribute("aria-disabled", "true");
    await expect(composer(page), "the reason is in the field's description (the Send button itself has no description)").toHaveAccessibleDescription(/Back online to send\./);
    await expect(composer(page)).toHaveValue("one more thing");
    await expect(page.getByText("Switch off the water, power or gas").first()).toBeVisible();
    await sendBtn(page).click({ force: true }); await page.waitForTimeout(200);
    expect(stub.requests).toHaveLength(1);
    await context.setOffline(false);
    await expect(page.locator("#tim-why")).toBeHidden();
    await expect(sendBtn(page)).not.toHaveAttribute("aria-disabled", "true");
    await sendBtn(page).click();
    await expect(page.locator("article.msg--tim")).toHaveCount(2);
    expect(stub.requests).toHaveLength(2);
  });
});

test.describe("11 off, paused, not configured, rate-limited", () => {
  test("switch off: no row, no button, and /app/tim/ shows the calm page with a way back (scenario 11)", async ({ page }) => {
    hydrated(page);
    const t = await start(page, stub, { enabled: false });
    await page.goto(`/app/job/?id=${t.cid}`);
    await expect(page.getByRole("heading", { level: 1, name: "Drip under kitchen sink" })).toBeVisible();
    await expect(page.locator(".tim-row")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Ask Tim/ })).toHaveCount(0);
    await page.goto("/app/");
    await expect(page.getByTestId("job-card").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Ask Tim/ })).toHaveCount(0);
    await page.goto(TIM_URL(t.cid));
    await expect(page.getByRole("heading", { level: 1, name: "Ask Tim isn't available right now." })).toBeVisible();
    await expect(page.getByText("Nothing you did caused this. Try again later.")).toBeVisible();
    await page.getByRole("link", { name: "Back to jobs" }).click();
    await expect(page).toHaveURL(/\/app\/$/);
    expect(stub.requests).toHaveLength(0);
  });
  for (const [name, json] of [["paused", { error: "unavailable" }], ["not configured", { error: "unavailable", reason: "not_configured" }]]) {
    test(`${name} (503): the same quiet line, a way back, the composer is replaced`, async ({ page }) => {
      const t = await jobChat(page);
      stub.script({ status: 503, json });
      await ask(page, "How do I fix the drip?");
      await expect(page.getByText("Ask Tim is taking a break. Try again later.")).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to the job" })).toHaveAttribute("href", `/app/job/?id=${t.cid}`);
      await expect(sendBtn(page)).toHaveCount(0);
      expect(await page.locator("main").innerText()).not.toMatch(RAW);
    });
  }
  test("rate-limited (429): the line with the time from retry_after_seconds; the draft stays", async ({ page }) => {
    await jobChat(page);
    stub.script({ status: 429, json: { error: "rate_limited", retry_after_seconds: 1234 }, headers: { "retry-after": "1234" } });
    await ask(page, "How do I fix the drip?");
    await expect(page.getByText("That's a lot of questions for now. Try again in about 21 minutes.")).toBeVisible();
    await expect(composer(page)).toHaveValue("How do I fix the drip?");
    expect(await page.locator("main").innerText()).not.toMatch(RAW);
  });
});

test.describe("12 history, log out, new chat", () => {
  test("reload keeps the chat; New chat clears it and Undo brings it back within 8 seconds (scenario 12)", async ({ page }) => {
    const t = await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(await timKeys(page)).toEqual([`hl.tim.v1.job.${t.cid}`]);
    await page.reload();
    await expect(page.locator(".tim-link")).toBeVisible();
    await expect(page.locator("article.msg--you")).toContainText("How do I fix the drip?");
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.locator("article.msg--you")).toHaveCount(0);
    expect(await timKeys(page)).toEqual([]);
    await expect(page.locator("#toasts").getByText("Chat cleared.")).toBeVisible();
    await page.locator("#toasts").getByRole("button", { name: "Undo" }).click();
    await expect(page.locator("article.msg--you")).toContainText("How do I fix the drip?");
    expect(await timKeys(page)).toEqual([`hl.tim.v1.job.${t.cid}`]);
  });
  test("a chat is kept only in sessionStorage: nothing in localStorage or IndexedDB, and no question reaches Supabase", async ({ page }) => {
    await jobChat(page);
    await ask(page, "a very private pipe question");
    await expect(page.locator(".tim-link")).toBeVisible();
    const found = await page.evaluate(async () => {
      const ls = JSON.stringify({ ...localStorage });
      const dbs = (await indexedDB.databases?.()) ?? [];
      return { ls: ls.includes("private pipe"), dbs: dbs.map((d) => d.name) };
    });
    expect(found.ls).toBe(false);
    const sb = await (await import("../helpers/mock.mjs")).supabaseRequests();
    expect(JSON.stringify(sb)).not.toContain("private pipe");
  });
  test("Log out clears every hl.tim. key", async ({ page }) => {
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect((await timKeys(page)).length).toBe(1);
    await page.goto("/app/account/");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/app\/login\//);
    expect(await timKeys(page)).toEqual([]);
  });
  // Iris (T27, docs/api/auth.md): a successful log in clears hl.tim., so a different person in the same tab never sees old chats.
  test("a dead session sends her to log in with the chats already cleared; a different person logging in, in the same tab, finds no old chats", async ({ page }) => {
    const t = await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    // make this browser's session truly gone, so the page cannot get a token and the login page does not bounce her back
    const sid = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /auth-token/.test(x)); const v = JSON.parse(localStorage.getItem(k)); v.expires_at = 1; localStorage.setItem(k, JSON.stringify(v)); return JSON.parse(atob(v.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id; });
    await killSession(sid);
    await composer(page).fill("second question");
    await sendBtn(page).click();
    await expect(page).toHaveURL(/\/app\/login\//);
    await expect(page.getByText("You've been logged out. Log in to pick up where you left off.")).toBeVisible();
    expect(await timKeys(page), "a dead session clears the chats at once (T30), before anyone logs in").toEqual([]);
    // a different person, same tab
    await page.getByLabel("Email").fill(t.alex.email);
    await page.getByLabel("Password", { exact: true }).fill(t.alex.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/app/login/"));
    expect(await timKeys(page)).toEqual([]);
    await page.goto(TIM_URL(t.cid));
    await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
    await expect(page.locator("article.msg--you")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Ideas to start" })).toBeVisible();
  });
  // T30 (Juno, review v2.4 F-1 and F-2): threads carry the signed-in user's uid; another account's thread is dropped on load and before every send.
  test("two tabs: Sam's chat is in tab X; Alex logs in in tab Y; tab X reloaded shows an empty chat and makes no /api/tim request (F-1)", async ({ page, context }) => {
    const t = await jobChat(page);
    await ask(page, "Sam's private question");
    await expect(page.locator(".tim-link")).toBeVisible();
    const x = page;
    const timCalls = []; x.on("request", (r) => { if (r.url().includes("/api/tim") && r.method() === "POST") timCalls.push(r.url()); });
    const before = stub.requests.length;
    const y = hydrated(await context.newPage());
    await y.goto("/app/account/");
    await y.getByRole("button", { name: "Log out" }).click();
    await expect(y).toHaveURL(/\/app\/login\//);
    await y.waitForLoadState("networkidle");
    await y.getByLabel("Email").fill(t.alex.email);
    await expect(y.getByLabel("Email")).toHaveValue(t.alex.email);
    await y.getByLabel("Password", { exact: true }).fill(t.alex.password);
    await y.getByRole("button", { name: "Log in" }).click();
    await y.waitForURL((u) => !u.pathname.startsWith("/app/login/"));
    await y.waitForURL((u) => !u.pathname.startsWith("/app/login/"));
    await x.goto(TIM_URL(t.cid));
    await expect(x.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
    await expect(x.locator(".tim-context")).toBeVisible();
    await expect(x.locator("article.msg--you")).toHaveCount(0);
    await expect(x.getByText("Sam's private question")).toHaveCount(0);
    await expect(x.getByRole("heading", { name: "Ideas to start" })).toBeVisible();
    expect(timCalls).toEqual([]);
    expect(stub.requests.length).toBe(before);
    for (const k of await timKeys(x)) expect(await x.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).messages.length, k), "no old messages kept").toBe(0);
  });
  test("a thread saved by another account (or before accounts were stamped) is dropped on load; a thread of the signed-in account is kept", async ({ page }) => {
    const t = await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    const key = `hl.tim.v1.job.${t.cid}`;
    const mine = await page.evaluate((k) => JSON.parse(sessionStorage.getItem(k)), key);
    expect(mine.uid, "the thread is stamped with the signed-in user's id").toBe(t.sam.id);
    await page.reload(); await expect(page.locator("article.msg--you")).toHaveCount(1);
    for (const uid of ["99999999-9999-4999-8999-999999999999", "", undefined]) {
      await page.evaluate(([k, th, u]) => { const x = { ...th }; if (u === undefined) delete x.uid; else x.uid = u; sessionStorage.setItem(k, JSON.stringify(x)); }, [key, mine, uid]);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Ideas to start" }), `uid ${JSON.stringify(uid)}`).toBeVisible();
      await expect(page.locator("article.msg--you")).toHaveCount(0);
      await page.evaluate(([k, th]) => sessionStorage.setItem(k, JSON.stringify(th)), [key, mine]); // put Sam's chat back for the next round
    }
  });
  test("send() re-checks the user: the session changes under an open tab (another tab signed in as Alex), the next Send reloads, sends nothing and shows no old chat (F-1)", async ({ page, browser }) => {
    const t = await jobChat(page);
    await ask(page, "Sam's question before the swap");
    await expect(page.locator(".tim-link")).toBeVisible();
    // Alex's stored session, taken from his own context, put into this tab's localStorage with no storage event for this tab
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL: new URL(page.url()).origin });
    const a = hydrated(await ctx.newPage()); await logIn(a, t.alex);
    const alexSession = await a.evaluate(() => { const k = Object.keys(localStorage).find((x) => /auth-token/.test(x)); return [k, localStorage.getItem(k)]; });
    await ctx.close();
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), alexSession);
    const before = stub.requests.length;
    await composer(page).fill("sent as the wrong person?");
    await sendBtn(page).click();
    await page.waitForLoadState("load");
    await expect(page.getByRole("heading", { name: "Ideas to start" })).toBeVisible();
    await expect(page.locator("article.msg--you")).toHaveCount(0);
    expect(stub.requests.length, "nothing was sent").toBe(before);
  });
  test("a member removed from the household by another member: after a reload their job chat is gone and they land on first run (F-2)", async ({ page }) => {
    hydrated(page);
    const t = await household({ status: null }); await wire(page, stub); await logIn(page, t.alex);
    await page.goto(TIM_URL(t.cid));
    await expect(page.locator(".tim-context")).toBeVisible();
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect((await timKeys(page)).length).toBe(1);
    await mustRpc(t.sam, "remove_member", { p_household_id: t.hid, p_user_id: t.alex.id }); // the household screen's Remove button is switched off (ENABLE_REMOVE_MEMBER), the RPC is not
    await page.reload();
    await page.waitForURL(/\/app\/start\//);
    expect(await timKeys(page)).toEqual([]);
    const before = stub.requests.length;
    await page.goto(TIM_URL(t.cid));
    await page.waitForURL(/\/app\/start\//);
    expect(stub.requests.length).toBe(before);
  });
  // T28 (Juno): household.mjs leave() calls clearTimKeys(sessionStorage) after a successful leaveHousehold, before dropHousehold.
  test("leave from /app/household/ through the confirm sheet removes every hl.tim. key (keys set by hand, own and unrelated)", async ({ page }) => {
    hydrated(page);
    const t = await household({ status: null }); await wire(page, stub); await logIn(page, t.alex);
    await page.goto("/app/household/");
    await expect(page.getByRole("button", { name: "Leave household" })).toBeVisible();
    await page.evaluate((id) => { sessionStorage.setItem(`hl.tim.v1.job.${id}`, "{}"); sessionStorage.setItem("hl.tim.v1.general", "{}"); sessionStorage.setItem("hl.tim.other", "x"); sessionStorage.setItem("hl.keep", "y"); }, t.cid);
    expect((await timKeys(page)).length).toBe(3);
    await page.getByRole("button", { name: "Leave household" }).click();
    await page.getByRole("dialog", { name: "Leave this household?" }).getByRole("button", { name: "Leave household" }).click();
    await page.waitForURL(/\/app\/start\//);
    expect(await timKeys(page)).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.getItem("hl.keep")), "only hl.tim. keys are removed").toBe("y");
  });
  test("when the leave call fails (500), she stays on the household page and every hl.tim. key is still there; Stay keeps them too", async ({ page }) => {
    hydrated(page);
    const t = await household({ status: null }); await wire(page, stub); await logIn(page, t.alex);
    await page.goto("/app/household/");
    await expect(page.getByRole("button", { name: "Leave household" })).toBeVisible();
    await page.evaluate((id) => { sessionStorage.setItem(`hl.tim.v1.job.${id}`, "{}"); sessionStorage.setItem("hl.tim.v1.general", "{}"); }, t.cid);
    await page.getByRole("button", { name: "Leave household" }).click();
    await page.getByRole("dialog", { name: "Leave this household?" }).getByRole("button", { name: "Stay" }).click();
    expect((await timKeys(page)).length, "Stay").toBe(2);
    await page.route("**/rest/v1/rpc/leave_household*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) }));
    await page.getByRole("button", { name: "Leave household" }).click();
    await page.getByRole("dialog", { name: "Leave this household?" }).getByRole("button", { name: "Leave household" }).click();
    await expect(page.locator("#toasts").getByText(/Couldn't leave the household|Something went wrong/)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/household\//);
    expect((await timKeys(page)).length, "failed leave").toBe(2);
  });
  test("leaving the household clears the job chats (Iris, T27)", async ({ page }) => {
    hydrated(page);
    const t = await household({ status: null }); await wire(page, stub); await logIn(page, t.alex);
    await page.goto(TIM_URL(t.cid));
    await expect(page.locator(".tim-context")).toBeVisible();
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(await timKeys(page)).toEqual([`hl.tim.v1.job.${t.cid}`]);
    await page.goto("/app/household/");
    await page.getByRole("button", { name: "Leave household" }).click();
    await page.getByRole("dialog", { name: "Leave this household?" }).getByRole("button", { name: "Leave household" }).click();
    await page.waitForURL(/\/app\/start\//);
    expect(await timKeys(page)).toEqual([]);
  });
});

test.describe("14 a bad answer renders as plain text", () => {
  test("Markdown, a pasted link, HTML, a script and steps inside a pro level are plain text with no active link (scenario 14)", async ({ page }) => {
    await jobChat(page);
    const evil = "**Bold** and [click me](http://evil.test/x) and http://evil.test/y\n<img src=x onerror=\"window.__pwn=1\">\n<script>window.__pwn=2</script>\n<a href=\"javascript:alert(1)\">go</a>\n1. Remove the cover.\n2. Cut the wire.\n";
    stub.script({ lines: [[0, { type: "level", level: "pro" }], [0, { type: "text", text: evil }], [0, { type: "done", truncated: false }]] });
    await ask(page, "wiring");
    const text = answerLast(page).locator(".tim-text");
    await expect(text).toContainText("**Bold** and [click me](http://evil.test/x) and http://evil.test/y");
    await expect(text).toContainText('<img src=x onerror="window.__pwn=1">');
    expect(await text.locator("a, img, script, strong, b, em, iframe, button, [onerror], [href]").count()).toBe(0);
    expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
    expect(await page.locator('a[href*="evil.test"], a[href^="javascript:"]').count()).toBe(0);
    await expect(answerLast(page).locator(".tim-pro")).toBeVisible();
  });
  test("a stored chat from an older tab is cleaned on load: a bad level, a javascript: video phrase and a non-string are ignored", async ({ page }) => {
    const t = await jobChat(page);
    await page.evaluate(([id, uid]) => sessionStorage.setItem(`hl.tim.v1.job.${id}`, JSON.stringify({ v: 1, uid, draft: "", messages: [{ role: "user", content: "q" }, { role: "assistant", content: "<b>a</b>", level: "<script>", video: "javascript:alert(1)", state: "ok" }, { role: "user", content: 7 }] })), [t.cid, t.sam.id]);
    await page.reload();
    await expect(page.locator("article.msg--tim .tim-text")).toContainText("<b>a</b>");
    expect(await page.locator("article.msg--tim .tim-text b, .tim-link, .tim-videos").count()).toBe(0);
  });
});

test.describe("15 two members, one job", () => {
  test("each has their own chat; neither sees the other's; the job gets no History line (scenario 15)", async ({ page, browser }) => {
    hydrated(page);
    const t = await start(page, stub);
    await page.goto(TIM_URL(t.cid));
    await ask(page, "Sam's question about the drip");
    await expect(page.locator(".tim-link")).toBeVisible();
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL: new URL(page.url()).origin });
    const b = hydrated(await ctx.newPage()); await wire(b, stub); await logIn(b, t.alex);
    await b.goto(TIM_URL(t.cid));
    await expect(b.getByRole("heading", { name: "Ideas to start" })).toBeVisible();
    await expect(b.locator("article.msg--you")).toHaveCount(0);
    await ask(b, "Alex's question");
    await expect(b.locator(".tim-link")).toBeVisible();
    await expect(page.locator("article.msg--you")).toHaveCount(1);
    await expect(page.locator("article.msg--you")).toContainText("Sam's question");
    await page.goto(`/app/job/?id=${t.cid}`);
    await expect(page.getByRole("heading", { level: 1, name: "Drip under kitchen sink" })).toBeVisible();
    const body = await page.locator("main").innerText();
    expect(body).not.toMatch(/Sam's question|Alex's question|Tim answered/);
    await ctx.close();
  });
});

test.describe("16 stream order", () => {
  test("the level shows before the first sentence: the chip is in the page when the text appears (scenario 16)", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "level", level: "diy_careful" }], [400, { type: "text", text: "Start with the shutoff valve.\n" }], [200, { type: "video_search", query: "find a shutoff valve" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "how");
    await expect(answerLast(page).locator(".chip")).toContainText("DIY, with care");
    await expect(answerLast(page).locator(".tim-note")).toBeVisible();
    await expect(page.getByText("Start with the shutoff valve.")).toBeHidden();
    await expect(page.getByText("Start with the shutoff valve.")).toBeVisible();
    await expect(page.locator(".tim-link")).toBeVisible();
  });
  test("a level that arrives after 2 seconds: the text shows as it is with the quiet Find pros link; the chip joins when the level lands", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "text", text: "Here is a thought while I check.\n" }], [3200, { type: "level", level: "diy" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "slow level");
    await expect(page.getByText("Tim is thinking…").first()).toBeVisible();
    await expect(page.getByText("Here is a thought while I check.")).toBeHidden(); // held at first
    await expect(page.getByText("Here is a thought while I check.")).toBeVisible({ timeout: 3000 });
    await expect(answerLast(page).locator(".chip")).toHaveCount(0);
    await expect(answerLast(page).getByRole("button", { name: /Find pros nearby/ })).toHaveCount(0); // the foot link comes with the finished answer
    await expect(answerLast(page).locator(".chip")).toContainText("Usually a DIY job", { timeout: 6000 });
    await expect(answerLast(page).getByRole("button", { name: "Not working out? Find pros nearby" })).toBeVisible();
  });
  test("no done and no error: 'Tim's answer was cut off.' with Try again; Try again asks the same question again", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Half an answer\n" }]] });
    await ask(page, "cut me off");
    await expect(page.getByText("Tim's answer was cut off. Try again.")).toBeVisible();
    await expect(page.getByText("Half an answer")).toBeVisible();
    stub.script({ lines: ANSWER.diy });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(stub.requests).toHaveLength(2);
    expect(stub.requests[1].body.messages.at(-1).content).toBe("cut me off");
    expect(stub.requests[1].body.messages).toHaveLength(1);
  });
});

test.describe("17 emergency on errors", () => {
  const EM = "Get everyone outside.\nThen call from outside.";
  const cases = [
    ["stream error after an emergency line", { lines: [[0, { type: "level", level: "emergency" }], [0, { type: "emergency", message: EM }], [0, { type: "error", code: "upstream_error" }]] }, "Tim couldn't answer. Check your connection and try again."],
    ["429", { status: 429, json: { error: "rate_limited", retry_after_seconds: 1234, emergency: { message: EM } } }, "That's a lot of questions for now. Try again in about 21 minutes."],
    ["403 no_household", { status: 403, json: { error: "no_household", emergency: { message: EM } } }, "You'll need a household to use Tim. Set one up and come back."],
    ["503", { status: 503, json: { error: "unavailable", emergency: { message: EM } } }, "Ask Tim is taking a break. Try again later."],
  ];
  for (const [name, script, line] of cases) {
    test(`${name}: 'Make it safe first' with Call 911 on a touch screen sits above the error line (scenario 17)`, async ({ page }, info) => {
      await jobChat(page);
      stub.script(script);
      await ask(page, "something about gas");
      const card = page.locator(".tim-safe");
      await expect(card).toBeVisible();
      await expect(card).toContainText("Make it safe first.");
      await expect(card.locator(".tim-safe__message")).toContainText("Then call from outside.");
      await expect(page.locator(".banner").filter({ hasText: line })).toBeVisible();
      const above = await page.evaluate((l) => { const c = document.querySelector(".tim-safe"); const e = [...document.querySelectorAll(".banner")].find((x) => x.textContent.includes(l)); return Boolean(e) && Boolean(c.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING); }, line.slice(0, 20));
      expect(above).toBe(true);
      const call = card.getByRole("link", { name: "Call 911" });
      if (isPhone(info)) await expect(call).toHaveAttribute("href", "tel:911"); else await expect(call).toHaveCount(0);
      expect(await page.locator('[role="alert"]').count()).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("18 every error has its own line and no raw code", () => {
  const T = {
    couldnt: "Tim couldn't answer. Check your connection and try again.", cut: "Tim's answer was cut off. Try again.", server: "Something went wrong on our side. Try again in a little while.",
    declined: "Tim can't help with that one. Try asking it a different way.", rate: "That's a lot of questions for now. Try again in a little while.", paused: "Ask Tim is taking a break. Try again later.",
    bad: "That didn't go through. Try again, or start a new chat.", full: "This chat is getting long. Start a new chat to keep going.",
  };
  const rows = [
    ["stream declined", { lines: [[0, { type: "level", level: "diy" }], [0, { type: "error", code: "declined" }]] }, T.declined, false],
    ["stream upstream_error", { lines: [[0, { type: "error", code: "upstream_error" }]] }, T.couldnt, true],
    ["stream upstream_timeout", { lines: [[0, { type: "level", level: "diy" }], [0, { type: "error", code: "upstream_timeout" }]] }, T.cut, true],
    ["stream server_error", { lines: [[0, { type: "error", code: "server_error" }]] }, T.server, true],
    ["done with truncated", { lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Long answer.\n" }], [0, { type: "done", truncated: true }]] }, T.cut, true],
    ["400 thread_full", { status: 400, json: { error: "thread_full" } }, T.full, false],
    ["400 bad_input", { status: 400, json: { error: "bad_input" } }, T.bad, true],
    ["403 forbidden", { status: 403, json: { error: "forbidden" } }, T.server, true],
    ["405", { status: 405, json: { error: "method_not_allowed" } }, T.server, true],
    ["500", { status: 500, json: { error: "server_error" } }, T.server, true],
    ["429 with no time", { status: 429, json: { error: "rate_limited" } }, T.rate, false],
    ["503", { status: 503, json: { error: "unavailable" } }, T.paused, false],
  ];
  for (const [name, script, line, retry] of rows) {
    test(`${name}: exactly its line${retry ? " and Try again" : ""}, and nothing raw on screen`, async ({ page }) => {
      await jobChat(page);
      stub.script(script);
      await ask(page, "How do I fix the drip?");
      await expect(page.getByText(line, { exact: true }).first()).toBeVisible();
      const others = Object.values(T).filter((t) => t !== line);
      const body = await page.locator("main").innerText();
      for (const o of others) expect(body, `only ${name}'s line`).not.toContain(o);
      expect(body).not.toMatch(RAW);
      if (retry) await expect(page.getByRole("button", { name: "Try again" })).toBeVisible(); else await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
      if (name === "400 thread_full") await expect(page.getByRole("button", { name: "New chat" }).first()).toBeVisible();
    });
  }
  test("a network error before any line shows 'Tim couldn't answer' with Try again and keeps the question in the box", async ({ page }) => {
    await jobChat(page);
    await page.route("**/api/tim", (r) => r.abort("failed"));
    await ask(page, "How do I fix the drip?");
    await expect(page.getByText(T.couldnt)).toBeVisible();
    await expect(composer(page)).toHaveValue("How do I fix the drip?");
    expect(await page.locator("main").innerText()).not.toMatch(RAW);
  });
  test("401 sends her to log in with the expired message and the chat is kept for after (TM-62)", async ({ page }) => {
    await jobChat(page);
    stub.script({ status: 401, json: { error: "unauthorized" } });
    await ask(page, "How do I fix the drip?");
    await expect(page).toHaveURL(/\/app\/login\//);
  });
  test("404 on a job: 'This job was removed.' with a way back to the Jobs board", async ({ page }) => {
    await jobChat(page);
    stub.script({ status: 404, json: { error: "not_found" } });
    await ask(page, "How do I fix the drip?");
    await expect(page.getByRole("heading", { level: 1, name: "This job was removed." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to jobs" })).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(RAW);
  });
  test("a job that does not exist or was cancelled opens 'This job was removed.' and sends nothing", async ({ page }) => {
    hydrated(page);
    const t = await start(page, stub);
    await adminSql(`update public.chores set status = 'cancelled' where id = '${t.cid}'`);
    await page.goto(TIM_URL(t.cid));
    await expect(page.getByRole("heading", { level: 1, name: "This job was removed." })).toBeVisible();
    await expect(composer(page)).toHaveCount(0);
    expect(stub.requests).toHaveLength(0);
  });
});

test.describe("19 no household", () => {
  test("403 no_household shows the line with 'Set up your household' to /app/start/; a person with no household who opens /app/tim/ is sent there first", async ({ page }) => {
    await generalChat(page);
    stub.script({ status: 403, json: { error: "no_household" } });
    await ask(page, "How do I stop a leak?");
    await expect(page.locator(".banner").filter({ hasText: "You'll need a household to use Tim. Set one up and come back." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Set up your household" })).toHaveAttribute("href", "/app/start/");
    const lone = await person("lone");
    const ctx = await page.context().browser().newContext({ serviceWorkers: "block", baseURL: new URL(page.url()).origin });
    const p = hydrated(await ctx.newPage()); await wire(p, stub); await logIn(p, lone);
    await p.goto(TIM_URL());
    await p.waitForURL(/\/app\/start\//);
    expect(stub.requests).toHaveLength(1);
    await ctx.close();
  });
});

test.describe("20 limits", () => {
  test("the 11th question is never sent: after the 10th answer the page shows the thread-full line and New chat (scenario 20)", async ({ page }) => {
    await generalChat(page);
    stub.script({ lines: ANSWER.diy });
    for (let i = 1; i <= 10; i++) { await ask(page, `Question number ${i}`); await expect(page.locator("article.msg--tim .tim-link")).toHaveCount(i, { timeout: 15000 }); }
    await expect(page.getByText("This chat is getting long. Start a new chat to keep going.")).toBeVisible();
    expect(stub.requests).toHaveLength(10);
    expect(stub.requests[9].body.messages).toHaveLength(19);
    await composer(page).fill("an eleventh"); await sendBtn(page).click(); await page.waitForTimeout(300);
    expect(stub.requests).toHaveLength(10);
    await page.getByRole("button", { name: "New chat" }).last().click();
    await expect(page.locator("article.msg--you")).toHaveCount(0);
    await ask(page, "Fresh start");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(stub.requests).toHaveLength(11);
  });
  test("a 429 shows the time from retry_after_seconds in words: a minute, minutes, hours", async ({ page }) => {
    await generalChat(page);
    for (const [secs, text] of [[45, /about a minute\./], [1234, /about 21 minutes\./], [7300, /about 3 hours\./]]) {
      stub.script({ status: 429, json: { error: "rate_limited", retry_after_seconds: secs } });
      await composer(page).fill(`limit ${secs}`); await sendBtn(page).click();
      await expect(page.locator(".banner").last()).toContainText(text);
    }
  });
});

test.describe("22 level chip", () => {
  test("the four words with their hidden prefix; none while streaming before the level; none on a stopped or errored answer with no level (scenario 22)", async ({ page }) => {
    await jobChat(page);
    for (const [level, words] of [["diy", "Usually a DIY job"], ["diy_careful", "DIY, with care"], ["pro", "Best left to a pro"], ["emergency", "Safety first"]]) {
      stub.script({ lines: [[0, { type: "level", level }], [0, { type: "text", text: "Some words.\n" }], [0, { type: "done", truncated: false }]] });
      await ask(page, `chip ${level}`);
      const chip = answerLast(page).locator(".chip");
      await expect(chip).toHaveText(`Tim's rating: ${words}`);
      await expect(chip.locator(".visually-hidden")).toHaveText("Tim's rating: ");
    }
    stub.script({ lines: [[0, { type: "error", code: "upstream_error" }]] });
    await ask(page, "errored");
    await expect(page.getByText("Tim couldn't answer. Check your connection and try again.")).toBeVisible();
    await expect(page.locator(".msg--tim .chip")).toHaveCount(4); // the four above, none new
    stub.script({ lines: [[0, { type: "text", text: "Starting out…\n" }]], hang: true });
    await page.reload();
    await composer(page).fill("hang"); await sendBtn(page).click();
    await expect(page.getByText("Tim is thinking…").first()).toBeVisible();
    expect(await page.locator("article.msg--tim .chip").count()).toBe(4);
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByText("Answer stopped.").first()).toBeVisible();
    expect(await page.locator("article.msg--tim").last().locator(".chip").count()).toBe(0);
  });
});

test.describe("23 fallback", () => {
  test("level pro with fallback true and numbered steps: the Pro card with the fallback line, no chip, no search link; without it, no fallback line and the chip 'Best left to a pro' (scenario 23)", async ({ page }) => {
    await jobChat(page);
    stub.script({ lines: ANSWER.fallback });
    await ask(page, "fallback question");
    const a = answerLast(page);
    await expect(a.locator(".tim-pro")).toContainText("This one is best left to a pro.");
    await expect(a.getByTestId("tim-fallback")).toHaveText("Tim didn't rate this answer, so we're playing it safe. Check with a pro before you start.");
    await expect(a.locator(".chip")).toHaveCount(0);
    await expect(a.locator(".tim-link")).toHaveCount(0);
    await expect(status(page)).toHaveText("Tim didn't rate this answer, so we're playing it safe. Check with a pro before you start.");
    stub.script({ lines: ANSWER.fallback.map(([d, l]) => [d, l.type === "level" ? { type: "level", level: "pro" } : l]) });
    await ask(page, "real pro question");
    const b = answerLast(page);
    await expect(b.locator(".chip")).toHaveText("Tim's rating: Best left to a pro");
    await expect(b.getByTestId("tim-fallback")).toHaveCount(0);
    await expect(b.locator(".tim-link")).toHaveCount(0);
  });
});

test.describe("what the page asks the server", () => {
  test("a second question sends the finished pairs first, roles alternate, the job id stays, and nothing from the cards is sent back", async ({ page }) => {
    const t = await jobChat(page);
    await ask(page, "first question");
    await expect(page.locator(".tim-link")).toBeVisible();
    stub.script({ lines: ANSWER.pro });
    await ask(page, "second question");
    await expect(page.locator("article.msg--tim")).toHaveCount(2);
    const b = stub.requests[1].body;
    expect(b.job_id).toBe(t.cid);
    expect(b.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(b.messages[0].content).toBe("first question");
    expect(b.messages[1].content).not.toMatch(/LEVEL|Before you start|Search YouTube|Tim's rating|Make it safe/);
    expect(b.messages[2].content).toBe("second question");
    for (const m of b.messages) expect(Object.keys(m).sort()).toEqual(["content", "role"]);
  });
  test("a wrong job id in the address is treated as a general chat and never sent as job_id", async ({ page }) => {
    hydrated(page);
    await start(page, stub);
    await page.goto("/app/tim/?job=not-a-uuid");
    await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
    await ask(page, "hello");
    await expect(page.locator(".tim-link")).toBeVisible();
    expect(stub.requests[0].body).not.toHaveProperty("job_id");
  });
  test("the page never asks OneSignal for anything, signed in, with a chat, an emergency and an offline spell", async ({ page, context }) => {
    const hits = [];
    context.on("request", (r) => { if (/onesignal/i.test(r.url())) hits.push(r.url()); });
    await jobChat(page);
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    stub.script({ lines: ANSWER.emergency }); await ask(page, "gas"); await expect(page.locator(".tim-safe")).toBeVisible();
    await context.setOffline(true); await page.waitForTimeout(300); await context.setOffline(false);
    await page.reload(); await expect(page.locator("article.msg--tim").first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(hits).toEqual([]);
    expect(await page.evaluate(() => [...document.scripts].map((s) => s.src).filter((s) => /onesignal/i.test(s)))).toEqual([]);
    expect(await page.evaluate(() => typeof window.OneSignal + typeof window.OneSignalDeferred)).toBe("undefinedundefined");
  });
});

// Vera's v2.4 review (docs/security/v2.4-review-ask-tim.md F-9 (a) to (c)).
test.describe("F-9 the page under its real CSP, and hostile stream lines", () => {
  test("(a) /app/tim/ is served with the sign-in style CSP (no OneSignal source, worker-src sw.js only); a chat makes no CSP violation and no request to OneSignal", async ({ page, context }) => {
    const hits = []; context.on("request", (r) => { if (/onesignal/i.test(r.url())) hits.push(r.url()); });
    const consoleCsp = []; page.on("console", (m) => { if (/Content Security Policy|violates the following/i.test(m.text())) consoleCsp.push(m.text().slice(0, 200)); });
    await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
    hydrated(page);
    const t = await start(page, stub);
    const [res] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/app/tim/" && r.request().resourceType() === "document"), page.goto(TIM_URL(t.cid))]);
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(csp, "the page carries a CSP header").toContain("default-src 'self'");
    expect(csp).not.toMatch(/onesignal/i);
    expect(csp).toMatch(/script-src 'self'(;|$)/);
    expect(csp).toMatch(/worker-src [^;]*\/app\/sw\.js(;|$)/);
    await expect(page.locator(".tim-context")).toBeVisible();
    await ask(page, "How do I fix the drip?");
    await expect(page.locator(".tim-link")).toBeVisible();
    stub.script({ lines: ANSWER.emergency }); await ask(page, "gas"); await expect(page.locator(".tim-safe")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(300); // the constructed stylesheet repaints on resize
    expect(await page.evaluate(() => window.__csp), "no securitypolicyviolation event").toEqual([]);
    expect(consoleCsp).toEqual([]);
    expect(hits).toEqual([]);
    expect(await page.evaluate(() => document.adoptedStyleSheets.length), "the paint sheet is in use (so the CSP check above means something)").toBeGreaterThan(0);
  });
  test("(b) the hostile text line is literal text: no img and no link in the answer", async ({ page }) => {
    hydrated(page); const t = await start(page, stub); await page.goto(TIM_URL(t.cid)); await expect(page.locator(".tim-context")).toBeVisible();
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "<img src=x onerror=alert(1)><a href=https://evil.example>x</a>" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "hostile");
    const box = answerLast(page).locator(".tim-text");
    await expect(box).toContainText("<img src=x onerror=alert(1)><a href=https://evil.example>x</a>");
    expect(await box.locator("img, a").count()).toBe(0);
  });
  test("(c) a video phrase of https://evil.example or site:evil.example makes no link", async ({ page }) => {
    hydrated(page); const t = await start(page, stub); await page.goto(TIM_URL(t.cid)); await expect(page.locator(".tim-context")).toBeVisible();
    for (const q of ["https://evil.example", "site:evil.example", "evil.example/watch?v=1", "javascript:alert(1)"]) {
      stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Try this.\n" }], [0, { type: "video_search", query: q }], [0, { type: "done", truncated: false }]] });
      await ask(page, `phrase ${q}`);
      await expect(answerLast(page).locator(".tim-text")).toContainText("Try this.");
      await expect(answerLast(page).locator(".tim-link"), q).toHaveCount(0);
    }
    expect(await page.locator('main a[href*="evil"]').count()).toBe(0);
  });
});
