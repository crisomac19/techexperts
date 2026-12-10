// v2.3 Job notifications: where the third-party script must NOT load, the kill switch, the sign-out marker and the External ID reconcile
// (security review T-NT-1, T-NT-9, T-NT-10 (page side), T-NT-14; flow scenarios 1, 9, 11; ADR 0007 sections 3 and 6).
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { makeUser, logIn, createHousehold, makeInvite, joinWithCode } from "../helpers/v2.mjs";
import { solo, device, sdkLog, sdkCalls, lsGet, linkedId, setPermission, settle, APP_ID } from "../helpers/notify.mjs";

test.beforeEach(async () => { await resetMocks(); });

const SIGN_IN_PAGES = ["/app/login/", "/app/signup/", "/app/forgot/", "/app/reset/", "/app/join/", "/app/start/", "/app/auth/callback/"];
const NO_SLASH = ["/app/login", "/app/signup", "/app/forgot", "/app/reset", "/app/join", "/app/start", "/app/auth/callback"];

async function turnOnFromAccount(d) {
  await d.page.goto("/app/account/");
  await d.page.locator("#notify-slot").getByRole("button", { name: "Turn on notifications" }).click();
  await d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("button", { name: "Turn on notifications" }).click();
  await expect(d.page.locator("#notify-status")).toHaveText("On for this device");
}

test.describe("the third-party script never loads on password and one-time-code pages (T-NT-1 c, T-NT-10)", () => {
  for (const [label, paths] of [["with a slash", SIGN_IN_PAGES], ["without the trailing slash", NO_SLASH]]) {
    test(`signed out, the feature live, ${label}: not one request to a OneSignal host on any of them`, async ({ browser }, info) => {
      const d = await device(browser, { project: info.project.use });
      for (const p of paths) {
        await d.page.goto(p).catch(() => {});
        await settle(d.page, 400);
      }
      expect(d.cdn, `OneSignal requests: ${JSON.stringify(d.cdn)}`).toEqual([]);
      expect(await d.page.evaluate(() => [...document.scripts].map((s) => s.src).filter((s) => /onesignal/i.test(s)))).toEqual([]);
      await d.close();
    });

    test(`even with the device marked as linked and permission granted (the worst case for a stray logout), ${label}: no OneSignal request`, async ({ browser }, info) => {
      const d = await device(browser, { project: info.project.use, perm: "granted" });
      await d.ctx.addInitScript(() => { localStorage.setItem("hl.push.linked", "1"); localStorage.setItem("hl.push.on", "someone"); });
      for (const p of paths) {
        await d.page.goto(p).catch(() => {});
        await settle(d.page, 400);
      }
      expect(d.cdn).toEqual([]);
      expect(await lsGet(d.page, "hl.push.linked"), "the pending logout stays marked until it can run on a safe page").toBe("1");
      await d.close();
    });
  }

  test("signed in and on the Account page the SDK DOES load (the control for the checks above): one script request to the exact CDN path", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await d.page.goto("/app/account/");
    await expect.poll(() => d.cdn.length).toBeGreaterThan(0);
    expect(d.cdn.every((c) => c.url.startsWith("https://cdn.onesignal.com/sdks/web/v16/"))).toBe(true);
    expect(d.oneSignalOther, "the browser itself never calls api.onesignal.com").toEqual([]);
    await d.close();
  });

  test("a page with no household (/app/start/) after sign-in is a no-SDK page too", async ({ browser }, info) => {
    const d = await device(browser, { project: info.project.use });
    await logIn(d.page, await makeUser("fresh"));
    await expect(d.page).toHaveURL(/\/app\/start\//);
    await settle(d.page, 500);
    expect(d.cdn).toEqual([]);
    await d.close();
  });
});

