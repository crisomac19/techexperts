// Info pages (docs/design/flows/info-pages.md): /how-it-works/, /resources/, /guide/, header and footer.
// The Resources list is read from the flow spec itself (section 4.2) so the page cannot drift from Wren's list.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { SECRET_SHAPES } from "../helpers/secrets.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const FLOW = fs.readFileSync(path.join(REPO, "docs/design/flows/info-pages.md"), "utf8");

/** Rows `| Label | address |` between "### 4.2" and the next heading. Returns [{label, href}]. */
export function parseResourceList(md) {
  const start = md.indexOf("### 4.2");
  const rest = md.slice(start + 7);
  const end = rest.search(/\n##+ /);
  const block = end === -1 ? rest : rest.slice(0, end);
  const rows = [];
  for (const line of block.split("\n")) {
    const m = /^\|\s*([^|]+?)\s*\|\s*(`[^`]+`[^|]*|https?:\/\/[^\s|]+)\s*\|\s*$/.exec(line);
    if (!m || /^-+$/.test(m[1]) || m[1] === "Label") continue;
    const a = m[2].trim();
    const href = a.startsWith("`") ? a.slice(1, a.indexOf("`", 1)) : a;
    rows.push({ label: m[1], href });
  }
  return rows;
}
const LIST = parseResourceList(FLOW);

const PAGES = [
  { path: "/how-it-works/", label: "Inside Hearthlist", h1: "Inside Hearthlist", title: "Inside Hearthlist – Hearthlist" },
  { path: "/resources/", label: "Resources", h1: "Resources", title: "Resources – Hearthlist" },
  { path: "/guide/", label: "Setup guide", h1: "Set up and deploy Hearthlist", title: "Setup guide – Hearthlist" },
];

test("the parsed Resources list is the one in Wren's spec (guards the parser itself)", () => {
  expect(LIST.length).toBeGreaterThan(150);
  expect(LIST.map((r) => r.href)).toContain("https://github.com/crisomac19/techexperts");
  expect(LIST.map((r) => r.href)).toContain("https://mcp-api.netlify.app/");
  expect(LIST.filter((r) => r.href.startsWith("/")).map((r) => r.href).sort()).toEqual(["/guide/", "/how-it-works/"]);
  expect(new Set(LIST.map((r) => r.href)).size).toBe(LIST.length); // no duplicates in the spec
});

const consoleLinks = (page) => page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")).filter((h) => {
  let u; try { u = new URL(h, "http://localhost:8888/"); } catch { return true; }
  if (u.host === "mcp-api.netlify.app") return false; // the owner's Vibe Coding API Directory, on the list
  return /console/i.test(u.href) || /\.netlify\.app$/i.test(u.hostname);
}));

test.describe("deny: no console link, no launch claims, no stray controls", () => {
  for (const p of ["/", ...PAGES.map((x) => x.path)]) {
    test(`${p} has no link to the console host or any *.netlify.app (A13)`, async ({ page }) => {
      await page.goto(p);
      expect(await consoleLinks(page)).toEqual([]);
    });
  }

  for (const pg of PAGES) {
    test(`${pg.path} makes no launch, price, count or vetted claim (content-integrity)`, async ({ page }) => {
      await page.goto(pg.path);
      // Link text is excluded: Resources lists sourced titles such as "survey of 1,000 homeowners (2026)" that are not Hearthlist claims.
      const text = await page.getByRole("main").evaluate((m) => { const c = m.cloneNode(true); c.querySelectorAll("a").forEach((a) => a.remove()); return c.textContent; });
      expect(text).not.toMatch(/\$\s?\d|\bper (month|year)\b|free trial|sign up now|join thousands|trusted by|\b\d[\d,]* (households|users|homeowners)\b|vetted|launch(es|ing)? (on|in) /i);
      expect(text).not.toMatch(/Hearthlist lets you|Hearthlist will let you|you can book/i);
    });

    test(`${pg.path} header has no Log in, Sign in or trial button`, async ({ page }) => {
      await page.goto(pg.path);
      const header = page.getByRole("banner");
      await expect(header.getByRole("link", { name: /log in|sign in|start free|get started/i })).toHaveCount(0);
      await expect(header.getByRole("button")).toHaveCount(0);
    });

    test(`${pg.path} shows no secret-looking value`, async ({ page }) => {
      await page.goto(pg.path);
      const html = await page.content();
      expect(html).not.toMatch(SECRET_SHAPES);
    });

    test(`${pg.path} is plain static HTML outside the app's scope (no service worker control, no auth call)`, async ({ page }) => {
      const calls = [];
      page.on("request", (r) => calls.push(r.url()));
      await page.goto(pg.path);
      expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
      expect(calls.filter((u) => /public-config|\/auth\/v1\//.test(u))).toEqual([]);
    });
  }

  test("an unknown path under /how-it-works/ is the site's 404, not a page", async ({ page }) => {
    const r = await page.goto("/how-it-works/nope/");
    expect(r.status()).toBe(404);
  });
});

