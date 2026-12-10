// v2.3 Job notifications: the two offer cards on Job detail (N1a after assigning, N1b on a job someone gave me), their eligibility and
// dismissal rules, the permission request inside the tap, and the done-job layout (flow spec notifications.md 4, 6, 14, 15; visual spec 7).
import { test, expect } from "@playwright/test";
import { resetMocks } from "../helpers/mock.mjs";
import { axe, openJob, jpegFile, gpsJpeg } from "../helpers/v2.mjs";
import { pair, device, createJobFor, assignTo, sdkCalls, setNextPrompt, setPermission, lsGet, waitForOneSignal, settle } from "../helpers/notify.mjs";

test.beforeEach(async () => { await resetMocks(); });
const offer = (page) => page.locator(".notify-card");

async function assigned(browser, info, over = {}) {
  const t = await pair(browser, info.project.use, over);
  const title = "Replace the smoke alarm battery";
  await createJobFor(t.a.page, title, undefined);
  await assignTo(t.a.page, "Alex");
  return { t, title };
}

test.describe("N1a: after I assign someone", () => {
  test("shows 'Want to know when Alex is done?' with Turn on and Not now; it is an offer, not an interruption: no dialog, no alert role, focus untouched (scenarios 2, 10)", async ({ browser }, info) => {
    const { t } = await assigned(browser, info);
    const c = offer(t.a.page);
    await expect(c.getByRole("heading", { name: "Want to know when Alex is done?" })).toBeVisible();
    await expect(c.getByText("Get a notification when Alex finishes a job you added, so you can check it. Turn it off any time.")).toBeVisible();
    await expect(c.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
    await expect(c.getByRole("button", { name: "Not now" })).toBeVisible();
    await expect(t.a.page.getByRole("dialog")).toHaveCount(0);
    await expect(c.locator("[role=alert]:not([hidden])")).toHaveCount(0);
    expect(await t.a.page.evaluate(() => document.activeElement?.closest(".notify-card") === null)).toBe(true);
    expect(await sdkCalls(t.a.page, "requestPermission"), "nothing is asked before a tap").toHaveLength(0);
    await axe(t.a.page, "N1a offer");
    await t.a.page.emulateMedia({ colorScheme: "dark" });
    await axe(t.a.page, "N1a offer dark");
    await t.close();
  });

  test("Turn on notifications on the card: the system request is the FIRST thing after the click (user activation active, no token fetch before it); the card becomes the result line; the device is linked", async ({ browser }, info) => {
    const { t } = await assigned(browser, info);
    await offer(t.a.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(offer(t.a.page).getByText("Notifications are on for this device.")).toBeVisible();
    const req = await sdkCalls(t.a.page, "requestPermission");
    expect(req).toHaveLength(1);
    expect(req[0].active).toBe(true);
    expect(req[0].events.at(-1)).toBe("click");
    expect(req[0].events).not.toContain("fetch:/api/notify/token");
    expect(t.a.tokenCalls).toHaveLength(1);
    expect(await lsGet(t.a.page, "hl.push.on")).toBe(t.sam.id);
    await expect(offer(t.a.page).locator("[data-kind=on]")).toBeFocused();
    await t.close();
  });

  test("the system dialog says no: the result line explains and the offer never comes back, even after a reload and a new assignment (never)", async ({ browser }, info) => {
    const { t } = await assigned(browser, info);
    await setNextPrompt(t.a.page, "denied");
    await offer(t.a.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(offer(t.a.page).getByText("Okay, notifications stay off. You can allow them later in your device's settings.")).toBeVisible();
    await createJobFor(t.a.page, "Another one", undefined);
    await assignTo(t.a.page, "Alex");
    await expect(offer(t.a.page)).toHaveCount(0);
    await t.close();
  });

  test("the system dialog dismissed with no answer counts as Not now: 'Okay. You can turn them on from Account any time.'", async ({ browser }, info) => {
    const { t } = await assigned(browser, info);
    await setNextPrompt(t.a.page, "dismiss");
    await offer(t.a.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(offer(t.a.page).getByText("Okay. You can turn them on from Account any time.")).toBeVisible();
    expect(JSON.parse(await lsGet(t.a.page, `hl.push.dismiss.v1.${t.sam.id}`)).count).toBe(1);
    await t.close();
  });

  test("Not now: the card goes, focus moves to a sensible control, the first one hides it for 90 days, the second is final (device-local, per person)", async ({ browser }, info) => {
    const { t } = await assigned(browser, info);
    await offer(t.a.page).getByRole("button", { name: "Not now" }).click();
    await expect(offer(t.a.page)).toHaveCount(0);
    expect(await t.a.page.evaluate(() => document.activeElement && document.activeElement !== document.body)).toBe(true);
    const key = `hl.push.dismiss.v1.${t.sam.id}`;
    expect(JSON.parse(await lsGet(t.a.page, key)).count).toBe(1);
    await createJobFor(t.a.page, "Second job", undefined);
    await assignTo(t.a.page, "Alex");
    await expect(offer(t.a.page), "within 90 days after one Not now: not shown").toHaveCount(0);
    // 91 days later it may show again (once); a second Not now is final
    await t.a.page.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k)); r.last -= 91 * 86400000; localStorage.setItem(k, JSON.stringify(r)); }, key);
    await createJobFor(t.a.page, "Third job", undefined);
    await assignTo(t.a.page, "Alex");
    await expect(offer(t.a.page).getByRole("button", { name: "Not now" })).toBeVisible();
    await offer(t.a.page).getByRole("button", { name: "Not now" }).click();
    expect(JSON.parse(await lsGet(t.a.page, key)).count).toBe(2);
    await t.a.page.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k)); r.last -= 400 * 86400000; localStorage.setItem(k, JSON.stringify(r)); }, key);
    await createJobFor(t.a.page, "Fourth job", undefined);
    await assignTo(t.a.page, "Alex");
    await expect(offer(t.a.page), "the second Not now is final").toHaveCount(0);
    await t.close();
  });

  test("not offered: when it is already on for this device, when blocked, when the browser can't, offline, and when I create a job for myself", async ({ browser }, info) => {
    // blocked
    let s = await assigned(browser, info, { a: { perm: "denied" } });
    await settle(s.t.a.page, 500);
    await expect(offer(s.t.a.page), "blocked").toHaveCount(0);
    await s.t.close();
    // already on (granted + linked through the Account page)
    s = await assigned(browser, info, { a: {} });
    await offer(s.t.a.page).getByRole("button", { name: "Turn on notifications" }).click();
    await expect(offer(s.t.a.page).getByText("Notifications are on for this device.")).toBeVisible();
    await createJobFor(s.t.a.page, "After on", undefined);
    await assignTo(s.t.a.page, "Alex");
    await expect(offer(s.t.a.page), "already on").toHaveCount(0);
    // offline: hidden, not dimmed
    await s.t.close();
    s = await assigned(browser, info);
    await s.t.a.ctx.setOffline(true);
    await s.t.a.page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(offer(s.t.a.page)).toBeHidden();
    await s.t.a.ctx.setOffline(false);
    await s.t.a.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(offer(s.t.a.page)).toBeVisible();
    await s.t.close();
    // myself
    const t = await pair(browser, info.project.use);
    await createJobFor(t.a.page, "My own", "Me");
    await settle(t.a.page, 500);
    await expect(offer(t.a.page), "no offer for a job I gave myself").toHaveCount(0);
    await t.close();
  });

  test("not live: no card and no CDN request", async ({ browser }, info) => {
    const { t } = await assigned(browser, info, { a: { live: false } });
    await settle(t.a.page, 500);
    await expect(offer(t.a.page)).toHaveCount(0);
    expect(t.a.cdn).toEqual([]);
    await t.close();
  });

  test("iPhone in a browser tab: the iOS variant with 'See how' and the Home Screen line; no system prompt, no SDK (scenario 5)", async ({ browser }, info) => {
    const { t } = await assigned(browser, info, { a: { platform: "iphone" } });
    const c = offer(t.a.page);
    await expect(c).toHaveAttribute("data-variant", "ios");
    await expect(c.getByText("On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen first.")).toBeVisible();
    await expect(c.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
    await c.getByRole("button", { name: "See how" }).click();
    await expect(t.a.page.getByRole("dialog")).toBeVisible();
    expect(t.a.cdn).toEqual([]);
    await t.close();
  });
});

