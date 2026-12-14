#!/usr/bin/env node
// Card V3: record the landing-page demo clip (Jessica's phone, one continuous recording) against the local runner.
//
//   node tests/local/run.mjs main                       (in another shell; leave it running)
//   QA_SCRATCH=<dir> node tests/video/record.mjs [outDir]
//
// Writes <outDir>/clip-frames/*.jpg + clip.ffconcat (390x844 CSS px; the page renders at deviceScaleFactor 2 but Chromium's screencast delivers CSS-pixel frames, so the clip is 390x844) and <outDir>/marks.json
// (shot id -> start/end in ms on the clip timeline). assemble.mjs cuts the clip with those marks.
// Everything is invented demo data (docs/design/flows/demo-video.md section 4). Dummy keys only; nothing real is called.
// Ryan's steps (the second phone) happen over HTTP as Ryan, never on screen.
import { chromium } from "playwright";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK, ORIGIN, SCRATCH, seed } from "../e2e/helpers/env.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const OUT = path.resolve(process.argv[2] ?? path.join(SCRATCH, "demo-video"));
const ASSETS = path.join(REPO, "docs/design/video/assets");
const TAP_CSS = fs.readFileSync(path.join(REPO, "docs/design/video/tap-ring.css"), "utf8");
// The clock is fixed to 9:41 a.m. in the household's time zone on the day of the run. The storyboard asks for a Saturday, but the photo
// captions ("After: Dec 14") come from the mock server's real timestamps, so any other date would contradict them on screen.
const TZ = "America/New_York";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); // YYYY-MM-DD
const offset = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName").value.replace("GMT", "") || "+00:00";
const FIXED = new Date(`${today}T09:41:00${offset}`);
const VIEW = { width: 390, height: 844 };
const MASK_CSS = `
  /* Recording-only mask (never app code): the invite Link value is blurred so no dev host or token shows. The Code line stays visible. */
  [data-testid="invite-link"] { filter: blur(7px); user-select: none; }
`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

