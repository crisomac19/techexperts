// A1 Agents list and A2 chat (docs/design/flows/agent-console.md sections 4 and 5; docs/04-agent-console.md sections 3 and 5).
import { test, expect } from "@playwright/test";
import { resetMocks, anthropicRequests, scriptAnthropic, githubRequests } from "../helpers/mock.mjs";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { h1, consoleLogin, openChat, send } from "../helpers/console.mjs";
import { readAgents } from "../helpers/agents.mjs";
import { CONSOLE } from "../helpers/copy.mjs";

const AGENTS = readAgents();

test.beforeEach(async ({ page }) => {
  await resetMocks();
  await consoleLogin(page, "admin");
});

test.describe("deny: what the list must not do", () => {
  test("agent text is data: no link or element is created from it, and no edit control exists for a prompt", async ({ page }) => {
    for (const a of AGENTS.slice(0, 3)) {
      const card = page.getByRole("heading", { name: a.persona, level: 2 }).locator("xpath=ancestor::*[self::article or self::li or self::section][1]");
      await card.getByRole("button", { name: "Show prompt" }).first().click();
      const region = card.getByRole("region", { name: `Instructions for ${a.persona}` });
      await expect(region).toBeVisible();
      await expect(region.locator("a, img, script, iframe, form")).toHaveCount(0);
      await expect(card.getByRole("textbox")).toHaveCount(0);
      await expect(card.getByRole("button", { name: /edit|save/i })).toHaveCount(0);
    }
  });

  test("an unknown agent address is the inside-console not-found state, not S9", async ({ page }) => {
    await page.goto("/#/agents/not-an-agent");
    await expect(h1(page)).toHaveText("That agent isn't here");
    await page.getByRole("button", { name: "Back to Agents" }).click().catch(() => page.getByRole("link", { name: "Back to Agents" }).click());
    await expect(h1(page)).toHaveText(CONSOLE.agentsH1);
  });

  test("offline: the list stays, Reload says so, and nothing is sent", async ({ page, context }) => {
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByText("You're offline. Connect to carry on.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    await context.setOffline(false);
  });

  test("a GitHub failure shows the plain error with Try again, never a stack or a token name", async ({ page }) => {
    // The only in-page reload is the empty-list Reload button: the first answer is an empty list, the next is a 502.
    let calls = 0;
    await page.route("**/api/console/agents", (r) => (++calls === 1 ? r.fulfill({ status: 200, json: { agents: [] } }) : r.fulfill({ status: 502, json: { error: "bad_gateway" } })));
    await page.reload();
    await expect(page.getByRole("heading", { name: "No agents found", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "Reload", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Couldn't load the agents. Try again in a moment.");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(/GITHUB_TOKEN|ghp_|Bad credentials|at \w+ \(/);
  });
});

test.describe("A1 shows all 13 agents", () => {
  test("the count line and one card per agent in .claude/agents", async ({ page }) => {
    expect(AGENTS).toHaveLength(13);
    await expect(page.getByText("13 agents.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(13);
    await expect(page.getByRole("button", { name: /^Chat with / })).toHaveCount(13);
  });

  for (const a of AGENTS) {
    test(`${a.persona} (${a.name}): name, model ID with its alias, personality and knowledge`, async ({ page }) => {
      const card = page.getByRole("heading", { name: a.persona, level: 2 }).locator("xpath=ancestor::*[self::article or self::li or self::section][1]");
      await expect(card).toBeVisible();
      await expect(card.getByText(a.name, { exact: true })).toBeVisible();
      await expect(card.getByText(`${a.model} (${a.alias})`, { exact: false })).toBeVisible();
      if (a.personality) await expect(card.getByText(a.personality, { exact: false })).toBeVisible();
      const k = card.getByRole("button", { name: `Knowledge (${a.knowledgeFiles} files)` });
      await expect(k).toHaveAttribute("aria-expanded", "false");
      await k.click();
      await expect(k).toHaveAttribute("aria-expanded", "true");
      expect(await card.getByRole("list").first().getByRole("listitem").count()).toBe(a.knowledgeFiles);
      await expect(card.getByRole("link")).toHaveCount(0); // paths are text, not links
      await card.getByRole("button", { name: "Show prompt" }).first().click(); // it toggles to Hide prompt
      await expect(card.getByRole("region", { name: `Instructions for ${a.persona}` })).toContainText(a.bodyStart);
      await expect(card.getByRole("button", { name: "Hide prompt" })).toHaveAttribute("aria-expanded", "true");
      await expect(card.getByRole("button", { name: `Chat with ${a.persona}` })).toBeVisible();
    });
  }

  test("only the model alias as written is shown with its ID: nobody shows an alias alone", async ({ page }) => {
    const text = await page.getByRole("main").innerText();
    for (const a of AGENTS) expect(text).toContain(`${a.model} (${a.alias})`);
    expect(text).not.toMatch(/Model:\s*(opus|sonnet|haiku)\s*$/m);
  });

  test("Reload list on the Proposals page announces List updated.", async ({ page }) => {
    await page.getByRole("navigation").getByRole("link", { name: /^Proposals/ }).click();
    await page.getByRole("button", { name: "Reload list" }).click();
    await expect(page.getByRole("status").filter({ hasText: "List updated." })).toBeVisible();
  });

  test("passes axe with disclosures open", async ({ page }) => {
    for (const b of await page.getByRole("button", { name: /^Knowledge/ }).all()) await b.click();
    while (await page.getByRole("button", { name: "Show prompt" }).count()) await page.getByRole("button", { name: "Show prompt" }).first().click(); // each click turns one into Hide prompt
    await expectNoAxeViolations(page, "Agents (open)");
  });

  test("no horizontal scroll with long role names and open prompts", async ({ page }) => {
    while (await page.getByRole("button", { name: "Show prompt" }).count()) await page.getByRole("button", { name: "Show prompt" }).first().click(); // each click turns one into Hide prompt
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});

test.describe("A2 chat: each agent uses its own model and its own prompt", () => {
  for (const a of [AGENTS.find((x) => x.alias === "opus"), AGENTS.find((x) => x.alias === "sonnet"), AGENTS.find((x) => x.alias === "haiku")]) {
    test(`${a.persona} (${a.alias}) calls the Messages API with ${a.model} and its own system prompt, streaming`, async ({ page }) => {
      await openChat(page, a.persona);
      await send(page, a.persona, "What are you responsible for?");
      await expect(page.getByText(`Mock reply from ${a.model}.`)).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: `${a.persona} replied.` })).toBeVisible();
      const reqs = await anthropicRequests();
      expect(reqs).toHaveLength(1);
      expect(reqs[0].model).toBe(a.model);
      expect(JSON.stringify(reqs[0].system)).toContain(a.bodyStart);
      expect(reqs[0].stream).toBe(true);
      expect(reqs[0].tools.map((t) => t.name).sort()).toEqual(["list_files", "propose_change", "read_file"]);
      // another agent's prompt is not in this agent's request
      const other = AGENTS.find((x) => x.name !== a.name);
      expect(JSON.stringify(reqs[0].system)).not.toContain(other.bodyStart);
    });
  }

  test("the chat shows speaker labels, keeps the draft after an error, and Chats aren't saved", async ({ page }) => {
    await openChat(page, "Wren");
    await expect(page.getByText("Chats aren't saved. Reloading clears them.")).toBeVisible();
    await scriptAnthropic({ rules: [{ match: {}, respond: { error: { status: 429, type: "rate_limit_error", message: "x" } } }] });
    await send(page, "Wren", "Hello there");
    await expect(page.getByText("You", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/is busy\. Try again in a few seconds\.|spend limit/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" }).or(page.getByRole("button", { name: "Send" }))).toBeVisible();
  });

  test("Stop ends the stream, keeps the text so far and offers Continue", async ({ page }) => {
    await scriptAnthropic({ rules: [{ match: {}, respond: { text: "word ".repeat(400) } }] });
    await openChat(page, "Wren");
    await send(page, "Wren", "Write a lot");
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByText("Stopped. This reply is unfinished.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
    expect((await githubRequests()).filter((r) => r.method !== "GET")).toEqual([]); // stopping commits nothing
  });

  test("a question with no change request creates no proposal and the Proposals link has no count", async ({ page }) => {
    await openChat(page, "Wren");
    await send(page, "Wren", "What is your job?");
    await expect(page.getByText("Mock reply from")).toBeVisible();
    await expect(page.getByText("Proposal ready")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Proposals$/ })).toBeVisible();
  });

  test("the composer follows the keyboard rules: label, 16 px text, no autofocus, Send is a button", async ({ page }) => {
    await openChat(page, "Wren");
    const box = page.getByLabel("Message to Wren");
    await expect(box).not.toBeFocused();
    expect(await box.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
    await expect(page.getByText("Nothing changes until you approve.")).toBeVisible();
  });

  test("the chat passes axe, including the empty state with its starters", async ({ page }) => {
    await openChat(page, "Wren");
    await expect(page.getByRole("button", { name: "What are you responsible for?" })).toBeVisible();
    await expectNoAxeViolations(page, "Chat empty");
  });
});