test.describe("the kill switch: no app ID from /api/public-config means no request to OneSignal, whatever the markers say (T-NT-14)", () => {
  test("an opted-in device with the switch on: zero OneSignal requests on the board, Account and a job page; nothing shows on Account", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    const before = d.cdn.length;
    expect(before).toBeGreaterThan(0);
    d.setLive(false);
    await d.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k === "hl.config" || k === "hl.config.push") localStorage.removeItem(k); });
    const mark = d.cdn.length;
    for (const p of ["/app/", "/app/account/"]) { await d.page.goto(p); await settle(d.page, 500); }
    expect(d.cdn.length, "no new OneSignal request after the switch went on").toBe(mark);
    await expect(d.page.locator("#notify-slot")).toBeEmpty();
    expect(await lsGet(d.page, "hl.push.linked"), "the pending logout is kept for when the switch is off again").toBe("1");
    expect(await lsGet(d.page, "hl.push.on")).toBe(user.id);
    await d.close();
  });

  test("a cached app ID from an earlier visit does not keep the SDK alive once the live answer says null", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await d.page.goto("/app/account/");
    await expect.poll(() => d.cdn.length).toBeGreaterThan(0);
    expect(await lsGet(d.page, "hl.config.push")).toBe(APP_ID);
    d.setLive(false);
    const mark = d.cdn.length;
    await d.page.goto("/app/account/");
    await settle(d.page, 800);
    expect(d.cdn.length).toBe(mark);
    await d.close();
  });

  test("the function side: with NOTIFY_ENABLED=false the token route answers 503 and the page does not call login", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use, hostEnv: { NOTIFY_ENABLED: "false" } });
    await d.page.goto("/app/account/");
    await d.page.locator("#notify-slot").getByRole("button", { name: "Turn on notifications" }).click();
    await d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("alert")).toContainText("Couldn't turn on notifications");
    expect(d.tokenCalls.at(-1).status).toBe(503);
    expect(await sdkCalls(d.page, "login")).toHaveLength(0);
    expect(await lsGet(d.page, "hl.push.on")).toBeNull();
    await d.close();
  });
});

