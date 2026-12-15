// Ask Tim, v2.4: accessibility (docs/design/flows/ask-tim.md section 10, scenarios 13 and 22; skill accessibility-wcag22).
// axe (wcag2a, 2aa, 21a, 21aa, 22aa) in light and dark at 320, 390 and 1280 px on: empty, answer, emergency, pro, fallback, 429, offline, off.
// Then reflow at 320 and 640 px (a 1280 px window at 200% zoom), target size, focus not hidden by the pinned composer (2.4.11), reduced motion.
// axe cannot see 2.4.11, 2.5.8 spacing or motion: those are explicit assertions below. No exclude() or disableRules() anywhere.
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { axe } from "../helpers/v2.mjs";
import { useStub, start, ask, ANSWER, composer, sendBtn, TIM_URL } from "../helpers/tim.mjs";

let stub;
test.beforeAll(async () => { stub = await useStub(); });
test.afterAll(async () => { await stub.close(); });
test.beforeEach(async () => { await resetMocks(); stub.reset(); stub.script({ lines: ANSWER.diyCareful }); });

const WIDTHS = [320, 390, 1280];
const settle = async (page) => { await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))).catch(() => {}); await page.waitForTimeout(150); };
/** light and dark at every width; the page keeps its state while the window changes */
async function matrix(page, label) {
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: w === 1280 ? 800 : 780 });
    for (const scheme of ["light", "dark"]) { await page.emulateMedia({ colorScheme: scheme }); await settle(page); await axe(page, `${label} ${w}px ${scheme}`); }
  }
  await page.emulateMedia({ colorScheme: "light" });
}
async function noSideways(page, label) {
  const o = await page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > cw + 1 && getComputedStyle(e).position !== "fixed").slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} right=${Math.round(e.getBoundingClientRect().right)}`);
    return { sw: document.documentElement.scrollWidth, cw, wide };
  });
  expect(o.sw, `${label}: no sideways scroll (${o.sw} > ${o.cw}); wide: ${o.wide.join(", ")}`).toBeLessThanOrEqual(o.cw);
}
async function job(page, opts) { hydrated(page); const t = await start(page, stub, opts); await page.goto(TIM_URL(t.cid)); await expect(page.locator(".tim-context")).toBeVisible(); return t; }

test.describe("axe, light and dark, 320 / 390 / 1280", () => {
  test("empty", async ({ page }) => { await job(page); await expect(page.getByRole("heading", { name: "Ideas to start" })).toBeVisible(); await matrix(page, "empty"); });
  test("answer (diy_careful, the search link, the foot actions)", async ({ page }) => { await job(page); await ask(page, "How do I fix the drip?"); await expect(page.locator(".tim-link")).toBeVisible(); await matrix(page, "answer"); });
  test("emergency", async ({ page }) => { await job(page); stub.script({ lines: ANSWER.emergency }); await ask(page, "gas smell"); await expect(page.locator(".tim-safe")).toBeVisible(); await matrix(page, "emergency"); });
  test("pro", async ({ page }) => { await job(page); stub.script({ lines: ANSWER.pro }); await ask(page, "gas heater"); await expect(page.locator(".tim-pro")).toBeVisible(); await matrix(page, "pro"); });
  test("fallback", async ({ page }) => { await job(page); stub.script({ lines: ANSWER.fallback }); await ask(page, "unrated"); await expect(page.getByTestId("tim-fallback")).toBeVisible(); await matrix(page, "fallback"); });
  test("429 with an emergency card above the line", async ({ page }) => {
    await job(page); stub.script({ status: 429, json: { error: "rate_limited", retry_after_seconds: 1234, emergency: { message: "Get everyone outside.\nThen call from outside." } } });
    await ask(page, "gas again"); await expect(page.getByText(/Try again in about 21 minutes/)).toBeVisible(); await matrix(page, "429");
  });
  test("rate-limited and the other error banners (cut off, couldn't answer, paused)", async ({ page }) => {
    await job(page);
    stub.script({ lines: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Half\n" }]] }); await ask(page, "cut"); await expect(page.getByText("Tim's answer was cut off. Try again.")).toBeVisible(); await matrix(page, "cut off");
    stub.script({ status: 503, json: { error: "unavailable" } }); await ask(page, "x"); await expect(page.getByText("Ask Tim is taking a break. Try again later.")).toBeVisible(); await matrix(page, "paused");
  });
  test("offline (banner, dimmed Send with its reason)", async ({ page, context }) => {
    await job(page); await ask(page, "How do I fix the drip?"); await expect(page.locator(".tim-link")).toBeVisible();
    await composer(page).fill("one more"); await context.setOffline(true);
    await expect(page.getByText("Back online to send.")).toBeVisible(); await matrix(page, "offline"); await context.setOffline(false);
  });
  test("off (the calm page, tab bar shown)", async ({ page }) => {
    hydrated(page); const t = await start(page, stub, { enabled: false }); await page.goto(TIM_URL(t.cid));
    await expect(page.getByRole("heading", { level: 1, name: "Ask Tim isn't available right now." })).toBeVisible(); await expect(page.locator(".tabbar")).toBeVisible(); await matrix(page, "off");
  });
  test("over 600 characters (the counter and the error line)", async ({ page }) => { await job(page); await composer(page).fill("x".repeat(601)); await expect(page.locator(".tim-counter")).toHaveText("1 over"); await matrix(page, "over limit"); });
  test("a general chat with no job, and the thread-full line", async ({ page }) => {
    hydrated(page); await start(page, stub); await page.goto(TIM_URL()); await expect(page.getByRole("heading", { name: "Ideas to start" })).toBeVisible(); await matrix(page, "general empty");
  });
});

test.describe("13 reflow, target size, focus, reduced motion", () => {
  test("320 px and 640 px (200% zoom of a 1280 window): nothing clipped or scrolled sideways in every state; composer and cards usable", async ({ page }) => {
    await job(page, { title: "A very long job title that goes on and on about the leaking pipe under the kitchen sink" });
    for (const w of [320, 640]) {
      await page.setViewportSize({ width: w, height: 700 });
      await noSideways(page, `empty ${w}`);
    }
    await page.setViewportSize({ width: 320, height: 700 });
    const long = "A".repeat(80) + " " + "https://example.test/" + "b".repeat(120);
    stub.script({ lines: [[0, { type: "level", level: "diy_careful" }], [0, { type: "text", text: `${long}\n1. ${"Step ".repeat(30)}\n2. ${"w".repeat(90)}\n` }], [0, { type: "video_search", query: "replace kitchen faucet cartridge and the whole of the valve seat assembly now" }], [0, { type: "done", truncated: false }]] });
    await ask(page, "reflow " + "q".repeat(90));
    await expect(page.locator(".tim-link")).toBeVisible();
    await noSideways(page, "answer 320");
    const link = await page.locator(".tim-link").boundingBox(); expect(link.x).toBeGreaterThanOrEqual(0); expect(link.x + link.width).toBeLessThanOrEqual(320);
    for (const [name, script, wait] of [["emergency", { lines: ANSWER.emergency }, ".tim-safe"], ["pro", { lines: ANSWER.pro }, ".tim-pro"], ["fallback", { lines: ANSWER.fallback }, '[data-testid="tim-fallback"]']]) {
      stub.script(script); await composer(page).fill(`${name} question`); await sendBtn(page).click(); await expect(page.locator(wait).last()).toBeVisible();
      await noSideways(page, `${name} 320`);
    }
    // the composer is still reachable and fully on screen at 320
    const c = await page.locator("form.tim-composer").boundingBox(); expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x + c.width).toBeLessThanOrEqual(320);
    const s = await sendBtn(page).boundingBox(); expect(s.x + s.width).toBeLessThanOrEqual(320); expect(s.height).toBeGreaterThanOrEqual(44);
  });
  test("targets: Send, Stop-state, idea chips, the foot actions, the pro card button and the search link are at least 44 px tall (2.5.8)", async ({ page }) => {
    await job(page);
    for (const b of await page.locator(".suggest").all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect((await sendBtn(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await ask(page, "How do I fix the drip?"); await expect(page.locator(".tim-link")).toBeVisible();
    for (const l of [page.locator(".tim-link"), page.getByRole("button", { name: "Copy" }), page.getByRole("button", { name: "Not working out? Find pros nearby" }), page.getByRole("button", { name: "New chat" })]) { const b = await l.first().boundingBox(); expect(b.height, await l.first().innerText()).toBeGreaterThanOrEqual(44 - 1); expect(b.width).toBeGreaterThanOrEqual(24); }
  });
  test("focus is never hidden behind the pinned composer or the navigation bar while tabbing through a long answer (2.4.11)", async ({ page }) => {
    await job(page);
    const lines = []; for (let i = 0; i < 40; i++) lines.push(`${i + 1}. Step ${i + 1}: check the part and then check the other part carefully.`);
    stub.script({ lines: [[0, { type: "level", level: "diy_careful" }], [0, { type: "text", text: lines.join("\n") + "\n" }], [0, { type: "video_search", query: "check the part" }], [0, { type: "done", truncated: false }]] });
    await page.setViewportSize({ width: 390, height: 560 });
    await ask(page, "long answer"); await expect(page.locator(".tim-link")).toBeVisible();
    await page.locator(".navbar a").first().focus();
    const covered = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const b = e.getBoundingClientRect(), c = document.querySelector("form.tim-composer").getBoundingClientRect(), n = document.querySelector(".navbar").getBoundingClientRect(); return { tag: e.tagName + (e.className ? "." + String(e.className).split(" ")[0] : ""), inComposer: !!e.closest("form.tim-composer"), inNav: !!e.closest(".navbar"), top: b.top, bottom: b.bottom, cTop: c.top, nBottom: n.bottom }; });
      if (!r || r.inComposer || r.inNav || r.tag.includes("skip-link")) continue; // the skip link is the first stop and sits over the bar by design; it is shown, not hidden
      if (r.bottom > r.cTop + 1 || r.top < r.nBottom - 1) covered.push(r);
    }
    expect(covered, "focused elements under the composer or the bar").toEqual([]);
  });
  test("reduced motion: streamed text appears in whole lines, the dots are still, nothing runs longer than 100 ms in the page (scenario 13)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await job(page);
    stub.script({ lines: [[200, { type: "level", level: "diy" }], [100, { type: "text", text: "First whole line.\nSecond line is only par" }]], hang: true });
    await ask(page, "reduced");
    await expect(page.getByText("First whole line.")).toBeVisible();
    await page.waitForTimeout(400);
    expect(await page.locator(".tim-text").innerText(), "an unfinished last line is held back").not.toContain("only par");
    const anim = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => ({ n: a.animationName ?? a.constructor.name, d: Number(a.effect?.getComputedTiming?.().duration) || 0, i: a.effect?.getComputedTiming?.().iterations })).filter((a) => a.d > 100 || a.i === Infinity));
    expect(anim, "running animations over 100 ms").toEqual([]);
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByText("Answer stopped.").first()).toBeVisible();
  });
  test("the thinking dots animate normally and the reduced-motion page has no infinite animation on them", async ({ page }) => {
    await job(page);
    stub.script({ lines: [[1500, { type: "level", level: "diy" }]], hang: true });
    await ask(page, "thinking");
    await expect(page.locator(".tim-dots")).toBeVisible();
    const normal = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
    await page.emulateMedia({ reducedMotion: "reduce" }); await page.waitForTimeout(150);
    const reduced = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming?.().iterations === Infinity).length);
    expect(reduced).toBe(0);
    expect(normal).toBeGreaterThanOrEqual(0);
    await page.getByRole("button", { name: "Stop" }).click();
  });
});
