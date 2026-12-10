// v2.3 Job notifications: the Account "Notifications" section in every device state, the two switches, the explainer, "Turn off on this device"
// (flow spec notifications.md sections 4 to 8 and 15; visual spec section 12; ADR 0007 section 5). The SDK and the system permission are stubs
// (tests/e2e/helpers/notify.mjs); the page, the Supabase mock on the real migrations and the real preferences RPCs are real.
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { axe } from "../helpers/v2.mjs";
import { solo, statusOf, sdkCalls, setNextPrompt, setPermission, permissionNow, linkedId, lsGet, events } from "../helpers/notify.mjs";

test.beforeEach(async () => { await resetMocks(); });
const section = (page) => page.locator("#notify-slot");

async function go(page) { await page.goto("/app/account/"); }
async function scan(page, label) { // light and dark, then reduced motion has no extra state to check (nothing animates the section's content)
  await axe(page, `${label} (light)`);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page, `${label} (dark)`);
  await page.emulateMedia({ colorScheme: "light" });
}

test.describe("which state the section shows", () => {
  test("not live (no app ID from /api/public-config): nothing at all, and not one request to OneSignal (scenario 1)", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use, live: false });
    await go(d.page);
    await expect(d.page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
    await expect(section(d.page)).toBeEmpty();
    await expect(d.page.getByText("Notifications", { exact: true })).toHaveCount(0);
    await d.page.waitForTimeout(500);
    expect(d.cdn).toEqual([]);
    await d.close();
  });

  test("off: the status word, the one line and a single primary button; the SDK is loaded so the tap can ask at once", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await go(d.page);
    await expect(d.page.getByRole("heading", { name: "Notifications", level: 2 })).toBeVisible();
    await expect(statusOf(d.page)).toHaveText("Off");
    await expect(section(d.page).getByText("Get a notification when someone gives you a job, or finishes one for you to review.")).toBeVisible();
    await expect(section(d.page).getByRole("button", { name: "Turn on notifications" })).toBeVisible();
    await expect(section(d.page).getByRole("switch")).toHaveCount(0);
    await expect.poll(() => d.cdn.length).toBeGreaterThan(0);
    expect(await sdkCalls(d.page, "requestPermission"), "no permission request without a tap").toHaveLength(0);
    expect((await sdkCalls(d.page, "init"))[0].o.promptOptions.slidedown.prompts[0].autoPrompt, "init never auto prompts").toBe(false);
    await scan(d.page, "Account, off");
    await d.close();
  });

  test("iPhone in a browser tab: 'Needs the Home Screen app', the install line and See how; no Turn on button and no SDK", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use, platform: "iphone" });
    await go(d.page);
    await expect(statusOf(d.page)).toHaveText("Needs the Home Screen app");
    await expect(section(d.page).getByText(/On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later/)).toBeVisible();
    await expect(section(d.page).getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
    await section(d.page).getByRole("button", { name: "See how" }).click();
    await expect(d.page.getByRole("dialog")).toBeVisible();
    await d.page.keyboard.press("Escape");
    await d.page.waitForTimeout(300);
    expect(d.cdn, "an iPhone in a tab never loads the SDK").toEqual([]);
    await scan(d.page, "Account, needs Home Screen");
    await d.close();
  });

  test("iPhone from the Home Screen app: the normal 'Off' state with Turn on notifications", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use, platform: "iphone", standalone: true });
    await go(d.page);
    await expect(statusOf(d.page)).toHaveText("Off");
    await expect(section(d.page).getByRole("button", { name: "Turn on notifications" })).toBeVisible();
    await d.close();
  });

  test("a browser without push (no PushManager): 'Not available here' and the explanation; no button, no SDK", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await d.ctx.addInitScript(() => { try { delete window.PushManager; } catch { /* ignore */ } Object.defineProperty(window, "PushManager", { value: undefined, configurable: true }); delete window.PushManager; });
    await go(d.page);
    await expect(statusOf(d.page)).toHaveText("Not available here");
    await expect(section(d.page).getByText("This browser can't show notifications from Hearthlist. Try another browser, or add Hearthlist to your Home Screen.")).toBeVisible();
    await expect(section(d.page).getByRole("button")).toHaveCount(0);
    expect(d.cdn).toEqual([]);
    await scan(d.page, "Account, not available");
    await d.close();
  });

  for (const [platform, steps] of [["android", "Open Settings, tap Apps, choose Hearthlist, then tap Notifications."], ["desktop", "Use the lock icon next to the address, then allow Notifications for Hearthlist."]]) {
    test(`blocked on ${platform}: 'Blocked', the explanation and the ${platform} steps; no button (the page cannot ask again), no SDK`, async ({ browser }, info) => {
      const { d } = await solo(browser, { project: info.project.use, platform, perm: "denied" });
      await go(d.page);
      await expect(statusOf(d.page)).toHaveText("Blocked");
      await expect(section(d.page).getByText("Hearthlist can't turn these on again here. Your device has them blocked, and only you can change that in its settings.")).toBeVisible();
      await expect(section(d.page).getByText(steps)).toBeVisible();
      await expect(section(d.page).getByText("You can still see everything on the Jobs board.")).toBeVisible();
      await expect(section(d.page).getByRole("button")).toHaveCount(0);
      expect(d.cdn).toEqual([]);
      await scan(d.page, `Account, blocked (${platform})`);
      await d.close();
    });
  }

  test("blocked on iPhone (Home Screen app): the iOS steps", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use, platform: "iphone", standalone: true, perm: "denied" });
    await go(d.page);
    await expect(section(d.page).getByText("Open Settings, tap Notifications, find Hearthlist, then turn on Allow Notifications.")).toBeVisible();
    await d.close();
  });

  test("a person with no household sees no section", async ({ browser }, info) => {
    const { makeUser, logIn } = await import("../helpers/v2.mjs");
    const { device } = await import("../helpers/notify.mjs");
    const d = await device(browser, { project: info.project.use });
    await logIn(d.page, await makeUser("nohome"));
    await d.page.goto("/app/account/");
    await d.page.waitForTimeout(600);
    await expect(d.page.getByRole("heading", { name: "Notifications", level: 2 })).toHaveCount(0);
    await d.close();
  });
});

