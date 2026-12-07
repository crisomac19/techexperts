// Proves the shell loads offline. Uses Playwright's library API with node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const root = new URL(".", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json" };

function serve() {
  const server = createServer(async (req, res) => {
    let p = new URL(req.url, "http://x").pathname;
    if (p.endsWith("/")) p += "index.html";
    try {
      const body = await readFile(join(root, p));
      res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server)));
}

test("app shell loads while offline after first visit", async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`; // loopback counts as secure for SW
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${base}/app/`);
    await page.evaluate(() => navigator.serviceWorker.ready); // installed + activated
    await page.reload(); // now controlled by the worker
    assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);

    await context.setOffline(true);
    await page.reload();
    await assert.doesNotReject(page.getByRole("heading", { name: "Your jobs" }).waitFor());
    assert.match(await page.locator("#status").textContent(), /Offline/);
  } finally {
    await browser.close();
    server.close();
  }
});
