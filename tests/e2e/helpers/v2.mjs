// Helpers for the v2 job-board journeys (docs/qa/v2-plan.md J1 to J12). Role and label selectors only; test ids where Juno provides them.
import { expect } from "@playwright/test";
import crypto from "node:crypto";
import { MOCK, seed, ORIGIN } from "./env.mjs";
import { expectNoAxeViolations as axeNow } from "./axe.mjs";
import { inspectImage } from "../../mocks/supabase.mjs";

const j = (r) => r.json();
const control = (p, body, method = "POST") => fetch(`${MOCK.supabase}/__mock${p}`, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });

/** A confirmed email and password user in the mock (the run's seed password). */
export async function makeUser(label) {
  const email = `${label}-${crypto.randomBytes(3).toString("hex")}@hearthlist.test`;
  const r = await control("/users", { email });
  if (!r.ok) throw new Error(`mock /users failed: ${r.status}`);
  return { ...(await j(r)), password: seed().password };
}

export async function logIn(page, user, next) {
  await page.goto(`/app/login/${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/app/login/"));
}

/** First run F1 to F2: start a household and land on the board. */
export async function createHousehold(page, { name = "Our home", me = "Sam" } = {}) {
  await expect(page).toHaveURL(/\/app\/start\//);
  await page.getByRole("button", { name: /Start a household/ }).click();
  await page.getByRole("textbox", { name: "Household name" }).fill(name);
  await page.getByRole("textbox", { name: "What should we call you?" }).fill(me);
  const go = page.getByRole("button", { name: "Create household" });
  await expect(go).toBeEnabled();
  await go.click();
  await page.waitForURL((u) => u.pathname === "/app/");
}

/** Household screen, Invite someone: returns the one-time code and link, then closes the sheet. */
export async function makeInvite(page) {
  await page.goto("/app/household/");
  await page.getByRole("button", { name: "Invite someone" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Invite someone" });
  const code = (await dialog.getByTestId("invite-code").textContent()).trim();
  const link = (await dialog.getByTestId("invite-link").textContent()).trim();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  return { code, link };
}

/** F3: type a code (or paste a link) and a name, join, land on the board. */
export async function joinWithCode(page, code, me = "Alex") {
  await page.goto("/app/start/");
  await page.getByRole("button", { name: /Join a household/ }).click();
  await page.getByRole("textbox", { name: "Invite link or code" }).fill(code);
  await page.getByRole("textbox", { name: "What should we call you?" }).fill(me);
  const go = page.getByRole("button", { name: "Join household" });
  await expect(go).toBeEnabled();
  await go.click();
}

export const board = (page) => page.getByTestId("job-card");
export const card = (page, title) => board(page).filter({ hasText: title });

/** B2: add a job with just a title (and optionally a photo file path or buffer, and who has it). */
export async function addJob(page, title, { photo, who } = {}) {
  await page.goto("/app/");
  await page.getByRole("button", { name: "Add job" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a job" });
  await sheet.getByLabel("What needs doing?").fill(title);
  if (who) await sheet.getByRole("radio", { name: who }).check();
  if (photo) await sheet.getByLabel("Choose photo").setInputFiles(photo);
  if (photo) await expect(sheet.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(card(page, title)).toBeVisible();
}

export async function openJob(page, title) {
  await page.goto("/app/");
  await card(page, title).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

// ---- photos
/** A real JPEG with Exif (GPS), XMP and a long edge of 2400 px: pixels from Chromium's canvas, metadata added here. */
export async function gpsJpeg(page, { w = 2400, h = 1800 } = {}) {
  const b64 = await page.evaluate(async ({ w, h }) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.fillStyle = "#3b6ea5"; g.fillRect(0, 0, w, h); g.fillStyle = "#f2c14e"; g.fillRect(w / 4, h / 4, w / 2, h / 2);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    const buf = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (const x of buf) s += String.fromCharCode(x); return btoa(s);
  }, { w, h });
  const jpeg = Buffer.from(b64, "base64");
  const withMeta = Buffer.concat([jpeg.subarray(0, 2), exifSegment(), xmpSegment(), jpeg.subarray(2)]);
  const seen = inspectImage(withMeta); // positive control: the fixture really carries what the stripper must remove
  if (!(seen.format === "jpeg" && seen.hasExif && seen.hasXmp && seen.hasGps)) throw new Error(`fixture is not tagged: ${JSON.stringify(seen)}`);
  return withMeta;
}
function exifSegment() {
  // TIFF (little endian): IFD0 { Orientation=1, GPSInfo -> GPS IFD { GPSLatitudeRef "N", GPSLatitude 40/1 26/1 46/1 } }, plus "GPS\0" ascii the way many cameras leave GPS area strings.
  const t = Buffer.alloc(256);
  let o = 0; const w16 = (v) => { t.writeUInt16LE(v, o); o += 2; }; const w32 = (v) => { t.writeUInt32LE(v, o); o += 4; };
  t.write("II", 0, "latin1"); o = 2; w16(42); w32(8);
  w16(2); w16(0x0112); w16(3); w32(1); w16(1); w16(0); w16(0x8825); w16(4); w32(1); w32(38); w32(0);   // IFD0 at 8, 2 entries (ends at 8+2+24+4=38)
  w16(2); w16(1); w16(2); w32(2); t.write("N\0", o, "latin1"); o += 4; w16(2); w16(5); w32(3); w32(62); w32(0); // GPS IFD at 38
  o = 62; for (const [n, d] of [[40, 1], [26, 1], [46, 1]]) { w32(n); w32(d); }
  t.write("GPS\0", o, "latin1"); o += 4;
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t.subarray(0, o)]);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), u16(body.length + 2), body]);
}
function xmpSegment() {
  const xml = '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="40,26.767N" exif:GPSLongitude="79,58.933W"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
  const body = Buffer.concat([Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1"), Buffer.from(xml, "latin1")]);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), u16(body.length + 2), body]);
}
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

/** A small plain JPEG (no metadata) as a Playwright file payload. */
export const jpegFile = (buf, name = "IMG_0042.jpg") => ({ name, mimeType: "image/jpeg", buffer: buf });

/** What the storage mock holds right now (format, size, hasExif, hasXmp, hasGps). */
export const storedObjects = async () => (await control("/storage/objects", null, "GET")).json();

/** Run SQL as the database owner (admin) through the mock's own handle, for setup the UI cannot do (J12). */
export const adminSql = async (sql, opts = {}) => { const r = await control("/sql", { sql, ...opts }); if (!r.ok) throw new Error(`mock /sql failed: ${r.status} ${await r.text()}`); return j(r); };

export const requests = async () => (await fetch(`${MOCK.supabase}/__mock/requests`)).json();
export const ORIGIN_URL = ORIGIN;

/** Re-run every migration (they are re-runnable) to restore what a test dropped. */
// The v2.2 migration widens my_household (a view column cannot be dropped), so the older migration that recreates it with fewer
// columns would fail on a replay: drop the view first and let the migrations rebuild it in order (chores, then pros adds zip).
export const restoreSchema = async () => { await adminSql("drop view if exists public.my_household"); return adminSql("", { migrations: true }); };

/** axe after every transition has finished (a dialog that is still fading in gives false contrast readings). */
export async function axe(page, label) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))).catch(() => {});
  await page.waitForTimeout(150);
  await axeNow(page, label);
}