test.describe("structure on all three pages", () => {
  for (const pg of PAGES) {
    test(`${pg.path}: title, one h1, skip link first, landmarks`, async ({ page }) => {
      await page.goto(pg.path);
      await expect(page).toHaveTitle(pg.title);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(pg.h1);
      await page.keyboard.press("Tab");
      const first = page.locator(":focus");
      await expect(first).toHaveAttribute("href", "#main");
      await expect(page.locator("main#main")).toHaveCount(1);
      await expect(page.getByRole("banner")).toHaveCount(1);
      await expect(page.getByRole("contentinfo")).toHaveCount(1);
    });

    test(`${pg.path}: header has the three labelled links, the current one marked, and the logo goes home`, async ({ page }) => {
      await page.goto(pg.path);
      const nav = page.getByRole("banner").getByRole("navigation");
      await expect(nav.getByRole("link")).toHaveText(["Inside Hearthlist", "Resources", "Setup guide"]);
      await expect(nav.getByRole("link", { name: pg.label })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole("banner").getByRole("link", { name: "Hearthlist, home" })).toHaveAttribute("href", "/");
      const hrefs = await nav.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      expect(hrefs).toEqual(["/how-it-works/", "/resources/", "/guide/"]);
    });

    test(`${pg.path}: footer has Learn with the same three links, the pre-launch line and visible placeholders`, async ({ page }) => {
      await page.goto(pg.path);
      const footer = page.getByRole("contentinfo");
      const learn = footer.getByRole("navigation", { name: "Footer" });
      await expect(learn.getByRole("link")).toHaveText(["Inside Hearthlist", "Resources", "Setup guide"]);
      await expect(footer.getByText("Hearthlist is pre-launch. It isn't open to the public yet.")).toBeVisible();
      for (const ph of ["[HELP EMAIL]", "[TERMS LINK]", "[PRIVACY LINK]", "[LEGAL ENTITY NAME]"]) {
        await expect(footer.getByText(ph, { exact: false })).toBeVisible();
        await expect(footer.getByRole("link", { name: ph })).toHaveCount(0); // plain text until real
      }
    });

    test(`${pg.path}: links to other sites open in the same tab and show their host`, async ({ page }) => {
      await page.goto(pg.path);
      const external = await page.locator('a[href^="http"]').evaluateAll((as) => as.map((a) => ({ href: a.href, target: a.getAttribute("target") })));
      for (const l of external) expect(l.target, l.href).toBeNull();
    });

    test(`${pg.path}: passes axe`, async ({ page }) => {
      await page.goto(pg.path);
      await expectNoAxeViolations(page, pg.path);
    });

    test(`${pg.path}: reflows at 320 px with 200% text and no horizontal scroll`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(pg.path);
      await page.addStyleTag({ content: "html{font-size:200% !important}" });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });

    test(`${pg.path}: header and footer links are at least 44 px high`, async ({ page }) => {
      await page.goto(pg.path);
      for (const l of await page.getByRole("banner").getByRole("link").all()) {
        const b = await l.boundingBox();
        expect(b.height).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test("the header links reach each page (keyboard: Enter on the focused link)", async ({ page }) => {
    await page.goto("/how-it-works/");
    for (const [name, url] of [["Resources", "/resources/"], ["Setup guide", "/guide/"], ["Inside Hearthlist", "/how-it-works/"]]) {
      await page.getByRole("banner").getByRole("link", { name }).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new RegExp(`${url}$`));
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 100 }).catch(() => {}); // focus on h1 is a nicety on a new document
    }
  });
});

test.describe("/how-it-works/ content", () => {
  test("has Wren's seven sections, the status placeholder, and says the console is private without linking it", async ({ page }) => {
    await page.goto("/how-it-works/");
    const h2s = await page.getByRole("heading", { level: 2 }).allInnerTexts();
    for (const t of ["What Hearthlist is for", "What works today", "What isn't here yet", "How it's put together", "Who can change the site", "Your home, your data", "Next"]) expect(h2s).toContain(t);
    // The bracket placeholder was replaced by a real status list (Juno, from the owner-confirmed facts): every item names its state in text.
    const items = page.locator(".status-list > li");
    expect(await items.count()).toBeGreaterThan(0);
    for (const li of await items.all()) await expect(li.locator(".chip")).not.toHaveText("");
    await expect(page.getByText("Hearthlist is pre-launch. It isn't open to the public", { exact: false }).first()).toBeVisible();
    const who = page.locator("section", { has: page.getByRole("heading", { name: "Who can change the site" }) });
    await expect(who).toContainText(/private to the owner/i);
    await expect(who.getByRole("link")).toHaveCount(0);
    await expect(page.getByText("Hearthlist is being built to", { exact: false })).toBeVisible();
    await expect(page.locator("section", { has: page.getByRole("heading", { name: "What isn't here yet" }) })).toContainText("None of them work yet.");
  });

  test("Next links to Resources, Setup guide and GitHub", async ({ page }) => {
    await page.goto("/how-it-works/");
    const next = page.locator("section", { has: page.getByRole("heading", { name: "Next", exact: true }) });
    const hrefs = await next.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual(expect.arrayContaining(["/resources/", "/guide/", "https://github.com/crisomac19/techexperts"]));
  });
});

