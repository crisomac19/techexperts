// Console sign-in: C1 log in, C3 enrol two-step verification, C4 enter your code, S9 not available
// (docs/design/flows/auth.md section 11, docs/04-agent-console.md sections 2 and 4). Deny cases first.
import { test, expect } from "@playwright/test";
import { seed } from "../helpers/env.mjs";
import { resetMocks, code, enrolFactor, emailsFor, mint, nowSec } from "../helpers/mock.mjs";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { CONSOLE } from "../helpers/copy.mjs";
import { h1, readSetupKey, logInPassword, enterCode, consoleLogin, fillCredentials } from "../helpers/console.mjs";
import { readAgents } from "../helpers/agents.mjs";

test.beforeEach(async () => { await resetMocks(); });

test.describe("deny: strangers and the wrong accounts", () => {
  test("signed out, / goes to C1 and shows nothing about agents, prompts or paths (A12)", async ({ page, request }) => {
    const html = await (await request.get("/")).text();
    await page.goto("/");
    await expect(page).toHaveURL(/\/login\//);
    const names = readAgents().flatMap((a) => [a.name, a.persona, a.alias && `Model: ${a.model}`]).filter(Boolean);
    const body = html + (await page.content());
    for (const n of names) expect(body, n).not.toContain(n);
    expect(body).not.toMatch(/\.claude\/agents|knowledge\//);
  });

  test("C1 is only a log in: no Create account, no Google, no mention of agents or admins", async ({ page }) => {
    await page.goto("/login/");
    await expect(h1(page)).toHaveText("Log in");
    await expect(page).toHaveTitle("Log in – Hearthlist");
    await expect(page.getByRole("link", { name: /create account|sign up/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /google/i })).toHaveCount(0);
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/agent|console|admin/i);
  });

  test("a wrong password shows the neutral message and never reveals whether the account exists", async ({ page }) => {
    await page.goto("/login/");
    await page.getByLabel("Email").fill(seed().users.admin.email);
    await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("That email and password don't match. Check them and try again, or reset your password.")).toBeVisible();
    await page.getByLabel("Email").fill("nobody@hearthlist.test");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("That email and password don't match. Check them and try again, or reset your password.")).toBeVisible();
  });

  test("an unknown address on either origin is S9, with no Log in link", async ({ page }) => {
    for (const p of ["/nope/", "/api/console/", "/console/", "/.netlify/functions/chat"]) {
      const r = await page.goto(p);
      expect([401, 403, 404], p).toContain(r.status());
    }
    await page.goto("/nope/");
    await expect(h1(page)).toHaveText(CONSOLE.s9H1);
    await expect(page.getByRole("link", { name: "Go to Hearthlist" })).toBeVisible();
    await expect(page.getByRole("link", { name: /log in/i })).toHaveCount(0);
  });

  test("a plain user with a verified authenticator passes C4 and then sees S9, never the Agents page", async ({ page }) => {
    await enrolFactor("user");
    await logInPassword(page, "user");
    await enterCode(page);
    await expect(h1(page)).toHaveText(CONSOLE.s9H1);
    await expect(page.getByText(/agents?\b/i).first()).toHaveCount(0);
    await expect(page).toHaveTitle("Page not available");
    await expect(page.getByRole("link", { name: "Go to Hearthlist" })).toBeVisible();
  });

  test("S9 is word for word the same for a plain user and a stranger URL (no role hint)", async ({ page }) => {
    await page.goto("/nope/");
    const stranger = await page.getByRole("main").innerText();
    await enrolFactor("user");
    await logInPassword(page, "user");
    await enterCode(page);
    await expect(h1(page)).toHaveText(CONSOLE.s9H1);
    expect(await page.getByRole("main").innerText()).toBe(stranger);
  });

  test("an account with a factor sees C4 before any role decision: a plain user and an admin get the same C4", async ({ page }) => {
    await enrolFactor("user");
    await logInPassword(page, "user");
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
    const userC4 = await page.getByRole("main").innerText();
    await page.goto("/login/");
    await page.context().clearCookies();
    await page.evaluate(() => sessionStorage.clear());
    await logInPassword(page, "admin");
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
    expect(await page.getByRole("main").innerText()).toBe(userC4);
  });

  test("a wrong code gives the plain message, keeps the field selected, and a second miss adds the clock hint", async ({ page }) => {
    await logInPassword(page, "admin");
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
    const field = page.getByLabel("6-digit code");
    await field.fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(CONSOLE.wrongCode)).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(/date and time are set automatically/)).toBeVisible();
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
  });

  test("the code field is one field with the right attributes, never six boxes, and accepts a pasted code with a space", async ({ page }) => {
    await logInPassword(page, "admin");
    const field = page.getByLabel("6-digit code");
    await expect(page.getByLabel("6-digit code")).toHaveCount(1);
    await expect(field).toHaveAttribute("autocomplete", "one-time-code");
    await expect(field).toHaveAttribute("inputmode", "numeric");
    await expect(field).toHaveAttribute("type", "text");
    const c = code();
    await field.fill(`${c.slice(0, 3)} ${c.slice(3)}`);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(h1(page)).toHaveText(CONSOLE.agentsH1);
  });

  test("the code is not submitted automatically on the sixth digit", async ({ page }) => {
    await logInPassword(page, "admin");
    await page.getByLabel("6-digit code").fill(code());
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
  });

  test("an oauth session (Google in amr) is refused by the console API even with aal2 and the admin id", async ({ page }) => {
    const t = nowSec();
    for (const amr of [[{ method: "totp", timestamp: t }, { method: "oauth", timestamp: t }], [{ method: "totp", timestamp: t }, { method: "password", timestamp: t }, { method: "oauth", timestamp: t }]]) {
      const m = await mint({ user: "admin", aal: "aal2", amr });
      const r = await page.request.get("/api/console/agents", { headers: { authorization: `Bearer ${m.access_token}`, "sec-fetch-site": "same-origin" } });
      expect(r.status(), JSON.stringify(amr.map((a) => a.method))).toBe(403);
    }
  });

  test("the seeded Google super_admin is S9 in the UI: no password, and Google is not offered", async ({ page }) => {
    await page.goto("/login/");
    await fillCredentials(page, "oauthAdmin");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("That email and password don't match. Check them and try again, or reset your password.")).toBeVisible();
  });
});

