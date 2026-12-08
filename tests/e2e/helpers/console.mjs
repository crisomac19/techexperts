// Driving the console UI with role and label selectors (docs/design/flows/agent-console.md, auth.md section 11).
import { scriptAnthropic } from "./mock.mjs";
import { expect } from "@playwright/test";
import { seed } from "./env.mjs";
import { code } from "./mock.mjs";
import { CONSOLE } from "./copy.mjs";

export const h1 = (page) => page.getByRole("heading", { level: 1 });

export async function fillCredentials(page, who) {
  await page.getByLabel("Email").fill(seed().users[who].email);
  await page.getByLabel("Password", { exact: true }).fill(seed().password);
}

/** Password step only. */
export async function logInPassword(page, who, startPath = "/login/") {
  await page.goto(startPath);
  await fillCredentials(page, who);
  await page.getByRole("button", { name: "Log in" }).click();
}

/** C4: enter a 6-digit code and Verify. */
export async function enterCode(page, c = code(), steps) {
  await expect(h1(page)).toHaveText(CONSOLE.codeH1);
  await page.getByLabel("6-digit code").fill(c);
  await page.getByRole("button", { name: "Verify" }).click();
}

/** Full sign-in as a seeded user that already has a verified authenticator (admin, oauthAdmin). */
export async function consoleLogin(page, who = "admin") {
  hydrated(page);
  await logInPassword(page, who);
  await enterCode(page);
  await expect(h1(page)).toHaveText(CONSOLE.agentsH1);
}

export async function openChat(page, persona) {
  await page.getByRole("button", { name: `Chat with ${persona}` }).click().catch(async () => page.getByRole("link", { name: `Chat with ${persona}` }).click());
  await expect(h1(page)).toHaveText(`Chat with ${persona}`);
}

export async function send(page, persona, text) {
  await page.getByLabel(`Message to ${persona}`).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

/** Ask an agent for a change; returns the proposal id from the address after Review proposal. */
export async function askForProposal(page, persona = "Wren", text = "Please add a note to the docs") {
  if (persona === "Wren") await scriptAnthropic({ proposal: WREN_PROPOSAL }); // inside her write area
  await openChat(page, persona);
  await send(page, persona, text);
  const card = page.getByText("Proposal ready");
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "Review proposal" }).click().catch(async () => page.getByRole("link", { name: "Review proposal" }).click());
  await expect(page).toHaveURL(/#\/proposals\/[0-9a-f-]{36}/);
  return /#\/proposals\/([0-9a-f-]{36})/.exec(page.url())[1];
}

export async function approveWithCode(page, c) {
  await page.getByRole("button", { name: "Approve" }).click();
  const dialog = page.getByRole("dialog", { name: CONSOLE.approveDialog });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("6-digit code").fill(c);
  await dialog.getByRole("button", { name: "Approve" }).click();
  return dialog;
}

/** C3 step 2 shows the setup key as visible text in groups of four (no test id: it is found by its shape). */
export async function readSetupKey(page) {
  const el = page.getByText(/^\s*(?:[A-Z2-7]{4}\s*){4,16}\s*$/).first();
  await expect(el).toBeVisible();
  return (await el.innerText()).replace(/\s/g, "");
}

/**
 * Make page.goto wait for the page's module scripts to finish loading (network idle) before returning.
 * The app's forms have no method attribute, so a click before the script binds submits the form natively
 * (GET, credentials in the URL). Real people are slower than the script; tests are not. This also records
 * that race as a product finding (see the Handoff), it is not hidden by the helper.
 */
export function hydrated(page) {
  const go = page.goto.bind(page);
  page.goto = async (url, opts) => { const r = await go(url, opts); await page.waitForLoadState("networkidle").catch(() => {}); return r; };
  return page;
}

/** The scripted proposal for Wren (ux-designer-apple-hig): her console write area is docs/design/flows only (policy.mjs AGENT_AREAS). */
export const WREN_PROPOSAL = Object.freeze({
  title: "Mock change",
  summary: "Add a short note (scripted by the Anthropic mock).",
  files: [{ path: "docs/design/flows/mock-note.md", action: "create", content: "# Mock note\n\nWritten by the scripted mock model.\n" }],
});
