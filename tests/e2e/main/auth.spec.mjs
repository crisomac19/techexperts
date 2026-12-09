// App auth on the main site (docs/design/flows/auth.md sections 5 to 10, app-shell.md section 4, docs/api/auth.md section 0).
// Deny cases come first in each group. Role and label selectors only.
import { test, expect } from "@playwright/test";
import { seed, ORIGIN } from "../helpers/env.mjs";
import { resetMocks, emailsFor, supabaseRequests, killSession } from "../helpers/mock.mjs";
import { hydrated } from "../helpers/console.mjs";
import { createHousehold, addJob } from "../helpers/v2.mjs";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { AUTH, SHELL } from "../helpers/copy.mjs";
import { FAKE_SECRET_KEY, SB_SECRET_PREFIX } from "../helpers/secrets.mjs";

test.beforeEach(async ({ page }) => { hydrated(page); await resetMocks(); });

const h1 = (page) => page.getByRole("heading", { level: 1 });
async function fillLogin(page, email, password) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
}
async function logIn(page, who = "user", next) {
  await page.goto(`/app/login/${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await fillLogin(page, seed().users[who].email, seed().password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/app/login/")); // a valid log in leaves the log in page
}

test.describe("deny: log in", () => {
  test("a wrong password shows one neutral message, keeps the email and moves focus to Password", async ({ page }) => {
    await page.goto("/app/login/");
    await fillLogin(page, seed().users.user.email, "definitely-not-the-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText(AUTH.wrongCreds)).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(seed().users.user.email);
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/app\/login\//);
  });

  test("an unknown email gets the same message as a wrong password (no account enumeration)", async ({ page }) => {
    await page.goto("/app/login/");
    await fillLogin(page, "nobody-here@hearthlist.test", "definitely-not-the-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText(AUTH.wrongCreds)).toBeVisible();
  });

  test("an oauth-only account cannot log in with a password and sees the same message", async ({ page }) => {
    await page.goto("/app/login/");
    await fillLogin(page, seed().users.oauthAdmin.email, seed().password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText(AUTH.wrongCreds)).toBeVisible();
  });

  test("empty and malformed fields are caught before any request is sent", async ({ page }) => {
    await page.goto("/app/login/");
    const before = (await supabaseRequests()).length;
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText(AUTH.emailEmpty)).toBeVisible();
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("Enter an email like name@example.com.")).toBeVisible();
    expect((await supabaseRequests()).length).toBe(before);
  });

  test("a signed-out visit to /app/ and /app/account/ goes to log in with next", async ({ page }) => {
    for (const p of ["/app/", "/app/account/"]) {
      await page.goto(p);
      await expect(page).toHaveURL(new RegExp(`/app/login/\\?next=${encodeURIComponent(p).replace(/%2F/gi, "(?:%2F|/)")}`));
    }
  });

  test("the Password field allows paste and password managers (3.3.8)", async ({ page }) => {
    await page.goto("/app/login/");
    const pw = page.getByLabel("Password", { exact: true });
    await expect(pw).toHaveAttribute("autocomplete", "current-password");
    await expect(page.getByLabel("Email")).toHaveAttribute("autocomplete", "email");
    await pw.fill("pasted-value-123");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(pw).toHaveAttribute("type", "text");
  });
});

test.describe("deny: open redirect through next", () => {
  for (const evil of ["//evil.example", "https://evil.example/", "/\\evil.example", "/app/../../etc", "javascript:alert(1)", "/not-the-app/", "http://localhost:8888.evil.example/app/"]) {
    test(`next=${evil} lands on the app (first run, no household yet), never on another site`, async ({ page }) => {
      await logIn(page, "user", evil);
      await expect(h1(page)).toHaveText(SHELL.homeH1);
      expect(new URL(page.url()).origin).toBe(ORIGIN);
      expect(new URL(page.url()).pathname).toBe("/app/start/"); // v2: /app/ sends a person with no household to first run
    });
  }

  test("a valid next under /app/ is honoured", async ({ page }) => {
    await logIn(page, "user", "/app/account/");
    await expect(h1(page)).toHaveText(SHELL.accountH1);
  });

  test("a ?next= on the callback URL is ignored (next comes only from session storage)", async ({ page }) => {
    await page.goto("/app/login/");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL(/\/app\//);
    await page.goto("/app/auth/callback/?next=https://evil.example/");
    expect(new URL(page.url()).origin).toBe(ORIGIN);
  });
});

test.describe("can't start (N1)", () => {
  for (const [name, handler, cause] of [
    ["a 503", (r) => r.fulfill({ status: 503, body: "boom internal detail SUPABASE_URL" }), "503"],
    ["a 404", (r) => r.fulfill({ status: 404, body: "" }), "404"],
    ["a body without both values", (r) => r.fulfill({ json: { supabaseUrl: "http://127.0.0.1:54321" } }), null],
    ["a publishable key that is a secret key", (r) => r.fulfill({ json: { supabaseUrl: "http://127.0.0.1:54321", publishableKey: FAKE_SECRET_KEY } }), null],
  ]) {
    test(`${name} from /api/public-config shows N1, not a blank page or a log-in form`, async ({ page }) => {
      await page.route("**/api/public-config", handler);
      await page.goto("/app/login/");
      await expect(h1(page)).toHaveText(SHELL.cantStartH1);
      await expect(h1(page)).toBeFocused();
      await expect(page.getByText(SHELL.cantStartBody)).toBeVisible();
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
      await expect(page.getByLabel("Email")).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0); // no tab bar
      await page.getByText("Details").click();
      await expect(page.getByText("Couldn't load the app's settings.")).toBeVisible();
      if (cause) await expect(page.getByText(`Code: ${cause}`)).toBeVisible();
      // never leaks the server's text, a key name or a URL
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(/SUPABASE_URL|internal detail|127\.0\.0\.1|\/api\/public-config/);
      expect(text).not.toContain(SB_SECRET_PREFIX);
    });
  }

  test("N1 links to the setup guide and has the same help line as the auth screens", async ({ page }) => {
    await page.route("**/api/public-config", (r) => r.fulfill({ status: 500, body: "" }));
    await page.goto("/app/");
    await expect(page.getByRole("link", { name: /Open the setup guide/ })).toHaveAttribute("href", "/guide/");
    await expect(page.getByText(/Need help\? Email/)).toBeVisible();
  });

  test("Try again repeats the call once and opens the page when settings load", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/public-config", (r) => { calls += 1; return calls === 1 ? r.fulfill({ status: 503, body: "" }) : r.continue(); });
    await page.goto("/app/login/");
    await expect(h1(page)).toHaveText(SHELL.cantStartH1);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(h1(page)).toHaveText(AUTH.loginH1);
    expect(calls).toBe(2);
  });

  test("the landing page never shows N1 even when public-config is down", async ({ page }) => {
    await page.route("**/api/public-config", (r) => r.fulfill({ status: 500, body: "" }));
    await page.goto("/");
    await expect(page.getByText(SHELL.cantStartH1)).toHaveCount(0);
  });

  test("N1 passes axe", async ({ page }) => {
    await page.route("**/api/public-config", (r) => r.fulfill({ status: 500, body: "" }));
    await page.goto("/app/login/");
    await expect(h1(page)).toBeVisible();
    await expectNoAxeViolations(page, "N1");
  });
});

test.describe("sign up", () => {
  test("a short password is refused before any request", async ({ page }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator(".field__error").getByText(AUTH.tooShort, { exact: true })).toBeVisible();
    expect((await emailsFor("new@hearthlist.test")).length).toBe(0);
  });

  test("a new and an existing address both reach Check your email, and only the new one is mailed (T-ENUM-1)", async ({ page }) => {
    for (const email of ["new@hearthlist.test", seed().users.user.email]) {
      await page.goto("/app/signup/");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(h1(page)).toHaveText(AUTH.checkEmail);
      await expect(page.getByText(email)).toBeVisible();
      await expect(page.getByText(/already (registered|has an account|exists)/i)).toHaveCount(0);
    }
    expect((await emailsFor("new@hearthlist.test")).length).toBe(1);
    expect((await emailsFor(seed().users.user.email)).length).toBe(0);
  });

  test("an unconfirmed account cannot log in, gets the neutral message, and Send it again is there", async ({ page }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(h1(page)).toHaveText(AUTH.checkEmail);
    await page.goto("/app/login/");
    await fillLogin(page, "new@hearthlist.test", "a-long-enough-pass");
    await page.getByRole("button", { name: "Log in" }).click();
    // Anti-enumeration: an unconfirmed account gets the same neutral message as a wrong password, never "not confirmed".
    await expect(page.getByText(AUTH.wrongCreds)).toBeVisible();
    await expect(page.getByText(/isn't confirmed|not confirmed|unconfirmed/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send it again" })).toBeVisible();
  });

  test("Send it again is on the log in page before any failed attempt, needs only an email, and answers the same for every address", async ({ page }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(h1(page)).toHaveText(AUTH.checkEmail);
    await page.goto("/app/login/");
    const resend = page.getByRole("button", { name: "Send it again" });
    await expect(resend).toBeVisible();
    await resend.click(); // no email yet: a field error, no request
    await expect(page.getByText(/Enter your email/i).first()).toBeVisible();
    const sent = ["new@hearthlist.test", "nobody@hearthlist.test", seed().users.user.email];
    const said = [];
    for (const email of sent) {
      await page.getByLabel("Email").fill(email);
      await resend.click();
      const status = page.locator("#resend-status");
      await expect(status).not.toHaveText("");
      said.push(await status.innerText());
    }
    expect(new Set(said).size).toBe(1); // T-ENUM-1: one answer for unconfirmed, unknown and confirmed
    expect(said[0]).toMatch(/new link is on its way/);
    expect((await emailsFor("new@hearthlist.test")).length).toBe(2); // sign-up mail and the resend
    expect((await emailsFor("nobody@hearthlist.test")).length).toBe(0);
    expect((await emailsFor(seed().users.user.email)).length).toBe(0); // already confirmed: nothing to resend
    await expect(page.locator("#resend-status")).toHaveAttribute("aria-live", "polite");
  });

  test("the sign-up page does not keep the typed password after Check your email (no password in the page or storage)", async ({ page }) => {
    await page.goto("/app/signup/");
    const pw = "a-long-enough-pass";
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill(pw);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(h1(page)).toHaveText(AUTH.checkEmail);
    expect(await page.content()).not.toContain(pw);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(pw);
    expect(await page.locator("input").evaluateAll((els) => els.map((e) => e.value))).not.toContain(pw);
  });

  test("the confirmation link (token_hash, type=email) confirms in a fresh browser context, then log in works", async ({ page, browser }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(h1(page)).toHaveText(AUTH.checkEmail);
    const [mail] = await emailsFor("new@hearthlist.test");
    const other = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: "block" }); // "Mail opened Safari": no shared storage
    const p2 = hydrated(await other.newPage());
    await p2.goto(`/app/auth/callback/?token_hash=${mail.token_hash}&type=email`);
    await expect(p2.getByRole("heading", { level: 1 })).not.toHaveText(AUTH.expiredLink);
    expect(p2.url()).not.toContain(mail.token_hash); // stripped from the address bar
    await expect(p2.getByRole("heading", { level: 1 })).toHaveText(SHELL.homeH1); // confirmed and signed in
    await expect(p2.getByText("Email confirmed.")).toBeVisible(); // one-shot flash toast
    await p2.reload();
    await expect(p2.getByText("Email confirmed.")).toHaveCount(0); // shown once only
    await other.close();
    await logIn(page, "user"); // sanity: the seeded user still works
    await expect(h1(page)).toHaveText(SHELL.homeH1);
  });

  test("a used confirmation link shows That link has expired with a way forward", async ({ page }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await page.getByRole("button", { name: "Create account" }).click();
    const [mail] = await emailsFor("new@hearthlist.test");
    await page.goto(`/app/auth/callback/?token_hash=${mail.token_hash}&type=email`);
    await page.goto(`/app/auth/callback/?token_hash=${mail.token_hash}&type=email`);
    await expect(h1(page)).toHaveText(AUTH.expiredLink);
    await expect(page.getByRole("link", { name: "Send a new link" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to log in" })).toBeVisible();
  });

  test("a callback token_hash with an unexpected type is refused (only email, signup, email_change)", async ({ page }) => {
    await page.goto("/app/auth/callback/?token_hash=abc123&type=recovery");
    await expect(h1(page)).toHaveText(AUTH.expiredLink);
  });
});

test.describe("forgot and reset (token_hash link)", () => {
  test("every address gets the same Check your email text, and only a known address is mailed (T-ENUM-1)", async ({ page }) => {
    const texts = [];
    for (const email of [seed().users.user.email, "nobody@hearthlist.test"]) {
      await page.goto("/app/forgot/");
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(h1(page)).toHaveText(AUTH.checkEmail);
      texts.push((await page.getByRole("main").innerText()).replaceAll(email, "{email}"));
    }
    expect(texts[0]).toBe(texts[1]);
    expect((await emailsFor(seed().users.user.email)).length).toBe(1);
    expect((await emailsFor("nobody@hearthlist.test")).length).toBe(0);
  });

  test("a reset link with a bad token shows That link has expired and never the new-password form", async ({ page }) => {
    await page.goto("/app/reset/?token_hash=not-a-real-token&type=recovery");
    await expect(h1(page)).toHaveText(AUTH.expiredLink);
    await expect(page.getByLabel("New password")).toBeHidden(); // the form may exist hidden; it is never shown
    await expect(page.getByRole("link", { name: "Send a new link" })).toBeVisible();
  });

  test("a signup token cannot be used as a recovery link", async ({ page }) => {
    await page.goto("/app/signup/");
    await page.getByLabel("Email").fill("new@hearthlist.test");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-pass");
    await page.getByRole("button", { name: "Create account" }).click();
    const [mail] = await emailsFor("new@hearthlist.test");
    await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await expect(h1(page)).toHaveText(AUTH.expiredLink);
  });

  test("the reset page sends no referrer and removes the token from the address bar", async ({ page }) => {
    await page.goto("/app/forgot/");
    await page.getByLabel("Email").fill(seed().users.user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const [mail] = await emailsFor(seed().users.user.email);
    const resp = await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    expect(resp.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    await expect(page.getByLabel("New password")).toBeVisible();
    expect(page.url()).not.toContain(mail.token_hash);
  });

  test("a too-short new password is refused, then a 12+ character one saves and logs in", async ({ page }) => {
    await page.goto("/app/forgot/");
    await page.getByLabel("Email").fill(seed().users.user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const [mail] = await emailsFor(seed().users.user.email);
    await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await page.getByLabel("New password").fill("short");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.locator(".field__error").getByText(AUTH.tooShort, { exact: true })).toBeVisible();
    await page.getByLabel("New password").fill("a-brand-new-password-1");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText(/Password updated\./)).toBeVisible(); // the password_updated flash on Home
    await page.reload();
    await expect(page.getByText(/Password updated\./)).toHaveCount(0); // once only
    // the old password no longer works; the new one does
    const ctx = await page.context().browser().newContext({ baseURL: ORIGIN, serviceWorkers: "block" });
    const p2 = hydrated(await ctx.newPage());
    await p2.goto("/app/login/");
    await fillLogin(p2, seed().users.user.email, seed().password);
    await p2.getByRole("button", { name: "Log in" }).click();
    await expect(p2.getByText(AUTH.wrongCreds)).toBeVisible();
    await fillLogin(p2, seed().users.user.email, "a-brand-new-password-1");
    await p2.getByRole("button", { name: "Log in" }).click();
    await expect(p2.getByRole("heading", { level: 1 })).toHaveText(SHELL.homeH1);
    await ctx.close();
  });

  test("a recovery token works once", async ({ page }) => {
    await page.goto("/app/forgot/");
    await page.getByLabel("Email").fill(seed().users.user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const [mail] = await emailsFor(seed().users.user.email);
    await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await expect(page.getByLabel("New password")).toBeVisible();
    await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await expect(h1(page)).toHaveText(AUTH.expiredLink);
  });
});

test.describe("Google through the mock's PKCE", () => {
  test("Continue with Google returns with ?code=, exchanges it once, strips it, and lands on Home", async ({ page }) => {
    const seen = [];
    page.on("request", (r) => { if (r.url().includes("/auth/v1/authorize") || r.url().includes("grant_type=pkce")) seen.push(r.url()); });
    await page.goto("/app/login/");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    expect(seen.some((u) => u.includes("/auth/v1/authorize") && u.includes("code_challenge_method=s256"))).toBe(true);
    expect(seen.filter((u) => u.includes("grant_type=pkce")).length).toBe(1);
    expect(page.url()).not.toMatch(/[?&]code=/);
  });

  test("the authorize request carries a PKCE challenge, never an implicit-flow response_type", async ({ page }) => {
    let authorize;
    page.on("request", (r) => { if (r.url().includes("/auth/v1/authorize")) authorize = new URL(r.url()); });
    await page.goto("/app/login/");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    expect(authorize.searchParams.get("code_challenge")).toBeTruthy();
    expect(authorize.searchParams.get("response_type")).toBeNull();
    expect(authorize.searchParams.get("redirect_to")).toBe(`${ORIGIN}/app/auth/callback/`);
  });

  test("a denied Google sign-in returns to log in with the gentle note and no session", async ({ page }) => {
    await page.route("**/auth/v1/authorize**", (r) => {
      const u = new URL(r.request().url());
      u.searchParams.set("mock_google", "deny");
      return r.continue({ url: u.toString() });
    });
    await page.goto("/app/login/");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page.getByText(AUTH.googleCancelled)).toBeVisible();
    await expect(h1(page)).toHaveText(AUTH.loginH1);
  });

  test("a callback code that was never issued fails with the Google error, not a half login", async ({ page }) => {
    await page.goto("/app/auth/callback/?code=forged-code");
    await expect(page.getByText(/Couldn't finish signing in with Google/)).toBeVisible();
    await page.goto("/app/");
    await expect(page).toHaveURL(/\/app\/login\//);
  });

  test("Google on the app gives role user and no console link anywhere", async ({ page }) => {
    await page.goto("/app/login/");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    await page.goto("/app/account/"); // first run has no tab bar; Account is reachable by address
    await expect(page.getByRole("link", { name: /console|agents|admin/i })).toHaveCount(0);
  });
});

test.describe("home, account and sign out", () => {
  test("a logged-in person with no household lands on first run with no tab bar and no invented claims; after creating one, the three-tab bar shows with Jobs current (v2)", async ({ page }) => {
    await logIn(page, "user");
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    await expect(page).toHaveTitle("Set up – Hearthlist");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0); // first run has no tab bar (flow spec 3)
    // content integrity: nothing here claims a feature that does not exist
    const text = await page.getByRole("main").innerText();
    expect(text).not.toMatch(/\$\d|per month|free trial|testimonial|thousands of|vetted|book a pro now/i);
    await createHousehold(page);
    const tabs = page.getByRole("navigation", { name: "Main" });
    await expect(tabs.getByRole("link")).toHaveText(["Jobs", "Household", "Account"]);
    await expect(tabs.getByRole("link", { name: "Jobs" })).toHaveAttribute("aria-current", "page");
  });

  test("Account shows the signed-in email, Log out, and no role, admin badge or console link", async ({ page }) => {
    await logIn(page, "user");
    await page.getByRole("link", { name: "Account", exact: true }).click();
    await expect(h1(page)).toHaveText(SHELL.accountH1);
    await expect(h1(page)).toBeFocused();
    await expect(page.getByText(seed().users.user.email)).toBeVisible();
    await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/super_admin|admin badge|\bconsole\b/i);
    expect(await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.href))).not.toContainEqual(expect.stringMatching(/console/i));
  });

  test("Log out ends the session: S4 says You're logged out, and /app/ then asks for log in again", async ({ page }) => {
    await logIn(page, "user");
    await page.getByRole("link", { name: "Account", exact: true }).click();
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(h1(page)).toHaveText(AUTH.loginH1);
    await expect(page.getByText(AUTH.loggedOut)).toBeVisible();
    await expect(h1(page)).toBeFocused();
    await page.goto("/app/");
    await expect(page).toHaveURL(/\/app\/login\//);
    // the server side session is dead too: the old refresh token can't be used
    const reqs = await supabaseRequests();
    expect(reqs.some((r) => r.path === "/auth/v1/logout")).toBe(true);
  });

  test("a session killed on the server sends the person to the logged-out screen (S8), not a blank page", async ({ page }) => {
    await logIn(page, "user");
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    // find this browser's session id, kill it on the mock, and make the stored token look expired so a refresh is attempted
    const sessionId = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /auth-token/.test(x));
      const v = JSON.parse(localStorage.getItem(k));
      v.expires_at = 1;
      localStorage.setItem(k, JSON.stringify(v));
      return JSON.parse(atob(v.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    });
    await killSession(sessionId);
    await page.reload();
    await expect(page.getByText("You've been logged out. Log in to pick up where you left off.")).toBeVisible();
    // auth.md S8: the email is not prefilled (nothing safe to keep from a dead session) and focus is on Email.
    await expect(page.getByLabel("Email")).toHaveValue("");
    await expect(page.getByLabel("Email")).toBeFocused();
  });

  test("signed in people who open /app/login/ or /app/signup/ go straight to Home", async ({ page }) => {
    await logIn(page, "user");
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    for (const p of ["/app/login/", "/app/signup/"]) {
      await page.goto(p);
      await expect(page).toHaveURL(/\/app\/(start\/)?$/); // v2: with no household that is first run
    }
  });
});

test.describe("every auth and shell page passes axe", () => {
  for (const p of ["/app/login/", "/app/signup/", "/app/forgot/"]) {
    test(`axe: ${p}`, async ({ page }) => {
      await page.goto(p);
      await expect(h1(page)).toBeVisible();
      await expectNoAxeViolations(page, p);
    });
  }
  test("axe: first run and Account (signed in)", async ({ page }) => {
    await logIn(page, "user");
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    await expectNoAxeViolations(page, "/app/start/");
    await page.goto("/app/account/");
    await expect(h1(page)).toHaveText(SHELL.accountH1);
    await expectNoAxeViolations(page, "/app/account/");
  });
  test("axe: the reset page and S2 (check your email)", async ({ page }) => {
    await page.goto("/app/forgot/");
    await page.getByLabel("Email").fill(seed().users.user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(h1(page)).toHaveText(AUTH.checkEmail);
    await expectNoAxeViolations(page, "S5 success");
    const [mail] = await emailsFor(seed().users.user.email);
    await page.goto(`/app/reset/?token_hash=${mail.token_hash}&type=recovery`);
    await expect(page.getByLabel("New password")).toBeVisible();
    await expectNoAxeViolations(page, "/app/reset/");
  });
});

test.describe("phone layout", () => {
  test("at the phone width nothing scrolls sideways and targets are 44 px", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    for (const p of ["/app/login/", "/app/signup/"]) {
      await page.goto(p);
      await expect(h1(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const b of await page.getByRole("button").all()) {
        const box = await b.boundingBox();
        if (box) expect(box.height, `button height on ${p}`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("the iOS install card shows on the Jobs board with numbered steps and Not now hides it; not on log in", async ({ page, isMobile }) => {
    test.skip(!isMobile, "iPhone user agent is set on the phone project only");
    await page.goto("/app/login/");
    await expect(page.getByText("Add Hearthlist to your Home Screen")).toHaveCount(0);
    await logIn(page, "user");
    await expect(h1(page)).toHaveText(SHELL.homeH1);
    await createHousehold(page); // the card sits on the Jobs board, above the list, after the invite card
    await addJob(page, "Install card job");
    await page.locator('[data-action="invite-later"]').click();
    const card = page.getByRole("region", { name: "Add Hearthlist to your Home Screen" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("listitem")).toHaveCount(4);
    await card.getByRole("button", { name: "Not now" }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("region", { name: "Add Hearthlist to your Home Screen" })).toHaveCount(0); // remembered for 30 days
  });
});