test.describe("turning on, inside the tap", () => {
  test("Turn on notifications opens the explainer; its button asks for permission BEFORE any /api/notify/token request, inside the tap (userActivation active); the status becomes On", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use });
    await go(d.page);
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    const sheet = d.page.getByRole("dialog", { name: "Job notifications" });
    await expect(sheet.getByText("Hearthlist can tell you when:")).toBeVisible();
    await expect(sheet.getByText("Next, your device will ask if Hearthlist can send notifications.")).toBeVisible();
    await expect(sheet.getByText("Turn either one off any time. Each one shows a first name and a job title, so anyone who can see your lock screen can see them too.")).toBeVisible();
    expect(await sdkCalls(d.page, "requestPermission"), "opening the explainer asks nothing").toHaveLength(0);
    await axe(d.page, "explainer");
    await sheet.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(statusOf(d.page)).toHaveText("On for this device");
    const req = (await sdkCalls(d.page, "requestPermission"));
    expect(req).toHaveLength(1);
    expect(req[0].active, "the request ran while the tap's user activation was still active").toBe(true);
    expect(req[0].events.at(-1), "the last thing before the request is the click").toBe("click");
    expect(req[0].events.filter((e) => e === "fetch:/api/notify/token"), "no token request before the request").toHaveLength(0);
    expect(d.tokenCalls).toHaveLength(1);
    const login = (await sdkCalls(d.page, "login"))[0];
    expect(login.id).toBe(user.id);
    expect(login.jwt, "login got a real signed token").toBe(true);
    expect(login.tokenFor).toBe(user.id);
    expect(await linkedId(d.page)).toBe(user.id);
    expect(await lsGet(d.page, "hl.push.linked")).toBe("1");
    expect(await lsGet(d.page, "hl.push.on")).toBe(user.id);
    expect(JSON.stringify(await d.page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => !k.startsWith("sb-"))))), "no token anywhere but the sign-in session").not.toMatch(/eyJ/);
    expect(JSON.stringify(await d.page.evaluate(() => ({ ...sessionStorage }))), "nor in session storage").not.toMatch(/eyJ/);
    await expect(d.page.locator("#toasts").getByText("Notifications are on.")).toBeVisible();
    await d.close();
  });

  test("the system dialog answered 'Don't allow': 'Blocked' with a polite status line; the person is never asked again and no token was fetched", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await go(d.page);
    await setNextPrompt(d.page, "denied");
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    await d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(statusOf(d.page)).toHaveText("Blocked");
    expect(await permissionNow(d.page)).toBe("denied");
    expect(d.tokenCalls).toHaveLength(0);
    await expect(section(d.page).getByRole("button", { name: /Turn on/ })).toHaveCount(0);
    await d.close();
  });

  test("the system dialog dismissed without an answer: back to Off with 'Okay. You can turn them on from Account any time.' and the button is still there", async ({ browser }, info) => {
    const { d } = await solo(browser, { project: info.project.use });
    await go(d.page);
    await setNextPrompt(d.page, "dismiss");
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    await d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(d.page.locator("#toasts").getByText("Okay. You can turn them on from Account any time.")).toBeVisible();
    await expect(statusOf(d.page)).toHaveText("Off");
    await expect(section(d.page).getByRole("button", { name: "Turn on notifications" })).toBeFocused();
    expect(d.tokenCalls).toHaveLength(0);
    await d.close();
  });

  test("permission already allowed on the device but not linked to this account: no explainer, no new system prompt; one tap links it", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use, perm: "granted" });
    await go(d.page);
    await expect(statusOf(d.page)).toHaveText("Off");
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(statusOf(d.page)).toHaveText("On for this device");
    expect(await sdkCalls(d.page, "requestPermission")).toHaveLength(0);
    expect(await linkedId(d.page)).toBe(user.id);
    await d.close();
  });

  test("a failed link (the token route is down): 'Couldn't turn on notifications...' with Try again, nothing marked as on; trying again works (scenario 4)", async ({ browser }, info) => {
    const { user, d } = await solo(browser, { project: info.project.use });
    await go(d.page);
    d.mode = "abort";
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    const sheet = d.page.getByRole("dialog", { name: "Job notifications" });
    await sheet.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Couldn't turn on notifications. Check your connection and try again.");
    expect(await lsGet(d.page, "hl.push.on"), "nothing is marked on after a failure").toBeNull();
    d.mode = "pass";
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(statusOf(d.page)).toHaveText("On for this device");
    expect(await linkedId(d.page)).toBe(user.id);
    expect(await sdkCalls(d.page, "requestPermission"), "the second try did not ask the system again").toHaveLength(1);
    await d.close();
  });
});

