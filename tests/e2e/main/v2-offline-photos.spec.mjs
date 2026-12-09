// Hearthlist v2: J8 offline, J9 photo privacy (no EXIF), J10 photos only by download and blob:, J12 not deployed, plus the Remove member group (skippable).
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { MOCK } from "../helpers/env.mjs";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { axe, makeUser, logIn, createHousehold, makeInvite, joinWithCode, addJob, openJob, card, gpsJpeg, jpegFile, storedObjects, adminSql, restoreSchema, requests } from "../helpers/v2.mjs";
import { ORIGIN } from "../helpers/env.mjs";

test.beforeEach(async ({ page }) => { hydrated(page); await resetMocks(); });

const OFFLINE = "You're offline. You can look, but changes need a connection.";
async function signedInWithJob(page, title = "Fix the dripping faucet", opts = {}) {
  const sam = await makeUser("sam");
  await logIn(page, sam);
  await createHousehold(page);
  await addJob(page, title, opts);
  return sam;
}

test.describe("J8 offline: look, don't change", () => {
  // The app shell comes from the service worker offline, so this group lets it run (the config blocks it elsewhere).
  test.use({ serviceWorkers: "allow" });
  const controlled = async (page) => { await page.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await page.reload(); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true); };

  test("the cached board stays readable, every write control is aria-disabled with a reason, nothing says saved, and coming back online says so", async ({ page, context }) => {
    await signedInWithJob(page);
    await page.goto("/app/");
    await expect(card(page, "Fix the dripping faucet")).toBeVisible();
    await controlled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(OFFLINE).first()).toBeVisible();
    await expect(page.getByTestId("last-updated").first()).toBeVisible();
    await expect(card(page, "Fix the dripping faucet")).toBeVisible();
    const add = page.getByRole("button", { name: "Add job" }).first();
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await expect(add).toHaveAccessibleDescription(/Back online to add jobs\./);
    const claim = card(page, "Fix the dripping faucet").getByRole("button", { name: /^Claim/ });
    await expect(claim).toHaveAttribute("aria-disabled", "true");
    await expect(claim).toHaveAccessibleDescription("Back online to claim this.");
    await axe(page, "B1 offline");
    // acting on a dimmed control does nothing (force: Playwright treats aria-disabled as not actionable, a real finger does not)
    await add.click({ force: true });
    await claim.click({ force: true });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("#toasts").getByText(/On your list|saved|added/i)).toHaveCount(0);
    await expect(card(page, "Fix the dripping faucet").getByText("Nobody yet")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("You're back online.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add job" }).first()).not.toHaveAttribute("aria-disabled", "true");
  });

  test("offline, the household and job pages read from the cache; Invite, Leave and the job actions are dimmed with reasons", async ({ page, context }) => {
    await signedInWithJob(page);
    await page.goto("/app/household/");
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await openJob(page, "Fix the dripping faucet");
    const jobUrl = page.url();
    await controlled(page);
    await context.setOffline(true);
    await page.goto("/app/household/").catch(() => {});
    await page.reload();
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await expect(page.getByTestId("last-updated").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Invite someone" }).first()).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("button", { name: "Leave household" })).toHaveAttribute("aria-disabled", "true");
    await axe(page, "G1 offline");
    await page.goto(jobUrl).catch(() => {});
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Fix the dripping faucet" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Claim" })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("button", { name: "Claim" })).toHaveAccessibleDescription("Back online to claim this.");
    await expect(page.getByText("Photos need a connection.").first()).toBeVisible();
    await axe(page, "B4 offline");
    await context.setOffline(false);
  });

  test("a sheet left open when the connection drops shows the one line and a dimmed Save; Save does nothing", async ({ page, context }) => {
    await signedInWithJob(page);
    await page.goto("/app/");
    await page.getByRole("button", { name: "Add job" }).first().click();
    const s = page.getByRole("dialog", { name: "Add a job" });
    await s.getByLabel("What needs doing?").fill("Offline attempt");
    await context.setOffline(true);
    await expect(s.locator(":scope > .sheet__note")).toHaveText(OFFLINE); // the top banner stays
    await expect(s.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    // F1: the reason is also visible in the pinned footer, under the dimmed Save (not screen-reader-only).
    const why = s.locator(".sheet__footer .btn__why");
    await expect(why).toBeVisible();
    await expect(why).toHaveText("Back online to save.");
    await expect(s.getByRole("button", { name: "Save" })).toHaveAccessibleDescription("Back online to save.");
    await s.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished.catch(() => {})))); // the Save button is in the pinned footer; let the sheet finish sliding in
    const [bb, wb] = [await s.locator(".sheet__footer .sheet__save").boundingBox(), await why.boundingBox()];
    expect(wb.y).toBeGreaterThanOrEqual(bb.y + bb.height - 1);
    await s.getByRole("button", { name: "Save" }).click({ force: true });
    await expect(s).toBeVisible();
    await context.setOffline(false);
    await s.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Discard job" }).click();
    await expect(card(page, "Offline attempt")).toHaveCount(0);
  });
});

