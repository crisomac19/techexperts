// Helpers for the v2.3 Job notifications specs (docs/qa/v2-notify-plan notes in docs/qa/v2-verdict.md, ADR 0007 section 9).
//
// What is real and what is stubbed:
//   real     the app (served by netlify dev from the scratch copy, its real CSP headers), the Supabase mock backed by the real migrations (PGlite),
//            the real notify_begin RPC, and the REAL functions netlify/functions/notify.mjs and notify-token.mjs with their real guard.
//   stubbed  OneSignal's CDN script (page.route on cdn.onesignal.com: a fake SDK, never a request to the real CDN), the system notification
//            permission (a scriptable Notification.permission), and OneSignal's API (the mock on 127.0.0.1:54334 through DEV_ONESIGNAL_URL).
//   bridged  /api/notify and /api/notify/token are answered by the function code running IN THIS PROCESS ("function host"), because the local runner's URL
//            is http://localhost:<port> while notify.mjs refuses a link that is not https (jobUrl, ADR 0007 NT-SEC-5 c) and the guard accepts only the origin of URL.
//            The browser's request (method, headers, body, token) is replayed to the real handler with Origin and Sec-Fetch-Site set to the site's https origin.
//            Finding for Rafa: a dev-only http allowance for localhost under CONTEXT=dev would let netlify dev serve these two routes itself.
// /api/public-config is real, then the app ID is injected for the specs that need the feature live (the runner sets no ONESIGNAL_APP_ID so that every
// other spec, and flow scenario 1, run with the feature off).
import crypto from "node:crypto";
import { expect } from "@playwright/test";
import { MOCK, ORIGIN, seed } from "./env.mjs";
import { hydrated } from "./console.mjs";
import { makeUser, logIn, createHousehold, makeInvite, joinWithCode } from "./v2.mjs";

export const APP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const SITE_URL = "https://hearthlist.example";
const part = (...p) => p.join("");

