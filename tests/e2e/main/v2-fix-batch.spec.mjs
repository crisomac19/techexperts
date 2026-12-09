// v2 job board fix batch (Wren's P3 review): H1 newest after photo, H3 photo refusal is described and said, M1 and M2 focus returns,
// M3 name limit, M4 lower-case "you", L3 no floating Add on the empty board, L4 Mark done discard guard, Iris: ?id survives a login.
import { test, expect } from "@playwright/test";
import { ORIGIN } from "../helpers/env.mjs";
import { resetMocks } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { makeUser, logIn, createHousehold, makeInvite, joinWithCode, addJob, openJob, card, gpsJpeg, jpegFile } from "../helpers/v2.mjs";

test.beforeEach(async ({ page }) => { hydrated(page); await resetMocks(); });

async function otherDevice(browser, page) {
  const ctx = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block", viewport: page.viewportSize() ?? undefined });
  return { ctx, page: hydrated(await ctx.newPage()) };
}
async function twoPeople(page, browser) {
  const sam = await makeUser("sam"), alex = await makeUser("alex");
  await logIn(page, sam);
  await createHousehold(page, { name: "Our home", me: "Sam" });
  const { code } = await makeInvite(page);
  const b = await otherDevice(browser, page);
  await logIn(b.page, alex);
  await joinWithCode(b.page, code, "Alex");
  await b.page.waitForURL((u) => u.pathname === "/app/");
  return { a: page, b: b.page, sam, alex };
}
/** A plain JPEG of one solid colour, so a test can tell two photos apart by their pixels. */
async function solidJpeg(page, color) {
  const b64 = await page.evaluate(async (c) => {
    const cv = document.createElement("canvas"); cv.width = 400; cv.height = 300;
    const g = cv.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 400, 300);
    const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.95));
    const buf = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (const x of buf) s += String.fromCharCode(x); return btoa(s);
  }, color);
  return jpegFile(Buffer.from(b64, "base64"), `${color.slice(1)}.jpg`);
}
const toast = (page, text) => page.locator("#toasts").getByText(text);
async function finish(page, title, file) {
  await openJob(page, title);
  await page.getByRole("button", { name: "Mark done" }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByLabel("Choose photo").setInputFiles(file);
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(toast(page, new RegExp(`${title}: done`))).toBeVisible();
}

test("H1: after a reopen and a redo, the checker sees the NEWEST after photo (and 'you' is lower-case, M4)", async ({ page, browser }) => {
  const t = await twoPeople(page, browser);
  await addJob(t.a, "Patch the porch step");
  await t.b.goto("/app/");
  await card(t.b, "Patch the porch step").getByRole("button", { name: /^Claim/ }).click();
  await finish(t.b, "Patch the porch step", await solidJpeg(t.b, "#ff0000"));
  await openJob(t.a, "Patch the porch step");
  await t.a.getByRole("button", { name: "Reopen" }).click();
  const r = t.a.getByRole("dialog", { name: "Reopen this job" });
  await r.getByLabel("What still needs doing?").fill("Needs another look");
  await r.getByRole("button", { name: "Reopen" }).click();
  await expect(t.a.getByText('Reopened by you: "Needs another look"')).toBeVisible(); // M4
  await openJob(t.b, "Patch the porch step");
  await expect(t.b.getByText('Reopened by Sam: "Needs another look"')).toBeVisible();
  await t.b.getByRole("button", { name: "Mark done" }).click();
  const d = t.b.getByRole("dialog", { name: "Mark done" });
  await d.getByLabel("Choose photo").setInputFiles(await solidJpeg(t.b, "#0000ff"));
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(t.b.getByText("Done by you.")).toBeVisible(); // M4
  await openJob(t.a, "Patch the porch step");
  const img = t.a.locator("#photos .photo__img").last();
  await expect(img).toBeVisible();
  await expect(t.a.locator("#photos .photo__img")).toHaveCount(1);
  await expect.poll(() => img.evaluate(async (el) => {
    await el.decode();
    const c = document.createElement("canvas"); c.width = el.naturalWidth; c.height = el.naturalHeight;
    const g = c.getContext("2d"); g.drawImage(el, 0, 0);
    const [r, , b] = g.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return b > 200 && r < 60 ? "blue" : r > 200 && b < 60 ? "red" : `other ${r},${b}`;
  })).toBe("blue");
});

test("H3: Mark done with no photo describes the error on both inputs and says it once; L4: a chosen photo is not thrown away without asking", async ({ page }) => {
  const sam = await makeUser("sam");
  await logIn(page, sam);
  await createHousehold(page);
  await addJob(page, "Fix the gate latch");
  await openJob(page, "Fix the gate latch");
  await page.getByRole("button", { name: "Mark done" }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByRole("button", { name: "Mark done" }).click();
  for (const name of ["Take photo", "Choose photo"]) {
    const input = d.getByLabel(name);
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription(/Add an after photo to finish this job\./);
  }
  await expect(page.locator("#live-status")).toHaveText("Add an after photo to finish this job.");
  // L4: pick a photo, then Cancel: asked first; Keep editing keeps the sheet and the photo
  await d.getByLabel("Choose photo").setInputFiles(await solidJpeg(page, "#00aa00"));
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Cancel" }).click();
  const alert = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "Keep editing" }).click();
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog", { name: "Discard your changes?" }).getByRole("button", { name: "Discard changes" }).click();
  await expect(d).toBeHidden();
});

