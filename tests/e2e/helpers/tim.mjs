// Ask Tim (v2.4) e2e helpers. The page, the Supabase mock on the real migrations and the household RPCs are real;
// /api/tim is the scripted stream in tests/mocks/tim-stub.mjs (the real function is exercised in ask-tim-real.spec.mjs).
import { expect } from "@playwright/test";
import { household } from "./pros.mjs";
import { logIn } from "./v2.mjs";
import { startTimStub, nd } from "../../mocks/tim-stub.mjs";

export { nd };
export const TIM_URL = (cid) => (cid ? `/app/tim/?job=${cid}` : "/app/tim/");

/** One stub per worker; specs script it per test. */
export async function useStub() {
  const stub = await startTimStub();
  return stub;
}

/**
 * Route /api/public-config (askTimEnabled on or off, everything else from the real function) and /api/tim (to the stub).
 * The browser's request is continued to the stub, so the page still sees the same-origin URL and its CSP is untouched.
 */
export async function wire(page, stub, { enabled = true } = {}) {
  await page.route("**/api/public-config", async (route) => {
    // a navigation that interrupts this fetch (a redirect, the test ending) must not fail the test: the answer is simply dropped
    try {
      const res = await route.fetch();
      const cfg = await res.json();
      await route.fulfill({ response: res, json: { ...cfg, askTimEnabled: enabled } });
    } catch { await route.abort().catch(() => {}); }
  });
  await page.route("**/api/tim", (route) => (route.request().method() === "POST" ? route.continue({ url: stub.url }) : route.continue()));
}

/** A household of two with an open job, Sam signed in. Returns { sam, alex, hid, cid }. */
export async function start(page, stub, { enabled = true, title = "Drip under kitchen sink", status = null, category = "plumbing" } = {}) {
  const t = await household({ status, title, category });
  await wire(page, stub, { enabled });
  await logIn(page, t.sam);
  return t;
}

export const composer = (page) => page.getByLabel("Your question for Tim");
export const sendBtn = (page) => page.locator("button.tim-send");
export async function ask(page, text) { await composer(page).fill(text); await sendBtn(page).click(); }
export const tools = (page) => page.getByRole("log", { name: "Conversation with Tim" });
export const timKeys = (page) => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("hl.tim.")));

/** The scripted answers used by most specs. */
export const ANSWER = {
  diyCareful: [[0, { type: "level", level: "diy_careful" }], [0, { type: "text", text: "A drip is usually a worn part.\n\nYou'll need: an adjustable wrench\n1. Close the shutoff valves.\n2. Plug the drain.\n3. Swap the cartridge.\nStop and call a licensed plumber if the valves won't close.\n" }], [0, { type: "video_search", query: "replace kitchen faucet cartridge" }], [0, { type: "done", truncated: false }]],
  diy: [[0, { type: "level", level: "diy" }], [0, { type: "text", text: "Tighten the handle screw.\n1. Remove the cap.\n2. Tighten the screw.\n" }], [0, { type: "video_search", query: "tighten loose faucet handle" }], [0, { type: "done", truncated: false }]],
  pro: [[0, { type: "level", level: "pro" }], [0, { type: "text", text: "A gas water heater mixes gas, hot water and venting.\n" }], [0, { type: "done", truncated: false }]],
  emergency: [[0, { type: "level", level: "emergency" }], [0, { type: "emergency", message: "This could be an emergency, so safety comes first.\nGet everyone outside now." }], [0, { type: "text", text: "Leave the house.\n" }], [0, { type: "done", truncated: false }]],
  fallback: [[0, { type: "level", level: "pro", fallback: true }], [0, { type: "text", text: "1. Remove the cover.\n2. Replace the part.\n" }], [0, { type: "video_search", query: "replace the part" }], [0, { type: "done", truncated: false }]],
};
export { expect };