// ---------------------------------------------------------------- the function host (real handlers, in this process)
let loaded = null;
export async function functionHost() {
  if (loaded) return loaded;
  const idv = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const env = {
    CONTEXT: "dev", URL: SITE_URL, SUPABASE_URL: MOCK.supabase, SUPABASE_PUBLISHABLE_KEY: seed().publishableKey,
    ONESIGNAL_APP_ID: APP_ID, ONESIGNAL_REST_API_KEY: part("os_v2_", "app_", crypto.randomBytes(18).toString("hex")), // a dummy built at run time
    ONESIGNAL_IDV_PRIVATE_KEY: Buffer.from(idv.privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64"),
    DEV_ONESIGNAL_URL: MOCK.onesignal,
  };
  const mods = { notify: (await import("../../../netlify/functions/notify.mjs")).default, token: (await import("../../../netlify/functions/notify-token.mjs")).default };
  loaded = { env, mods, publicKey: idv.publicKey, restKey: env.ONESIGNAL_REST_API_KEY };
  return loaded;
}
const applyEnv = (env, over = {}) => { const merged = { ...env, ...over }; for (const [k, v] of Object.entries(merged)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } if (!("NOTIFY_ENABLED" in merged)) delete process.env.NOTIFY_ENABLED; };

// ---------------------------------------------------------------- the fake SDK (served for https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js)
// It records every call in sessionStorage.__qa_os (so a reload keeps the history), links an External ID in localStorage.__qa_os_ext, and asks the page's
// fake permission. It stores the shape of a token, never the token.
const SDK_STUB = `(() => {
  const ls = localStorage, ss = sessionStorage;
  const log = (e) => { const a = JSON.parse(ss.getItem("__qa_os") || "[]"); a.push({ ...e, at: Date.now() }); ss.setItem("__qa_os", JSON.stringify(a)); };
  const claims = (t) => { try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; } };
  const OneSignal = {
    User: { get externalId() { return ls.getItem("__qa_os_ext") || undefined; }, addEventListener() {}, PushSubscription: { optIn: async () => log({ m: "optIn" }) } },
    init: async (o) => { log({ m: "init", o }); },
    login: async (id, tok) => { const c = claims(tok || ""); log({ m: "login", id, jwt: Boolean(c), tokenFor: c?.identity?.external_id, iss: c?.iss }); ls.setItem("__qa_os_ext", id); },
    logout: async () => { log({ m: "logout" }); ls.removeItem("__qa_os_ext"); },
    updateUserJwt: async () => {},
    Notifications: { requestPermission() {
      const before = (window.__np?.events ?? []).slice();
      log({ m: "requestPermission", active: navigator.userActivation.isActive, events: before });
      const next = ss.getItem("__qa_next") || "granted";
      if (next === "granted" || next === "denied") ss.setItem("__qa_perm", next);
      return Promise.resolve(next === "granted");
    } },
  };
  const q = window.OneSignalDeferred || [];
  window.OneSignalDeferred = { push: (fn) => fn(OneSignal) };
  q.forEach((fn) => fn(OneSignal));
})();`;

const INIT_SCRIPT = ({ perm, standalone }) => `(() => {
  const ss = sessionStorage;
  if (ss.getItem("__qa_perm") === null) ss.setItem("__qa_perm", ${JSON.stringify(perm)});
  Object.defineProperty(Notification, "permission", { get: () => ss.getItem("__qa_perm"), configurable: true });
  ${standalone ? 'Object.defineProperty(navigator, "standalone", { value: true, configurable: true });' : ""}
  const events = (window.__np = { events: [] }).events;
  document.addEventListener("click", () => events.push("click"), true);
  const f = window.fetch.bind(window);
  window.fetch = (u, ...a) => { try { events.push("fetch:" + new URL(typeof u === "string" ? u : u.url, location.href).pathname); } catch { /* ignore */ } return f(u, ...a); };
})();`;

export const UA = {
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  desktop: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

/**
 * One "device": a fresh browser context with its own storage, the fake permission and SDK, the function host bridge and the public-config switch.
 * @param {object} o  project (test.info().project.use), platform "android"|"iphone"|"desktop", perm initial permission, standalone, live (inject the app ID),
 *   colorScheme, reducedMotion, hostEnv (env overrides for the function host, e.g. { NOTIFY_ENABLED: "false" })
 */
export async function device(browser, o = {}) {
  const { project, platform = "android", perm = "default", standalone = false, live = true, colorScheme, reducedMotion, hostEnv = {}, viewport } = o;
  const host = await functionHost();
  const vp = viewport ?? project?.viewport ?? { width: 1280, height: 720 };
  const mobile = vp.width < 700;
  const ctx = await browser.newContext({
    baseURL: ORIGIN, serviceWorkers: "block", locale: "en-US", viewport: vp, ...(mobile ? { hasTouch: true, isMobile: platform !== "desktop", deviceScaleFactor: 2 } : {}),
    ...(UA[platform] ? { userAgent: UA[platform] } : {}), ...(colorScheme ? { colorScheme } : {}), ...(reducedMotion ? { reducedMotion } : {}),
  });
  await ctx.addInitScript(INIT_SCRIPT({ perm, standalone }));
  const dev = { ctx, host, hostEnv, live, cdn: [], oneSignalOther: [], calls: [], tokenCalls: [], pages: [] };
  dev.setLive = (v) => { dev.live = v; };

  // Every request to a OneSignal host is counted. The SDK script itself is the stub; anything else is answered 204 (the browser should never call api.onesignal.com).
  await ctx.route(/^https:\/\/([a-z0-9-]+\.)?onesignal\.com\//i, async (route) => {
    const req = route.request(); const url = req.url();
    dev.cdn.push({ url, from: req.frame()?.url() ?? "" });
    if (url.startsWith("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js")) return route.fulfill({ status: 200, contentType: "application/javascript", body: SDK_STUB, headers: { "access-control-allow-origin": "*" } });
    dev.oneSignalOther.push(url);
    return route.fulfill({ status: 204, body: "" });
  });
  await ctx.route("**/api/public-config", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: dev.live ? { ...body, onesignalAppId: APP_ID } : body });
  });
  const bridge = (name, calls) => async (route) => {
    const req = route.request();
    if (dev.mode === "abort") { calls.push({ path: name, aborted: true }); return route.abort("failed"); }
    applyEnv(host.env, dev.hostEnv);
    const headers = { ...req.headers(), origin: SITE_URL, "sec-fetch-site": "same-origin" };
    delete headers.host; delete headers["content-length"];
    const body = req.postData();
    const t0 = Date.now();
    const res = await host.mods[name === "/api/notify" ? "notify" : "token"](new Request(SITE_URL + name, { method: req.method(), headers, body: req.method() === "GET" ? undefined : body }), { requestId: crypto.randomBytes(6).toString("hex") });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    calls.push({ path: name, method: req.method(), auth: /^Bearer /.test(req.headers().authorization ?? ""), body: body ? JSON.parse(body) : null, status: res.status, json, ms: Date.now() - t0, keepalive: undefined });
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: text });
  };
  await ctx.route("**/api/notify", bridge("/api/notify", dev.calls));
  await ctx.route("**/api/notify/token", bridge("/api/notify/token", dev.tokenCalls));

  dev.newPage = async () => { const p = hydrated(await ctx.newPage()); const errs = []; p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); }); p.on("pageerror", (e) => errs.push(String(e))); p.consoleErrors = errs; dev.pages.push(p); return p; };
  dev.page = await dev.newPage();
  dev.close = async () => { await ctx.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}); await ctx.close().catch(() => {}); };
  return dev;
}

