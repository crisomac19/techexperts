// Hearthlist v2, household job board: journeys J1 to J7, J11 and the two sign-in edges (docs/qa/v2-plan.md section 6).
// Runs against the SQL-backed mock: the real migrations, RLS and RPCs. Deny cases first in each group. Role and label selectors, test ids from Juno.
import { test, expect } from "@playwright/test";
import { ORIGIN } from "../helpers/env.mjs";
import { resetMocks, emailsFor, killSession, supabaseRequests } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { axe, makeUser, logIn, createHousehold, makeInvite, joinWithCode, addJob, openJob, card, board, gpsJpeg, jpegFile } from "../helpers/v2.mjs";

test.beforeEach(async ({ page }) => { hydrated(page); await resetMocks(); });

/** A second person on their own device: a fresh context, same viewport as the project. */
async function otherDevice(browser, page) {
  const ctx = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block", viewport: page.viewportSize() ?? undefined });
  return { ctx, page: hydrated(await ctx.newPage()) };
}
const toast = (page, text) => page.locator("#toasts").getByText(text);

/** Owner "Sam" has a household and an invite; partner "Alex" has joined. Returns both pages. */
async function twoPeople(page, browser) {
  const sam = await makeUser("sam"), alex = await makeUser("alex");
  await logIn(page, sam);
  await createHousehold(page, { name: "Our home", me: "Sam" });
  const { code } = await makeInvite(page);
  const b = await otherDevice(browser, page);
  await logIn(b.page, alex);
  await joinWithCode(b.page, code, "Alex");
  await b.page.waitForURL((u) => u.pathname === "/app/");
  return { sam, alex, a: page, b: b.page, ctx: b.ctx, code };
}
async function pngPhoto(page) { return jpegFile(await gpsJpeg(page, { w: 800, h: 600 })); }