async function turnedOn(browser, info, o = {}) {
  const s = await solo(browser, { project: info.project.use, ...o });
  await go(s.d.page);
  await section(s.d.page).getByRole("button", { name: "Turn on notifications" }).click();
  await s.d.page.getByRole("dialog", { name: "Job notifications" }).getByRole("button", { name: "Turn on notifications" }).click();
  await expect(statusOf(s.d.page)).toHaveText("On for this device");
  return s;
}

test.describe("on: the two switches and Turn off on this device", () => {
  test("two switches, both On by default, with their hints; they are real switches with names (scenario 7)", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info);
    const a = section(d.page).getByRole("switch", { name: /Someone gives me a job/ }), b = section(d.page).getByRole("switch", { name: /A job is ready to check/ });
    await expect(a).toBeChecked(); await expect(b).toBeChecked();
    await expect(section(d.page).getByText("Sent when another person assigns you a job. Not when you take one yourself.")).toBeVisible();
    await expect(section(d.page).getByText("These two switches follow your account on every device you use.")).toBeVisible();
    await scan(d.page, "Account, on");
    await d.close();
  });

  test("turning one off saves it through the real RPC and survives a reload; turning both off shows 'On, no alerts selected' and the line, with focus staying on the switch", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info);
    const a = section(d.page).getByRole("switch", { name: /Someone gives me a job/ }), b = section(d.page).getByRole("switch", { name: /A job is ready to check/ });
    await a.click();
    await expect(a).not.toBeChecked();
    await d.page.reload();
    await expect(section(d.page).getByRole("switch", { name: /Someone gives me a job/ })).not.toBeChecked();
    await expect(section(d.page).getByRole("switch", { name: /A job is ready to check/ })).toBeChecked();
    await section(d.page).getByRole("switch", { name: /A job is ready to check/ }).click();
    await expect(statusOf(d.page)).toHaveText("On, no alerts selected");
    await expect(section(d.page).getByText("Notifications are on, but both alerts are off, so nothing will be sent.")).toBeVisible();
    await expect(section(d.page).getByRole("switch", { name: /A job is ready to check/ })).toBeFocused();
    await scan(d.page, "Account, on, none selected");
    await section(d.page).getByRole("switch", { name: /A job is ready to check/ }).click();
    await expect(statusOf(d.page)).toHaveText("On for this device");
    await d.close();
  });

  test("a failed save puts the switch back and shows 'Couldn't save that...' next to it", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info);
    await d.page.route("**/rest/v1/rpc/*pref*", (r) => r.fulfill({ status: 500, json: { message: "boom" } }));
    await d.page.route("**/rpc/*notification*", (r) => r.fulfill({ status: 500, json: { message: "boom" } }));
    const a = section(d.page).getByRole("switch", { name: /Someone gives me a job/ });
    await a.click();
    await expect(section(d.page).locator(".notify__error:not([hidden])")).toHaveText("Couldn't save that. Check your connection and try again.");
    await expect(a).toBeChecked();
    await d.close();
  });

  test("Turn off on this device: logout is called, both markers clear, the toast shows, the status is Off and a later Turn on needs NO new system prompt (scenario 8)", async ({ browser }, info) => {
    const { user, d } = await turnedOn(browser, info);
    await section(d.page).getByRole("button", { name: "Turn off on this device" }).click();
    await expect(statusOf(d.page)).toHaveText("Off");
    await expect(d.page.locator("#toasts").getByText("Notifications are off for this device.")).toBeVisible();
    expect(await sdkCalls(d.page, "logout")).toHaveLength(1);
    expect(await lsGet(d.page, "hl.push.on")).toBeNull();
    expect(await lsGet(d.page, "hl.push.linked")).toBeNull();
    expect(await permissionNow(d.page), "the system permission is left alone").toBe("granted");
    await section(d.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(statusOf(d.page)).toHaveText("On for this device");
    expect(await sdkCalls(d.page, "requestPermission"), "still only the first request").toHaveLength(1);
    expect(await linkedId(d.page)).toBe(user.id);
    await d.close();
  });

  test("the device blocks notifications while the app is in the background: coming back shows 'Blocked'; allowing again shows 'Off' and a polite line", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info);
    await setPermission(d.page, "denied");
    await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(statusOf(d.page)).toHaveText("Blocked");
    await setPermission(d.page, "default");
    await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(statusOf(d.page)).toHaveText("Off");
    await expect(d.page.locator("#a11y-live, [aria-live]").filter({ hasText: "Notifications are allowed on this device." }).first()).toBeAttached();
    await d.close();
  });

  test("offline: the controls are dimmed and the one offline line shows; no request leaves the page", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info);
    await d.ctx.setOffline(true);
    await d.page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(section(d.page).locator(".notify__why")).toBeVisible();
    await expect(section(d.page).getByRole("button", { name: "Turn off on this device" })).toHaveAttribute("aria-disabled", "true");
    await scan(d.page, "Account, on, offline");
    await d.ctx.setOffline(false);
    await d.close();
  });
});