// ---------- people (invented; example.com addresses never appear on screen) ----------
async function makeUser(first) {
  const email = `${first.toLowerCase()}.${crypto.randomBytes(3).toString("hex")}@example.com`; // unique per run; never shown on screen
  const r = await post(`${MOCK.supabase}/__mock/users`, { email });
  if (!r.ok) throw new Error(`could not create ${first}: ${r.status} ${await r.text()}`);
  return { first, email, password: seed().password };
}
async function token(u) {
  const r = await fetch(`${MOCK.supabase}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json", apikey: seed().publishableKey }, body: JSON.stringify({ email: u.email, password: u.password }) });
  if (!r.ok) throw new Error(`sign-in failed for ${u.first}: ${r.status}`);
  return (await r.json()).access_token;
}
async function rpc(tok, name, args) {
  const r = await fetch(`${MOCK.supabase}/rest/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json", apikey: seed().publishableKey, authorization: `Bearer ${tok}` }, body: JSON.stringify(args) });
  const t = await r.text();
  if (r.status >= 300) throw new Error(`${name}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}
const first = (x) => (Array.isArray(x) ? x[0] : x);

async function loginState(browser, u, file) {
  const ctx = await browser.newContext({ viewport: VIEW, locale: "en-US", timezoneId: TZ, serviceWorkers: "block" });
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/app/login/`);
  await page.waitForLoadState("networkidle"); await sleep(800); // the form hydrates after load; an early fill is wiped
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Password", { exact: true }).fill(u.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((x) => !x.pathname.startsWith("/app/login/"));
  await ctx.storageState({ path: file });
  await ctx.close();
}

// ---------- main ----------
fs.mkdirSync(OUT, { recursive: true });
const tmp = path.join(OUT, "tmp"); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
await post(`${MOCK.places}/__mock/reset`); // clear the Places mock, then choose the demo set (3 businesses, no ratings)
if (!(await post(`${MOCK.places}/__mock/fixtures`, { set: "demo" })).ok) throw new Error("Places mock has no demo fixture set");

const browser = await chromium.launch();
const jessica = await makeUser("Jessica"), ryan = await makeUser("Ryan");
await loginState(browser, jessica, path.join(tmp, "jessica.json"));
const ryanTok = await token(ryan);

const ctx = await browser.newContext({
  storageState: path.join(tmp, "jessica.json"),
  viewport: VIEW, screen: VIEW, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  locale: "en-US", timezoneId: TZ, colorScheme: "light", reducedMotion: "no-preference",
  serviceWorkers: "block", bypassCSP: true, // bypassCSP only so the recorder's own tap-ring and mask styles can be injected
});
await ctx.clock.setFixedTime(FIXED);
// The tap ring and the invite mask are injected into every page of the RECORDED context only.
await ctx.addInitScript(({ css }) => {
  const add = () => { const s = document.createElement("style"); s.setAttribute("data-recorder", ""); s.textContent = css; document.documentElement.append(s); };
  if (document.documentElement) add(); else document.addEventListener("DOMContentLoaded", add, { once: true });
}, { css: TAP_CSS + MASK_CSS });

const page = await ctx.newPage();
// Playwright recordVideo and the CDP screencast both deliver CSS-pixel frames (390x844), more than the 296x640 slot needs. This uses the screencast for exact frame timestamps:
// JPEG frames with their timestamps, written to clip-frames/ and listed in clip.ffconcat with their durations.
const FRAMES = path.join(OUT, "clip-frames"); fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
const cdp = await ctx.newCDPSession(page);
const got = []; // { file, ts }
cdp.on("Page.screencastFrame", async (ev) => {
  const file = path.join(FRAMES, `${String(got.length).padStart(6, "0")}.jpg`);
  fs.writeFileSync(file, Buffer.from(ev.data, "base64")); got.push({ file, ts: ev.metadata.timestamp });
  await cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: VIEW.width * 2, maxHeight: VIEW.height * 2, everyNthFrame: 1 });
await page.goto("about:blank"); await sleep(400);
const t0 = Date.now(); // marks are in ms from here; the first screencast frame is aligned to it at the end
const marks = {}; const now = () => Date.now() - t0;
const mark = (id, edge) => { (marks[id] ??= {})[edge] = now(); console.log(`  ${id} ${edge} ${(now() / 1000).toFixed(2)}s`); };
// Each shot is padded with a hold on its final state to at least its storyboard length (seconds); assemble.mjs trims to the exact length.
const TARGETS = { "2.1": 3, "2.2": 5, "2.3": 3, "2.4": 3, "3.1": 3, "3.2": 6, "3.3": 4, "3.4": 3, "4.1": 6, "4.2": 5, "4.3": 3, "5.1": 4, "5.2": 4, "5.3": 6, "5.4": 4 };
// DOM scan at the start and end of every shot: no dev host, address, token, key, "undefined" or error text in anything on screen.
// The invite Link value is the one allowed exception, and only while its blur is applied (checked).
const BAD = /localhost|127\.0\.0\.1|@|example\.(com|test)|undefined|\bNaN\b|\[object|\berror\b|couldn't|failed|\btoken\b|apikey|sb_(publishable|secret)|eyJ[A-Za-z0-9_-]{10,}/i;
const scans = [];
async function scan(id, edge) {
  const r = await page.evaluate(() => {
    const link = document.querySelector('[data-testid="invite-link"]');
    const blurred = link ? /blur/.test(getComputedStyle(link).filter) : null;
    const c = document.body.cloneNode(true); c.querySelectorAll('[data-testid="invite-link"], script, style').forEach((n) => n.remove());
    return { text: c.innerText ?? c.textContent, blurred, url: location.pathname };
  });
  const hits = (r.text.match(new RegExp(BAD.source, "gi")) ?? []);
  if (r.blurred === false) hits.push("invite link is not blurred");
  scans.push({ id, edge, url: r.url, inviteLinkBlurred: r.blurred, hits });
  if (hits.length) { console.error(`  SCAN HIT ${id} ${edge}: ${JSON.stringify(hits)}`); process.exitCode = 1; }
}
const shot = async (id, fn) => {
  mark(id, "start"); const a = now(); await scan(id, "start"); await fn();
  const want = TARGETS[id] * 1000 + 250; if (now() - a < want) await sleep(want - (now() - a));
  await scan(id, "end"); mark(id, "end");
};

/** Show the tap ring at the element's centre, then click. The ring is aria-hidden and pointer-events: none. */
async function tap(locator, { after = 350 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await page.evaluate(([x, y]) => {
    const d = document.createElement("div"); d.className = "hl-tap-ring"; d.setAttribute("aria-hidden", "true");
    d.style.left = x + "px"; d.style.top = y + "px"; document.body.append(d); setTimeout(() => d.remove(), 800);
  }, [b.x + b.width / 2, b.y + b.height / 2]);
  await sleep(160);
  await locator.click();
  await sleep(after);
}
const nav = (name) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
const toastText = (re) => page.getByText(re).first().waitFor({ state: "visible", timeout: 10000 });

try {
  // ---- Chapter 2: Home setup ----
  await page.goto(`${ORIGIN}/app/start/`);
  await page.getByRole("button", { name: /Start a household/ }).waitFor();
  await shot("2.1", async () => {
    await sleep(1500);
    await tap(page.getByRole("button", { name: /Start a household/ }), { after: 600 });
  });
  await shot("2.2", async () => {
    const hn = page.getByRole("textbox", { name: "Household name" }); await tap(hn, { after: 100 });
    await hn.fill(""); await hn.pressSequentially("Demo House", { delay: 80 });
    const me = page.getByRole("textbox", { name: "What should we call you?" }); await me.fill(""); await tap(me, { after: 100 });
    await me.pressSequentially("Jessica", { delay: 80 });
    await sleep(1900);
    await tap(page.getByRole("button", { name: "Create household" }), { after: 0 });
    await page.waitForURL((u) => u.pathname === "/app/");
  });
  await shot("2.3", async () => { await toastText(/Household created/); await sleep(2400); });
  let code;
  await shot("2.4", async () => {
    await tap(nav("Household"), { after: 900 });
    await tap(page.getByRole("button", { name: "Invite someone" }).first(), { after: 300 });
    const dlg = page.getByRole("dialog", { name: "Invite someone" });
    code = (await dlg.getByTestId("invite-code").textContent()).trim();
    await sleep(1700);
  });
  await tap(page.getByRole("dialog", { name: "Invite someone" }).getByRole("button", { name: "Close" }), { after: 300 });

  // Ryan (second phone, never recorded) joins with the code.
  await rpc(ryanTok, "redeem_invite", { p_code: code, p_display_name: "Ryan" });
  const jTok = await token(jessica);
  const hid = (await (await fetch(`${MOCK.supabase}/rest/v1/my_household?select=household_id`, { headers: { apikey: seed().publishableKey, authorization: `Bearer ${jTok}` } })).json())[0].household_id;

  // ---- Chapter 3: Sharing and claiming jobs ----
  await page.reload(); await page.getByText("Ryan").first().waitFor(); await sleep(1800); // let the page transition settle // reload off camera, so no loading skeleton is in the shot
  await shot("3.1", async () => { await sleep(2800); });
  await shot("3.2", async () => {
    await tap(nav("Jobs"), { after: 800 });
    await tap(page.getByRole("button", { name: "Replace HVAC filter" }), { after: 700 });
    await tap(page.getByRole("radio", { name: "Ryan" }), { after: 900 });
    await tap(page.getByRole("dialog").getByRole("button", { name: "Save" }), { after: 0 });
    await toastText(/Added: Replace HVAC filter/); await sleep(1000);
  });
  await rpc(ryanTok, "create_chore", { p_household_id: hid, p_title: "Clean the gutters", p_notes: null, p_room: "Outside", p_category: "gutter", p_severity: "normal", p_due_on: null, p_repeat_unit: null, p_repeat_every: null });
  await shot("3.3", async () => {
    await tap(page.getByRole("button", { name: "Refresh" }), { after: 900 });
    await tap(page.getByRole("button", { name: "Claim: Clean the gutters" }), { after: 0 });
    await toastText(/On your list: Clean the gutters/); await sleep(1500);
  });
  await shot("3.4", async () => { await sleep(3000); });

  // ---- Chapter 4: Snap-to-Task ----
  await shot("4.1", async () => {
    await tap(page.getByRole("button", { name: "Add job" }).first(), { after: 500 });
    const sheet = page.getByRole("dialog", { name: "Add a job" });
    const t = sheet.getByRole("textbox", { name: "What needs doing?" }); await tap(t, { after: 100 });
    await t.pressSequentially("Fix the leaky kitchen tap", { delay: 45 });
    await tap(sheet.getByRole("radio", { name: "Me" }), { after: 400 });
    await sheet.getByLabel("Choose photo").setInputFiles(path.join(ASSETS, "tap-before.jpg"));
    await sheet.getByText("Ready to add.").waitFor(); await sleep(700);
    await tap(sheet.getByText("More details"), { after: 300 });
    const room = sheet.getByLabel("Room", { exact: true }); await tap(room, { after: 100 }); await room.pressSequentially("Kitchen", { delay: 45 });
    await sleep(300);
    await tap(sheet.getByRole("button", { name: "Save" }), { after: 0 });
    await toastText(/Added: Fix the leaky kitchen tap/); await sleep(600);
  });
  await shot("4.2", async () => {
    await tap(page.getByRole("button", { name: "Mark done: Fix the leaky kitchen tap" }), { after: 700 });
    const sheet = page.getByRole("dialog", { name: "Mark done" });
    await sheet.getByLabel("Choose photo").setInputFiles(path.join(ASSETS, "tap-after.jpg"));
    await sheet.getByText("Ready to add.").waitFor(); await sleep(900);
    await tap(sheet.getByRole("button", { name: "Mark done" }), { after: 0 });
    await toastText(/That's one less thing/); await sleep(1200);
  });
  await shot("4.3", async () => {
    await tap(page.getByRole("radio", { name: "Done" }), { after: 700 });
    await tap(page.getByRole("link", { name: /Fix the leaky kitchen tap/ }).first(), { after: 800 });
    await page.getByText("Done by you.").waitFor(); await sleep(1500);
  });

  // Ryan adds the bathroom job (second phone, during the chapter 5 title card).
  await rpc(ryanTok, "create_chore", { p_household_id: hid, p_title: "Drip under the bathroom sink", p_notes: null, p_room: "Bathroom", p_category: "plumbing", p_severity: "normal", p_due_on: null, p_repeat_unit: null, p_repeat_every: null });

  // ---- Chapter 5: Finding a pro ----
  await page.goto(`${ORIGIN}/app/`); // the board, Done filter reset
  await page.getByRole("link", { name: /Drip under the bathroom sink/ }).first().waitFor(); await sleep(600); // loaded before the shot starts
  await shot("5.1", async () => {
    await sleep(300);
    await tap(page.getByRole("button", { name: "Refresh" }), { after: 700 });
    await tap(page.getByRole("link", { name: /Drip under the bathroom sink/ }).first(), { after: 800 });
    await tap(page.getByRole("button", { name: "More" }), { after: 500 });
    await tap(page.getByRole("button", { name: "Needs a pro" }), { after: 300 });
    await sleep(1400);
  });
  await shot("5.2", async () => {
    await tap(page.getByRole("button", { name: "Mark and find pros" }), { after: 700 });
    const zip = page.getByRole("textbox", { name: "ZIP code" }); await tap(zip, { after: 100 }); await zip.pressSequentially("12345", { delay: 70 });
    await sleep(300);
    await tap(page.getByRole("button", { name: "Save ZIP code and search" }), { after: 0 });
    await toastText(/ZIP code saved/); await sleep(300);
  });
  // Let the "Marked as a pro" toast clear before 5.3 starts: it would sit on top of Hearthlist's own note, which must be readable.
  await sleep(6500); // toasts last a few seconds; this stretch is cut from the video
  await shot("5.3", async () => {
    await page.getByText(/Results for/).first().waitFor({ timeout: 15000 });
    await page.evaluate(() => window.scrollTo({ top: 0 }));
    await sleep(2000);
    await page.evaluate(() => window.scrollTo({ top: document.querySelector('[data-testid="pro-card"], .pro-card')?.getBoundingClientRect().top + window.scrollY - 140 || 600, behavior: "smooth" }));
    await sleep(3400);
  });
  await shot("5.4", async () => {
    await tap(page.getByRole("button", { name: "Save to this job: Example Plumbing 1" }), { after: 0 });
    await toastText(/Saved to this job/); await sleep(2200);
  });
  await sleep(500);
} catch (e) {
  await page.screenshot({ path: path.join(OUT, "FAILED.png") }).catch(() => {});
  console.error("recording failed:", e.message, "\nscreenshot:", path.join(OUT, "FAILED.png"));
  process.exitCode = 1;
}

await sleep(400);
await cdp.send("Page.stopScreencast").catch(() => {});
const tEnd = Date.now();
await ctx.close();
// ffconcat list with real frame durations. Time zero is t0 (the wall clock at the first mark), so marks.json lines up with the clip.
const t0s = t0 / 1000, endS = tEnd / 1000;
const list = ["ffconcat version 1.0"];
got.forEach((g, i) => { const next = i + 1 < got.length ? got[i + 1].ts : endS; list.push(`file ${path.basename(FRAMES)}/${path.basename(g.file)}`, `duration ${Math.max(0.001, next - g.ts).toFixed(4)}`); });
list.push(`file ${path.basename(FRAMES)}/${path.basename(got.at(-1).file)}`);
fs.writeFileSync(path.join(OUT, "clip.ffconcat"), list.join("\n") + "\n");
const firstOffset = (got[0].ts - t0s) * 1000; // positive: the first frame arrived after t0
fs.writeFileSync(path.join(OUT, "marks.json"), JSON.stringify({ viewport: VIEW, fixed: FIXED.toISOString(), clipStartOffsetMs: Math.round(firstOffset), frames: got.length, marks, domScan: scans }, null, 2));
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`clip: ${got.length} frames, ${path.join(OUT, "clip.ffconcat")} (${(now() / 1000).toFixed(1)} s of actions)`);