test.describe("J9 photo privacy: what is stored carries no location", () => {
  test("a JPEG with GPS, Exif and XMP and a 2400 px edge is stored re-encoded: no Exif, XMP or GPS, at most 1600 px and 3 MB, and the filename is not in the path", async ({ page }) => {
    await page.goto("/app/login/");
    const tagged = await gpsJpeg(page); // throws unless the fixture really carries Exif, XMP and GPS
    expect(tagged.length).toBeGreaterThan(1000);
    await signedInWithJob(page, "Photo job", { photo: jpegFile(tagged, "IMG_20261208_GPS_HOME.jpg") });
    const objs = await storedObjects();
    expect(objs.length).toBe(1);
    const [o] = objs;
    expect(["webp", "jpeg"]).toContain(o.format);
    expect(o.hasExif, "Exif left in the upload").toBe(false);
    expect(o.hasXmp, "XMP left in the upload").toBe(false);
    expect(o.hasGps, "GPS left in the upload").toBe(false);
    expect(o.size).toBeLessThanOrEqual(3 * 1024 * 1024);
    expect(Math.max(o.width, o.height), "long edge").toBeGreaterThan(0);
    expect(Math.max(o.width, o.height), "the 2400 px original is scaled down to 1600").toBeLessThanOrEqual(1600);
    expect(o.key).not.toMatch(/IMG_20261208|GPS_HOME/); // the picked filename is never part of the path
    expect(o.key).toMatch(/^chore-photos\/household\/[0-9a-f-]{36}\/chore\/[0-9a-f-]{36}\/[^/]+\.(webp|jpg|jpeg)$/);
  });

  test("the JPEG fallback (a browser whose canvas cannot encode WebP, like iOS Safari) also stores a clean JPEG: this is the Chromium stand-in for WebKit, which is not installed here", async ({ page }) => {
    await page.addInitScript(() => { // behave like Safari: asking for image/webp yields a PNG
      const real = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, q) { return real.call(this, cb, type === "image/webp" ? "image/png" : type, q); };
    });
    await page.goto("/app/login/");
    const tagged = await gpsJpeg(page, { w: 2000, h: 1500 });
    await signedInWithJob(page, "Safari job", { photo: jpegFile(tagged) });
    const objs = await storedObjects();
    expect(objs.length).toBe(1);
    expect(objs[0].format).toBe("jpeg");
    expect(objs[0]).toMatchObject({ hasExif: false, hasXmp: false, hasGps: false });
    expect(objs[0].size).toBeLessThanOrEqual(3 * 1024 * 1024);
    expect(Math.max(objs[0].width, objs[0].height)).toBeGreaterThan(0);
    expect(Math.max(objs[0].width, objs[0].height)).toBeLessThanOrEqual(1600);
    expect(objs[0].key).toMatch(/\.jpe?g$/);
  });

  test("the after photo goes through the same path: a second stored object, also clean", async ({ page }) => {
    await page.goto("/app/login/");
    const tagged = await gpsJpeg(page, { w: 1200, h: 900 });
    await signedInWithJob(page, "Two photo job", { who: "Me" });
    await openJob(page, "Two photo job");
    await page.getByRole("button", { name: "Mark done" }).click();
    const d = page.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(jpegFile(tagged));
    await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(page.getByText(/Done by you|Checked off/)).toBeVisible();
    const objs = await storedObjects();
    expect(objs.length).toBe(1);
    expect(objs[0]).toMatchObject({ hasExif: false, hasXmp: false, hasGps: false });
  });

  test("a file that is not an image is refused in the picker with words, and nothing is uploaded", async ({ page }) => {
    await signedInWithJob(page, "Seed job");
    await page.goto("/app/");
    await page.getByRole("button", { name: "Add job" }).first().click();
    const s = page.getByRole("dialog", { name: "Add a job" });
    await s.getByLabel("Choose photo").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(s.getByText("That photo couldn't be prepared. Try a different one.")).toBeVisible();
    expect((await storedObjects()).length).toBe(0);
  });
});