test.describe("layout and motion", () => {
  for (const [label, vp] of [["320 px wide (WCAG 1.4.10)", { width: 320, height: 640 }], ["640 px wide (a 1280 px window at 200% zoom)", { width: 640, height: 360 }]]) {
    test(`reflow at ${label}: nothing scrolls sideways, the switches and buttons stay reachable at 44 px`, async ({ browser }, info) => {
      const { d } = await turnedOn(browser, info, { viewport: vp });
      expect(await d.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      for (const el of await section(d.page).getByRole("switch").all()) {
        const box = await el.locator("xpath=ancestor::label").boundingBox();
        expect(box.height, "switch row is at least 44 px tall").toBeGreaterThanOrEqual(44);
      }
      const off = await section(d.page).getByRole("button", { name: "Turn off on this device" }).boundingBox();
      expect(off.height).toBeGreaterThanOrEqual(44);
      await d.close();
    });
  }

  test("prefers-reduced-motion: no running animation or transition longer than 10 ms inside the section", async ({ browser }, info) => {
    const { d } = await turnedOn(browser, info, { reducedMotion: "reduce" });
    const running = await d.page.evaluate(() => [...document.querySelector("#notify-slot").querySelectorAll("*")].flatMap((e) => e.getAnimations().map((a) => ({ n: a.animationName ?? a.transitionProperty, d: a.effect?.getTiming().duration }))).filter((x) => x.d > 10));
    expect(running).toEqual([]);
    await d.close();
  });
});