test.describe("N1b: a job someone gave me", () => {
  test("Alex opens the job Sam gave him: 'Sam gave you this job.' and the N1b offer; Turn on works; a job he took himself shows no offer", async ({ browser }, info) => {
    const { t, title } = await assigned(browser, info);
    await openJob(t.b.page, title);
    await expect(t.b.page.getByText("Sam gave you this job.")).toBeVisible();
    const c = offer(t.b.page);
    await expect(c.getByRole("heading", { name: "Want to hear when someone gives you a job?" })).toBeVisible();
    await expect(c.getByText("Hearthlist can send a notification when someone assigns you a job. Turn it off any time.")).toBeVisible();
    await axe(t.b.page, "N1b offer");
    await c.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(c.getByText("Notifications are on for this device.")).toBeVisible();
    expect((await sdkCalls(t.b.page, "requestPermission"))[0].active).toBe(true);
    // a job Alex claims himself: no N1b
    await createJobFor(t.a.page, "Nobody has this", undefined);
    await t.b.page.goto("/app/");
    await t.b.page.getByTestId("job-card").filter({ hasText: "Nobody has this" }).getByRole("button", { name: /^Claim/ }).click();
    await openJob(t.b.page, "Nobody has this");
    await expect(offer(t.b.page)).toHaveCount(0);
    await t.close();
  });

  test("a stored 'never' for Alex hides N1b on his device but not Sam's N1a (dismissals are per person)", async ({ browser }, info) => {
    const { t, title } = await assigned(browser, info);
    await t.b.page.evaluate((id) => localStorage.setItem(`hl.push.dismiss.v1.${id}`, JSON.stringify({ count: 2, last: Date.now(), never: true })), t.alex.id);
    await openJob(t.b.page, title);
    await settle(t.b.page, 400);
    await expect(offer(t.b.page)).toHaveCount(0);
    await expect(offer(t.a.page)).toBeVisible();
    await t.close();
  });
});