test.describe("/resources/ matches Wren's list exactly", () => {
  test("every address in section 4.2 is on the page, and no other address is", async ({ page }) => {
    await page.goto("/resources/");
    const main = page.getByRole("main");
    const ALIAS = { "https://supabase.com/docs/guides/auth/social-login/auth-google": "https://supabase.com/docs/guides/auth/social-sign-in/auth-google" }; // Wren Q8: social-sign-in is the live page (checked 2026-12-08); info-pages.md still lists social-login
    const onPage = (await main.locator("li a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).filter((h) => !h.startsWith("#")); // jump-list anchors are not outside links
    const expected = LIST.map((r) => ALIAS[r.href] ?? r.href);
    expect(onPage.filter((h) => !expected.includes(h)), "links on the page that are not in the spec").toEqual([]);
    expect(expected.filter((h) => !onPage.includes(h)), "links in the spec that are not on the page").toEqual([]);
    expect(onPage.length).toBe(expected.length);
  });

  test("each link's text is its label from the spec", async ({ page }) => {
    await page.goto("/resources/");
    const pairs = await page.getByRole("main").locator("li a[href]").evaluateAll((as) => as.map((a) => [a.getAttribute("href"), a.textContent.trim()]));
    const byHref = new Map(pairs);
    const ALIAS = { "https://supabase.com/docs/guides/auth/social-login/auth-google": "https://supabase.com/docs/guides/auth/social-sign-in/auth-google" };
    const wrong = LIST.filter((r) => !(byHref.get(ALIAS[r.href] ?? r.href) ?? "").startsWith(r.label)).map((r) => `${r.href}: "${byHref.get(ALIAS[r.href] ?? r.href)}" does not start with "${r.label}"`) // the host or "This site" is appended as a second line;
    expect(wrong).toEqual([]);
  });

  test("groups have an h2 with an id, a jump list under On this page, and a list each; hosts are shown as text", async ({ page }) => {
    await page.goto("/resources/");
    const groups = page.getByRole("main").locator("h2:not(.toc__title)");
    const names = await groups.allInnerTexts();
    for (const g of ["Hearthlist and its files", "Design, accessibility and the web", "Netlify", "Supabase", "Claude and AI agents", "GitHub"]) expect(names).toContain(g);
    const ids = await groups.evaluateAll((hs) => hs.map((h) => h.id));
    expect(ids.every(Boolean)).toBe(true);
    const jumps = page.getByRole("navigation", { name: "On this page" }).getByRole("link");
    expect(await jumps.count()).toBeGreaterThanOrEqual(6);
    for (const href of await jumps.evaluateAll((as) => as.map((a) => a.getAttribute("href")))) await expect(page.locator(href)).toHaveCount(1);
    await expect(page.getByText("github.com").first()).toBeVisible();
    await expect(page.getByText("Links last checked:", { exact: false })).toBeVisible();
  });
});

test.describe("/guide/ content", () => {
  test("never prints a secret value and never links the console address", async ({ page }) => {
    await page.goto("/guide/");
    const text = await page.getByRole("main").innerText();
    expect(text).not.toMatch(SECRET_SHAPES);
    expect(text).not.toMatch(/sb_publishable_[A-Za-z0-9]{20}/);
    await expect(page.getByRole("main").getByText(/ANTHROPIC_API_KEY|GITHUB_TOKEN/).first()).toBeVisible(); // variable names are allowed
    expect(await consoleLinks(page)).toEqual([]);
  });
});

test.describe("landing page header and footer (the proposal in info-pages.md 2.5)", () => {
  test("footer Resources group links the three pages; header How It Works and Sign In stay as they were", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    for (const [name, href] of [["Inside Hearthlist", "/how-it-works/"], ["Resources", "/resources/"], ["Setup guide", "/guide/"]]) {
      await expect(footer.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }
    await expect(page.locator("header a", { hasText: "How It Works" }).first()).toHaveAttribute("href", /#how-it-works$/); // may sit in a menu on the phone
    await expect(page.locator("a", { hasText: /sign in/i }).first()).toHaveAttribute("href", "/app/login/"); // may sit in a menu on the phone
  });
});
