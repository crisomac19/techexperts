// Renders the tab bar in Chromium and checks the glass, the fallbacks and the target sizes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const css = await readFile(new URL("./tab-bar.css", import.meta.url), "utf8");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>${css}</style></head>
<body style="margin:0;height:2000px;background:linear-gradient(#1E3A5F,#F2C46D)">
<nav class="tab-bar" aria-label="Main"><a href="#" aria-current="page">Jobs</a><a href="#">Home</a><a href="#">Pros</a><a href="#">Household</a></nav></body></html>`;

const styleOf = (page) => page.$eval(".tab-bar", (el) => {
  const s = getComputedStyle(el);
  return { bg: s.backgroundColor, filter: s.backdropFilter, transition: s.transitionDuration };
});

test("glass by default, opaque under Increase Contrast, no transition under Reduce Motion", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
    await page.setContent(html);
    const glass = await styleOf(page);
    assert.match(glass.filter, /blur\(20px\)/);
    assert.equal(glass.bg, "rgba(244, 246, 248, 0.72)");

    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal((await styleOf(page)).bg, "rgba(30, 58, 95, 0.78)");

    await page.emulateMedia({ colorScheme: "light", contrast: "more" });
    const hc = await styleOf(page);
    assert.equal(hc.filter, "none");
    assert.equal(hc.bg, "rgb(255, 255, 255)");

    await page.emulateMedia({ contrast: "no-preference", reducedMotion: "reduce" });
    assert.equal((await styleOf(page)).transition, "0s");

    const sizes = await page.$$eval(".tab-bar a", (as) => as.map((a) => a.getBoundingClientRect()).map((r) => [r.width, r.height]));
    assert.ok(sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
  } finally {
    await browser.close();
  }
});