// ---------------------------------------------------------------- reading the page's fake SDK and permission state
export const sdkLog = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("__qa_os") || "[]"));
export const sdkCalls = async (page, name) => (await sdkLog(page)).filter((e) => e.m === name);
export const setNextPrompt = (page, next) => page.evaluate((n) => sessionStorage.setItem("__qa_next", n), next); // "granted" | "denied" | "dismiss"
export const setPermission = (page, p) => page.evaluate((v) => sessionStorage.setItem("__qa_perm", v), p);
export const permissionNow = (page) => page.evaluate(() => Notification.permission);
export const linkedId = (page) => page.evaluate(() => localStorage.getItem("__qa_os_ext"));
export const lsGet = (page, k) => page.evaluate((key) => localStorage.getItem(key), k);
export const events = (page) => page.evaluate(() => window.__np.events.slice());

// ---------------------------------------------------------------- a household of two on two devices
/** Sam (creator, device a) and Alex (device b) in one household. Returns the devices, pages and user ids. */
export async function pair(browser, project, over = {}) {
  const [sam, alex] = [await makeUser("sam"), await makeUser("alex")];
  const a = await device(browser, { project, ...over.a });
  const b = await device(browser, { project, ...over.b });
  await logIn(a.page, sam);
  await createHousehold(a.page, { name: "Our home", me: "Sam" });
  const { code } = await makeInvite(a.page);
  await logIn(b.page, alex);
  await joinWithCode(b.page, code, "Alex");
  await b.page.waitForURL((u) => u.pathname === "/app/");
  return { sam, alex, a, b, close: async () => { await a.close(); await b.close(); } };
}

/** The job id from a job page URL. */
export const jobIdOf = (page) => new URL(page.url()).searchParams.get("id");

/** A creates a job for B through the Add job sheet, then returns its id (read from the job page). */
export async function createJobFor(page, title, who) {
  await page.goto("/app/");
  await page.getByRole("button", { name: "Add job" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a job" });
  await sheet.getByLabel("What needs doing?").fill(title);
  if (who) await sheet.getByRole("radio", { name: who }).check();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const c = page.getByTestId("job-card").filter({ hasText: title });
  await expect(c).toBeVisible();
  await c.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return jobIdOf(page);
}

/** Assign the job on the open job page to `name` through the Assign sheet. */
export async function assignTo(page, name) {
  await page.getByRole("button", { name: /^Assign to/ }).click();
  const s = page.getByRole("dialog", { name: "Assign this job" });
  await s.getByRole("button", { name }).click();
  await expect(s).toBeHidden();
}

/** Waits until the mock has seen `n` requests (the alert call is fire and forget in the page). */
import { onesignalRequests } from "./mock.mjs";
export async function waitForOneSignal(n, { timeout = 8000 } = {}) {
  await expect.poll(async () => (await onesignalRequests()).length, { timeout, message: `OneSignal mock requests (wanted ${n})` }).toBeGreaterThanOrEqual(n);
  return onesignalRequests();
}
export const settle = (page, ms = 400) => page.waitForTimeout(ms);

/** Forget the OneSignal mock's requests only (resetMocks() would wipe the database too). */
export const resetOnesignal = () => fetch(`${MOCK.onesignal}/__mock/reset`, { method: "POST" });

/** One person with a household of one, on one device (platform, perm, standalone, live as for device()). */
export async function solo(browser, o = {}) {
  const user = await makeUser(o.label ?? "solo");
  const d = await device(browser, o);
  await logIn(d.page, user);
  await createHousehold(d.page, { name: "Our home", me: "Sam" });
  return { user, d };
}
/** Reload-proof wait until the Account Notifications section shows a status word. */
export const statusOf = (page) => page.locator("#notify-status");
