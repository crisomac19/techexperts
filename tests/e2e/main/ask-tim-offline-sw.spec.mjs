// Ask Tim, v2.4: the service worker. /app/tim/ is in the precached shell, opens offline, keeps a stored chat readable, makes no /api/tim call
// while offline, and never loads the OneSignal SDK. The worker runs for real here (serviceWorkers allow), so page.route does not see the
// worker's requests: the site must be started with QA_ASK_TIM=1 so /api/public-config really says askTimEnabled true. Otherwise SKIPPED.
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { logIn } from "../helpers/v2.mjs";
import { household } from "../helpers/pros.mjs";
import { ORIGIN } from "../helpers/env.mjs";
import { composer, sendBtn, ask, timKeys } from "../helpers/tim.mjs";

test.use({ serviceWorkers: "allow" });
let on = false;
test.beforeAll(async () => { on = (await (await fetch(`${ORIGIN}/api/public-config`)).json()).askTimEnabled === true; });
test.beforeEach(async () => { test.skip(!on, "the site was not started with QA_ASK_TIM=1"); await resetMocks(); });
const controlled = async (page) => { await page.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await page.reload(); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true); };

test("the shell has the Tim page, its script, its parts and its stylesheet cached; /api/tim is in no cache", async ({ page }) => {
  hydrated(page);
  const t = await household({ status: null }); await logIn(page, t.sam);
  await page.goto("/app/"); await controlled(page);
  const cached = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; });
  for (const p of ["/app/tim/", "/app/css/tim.css", "/app/js/pages/tim.mjs", "/app/js/components/tim-parts.mjs", "/app/js/lib/tim-model.mjs", "/app/js/lib/tim-api.mjs", "/app/js/lib/tim-copy.mjs"]) expect(cached, p).toContain(p);
  expect(cached.filter((p) => p.startsWith("/api/"))).toEqual([]);
});

test("offline: /app/tim/ and /app/tim/?job= open from the worker; the page is whole, Send is dimmed with its reason, nothing is sent", async ({ page, context }) => {
  hydrated(page);
  const t = await household({ status: null, title: "Drip under kitchen sink" }); await logIn(page, t.sam);
  await page.goto(`/app/job/?id=${t.cid}`); await expect(page.getByRole("heading", { level: 1, name: "Drip under kitchen sink" })).toBeVisible();
  await page.goto("/app/tim/"); await controlled(page);
  await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
  const calls = []; page.on("request", (r) => { if (r.url().includes("/api/tim")) calls.push(r.url()); });
  await context.setOffline(true);
  await page.goto("/app/tim/");
  await expect(page.getByRole("heading", { name: "Ask Tim", level: 1 })).toBeVisible();
  await expect(page.getByText("You're offline. Tim needs a connection to answer.").first()).toBeVisible();
  await composer(page).fill("a draft written offline");
  await expect(page.getByText("Back online to send.")).toBeVisible();
  await expect(sendBtn(page)).toHaveAttribute("aria-disabled", "true");
  await sendBtn(page).click({ force: true }); await page.waitForTimeout(300);
  expect(calls).toEqual([]);
  await context.setOffline(false);
});

test("offline: a chat made online is still readable after a reload with no network (sessionStorage)", async ({ page, context }) => {
  hydrated(page);
  const t = await household({ status: null, title: "Drip under kitchen sink" }); await logIn(page, t.sam);
  await page.goto("/app/"); await expect(page.getByTestId("job-card").first()).toBeVisible(); // the board fills the offline copy of the jobs; the job chat needs it to show its chip offline
  await page.goto(`/app/tim/?job=${t.cid}`); await controlled(page);
  await expect(page.locator(".tim-context")).toBeVisible();
  await ask(page, "How do I fix the drip?");
  await expect(page.locator("article.msg--tim")).toHaveCount(1, { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => Object.entries(sessionStorage).filter(([k]) => k.startsWith("hl.tim.")).map(([, v]) => JSON.parse(v).messages.length)), "the finished answer is stored").toEqual([2]);
  expect((await timKeys(page)).length).toBe(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("article.msg--you")).toContainText("How do I fix the drip?");
  await expect(page.locator("article.msg--tim")).toHaveCount(1);
  await expect(page.getByText("You're offline. Tim needs a connection to answer.").first()).toBeVisible();
  await context.setOffline(false);
});

test("with the worker running the page still never requests the OneSignal SDK or the worker file", async ({ page, context }) => {
  const hits = []; context.on("request", (r) => { if (/onesignal/i.test(r.url())) hits.push(r.url()); });
  hydrated(page);
  const t = await household({ status: null }); await logIn(page, t.sam);
  await page.goto(`/app/tim/?job=${t.cid}`); await controlled(page);
  await ask(page, "hello"); await expect(page.locator("article.msg--tim")).toHaveCount(1, { timeout: 15000 });
  await page.waitForTimeout(1000);
  expect(hits).toEqual([]);
  const regs = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => new URL((r.active ?? r.waiting ?? r.installing).scriptURL).pathname));
  expect(regs).toEqual(["/app/sw.js"]);
});

test("offline: a job chat opened with no offline copy of the job shows 'Couldn't load this job' with Try again, never a broken page (the chat is kept for when she is back online)", async ({ page, context }) => {
  hydrated(page);
  const t = await household({ status: null, title: "Drip under kitchen sink" }); await logIn(page, t.sam);
  await page.goto(`/app/tim/?job=${t.cid}`); await controlled(page);
  await ask(page, "How do I fix the drip?");
  await expect(page.locator("article.msg--tim")).toHaveCount(1, { timeout: 15000 });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Couldn't load this job. Check your connection and try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(errors).toEqual([]);
  expect((await timKeys(page)).length, "the chat is not thrown away").toBe(1);
  await context.setOffline(false);
});
test("offline: a general chat made online is readable after a reload with no network", async ({ page, context }) => {
  hydrated(page);
  const t = await household({ status: null }); await logIn(page, t.sam);
  await page.goto("/app/tim/"); await controlled(page);
  await ask(page, "Why does my toilet keep running?");
  await expect(page.locator("article.msg--tim")).toHaveCount(1, { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => Object.entries(sessionStorage).filter(([k]) => k.startsWith("hl.tim.")).map(([, v]) => JSON.parse(v).messages.length)), "the finished answer is stored").toEqual([2]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("article.msg--you")).toContainText("Why does my toilet keep running?");
  await expect(page.locator("article.msg--tim")).toHaveCount(1);
  await expect(page.getByText("You're offline. Tim needs a connection to answer.").first()).toBeVisible();
  await context.setOffline(false);
});
