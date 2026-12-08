// T-KILL-1: the main site has no console. Everything under /console/ and /api/console/ is a plain 404,
// whatever the method, token or headers. Run with SITE=main.
import { test, expect } from "@playwright/test";
import { adminToken, consoleHeaders } from "../e2e/helpers/mock.mjs";

const PATHS = ["/console", "/console/", "/console/index.html", "/console/login/", "/api/console", "/api/console/agents", "/api/console/chat", "/api/console/proposals", "/api/console/proposals/x/approve", "/api/console/files", "/console-site/", "/functions-console/"];

test.describe("the main site does not serve the console", () => {
  for (const p of PATHS) {
    test(`GET ${p} is 404 with no console content`, async ({ request }) => {
      const r = await request.get(p, { maxRedirects: 0 });
      expect(r.status()).toBe(404);
      expect(await r.text()).not.toMatch(/Hearthlist Console|Agent Console|proposal|Approve/i);
    });
  }
  for (const m of ["post", "put", "delete", "patch"]) {
    test(`${m.toUpperCase()} /api/console/proposals/x/approve is never served, even with a valid admin token`, async ({ request }) => {
      const r = await request[m]("/api/console/proposals/x/approve", { headers: consoleHeaders(await adminToken()), data: { sha256: "0".repeat(64) } });
      // Netlify answers 404 in production; the local static server answers 405 for non-GET on a missing path. Both mean "no function".
      expect([404, 405]).toContain(r.status());
      expect(await r.text()).not.toMatch(/hash_mismatch|forbidden|unauthorized|mfa_required/);
    });
  }
  test("a 404 on the main site reveals nothing about the console (no CORS, no console headers)", async ({ request }) => {
    const r = await request.get("/api/console/agents", { headers: consoleHeaders(await adminToken()) });
    expect(r.status()).toBe(404);
    expect(r.headers()["access-control-allow-origin"]).toBeUndefined();
    expect(Object.keys(r.headers()).filter((h) => /console/i.test(h))).toEqual([]);
  });
  test("the app's own pages and links never point at the console", async ({ page }) => {
    for (const p of ["/", "/app/", "/how-it-works/", "/resources/", "/guide/"]) {
      const res = await page.goto(p);
      if (!res || res.status() >= 400) continue; // pages not built yet are the page specs' problem
      const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.href));
      expect(hrefs.filter((h) => /\/console\b|console-host/i.test(h)), p).toEqual([]);
    }
  });
});
