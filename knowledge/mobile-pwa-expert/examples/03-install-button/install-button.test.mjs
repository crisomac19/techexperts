import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const moduleSrc = await readFile(new URL("./install-button.js", import.meta.url), "utf8");

test("button appears on beforeinstallprompt, prompts once, then hides", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<button id="install">Install Hearthlist</button>`);
    await page.addScriptTag({ type: "module", content: moduleSrc.replace(/^export /gm, "") +
      `\nwindow.outcomes = []; setupInstallButton(document.getElementById('install'), { onOutcome: (o) => outcomes.push(o) }); window.ready = true;` });
    await page.waitForFunction(() => window.ready);
    const button = page.getByRole("button", { name: "Install Hearthlist" });
    await assert.rejects(button.click({ timeout: 300 })); // hidden until the browser says installable

    // Synthetic BeforeInstallPromptEvent: same shape the docs describe.
    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true });
      window.promptCalls = 0;
      e.prompt = async () => { window.promptCalls++; return { outcome: "accepted" }; };
      window.dispatchEvent(e);
      window.defaultPrevented = e.defaultPrevented;
    });
    assert.equal(await page.evaluate(() => window.defaultPrevented), true);
    await button.click();
    await page.waitForFunction(() => document.getElementById("install").hidden);
    assert.deepEqual(await page.evaluate(() => [window.promptCalls, window.outcomes]), [1, ["accepted"]]);
  } finally {
    await browser.close();
  }
});