test("L4: Cancel on an untouched Mark done sheet closes at once", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await addJob(page, "Fix the gate latch");
  await openJob(page, "Fix the gate latch");
  await page.getByRole("button", { name: "Mark done" }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByRole("button", { name: "Cancel" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("M1: after Mark done on a card, focus is on the next card's quick action; with nothing left, on the title or 'All caught up'", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await addJob(page, "First job", { who: "Me" });
  await addJob(page, "Second job", { who: "Me" });
  await page.goto("/app/");
  const first = page.getByTestId("job-card").first();
  const firstTitle = (await first.locator(".job__link").textContent()).trim();
  const secondTitle = firstTitle === "First job" ? "Second job" : "First job";
  await first.getByRole("button", { name: /^Mark done/ }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByLabel("Choose photo").setInputFiles(await solidJpeg(page, "#336699"));
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(toast(page, new RegExp(`${firstTitle}: done`))).toBeVisible();
  await expect(page.getByRole("button", { name: `Mark done: ${secondTitle}` })).toBeFocused();
  await page.getByRole("button", { name: `Mark done: ${secondTitle}` }).click();
  const d2 = page.getByRole("dialog", { name: "Mark done" });
  await d2.getByLabel("Choose photo").setInputFiles(await solidJpeg(page, "#996633"));
  await expect(d2.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d2.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByRole("heading", { name: "All caught up." })).toBeFocused();
});

test("M1 fallbacks: finishing the LAST card puts focus on the previous card's quick action; finishing the only card leaves it on #caught-up", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  for (const t of ["Job one", "Job two", "Job three"]) await addJob(page, t, { who: "Me" });
  await page.goto("/app/");
  const cards = page.getByTestId("job-card");
  await expect(cards).toHaveCount(3);
  const titles = (await cards.locator(".job__link").allTextContents()).map((x) => x.trim());
  const last = titles[2], previous = titles[1];
  await cards.nth(2).getByRole("button", { name: /^Mark done/ }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByLabel("Choose photo").setInputFiles(await solidJpeg(page, "#224466"));
  await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(toast(page, new RegExp(`${last}: done`))).toBeVisible();
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole("button", { name: `Mark done: ${previous}` })).toBeFocused(); // no next card, so the one before
  // the only card left in the list (finish the other, then the last one): #caught-up, checked in M1 above for the two-card case
  const only = await page.getByTestId("job-card").count();
  expect(only).toBe(2);
  for (let i = 0; i < 2; i += 1) {
    await cards.first().getByRole("button", { name: /^Mark done/ }).click();
    const dd = page.getByRole("dialog", { name: "Mark done" });
    await dd.getByLabel("Choose photo").setInputFiles(await solidJpeg(page, "#664422"));
    await expect(dd.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await dd.getByRole("button", { name: "Mark done" }).click();
    await expect(cards).toHaveCount(1 - i);
  }
  await expect(page.locator("#caught-up")).toBeFocused();
});

test("M2 and L3: Invite sheet returns focus to Invite someone; the empty board has one Add job, not two", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await expect(page.getByRole("heading", { name: "Nothing on the list yet." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add job" })).toHaveCount(1); // L3: the card's button only
  await page.goto("/app/household/");
  await page.getByRole("button", { name: "Invite someone" }).first().click();
  const s = page.getByRole("dialog", { name: "Invite someone" });
  await expect(s.getByTestId("invite-code")).toBeVisible();
  await s.getByRole("button", { name: "Close" }).click();
  await expect(s).toBeHidden();
  await expect(page.getByRole("button", { name: "Invite someone" }).first()).toBeFocused();
});

test("M3 and the Name sheet copy: 40 characters, nickname, and the confirmed words", async ({ page }) => {
  await logIn(page, await makeUser("sam"));
  await createHousehold(page);
  await page.goto("/app/account/");
  await page.getByRole("button", { name: "Edit name" }).click();
  const s = page.getByRole("dialog", { name: "Your name" });
  const input = s.getByLabel("What should we call you?");
  await expect(input).toHaveAttribute("maxlength", "40");
  await expect(input).toHaveAttribute("autocomplete", "nickname");
  await expect(input).toHaveAccessibleDescription("Everyone in the household sees it.");
  expect((await input.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await input.fill("x".repeat(60));
  expect(await input.inputValue()).toHaveLength(40);
});

test("Iris: a signed-out visit to /app/job/?id=... comes back to that job after logging in", async ({ page }) => {
  const sam = await makeUser("sam");
  await logIn(page, sam);
  await createHousehold(page);
  await addJob(page, "Patch the porch step");
  await openJob(page, "Patch the porch step");
  const url = new URL(page.url());
  await page.context().clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(`${url.pathname}${url.search}`);
  await page.waitForURL(/\/app\/login\//);
  expect(new URL(page.url()).searchParams.get("next")).toBe(`${url.pathname}${url.search}`);
  await page.getByLabel("Email").fill(sam.email);
  await page.getByLabel("Password", { exact: true }).fill(sam.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => u.pathname === "/app/job/");
  expect(new URL(page.url()).search).toBe(url.search);
  await expect(page.getByRole("heading", { level: 1, name: "Patch the porch step" })).toBeVisible();
});