test.describe("J10 photos are shown only through download and blob: URLs", () => {
  test("the detail page loads each photo with an authenticated download, shows it from a blob: URL, and never asks for a signed or public URL", async ({ page }) => {
    await page.goto("/app/login/");
    const tagged = await gpsJpeg(page, { w: 1000, h: 800 });
    await signedInWithJob(page, "Viewed job", { photo: jpegFile(tagged) });
    const calls = [];
    page.on("request", (r) => calls.push(r.url()));
    await openJob(page, "Viewed job");
    const img = page.getByRole("img", { name: /^Before photo for: Viewed job/ });
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute("src", /^blob:/);
    expect(calls.some((u) => /\/storage\/v1\/object\/(authenticated\/)?chore-photos\//.test(u)), `no storage download seen in: ${calls.filter((u) => /storage/.test(u))}`).toBe(true);
    expect(calls.filter((u) => /\/object\/sign\/|createSignedUrl|\/object\/public\//.test(u))).toEqual([]);
    const srcs = await page.locator("img").evaluateAll((els) => els.map((e) => e.getAttribute("src")));
    expect(srcs.filter((s) => s && /^https?:/.test(s) && s.includes(new URL(MOCK.supabase).host))).toEqual([]);
    await axe(page, "B4 with a photo");
    await img.click();
    const big = page.getByTestId("photo-viewer-img");
    await expect(big).toBeVisible();
    await expect(big).toHaveAttribute("src", /^blob:/);
    await axe(page, "photo viewer");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(big).toHaveCount(0);
  });

  test("a member of another household cannot download the photo even with the exact path", async ({ page, browser }) => {
    await page.goto("/app/login/");
    const tagged = await gpsJpeg(page, { w: 600, h: 400 });
    await signedInWithJob(page, "Private job", { photo: jpegFile(tagged) });
    const [o] = await storedObjects();
    const eve = await makeUser("eve");
    const ctx = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block" });
    const p = hydrated(await ctx.newPage());
    await logIn(p, eve);
    await p.goto("/app/start/"); // settled page before evaluating
    const status = await p.evaluate(async ({ base, key }) => {
      const k = Object.keys(localStorage).find((x) => /auth-token/.test(x));
      const t = JSON.parse(localStorage.getItem(k)).access_token;
      const pk = (await (await fetch("/api/public-config")).json()).supabasePublishableKey ?? "";
      const r = await fetch(`${base}/storage/v1/object/authenticated/${key}`, { headers: { authorization: `Bearer ${t}`, apikey: pk } });
      return r.status;
    }, { base: MOCK.supabase, key: o.key });
    expect([400, 401, 403, 404]).toContain(status);
    await ctx.close();
  });
});

test.describe("J12 the backend is not deployed yet", () => {
  test.afterEach(async () => { await restoreSchema(); }); // the tests drop objects; the next test needs them back
  test("with a v2 function missing, a write says the part is being updated and turns the write controls off; reading still works", async ({ page }) => {
    await signedInWithJob(page, "Update job");
    await page.goto("/app/");
    await adminSql("drop function public.claim_chore(uuid)");
    await card(page, "Update job").getByRole("button", { name: /^Claim/ }).click();
    await expect(page.getByText("This part is being updated. Try again in a little while.").first()).toBeVisible();
    await expect(card(page, "Update job")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add job" }).first()).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("button", { name: "Add job" }).first()).toHaveAccessibleDescription("Not ready yet. Try again in a little while.");
    await axe(page, "B1 being updated");
  });

  test("first run with the create function missing shows the being-updated card, not a generic error", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await adminSql("drop function public.create_household(text, text, text)").catch(async () => adminSql("drop function public.create_household"));
    await page.goto("/app/start/");
    await page.getByRole("button", { name: /Start a household/ }).click();
    await page.getByRole("textbox", { name: "What should we call you?" }).fill("Sam");
    await page.getByRole("button", { name: "Create household" }).click();
    await expect(page.getByText("This part is being updated. Try again in a little while.").first()).toBeVisible();
    await axe(page, "F2 being updated");
  });

  test("with the board view missing the whole page is the being-updated card with Try again", async ({ page }) => {
    await signedInWithJob(page, "Gone job");
    await adminSql("drop view public.chore_board");
    await page.goto("/app/");
    await expect(page.getByText("This part is being updated.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await axe(page, "U1 updating card");
  });
});

// Remove member sits behind ENABLE_REMOVE_MEMBER in site/app/js/pages/household.mjs and the owner has not decided on it.
// Skip with QA_REMOVE_MEMBER=0; force on with QA_REMOVE_MEMBER=1. By default the group follows the flag in the source.
const flagOn = /ENABLE_REMOVE_MEMBER\s*=\s*true/.test(fs.readFileSync(path.resolve(import.meta.dirname, "../../../site/app/js/pages/household.mjs"), "utf8"));
const removeOn = process.env.QA_REMOVE_MEMBER ? process.env.QA_REMOVE_MEMBER === "1" : flagOn;
test.describe("Remove member (only while ENABLE_REMOVE_MEMBER is true)", () => {
  test.skip(!removeOn, "Remove member is off (ENABLE_REMOVE_MEMBER is false or QA_REMOVE_MEMBER=0): not run, not passed");

  test("the owner sees Remove only on other members; the member sees none; removal needs a confirm; the removed person is sent to first run and the old invite does not let her back in", async ({ page, browser }) => {
    const sam = await makeUser("sam"), alex = await makeUser("alex");
    await logIn(page, sam);
    await createHousehold(page);
    const { code } = await makeInvite(page);
    const ctx = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block", viewport: page.viewportSize() ?? undefined });
    const b = hydrated(await ctx.newPage());
    await logIn(b, alex);
    await joinWithCode(b, code, "Alex");
    await b.waitForURL((u) => u.pathname === "/app/");
    await b.goto("/app/household/");
    await expect(b.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
    await page.goto("/app/household/");
    await expect(page.getByRole("button", { name: /^Remove Sam/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove Alex from the household" }).click();
    const a = page.getByRole("dialog", { name: "Remove Alex?" });
    await axe(page, "remove member alert");
    await a.getByRole("button", { name: "Keep" }).click();
    await expect(page.getByTestId("member-row")).toHaveCount(2);
    await page.getByRole("button", { name: "Remove Alex from the household" }).click();
    await page.getByRole("dialog", { name: "Remove Alex?" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await b.goto("/app/");
    await b.waitForURL(/\/app\/start\//);
    await joinWithCode(b, code, "Alex");
    await expect(b.getByText("That code didn't work.", { exact: false })).toBeVisible(); // JB-1: a removed member cannot reuse the old invite
    await ctx.close();
  });
});