test.describe("J1 the household and the first job", () => {
  test("create a household, invite a partner by link, add a job with a photo, claim, finish with an after photo, check it, see the counts", async ({ page, browser }) => {
    const sam = await makeUser("sam"), alex = await makeUser("alex");
    await logIn(page, sam);
    await expect(page).toHaveURL(/\/app\/start\//);
    await axe(page, "F1 start (choice)");
    await createHousehold(page, { name: "Our home", me: "Sam" });
    await expect(page.getByRole("heading", { name: "Nothing on the list yet." })).toBeVisible();
    await axe(page, "B1 empty board");

    // invite: link and code shown once, never again
    await page.goto("/app/household/");
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await page.getByRole("button", { name: "Invite someone" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Invite someone" });
    await expect(dlg.getByTestId("invite-code")).toHaveText(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    const code = (await dlg.getByTestId("invite-code").textContent()).trim();
    const link = (await dlg.getByTestId("invite-link").textContent()).trim();
    expect(link).toContain(`/app/join/#code=${code}`);
    await axe(page, "G2 invite sheet");
    await dlg.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("Invite waiting")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(code); // only a hash is kept: the code is never shown again

    // partner opens the link signed in: the code is carried, the address bar is cleaned, she types her name and joins
    const b = await otherDevice(browser, page);
    await logIn(b.page, alex);
    await b.page.goto(link);
    await b.page.waitForURL(/\/app\/start\/\?join=1/);
    expect(b.page.url()).not.toContain(code.replace("-", ""));
    await expect(b.page.getByRole("textbox", { name: "Invite link or code" })).toHaveValue(code);
    await axe(b.page, "F3 join form");
    await b.page.getByRole("textbox", { name: "What should we call you?" }).fill("Alex");
    await b.page.getByRole("button", { name: "Join household" }).click();
    await b.page.waitForURL((u) => u.pathname === "/app/");
    await expect(b.page.getByRole("navigation", { name: "Main" })).toBeVisible();

    // a job with a before photo
    await addJob(page, "Fix the dripping faucet", { photo: await pngPhoto(page) });
    await axe(page, "B1 board with a job");
    const c = card(page, "Fix the dripping faucet");
    await expect(c.getByText("Nobody yet")).toBeVisible();

    // the partner claims it
    await b.page.goto("/app/");
    const bc = card(b.page, "Fix the dripping faucet");
    await expect(bc).toBeVisible();
    await bc.getByRole("button", { name: /^Claim/ }).click();
    await expect(toast(b.page, /On your list: Fix the dripping faucet/)).toBeVisible();
    await expect(bc.getByText("You")).toBeVisible();

    // she finishes it: an after photo is required
    await openJob(b.page, "Fix the dripping faucet");
    await axe(b.page, "B4 job detail");
    await b.page.getByRole("button", { name: "Mark done" }).click();
    const done = b.page.getByRole("dialog", { name: "Mark done" });
    await done.getByRole("button", { name: "Mark done" }).click();
    await expect(done.getByText("Add an after photo to finish this job.")).toBeVisible(); // the deny case first
    await axe(b.page, "B5 mark done sheet with its error");
    await done.getByLabel("Choose photo").setInputFiles(await pngPhoto(b.page));
    await expect(done.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await done.getByRole("button", { name: "Mark done" }).click();
    await expect(toast(b.page, /Fix the dripping faucet: done/)).toBeVisible();
    await expect(b.page.getByText("Done by you.")).toBeVisible();

    // she cannot check her own work; Sam can
    await expect(b.page.getByRole("button", { name: "Looks good" })).toHaveCount(0);
    await openJob(page, "Fix the dripping faucet");
    await expect(page.getByText("Done by Alex.")).toBeVisible();
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByText(/Checked off\. Done by Alex\./)).toBeVisible();
    const history = page.getByRole("heading", { name: "History" }).locator("xpath=following-sibling::ol");
    await expect(history.getByRole("listitem")).toHaveText([/checked it off/, /marked it done, with a photo/, /claimed it/, /added this job/].map((r) => r));

    // fair share: counts only, Alex has one
    await page.goto("/app/household/");
    const counts = await page.getByTestId("fair-share-count").allTextContents();
    expect(counts.sort()).toEqual(["0 jobs", "1 job"]);
    await axe(page, "G1 household with counts");
    await b.ctx.close();
  });
});

test.describe("J2 joining with a typed code", () => {
  test("a wrong code is refused with the neutral message; the right code, typed by hand with a lowercase and no dash, works", async ({ page, browser }) => {
    const sam = await makeUser("sam"), alex = await makeUser("alex");
    await logIn(page, sam);
    await createHousehold(page);
    const { code } = await makeInvite(page);
    const b = await otherDevice(browser, page);
    await logIn(b.page, alex);
    await b.page.goto("/app/start/");
    await b.page.getByRole("button", { name: /Join a household/ }).click();
    await b.page.getByRole("textbox", { name: "Invite link or code" }).fill("ZZZZZ-ZZZZZ");
    await b.page.getByRole("textbox", { name: "What should we call you?" }).fill("Alex");
    await b.page.getByRole("button", { name: "Join household" }).click();
    await expect(b.page.getByText("That code didn't work. It may have expired or been used already. Check it, or ask for a new invite.")).toBeVisible();
    await axe(b.page, "F3 with invalid_code");
    await b.page.getByRole("textbox", { name: "Invite link or code" }).fill(code.replace("-", "").toLowerCase());
    await b.page.getByRole("button", { name: "Join household" }).click();
    await b.page.waitForURL((u) => u.pathname === "/app/");
    // single use: a third person with the same code is refused
    const carol = await makeUser("carol");
    const c = await otherDevice(browser, page);
    await logIn(c.page, carol);
    await joinWithCode(c.page, code, "Carol");
    await expect(c.page.getByText("That code didn't work.", { exact: false })).toBeVisible();
    await b.ctx.close(); await c.ctx.close();
  });

  test("five wrong codes lock the person out for a while; the message says so and the right code is then refused too", async ({ page, browser }) => {
    const sam = await makeUser("sam"), mal = await makeUser("mallory");
    await logIn(page, sam);
    await createHousehold(page);
    const { code } = await makeInvite(page);
    const b = await otherDevice(browser, page);
    await logIn(b.page, mal);
    await b.page.goto("/app/start/");
    await b.page.getByRole("button", { name: /Join a household/ }).click();
    await b.page.getByRole("textbox", { name: "What should we call you?" }).fill("Mal");
    for (let i = 0; i < 6; i += 1) {
      await b.page.getByRole("textbox", { name: "Invite link or code" }).fill(`QQQQ${i}-QQQQQ`);
      await b.page.getByRole("button", { name: "Join household" }).click();
      await expect(b.page.locator(".field__error").filter({ hasText: /.+/ }).first()).toBeVisible();
    }
    await expect(b.page.getByText("Too many tries. Wait about 15 minutes, then try again.")).toBeVisible();
    await axe(b.page, "F3 locked out");
    await b.page.getByRole("textbox", { name: "Invite link or code" }).fill(code);
    await b.page.getByRole("button", { name: "Join household" }).click();
    await expect(b.page.getByText("Too many tries. Wait about 15 minutes, then try again.")).toBeVisible();
    await b.ctx.close();
  });

  test("an invite link opened signed out asks her to log in or sign up first, and the code never reaches the address bar or the server logs", async ({ page }) => {
    await page.goto("/app/join/#code=ABCDE-FGHJK");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("You've been invited to join a household");
    expect(page.url()).not.toContain("ABCDE");
    expect(JSON.stringify(await supabaseRequests())).not.toContain("ABCDE");
    await axe(page, "F4 invite landing");
    const fresh = hydrated(await (await page.context().browser().newContext({ baseURL: ORIGIN, serviceWorkers: "block" })).newPage()); // the carried code lives in this tab's sessionStorage
    await fresh.goto("/app/join/");
    await expect(fresh.getByRole("heading", { level: 1 })).toHaveText("This link is missing its code.");
    await axe(fresh, "F4 without a code");
  });

  test("sign up from an invite link, confirm in a fresh browser context (no sessionStorage): lands on Join, typing the code by hand joins", async ({ page, browser }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    const { code, link } = await makeInvite(page);
    // a signed-out newcomer follows the link, then signs up
    const n = await otherDevice(browser, page);
    await n.page.goto(link);
    await expect(n.page.getByRole("heading", { level: 1 })).toHaveText("You've been invited to join a household");
    await n.page.getByRole("link", { name: /Create account|Sign up/i }).first().click();
    await n.page.waitForURL(/\/app\/signup\//); await n.page.waitForLoadState("networkidle"); // the page must be hydrated before it is typed into
    const email = `newcomer-${Date.now()}@hearthlist.test`;
    await n.page.getByLabel("Email").fill(email);
    await n.page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await n.page.getByRole("button", { name: "Create account" }).click();
    await expect(n.page.getByRole("heading", { level: 1 })).toHaveText("Check your email");
    const [mail] = await emailsFor(email);
    // the mail opens in another browser: sessionStorage (and the carried code) is gone
    const fresh = await otherDevice(browser, page);
    await fresh.page.goto(`/app/auth/callback/?token_hash=${mail.token_hash}&type=email`);
    await fresh.page.waitForURL(/\/app\/start\//);
    await expect(fresh.page.getByRole("button", { name: /Join a household/ })).toBeVisible();
    await axe(fresh.page, "F1 after confirming without a carried code");
    await fresh.page.getByRole("button", { name: /Join a household/ }).click();
    await expect(fresh.page.getByRole("textbox", { name: "Invite link or code" })).toHaveValue("");
    await fresh.page.getByRole("textbox", { name: "Invite link or code" }).fill(code);
    await fresh.page.getByRole("textbox", { name: "What should we call you?" }).fill("Newcomer");
    await fresh.page.getByRole("button", { name: "Join household" }).click();
    await fresh.page.waitForURL((u) => u.pathname === "/app/");
    await n.ctx.close(); await fresh.ctx.close();
  });
});

test.describe("J3 a repeating job comes back once", () => {
  test("finishing a job that repeats weekly adds exactly one next job, due a week later", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    await page.goto("/app/");
    await page.getByRole("button", { name: "Add job" }).first().click();
    const s = page.getByRole("dialog", { name: "Add a job" });
    await s.getByLabel("What needs doing?").fill("Change the furnace filter");
    await s.getByText("More details").click();
    await s.getByLabel("Repeat").selectOption({ label: "Every week" });
    await s.getByRole("button", { name: "Save" }).click(); // repeat without a due date is refused first
    await expect(s.getByText("Pick a due date so we know when to repeat it.")).toBeVisible();
    await s.getByLabel("Due date (optional)").fill("2027-01-10");
    await s.getByRole("button", { name: "Save" }).click();
    await expect(s).toBeHidden();
    await openJob(page, "Change the furnace filter");
    await expect(page.getByText(/The next one is added when this one is marked done/)).toBeVisible();
    await page.getByRole("button", { name: "Mark done" }).click();
    const d = page.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(await pngPhoto(page));
    await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(toast(page, /Change the furnace filter: done/)).toBeVisible();
    await page.goto("/app/");
    await expect(card(page, "Change the furnace filter")).toHaveCount(1); // exactly one: the next occurrence, open; the finished one is under Done
    await expect(card(page, "Change the furnace filter")).not.toContainText("Done");
    await expect(card(page, "Change the furnace filter")).toContainText("Due Jan 17"); // one week after Jan 10
    await page.getByRole("radio", { name: "Done" }).click();
    await expect(card(page, "Change the furnace filter")).toHaveCount(1);
  });
});

test.describe("J4 and J6 checking and reopening", () => {
  test("the person who did it cannot check or reopen it; the other person can reopen with a note, and the note shows", async ({ page, browser }) => {
    const t = await twoPeople(page, browser);
    await addJob(t.a, "Patch the porch step", {});
    await t.b.goto("/app/");
    await card(t.b, "Patch the porch step").getByRole("button", { name: /^Claim/ }).click();
    await openJob(t.b, "Patch the porch step");
    await t.b.getByRole("button", { name: "Mark done" }).click();
    const d = t.b.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(await pngPhoto(t.b));
    await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(t.b.getByText("Done by you.")).toBeVisible();
    // J6: the doer has neither check nor reopen
    await expect(t.b.getByRole("button", { name: "Looks good" })).toHaveCount(0);
    await expect(t.b.getByRole("button", { name: "Reopen" })).toHaveCount(0);
    await expect(t.b.getByText(/wait|someone else/i).first()).toBeVisible();
    // J4: Sam reopens; an empty note is refused
    await openJob(t.a, "Patch the porch step");
    await t.a.getByRole("button", { name: "Reopen" }).click();
    const r = t.a.getByRole("dialog", { name: "Reopen this job" });
    await r.getByRole("button", { name: "Reopen" }).click();
    await expect(r.getByText("Add a short note so the next person knows what's left.")).toBeVisible();
    await axe(t.a, "B6 reopen sheet with its error");
    await r.getByRole("button", { name: "Not finished yet" }).click();
    await r.getByRole("button", { name: "Reopen" }).click();
    await expect(t.a.getByText(/Reopened by you: "Not finished yet"/)).toBeVisible();
    await openJob(t.b, "Patch the porch step");
    await expect(t.b.getByText(/Reopened by Sam: "Not finished yet"/)).toBeVisible();
    // a reopened job no longer counts for Alex
    await t.a.goto("/app/household/");
    await expect(t.a.getByTestId("fair-share-count")).toHaveCount(0);
    await t.ctx.close();
  });
});

test.describe("J5 a household of one", () => {
  test("her own finished job is checked at once (nobody else to ask), with no Looks good button", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    await addJob(page, "Clean the gutters", { who: "Me" });
    await openJob(page, "Clean the gutters");
    await page.getByRole("button", { name: "Mark done" }).click();
    const d = page.getByRole("dialog", { name: "Mark done" });
    await d.getByLabel("Choose photo").setInputFiles(await pngPhoto(page));
    await expect(d.getByRole("img", { name: "The photo you picked" })).toBeVisible();
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(page.getByText(/Checked off\. Done by you\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Looks good" })).toHaveCount(0);
    const history = page.getByRole("heading", { name: "History" }).locator("xpath=following-sibling::ol");
    await expect(history.getByRole("listitem").filter({ hasText: "checked it off" })).toHaveCount(1);
    await page.goto("/app/household/");
    await expect(page.getByTestId("fair-share-count")).toHaveText("1 job");
  });
});

test.describe("J7 misuse in the UI", () => {
  test("a stale Claim (the partner got there first) says the job changed and shows the latest", async ({ page, browser }) => {
    const t = await twoPeople(page, browser);
    await addJob(t.a, "Reseal the tub");
    await t.b.goto("/app/");
    await expect(card(t.b, "Reseal the tub")).toBeVisible();
    await card(t.a, "Reseal the tub").getByRole("button", { name: /^Claim/ }).click(); // Sam claims first
    await expect(toast(t.a, /On your list/)).toBeVisible();
    await card(t.b, "Reseal the tub").getByRole("button", { name: /^Claim/ }).click(); // Alex's board is stale
    await expect(toast(t.b, "This job changed while you were looking. Here's the latest.")).toBeVisible();
    await expect(card(t.b, "Reseal the tub").getByText("Sam")).toBeVisible();
    await t.ctx.close();
  });

  test("a job link from another household shows the removed page, and a malformed id does too", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    for (const id of ["00000000-0000-4000-8000-00000000dead", "not-a-uuid"]) {
      await page.goto(`/app/job/?id=${id}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This job was removed.");
    }
    await axe(page, "B4 removed");
  });

  test("leave: with others there is an alert, Stay keeps her in, Leave sends her to first run and her jobs go back to the board", async ({ page, browser }) => {
    const t = await twoPeople(page, browser);
    await addJob(t.a, "Mow the lawn", { who: "Me" });
    await t.b.goto("/app/household/");
    await t.b.getByRole("button", { name: "Leave household" }).click();
    const a = t.b.getByRole("alertdialog").or(t.b.getByRole("dialog", { name: "Leave this household?" }));
    await expect(a).toBeVisible();
    await axe(t.b, "leave alert");
    await a.getByRole("button", { name: "Stay" }).click();
    await expect(t.b.getByTestId("member-row")).toHaveCount(2);
    await t.a.goto("/app/household/");
    await t.a.getByRole("button", { name: "Leave household" }).click();
    await t.a.getByRole("dialog", { name: "Leave this household?" }).getByRole("button", { name: "Leave household" }).click();
    await t.a.waitForURL(/\/app\/start\//);
    await t.b.reload();
    await expect(t.b.getByTestId("member-row")).toHaveCount(1);
    await t.b.goto("/app/");
    await expect(card(t.b, "Mow the lawn")).toContainText("Nobody yet"); // handed back to the board
    await t.ctx.close();
  });

  test("the last member: with jobs left she gets the information alert and stays; with none, Delete household works", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    await addJob(page, "Paint the fence");
    await page.goto("/app/household/");
    await page.getByRole("button", { name: "Leave household" }).click();
    const info = page.getByRole("dialog", { name: "This household can't be closed yet" });
    await expect(info).toBeVisible();
    await axe(page, "last-member information alert");
    await info.getByRole("button", { name: "Got it" }).click();
    await expect(page).toHaveURL(/\/app\/household\//);
    // a second person alone with no jobs may delete
    const lee = await makeUser("lee");
    const ctx2 = await page.context().browser().newContext({ baseURL: ORIGIN, serviceWorkers: "block", viewport: page.viewportSize() ?? undefined });
    const p2 = hydrated(await ctx2.newPage());
    await logIn(p2, lee);
    await createHousehold(p2, { name: "Empty nest", me: "Lee" });
    await p2.goto("/app/household/");
    await p2.getByRole("button", { name: "Leave household" }).click();
    const del = p2.getByRole("dialog", { name: "Delete this household?" });
    await axe(p2, "delete household alert");
    await del.getByRole("button", { name: "Delete household" }).click();
    await p2.waitForURL(/\/app\/start\//);
    await ctx2.close();
  });

  test("a new invite stops the old one; Cancel invite needs no alert and says so in a toast", async ({ page, browser }) => {
    const sam = await makeUser("sam"), alex = await makeUser("alex");
    await logIn(page, sam);
    await createHousehold(page);
    const first = await makeInvite(page);
    const second = await makeInvite(page);
    expect(second.code).not.toBe(first.code);
    const b = await otherDevice(browser, page);
    await logIn(b.page, alex);
    await joinWithCode(b.page, first.code, "Alex");
    await expect(b.page.getByText("That code didn't work.", { exact: false })).toBeVisible();
    await page.goto("/app/household/");
    await page.getByRole("button", { name: "Cancel invite" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(toast(page, "Invite cancelled.")).toBeVisible();
    await expect(page.getByText("Invite waiting")).toHaveCount(0);
    await joinWithCode(b.page, second.code, "Alex");
    await expect(b.page.getByText("That code didn't work.", { exact: false })).toBeVisible();
    await b.ctx.close();
  });
});

test.describe("J11 session and sign-in edges", () => {
  test("a signed-out visit to a job link returns to that exact job after log in (the id survives)", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    await addJob(page, "Replace the smoke alarm battery");
    await openJob(page, "Replace the smoke alarm battery");
    const target = new URL(page.url()).pathname + new URL(page.url()).search;
    expect(target).toMatch(/^\/app\/job\/\?id=[0-9a-f-]{36}$/);
    await page.context().clearCookies();
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(target);
    await page.waitForURL(/\/app\/login\//);
    await page.getByLabel("Email").fill(sam.email);
    await page.getByLabel("Password", { exact: true }).fill(sam.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/app/login/"));
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(target);
    await expect(page.getByRole("heading", { level: 1, name: "Replace the smoke alarm battery" })).toBeVisible();
  });

  test("a revoked session on the board sends her to log in with the expired message, not a blank page", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    await page.goto("/app/");
    const sid = await page.evaluate(() => { // this browser's session id; make the stored token look expired so a refresh is attempted
      const k = Object.keys(localStorage).find((x) => /auth-token/.test(x)); const v = JSON.parse(localStorage.getItem(k)); v.expires_at = 1; localStorage.setItem(k, JSON.stringify(v));
      return JSON.parse(atob(v.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    });
    await killSession(sid);
    await page.reload();
    await expect(page.getByText("You've been logged out. Log in to pick up where you left off.")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeFocused();
  });

  test("a person with no household is sent to first run from the board, a job link and the household page, but Account stays open", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    for (const p of ["/app/", "/app/household/", "/app/job/?id=00000000-0000-4000-8000-00000000dead"]) {
      await page.goto(p);
      await page.waitForURL(/\/app\/start\//);
    }
    await page.goto("/app/account/");
    await expect(page).toHaveURL(/\/app\/account\//);
    await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
  });

  test("a household member's data is not in another person's board: a second household sees none of the first one's jobs", async ({ page, browser }) => {
    const sam = await makeUser("sam"), eve = await makeUser("eve");
    await logIn(page, sam);
    await createHousehold(page);
    await addJob(page, "Secret job");
    await openJob(page, "Secret job");
    const url = page.url();
    const e = await otherDevice(browser, page);
    await logIn(e.page, eve);
    await createHousehold(e.page, { name: "Eve's", me: "Eve" });
    await expect(e.page.getByText("Secret job")).toHaveCount(0);
    await e.page.goto(url);
    await expect(e.page.getByRole("heading", { level: 1 })).toHaveText("This job was removed.");
    await e.ctx.close();
  });
});

test.describe("one status region question (finding for Juno, not a failure)", () => {
  test("the board has a live region for toasts and one for announcements; specs address them by text, so more than one role=status is tolerated", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await createHousehold(page);
    const n = await page.getByRole("status").count();
    test.info().annotations.push({ type: "role=status count on the board", description: String(n) });
    expect(n).toBeGreaterThanOrEqual(1);
  });
});

test.describe("axe on every v2 screen after the fix batch", () => {
  test("board, job, household and account with a household, and the first-run views, pass axe (animations settled)", async ({ page }) => {
    const sam = await makeUser("sam");
    await logIn(page, sam);
    await axe(page, "F1 start (choice)");
    await createHousehold(page);
    await addJob(page, "Axe job", {});
    await axe(page, "B1 board with an invite card");
    await openJob(page, "Axe job");
    await axe(page, "B4 job");
    await page.goto("/app/household/");
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await axe(page, "G1 household");
    await page.goto("/app/account/");
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
    await axe(page, "A1 account");
    await page.getByRole("button", { name: "Edit name" }).click();
    await axe(page, "A1 name sheet");
  });
});