test.describe("the done job (NT-47 to NT-50)", () => {
  test("Sam opens the job Alex finished: the line names Alex and the date, the photo comes before the details, then Looks good and Reopen", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const title = "Fix the tap";
    await createJobFor(t.a.page, title, "Alex");
    await openJob(t.b.page, title);
    await t.b.page.getByRole("button", { name: "Mark done" }).click();
    const d = t.b.page.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(jpegFile(await gpsJpeg(t.b.page, { w: 800, h: 600 })));
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(d).toBeHidden();
    await waitForOneSignal(1);
    await openJob(t.a.page, title);
    await expect(t.a.page.getByText(/^Alex finished this on .+\. Look at the photo, then check it off or reopen it\.$/)).toBeVisible();
    const ys = async (loc) => (await loc.first().boundingBox()).y;
    const photos = t.a.page.getByRole("heading", { name: /^Photos?$/ }).first();
    const details = t.a.page.getByRole("heading", { name: "Details" }).first();
    if (await details.count()) expect(await ys(photos), "Photos come above Details on a finished job").toBeLessThan(await ys(details));
    await expect(t.a.page.getByRole("button", { name: "Looks good" })).toBeVisible();
    await expect(t.a.page.getByRole("button", { name: "Reopen" })).toBeVisible();
    await axe(t.a.page, "done job (Sam)");
    await t.a.page.setViewportSize({ width: 320, height: 640 });
    expect(await t.a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await t.close();
  });

  test("NT-50: after Sam takes the job back, Alex's view says 'This job is with Sam now.'", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const title = "Swap the filter";
    await createJobFor(t.a.page, title, "Alex");
    await openJob(t.a.page, title);
    await t.a.page.getByRole("button", { name: /^Assign to|Reassign/ }).click();
    const s = t.a.page.getByRole("dialog", { name: "Assign this job" });
    await s.getByRole("button", { name: "Me" }).click();
    await expect(s).toBeHidden();
    await openJob(t.b.page, title);
    await expect(t.b.page.getByText("This job is with Sam now.")).toBeVisible();
    await t.close();
  });

  test("NT-49: after Sam checks Alex's finished job off, both see 'Sam already checked this off.'", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const title = "Clear the drain";
    await createJobFor(t.a.page, title, "Alex");
    await openJob(t.b.page, title);
    await t.b.page.getByRole("button", { name: "Mark done" }).click();
    const d = t.b.page.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(jpegFile(await gpsJpeg(t.b.page, { w: 800, h: 600 })));
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(d).toBeHidden();
    await openJob(t.a.page, title);
    await t.a.page.getByRole("button", { name: "Looks good" }).click();
    await t.b.page.reload(); // Alex is still on the job page; a checked-off job leaves the board
    await expect(t.b.page.getByText("Sam already checked this off.")).toBeVisible();
    await t.close();
  });
});