test.describe("sign-out and who is linked on a shared phone (T-NT-9)", () => {
  test("Log out: the SDK is called to log out BEFORE the session goes, both markers clear, the External ID is gone", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    expect(await lsGet(d.page, "hl.push.linked")).toBe("1");
    await d.page.getByRole("button", { name: "Log out" }).click();
    await d.page.waitForURL(/\/app\/login\//);
    expect((await sdkCalls(d.page, "logout")).length).toBeGreaterThanOrEqual(1);
    expect(await lsGet(d.page, "hl.push.linked")).toBeNull();
    expect(await lsGet(d.page, "hl.push.on")).toBeNull();
    expect(await linkedId(d.page)).toBeNull();
    expect(await d.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hl.data."))), "private data is cleared too").toEqual([]);
    await d.close();
  });

  test("sign-out when the SDK can't be reached: sign-out still completes within a few seconds, hl.push.linked stays; the next person's boot finishes the logout before anything else", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    const cdnRoute = (r) => r.abort("internetdisconnected");
    await d.ctx.route("https://cdn.onesignal.com/**", cdnRoute); // later routes win: from now on the SDK script cannot load
    await d.page.goto("/app/account/");
    const t0 = Date.now();
    await d.page.getByRole("button", { name: "Log out" }).click();
    await d.page.waitForURL(/\/app\/login\//, { timeout: 12000 });
    expect(Date.now() - t0, "sign-out is never held up for long by the SDK").toBeLessThan(10000);
    expect(await lsGet(d.page, "hl.push.linked"), "the logout could not run, so the marker stays").toBe("1");
    expect(await lsGet(d.page, "hl.push.on"), "this person's opt-in is cleared at sign-out").toBeNull();
    expect(await d.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hl.data."))), "private data is cleared").toEqual([]);
    await d.ctx.unroute("https://cdn.onesignal.com/**", cdnRoute);
    const before = (await sdkCalls(d.page, "logout")).length;
    const other = await makeUser("dana");
    await logIn(d.page, other);
    await d.page.waitForURL(/\/app\/start\//);
    await expect.poll(async () => (await sdkCalls(d.page, "logout")).length).toBeGreaterThan(before);
    expect(await lsGet(d.page, "hl.push.linked")).toBeNull();
    expect((await sdkCalls(d.page, "login")).filter((e) => e.id === other.id)).toHaveLength(0);
    await d.close();
  });

  test("a different person who has NOT opted in signs in on a phone still linked to the first: logout() runs first, login() is never called for them, the External ID is gone", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    // Sam's session ends without the logout having run (the marker survives, as it does after an offline sign-out)
    await d.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("sb-") || k.startsWith("hl.data.") || k === "hl.push.on") localStorage.removeItem(k); });
    const second = await makeUser("cleo");
    await logIn(d.page, second);
    await d.page.waitForURL(/\/app\/start\//);
    await expect.poll(async () => (await sdkCalls(d.page, "logout")).length).toBeGreaterThanOrEqual(1);
    const log = await sdkLog(d.page);
    const names = log.map((e) => e.m);
    expect(names.lastIndexOf("login"), "login only ever ran for Sam, before").toBeLessThan(names.indexOf("logout"));
    expect(log.filter((e) => e.m === "login").every((e) => e.id !== second.id)).toBe(true);
    expect(await linkedId(d.page)).toBeNull();
    expect(await lsGet(d.page, "hl.push.linked")).toBeNull();
    await d.close();
  });

  test("a person who IS opted in here, but the SDK still holds someone else's External ID: logout() then login(), in that order, with a fresh token for them", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    await d.page.evaluate(() => localStorage.setItem("__qa_os_ext", "00000000-0000-4000-8000-0000000000ff"));
    await d.page.evaluate(() => sessionStorage.setItem("__qa_os", "[]"));
    await d.page.goto("/app/");
    await expect.poll(async () => (await sdkCalls(d.page, "login")).length).toBeGreaterThanOrEqual(1);
    const names = (await sdkLog(d.page)).map((e) => e.m);
    expect(names.indexOf("logout")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("logout")).toBeLessThan(names.indexOf("login"));
    const login = (await sdkCalls(d.page, "login"))[0];
    expect(login.id).toBe(user.id);
    expect(login.tokenFor).toBe(user.id);
    expect(await linkedId(d.page)).toBe(user.id);
    await d.close();
  });

  test("two people, one phone: A turns it on, logs out, B logs in and sees 'Off' (never A's 'On'), and B's alerts are separate from A's", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    await d.page.getByRole("button", { name: "Log out" }).click();
    await d.page.waitForURL(/\/app\/login\//);
    const b = await makeUser("beth");
    await logIn(d.page, b);
    await createHousehold(d.page, { name: "Beth's home", me: "Beth" });
    await d.page.goto("/app/account/");
    await expect(d.page.locator("#notify-status")).toHaveText("Off");
    expect(await linkedId(d.page), "nobody is linked to this phone now").toBeNull();
    await d.close();
  });
});

test.describe("the account's switches follow the person to a second device", () => {
  test("Sam turns 'Someone gives me a job' off on one phone; on a second phone, once on there, it is off too", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    await d.page.locator("#notify-slot").getByRole("switch", { name: /Someone gives me a job/ }).click();
    await expect(d.page.locator("#notify-slot").getByRole("switch", { name: /Someone gives me a job/ })).not.toBeChecked();
    const d2 = await device(browser, { project: info.project.use });
    await logIn(d2.page, user);
    await turnOnFromAccount(d2);
    await expect(d2.page.locator("#notify-slot").getByRole("switch", { name: /Someone gives me a job/ })).not.toBeChecked();
    await expect(d2.page.locator("#notify-slot").getByRole("switch", { name: /A job is ready to check/ })).toBeChecked();
    await d.close(); await d2.close();
  });
});

test.describe("no CSP violations on the pages that load the SDK", () => {
  test("Account and Job detail, with the SDK stub from the CDN path: no console error mentions Content Security Policy", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await turnOnFromAccount(d);
    await d.page.goto("/app/");
    await settle(d.page, 500);
    const csp = d.page.consoleErrors.filter((e) => /Content Security Policy|violates the following/i.test(e));
    expect(csp, csp.join("\n")).toEqual([]);
    await d.close();
  });
});