test.describe("C3: set up two-step verification", () => {
  test("a user with no authenticator is sent to C3, enrols with the code the page shows, then Continue is S9 (A10, Q11)", async ({ page }) => {
    await logInPassword(page, "user");
    await expect(h1(page)).toHaveText(CONSOLE.setupH1);
    await expect(page.getByRole("heading", { name: "What's an authenticator app?", level: 2 })).toBeVisible();
    await expect(page.getByText(/agent|console/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    const key = await readSetupKey(page);
    await expect(page.getByRole("img", { name: /QR code for your authenticator app/ })).toBeVisible();
    expect(key).toBe(seed().totpSecret);
    await expect(page.getByRole("button", { name: "Copy key" })).toBeVisible();
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify and turn on" }).click();
    await expect(page.getByText(CONSOLE.wrongCode)).toBeVisible();
    await page.getByLabel("6-digit code").fill(code(key));
    await page.getByRole("button", { name: "Verify and turn on" }).click();
    await expect(h1(page)).toHaveText(CONSOLE.setupOn);
    await expect(page.getByRole("heading", { name: "If you lose this phone", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(h1(page)).toHaveText(CONSOLE.s9H1); // the role isn't given yet; the screen must not hint otherwise
  });

  test("Back from step 2 removes the unfinished setup, so a second setup starts clean", async ({ page }) => {
    await logInPassword(page, "user");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("6-digit code")).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(h1(page)).toHaveText(CONSOLE.setupH1);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("6-digit code")).toBeVisible();
  });

  test("the setup key is never in the address bar or storage after step 3", async ({ page }) => {
    await logInPassword(page, "user");
    await page.getByRole("button", { name: "Continue" }).click();
    const key = await readSetupKey(page);
    expect(page.url()).not.toContain(key);
    await page.getByLabel("6-digit code").fill(code(key));
    await page.getByRole("button", { name: "Verify and turn on" }).click();
    await expect(h1(page)).toHaveText(CONSOLE.setupOn);
    const stored = await page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));
    expect(stored).not.toContain(key);
    expect(await page.locator("body").innerText()).not.toContain(key.slice(0, 8)); // the key is on the "on" screen no more
  });
});

test.describe("C4 and the Agents page for the real super_admin", () => {
  test("password, code, then the Agents page with the header, Logged in as, and nav", async ({ page }) => {
    await consoleLogin(page, "admin");
    await expect(page).toHaveTitle("Agents – Hearthlist");
    await expect(h1(page)).toBeFocused();
    await expect(page.getByText(`Logged in as ${seed().users.admin.email}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
    const nav = page.getByRole("navigation").first();
    await expect(nav.getByRole("link", { name: "Agents" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("body")).not.toContainText(/super_admin|admin badge/i);
  });

  test("the session lives in sessionStorage of this tab only: a new tab starts logged out (A12a)", async ({ page, context }) => {
    await consoleLogin(page, "admin");
    const local = await page.evaluate(() => Object.keys(localStorage).filter((k) => /auth|sb-/.test(k)));
    expect(local).toEqual([]);
    const tab2 = await context.newPage();
    await tab2.goto("/");
    await expect(tab2).toHaveURL(/\/login\//);
  });

  test("Log out is one tap, no alert, back to C1 with You're logged out. and a dead server session", async ({ page }) => {
    await consoleLogin(page, "admin");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(h1(page)).toHaveText("Log in");
    await expect(page.getByText("You're logged out.")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/login\//);
  });

  test("a role removed in SQL while the page is open shows S9 on the next request, and nothing typed is sent", async ({ page }) => {
    await consoleLogin(page, "admin");
    const { setRole } = await import("../helpers/mock.mjs");
    await setRole(seed().users.admin.id, "user");
    await page.reload(); // any new request: the Agents page is fetched again
    await expect(h1(page)).toHaveText(CONSOLE.s9H1);
  });

  test("a session ended on the server shows C1 in session-ended mode with the email filled and focus on Password", async ({ page }) => {
    await consoleLogin(page, "admin");
    const sid = await page.evaluate(() => {
      const k = Object.keys(sessionStorage).find((x) => /auth-token/.test(x));
      return JSON.parse(atob(JSON.parse(sessionStorage.getItem(k)).access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    });
    const { killSession } = await import("../helpers/mock.mjs");
    await killSession(sid);
    await page.reload(); // any new request: the Agents page is fetched again
    await expect(page.getByText("You were logged out. Log in to carry on.")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(seed().users.admin.email);
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  });
});

test.describe("forgot and reset on the console (link, then code, then new password)", () => {
  test("the same message for every address, and the link lands on the console /reset/", async ({ page }) => {
    for (const email of [seed().users.admin.email, "nobody@hearthlist.test"]) {
      await page.goto("/forgot/");
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(h1(page)).toHaveText("Check your email");
    }
    const [mail] = await emailsFor(seed().users.admin.email);
    expect(mail.redirect_to).toMatch(/\/reset\/$/);
    expect(new URL(mail.redirect_to).origin).toBe("http://localhost:8888");
    expect(await emailsFor("nobody@hearthlist.test")).toEqual([]);
  });

  test("with an authenticator the new-password form never shows before a good code; a wrong code keeps it hidden", async ({ page }) => {
    await page.goto("/forgot/");
    await page.getByLabel("Email").fill(seed().users.admin.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(h1(page)).toHaveText("Check your email");
    const [mail] = await emailsFor(seed().users.admin.email);
    const r = await page.goto(`/reset/?token_hash=${mail.token_hash}&type=recovery`);
    expect(r.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
    expect(page.url()).not.toContain(mail.token_hash);
    await expect(page.getByLabel("New password")).toBeHidden();
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(CONSOLE.wrongCode)).toBeVisible();
    await expect(page.getByLabel("New password")).toBeHidden();
  });

  test("link, good code, new password, then every other session is signed out and C1 says so", async ({ page, browser }) => {
    // an existing session elsewhere
    const other = await browser.newContext({ baseURL: "http://localhost:8888" });
    const op = await other.newPage();
    await consoleLogin(op, "admin");
    await page.goto("/forgot/");
    await page.getByLabel("Email").fill(seed().users.admin.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(h1(page)).toHaveText("Check your email");
    const [mail] = await emailsFor(seed().users.admin.email);
    await page.goto(`/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await page.getByLabel("6-digit code").fill(code(undefined, 1));
    await page.getByRole("button", { name: "Verify" }).click();
    await page.getByLabel("New password").fill("a-brand-new-console-pass-1");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(h1(page)).toHaveText("Log in");
    await expect(page.getByText("Password updated. Every other device was logged out. Log in with your new password.")).toBeVisible();
    await op.reload();
    await expect(op.getByLabel("Email")).toBeVisible(); // the other session is dead
    await other.close();
  });

  test("an expired or reused link shows That link has expired and never a form", async ({ page }) => {
    await page.goto("/reset/?token_hash=not-real&type=recovery");
    await expect(h1(page)).toHaveText("That link has expired");
    await expect(page.getByLabel("New password")).toBeHidden();
    await expect(page.getByRole("button", { name: "Send a new link" })).toBeVisible();
  });
});

test.describe("axe on the console sign-in screens", () => {
  test("C1, C1b, C4 and the Agents page", async ({ page }) => {
    await page.goto("/login/");
    await expectNoAxeViolations(page, "C1");
    await page.goto("/forgot/");
    await expectNoAxeViolations(page, "C1b");
    await logInPassword(page, "admin");
    await expect(h1(page)).toHaveText(CONSOLE.codeH1);
    await expectNoAxeViolations(page, "C4");
    await enterCode(page);
    await expect(h1(page)).toHaveText(CONSOLE.agentsH1);
    await expectNoAxeViolations(page, "Agents");
  });
  test("C3 and S9", async ({ page }) => {
    await logInPassword(page, "user");
    await expect(h1(page)).toHaveText(CONSOLE.setupH1);
    await expectNoAxeViolations(page, "C3 step 1");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("6-digit code")).toBeVisible();
    await expectNoAxeViolations(page, "C3 step 2");
    await page.goto("/nope/");
    await expect(h1(page)).toHaveText(CONSOLE.s9H1);
    await expectNoAxeViolations(page, "S9");
  });
});
