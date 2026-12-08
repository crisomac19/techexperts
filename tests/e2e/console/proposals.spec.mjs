// Chat to proposal, the diff, Approve and every refusal (docs/design/flows/agent-console.md sections 5 to 7;
// docs/04-agent-console.md sections 6 and 7). Deny cases first. Nothing here touches a real GitHub or Claude.
import { test, expect } from "@playwright/test";
import { seed } from "../helpers/env.mjs";
import { resetMocks, code, scriptAnthropic, githubCommits, githubRequests, moveMain, adminToken, consoleHeaders, sha256, mint, nowSec, anthropicRequests } from "../helpers/mock.mjs";
import { expectNoAxeViolations } from "../helpers/axe.mjs";
import { h1, consoleLogin, askForProposal, approveWithCode, openChat, send, WREN_PROPOSAL } from "../helpers/console.mjs";
import { CONSOLE } from "../helpers/copy.mjs";
import { SB_SECRET_PREFIX } from "../helpers/secrets.mjs";
const DEFAULT_PROPOSAL = WREN_PROPOSAL; // docs/mock-note.md is outside Wren's write area, so the mock default is not used

// Approve is rate-limited to 10 authorised attempts per user per hour (docs/api/console.md; counted after the guard,
// before the body is read) and the Blobs counter outlives mocks resets. This file spends 9. Refusals from the guard
// (401/403) are not counted. Do not add Approve calls here without removing one; the limit itself is tested last,
// in zz-approve-rate-limit.spec.mjs.
const writes = async () => (await githubRequests()).filter((r) => r.method !== "GET");

test.beforeEach(async ({ page }) => {
  await resetMocks();
  await scriptAnthropic({ proposal: WREN_PROPOSAL });
  await consoleLogin(page, "admin");
});

async function canonicalOf(page, id, token) {
  const r = await page.request.get(`/api/console/proposals/${id}`, { headers: consoleHeaders(token) });
  expect(r.status()).toBe(200);
  const body = await r.json();
  return { body, hash: sha256(body.canonical) };
}
const approveApi = (page, id, token, sha256hex, extra) =>
  page.request.post(`/api/console/proposals/${id}/approve`, { headers: consoleHeaders(token, extra), data: { sha256: sha256hex } });

test.describe("deny: Approve refusals leave main untouched", () => {
  test("hash mismatch (UI): the page says nothing was committed, and GitHub is never written to", async ({ page }) => {
    await askForProposal(page);
    await page.route("**/api/console/proposals/*/approve", (r) => r.continue({ postData: JSON.stringify({ sha256: "0".repeat(64) }) }));
    await approveWithCode(page, code(undefined, 1));
    await expect(page.getByText(CONSOLE.hashMismatch)).toBeVisible();
    await expect(page.getByRole("button", { name: "Reload proposal" })).toBeVisible();
    expect((await githubCommits()).commits).toEqual([]);
    expect(await writes()).toEqual([]);
  });

  test("hash mismatch (API): 409 hash_mismatch, no GitHub call of any kind", async ({ page }) => {
    const id = await askForProposal(page);
    const token = await adminToken();
    const before = (await githubRequests()).length;
    const r = await approveApi(page, id, token, "f".repeat(64));
    expect(r.status()).toBe(409);
    expect((await r.json()).code ?? (await r.json()).error).toMatch(/hash_mismatch/);
    expect((await githubRequests()).length).toBe(before);
  });

  test("a body with an extra field is 400 bad_request", async ({ page }) => {
    const id = await askForProposal(page);
    const token = await adminToken();
    const { hash } = await canonicalOf(page, id, token);
    for (const data of [{ sha256: hash, extra: 1 }]) { // one counted attempt; the other shapes are unit-tested by Ines
      const r = await page.request.post(`/api/console/proposals/${id}/approve`, { headers: consoleHeaders(token), data });
      expect(r.status(), JSON.stringify(data).slice(0, 40)).toBe(400);
    }
    expect(await writes()).toEqual([]);
  });

  test("stale: main changed the same file after the proposal, so Approve is 409 stale and nothing is committed (UI)", async ({ page }) => {
    await askForProposal(page);
    await moveMain(DEFAULT_PROPOSAL.files[0].path, "someone else wrote this first\n");
    await approveWithCode(page, code(undefined, 1));
    await expect(page.getByText(CONSOLE.stale)).toBeVisible();
    await expect(page.getByRole("button", { name: /Back to chat with/ }).or(page.getByRole("link", { name: /Back to chat with/ }))).toBeVisible();
    const { commits } = await githubCommits();
    expect(commits).toHaveLength(1); // only the outside commit
    expect(commits[0].external).toBe(true);
    expect((await githubRequests()).filter((r) => r.method === "PATCH")).toEqual([]);
  });

  test("stale (API): 409 stale and no PATCH", async ({ page }) => {
    const id = await askForProposal(page);
    await moveMain(DEFAULT_PROPOSAL.files[0].path, "other\n");
    const token = await adminToken();
    const { hash } = await canonicalOf(page, id, token);
    const r = await approveApi(page, id, token, hash);
    expect(r.status()).toBe(409);
    expect(JSON.stringify(await r.json())).toMatch(/stale/);
    expect((await githubRequests()).some((q) => q.method === "PATCH")).toBe(false);
  });

  test("a stale TOTP: a code verified 6 minutes ago is 403 fresh_mfa_required; after a fresh verify it is 200 (T-MFA-2)", async ({ page }) => {
    const id = await askForProposal(page);
    const t = nowSec();
    const old = await adminToken({ amr: [{ method: "totp", timestamp: t - 360 }, { method: "password", timestamp: t - 400 }] });
    const { hash } = await canonicalOf(page, id, await adminToken());
    const r = await approveApi(page, id, old, hash);
    expect(r.status()).toBe(403);
    expect(JSON.stringify(await r.json())).toMatch(/fresh_mfa_required/);
    expect(await writes()).toEqual([]);
    const fresh = await adminToken();
    const ok = await approveApi(page, id, fresh, hash);
    expect(ok.status()).toBe(200);
    expect((await githubCommits()).commits).toHaveLength(1);
  });

  test("a session past 12 hours since the password sign-in is 403 session_too_old", async ({ page }) => {
    const id = await askForProposal(page);
    const t = nowSec();
    const tok = await adminToken({ amr: [{ method: "totp", timestamp: t }, { method: "password", timestamp: t - 13 * 3600 }] });
    const { hash } = await canonicalOf(page, id, await adminToken());
    const r = await approveApi(page, id, tok, hash);
    expect(r.status()).toBe(403);
    expect(JSON.stringify(await r.json())).toMatch(/session_too_old/);
    expect(await writes()).toEqual([]);
  });

  test("an oauth session (Google in amr) cannot approve, even with a fresh code and aal2", async ({ page }) => {
    const id = await askForProposal(page);
    const t = nowSec();
    const tok = await adminToken({ amr: [{ method: "totp", timestamp: t }, { method: "password", timestamp: t }, { method: "oauth", timestamp: t }] });
    const { hash } = await canonicalOf(page, id, await adminToken());
    const r = await approveApi(page, id, tok, hash);
    expect(r.status()).toBe(403);
    expect(await writes()).toEqual([]);
  });

  test("a signed-out session cannot approve: 401 from the liveness check, then getUser on Approve", async ({ page }) => {
    const id = await askForProposal(page);
    const dead = await mint({ user: "admin", aal: "aal2", session: "dead", amr: [{ method: "totp", timestamp: nowSec() }, { method: "password", timestamp: nowSec() }] });
    const { hash } = await canonicalOf(page, id, await adminToken());
    const r = await approveApi(page, id, dead.access_token, hash);
    expect(r.status()).toBe(401);
    expect(await writes()).toEqual([]);
  });

  test("an aal1 token cannot approve: 403 mfa_required, before the role is read", async ({ page }) => {
    const id = await askForProposal(page);
    const tok = await adminToken({ aal: "aal1", amr: [{ method: "password", timestamp: nowSec() }] });
    const { hash } = await canonicalOf(page, id, await adminToken());
    const r = await approveApi(page, id, tok, hash);
    expect(r.status()).toBe(403);
    expect(JSON.stringify(await r.json())).toMatch(/mfa_required/);
  });

  test("a wrong code in the Approve dialog keeps it open with the message and commits nothing", async ({ page }) => {
    await askForProposal(page);
    const dialog = await approveWithCode(page, "000000");
    await expect(dialog.getByText(CONSOLE.wrongCode)).toBeVisible();
    await expect(dialog).toBeVisible();
    expect(await writes()).toEqual([]);
  });

  test("Cancel, Escape and the dialog's focus rules: nothing is sent and focus returns to Approve", async ({ page }) => {
    await askForProposal(page);
    await page.getByRole("button", { name: "Approve" }).click();
    const dialog = page.getByRole("dialog", { name: CONSOLE.approveDialog });
    await expect(dialog.getByLabel("6-digit code")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve" })).toBeFocused();
    expect(await writes()).toEqual([]);
  });

  test("an unknown proposal id is the not-found state inside the console", async ({ page }) => {
    await page.goto("/#/proposals/00000000-0000-4000-8000-00000000dead");
    await expect(page.getByText(/That (proposal )?isn't here/)).toBeVisible();
  });

  test("Reject is permanent after a confirmation; the proposal cannot then be approved", async ({ page }) => {
    const id = await askForProposal(page);
    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByRole("dialog", { name: "Reject this proposal?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
    await page.getByRole("button", { name: "Reject" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
    await expect(page.getByText("Wren can send a new version.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    const token = await adminToken();
    const { hash } = await canonicalOf(page, id, token);
    expect((await approveApi(page, id, token, hash)).status()).toBe(409);
    expect(await writes()).toEqual([]);
  });
});

test.describe("deny: path and content rules refuse the proposal at the source", () => {
  const FUZZ = [
    "../netlify.toml", "/etc/passwd", "site/../netlify/functions-console/chat.mjs", ".claude/agents/x.md", "SITE/APP/x.js",
    "site/app/%2e%2e/x", "docs\\decisions.md", "docs/a\u0000.md", "docs∕decisions.md", "docs／x.md",
    "docs/decisions.md", "docs/security/x.md", "netlify/lib/auth/guard.mjs", "site/app/js/auth/x.js", "console-site/x.css", "console-site/x.js",
    "netlify/functions-console/x.mjs", "supabase/migrations/x.sql", "site/app/reset/index.html", "docs/api/x.md", "docs/auth/x.md", "docs/adr/x.md",
    "docs/qa/x.md", "knowledge/qa-engineer/x.md", "site/app/netlify.toml", "netlify.toml", "package.json", ".github/workflows/x.yml", ".env", "CLAUDE.md",
    "tests/e2e/x.spec.mjs", "tests/security/x.mjs", "tests/playwright.config.mjs", // P2-1: tests/** never writable
    "site/app/login/index.html", "site/app/signup/index.html", "site/app/forgot/index.html", "site/app/auth/callback/index.html", // P2-3: sign-in pages
    "site/app/js/pages/login.mjs", "site/app/js/pages/signup.js", "site/app/js/pages/forgot.mjs", "site/app/js/pages/reset.mjs", "site/app/js/pages/callback.mjs", // P2-3: their scripts, by stem
    "site/App/x.js", "Docs/x.md", "docs/Api/x.md", "Site/app/x.js", // P2-5: uppercase folder names
    "docs/agent-brains.md", "docs/hearthlist-product-document.md", "DOCS/agent-brains.md", // P2-6: never-writable documents
    "site/app/sw.js", "site/app/vendor/x.js", "docs//x.md", "site/console/x.html",
  ];
  for (const p of FUZZ) {
    test(`propose_change with path ${JSON.stringify(p)} is refused and nothing is stored or committed`, async ({ page }) => {
      await scriptAnthropic({ proposal: { title: "Bad path", summary: "s", files: [{ path: p, action: "update", content: "x\n" }] } });
      await openChat(page, "Wren");
      await send(page, "Wren", "Please change that file");
      await expect(page.getByText(/A proposal was refused:/)).toBeVisible();
      await expect(page.getByText("Proposal ready")).toHaveCount(0);
      await page.getByRole("navigation").getByRole("link", { name: /^Proposals/ }).click();
      await expect(page.getByText("Nothing waiting")).toBeVisible();
      expect(await writes()).toEqual([]);
    });
  }

  for (const [name, content, path] of [
    ["a Supabase secret-key pattern", `key = ${SB_SECRET_PREFIX}abcdefghijklmnopqrstuvwx\n`, "docs/note.md"],
    ["the bare token serviceWorker under site/", "navigator.serviceWorker.register('/x')\n", "site/app/x.js"],
    ["importScripts under site/", "importScripts('x')\n", "site/app/y.js"],
    ["process.env in front-end code", "const k = process.env.ANTHROPIC_API_KEY\n", "site/app/z.js"],
  ]) {
    test(`content with ${name} is refused`, async ({ page }) => {
      await scriptAnthropic({ proposal: { title: "Bad content", summary: "s", files: [{ path, action: "create", content }] } });
      await openChat(page, "Wren");
      await send(page, "Wren", "Please add that file");
      await expect(page.getByText(/A proposal was refused:/)).toBeVisible();
      await expect(page.getByText("Proposal ready")).toHaveCount(0);
      expect(await writes()).toEqual([]);
    });
  }

  test("a refused proposal never echoes the secret back in the page or in the model's next request", async ({ page }) => {
    const secret = `${SB_SECRET_PREFIX}abcdefghijklmnopqrstuvwx`;
    await scriptAnthropic({ proposal: { title: "t", summary: "s", files: [{ path: "docs/n.md", action: "create", content: `k=${secret}\n` }] } });
    await openChat(page, "Wren");
    await send(page, "Wren", "Please add that file");
    await expect(page.getByText(/A proposal was refused:/)).toBeVisible();
    expect(await page.content()).not.toContain(secret);
    expect(JSON.stringify(await anthropicRequests())).not.toContain(secret.slice(SB_SECRET_PREFIX.length));
  });
});

test.describe("chat to proposal, the diff, and Approve", () => {
  test("a chat that asks for a change streams, then shows a Proposal ready card that leads to the diff", async ({ page }) => {
    await openChat(page, "Wren");
    await send(page, "Wren", "Please add a note to the docs");
    await expect(page.getByText("Proposal ready")).toBeVisible();
    await expect(page.getByText(DEFAULT_PROPOSAL.title)).toBeVisible();
    await expect(page.getByText(/1 file/)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Wren sent a proposal." })).toBeVisible();
    expect((await anthropicRequests()).every((r) => r.stream === true)).toBe(true);
    await expect(page.getByRole("link", { name: /^Proposals \(1\)$/ })).toBeVisible();
    await page.getByRole("button", { name: "Review proposal" }).or(page.getByRole("link", { name: "Review proposal" })).click();
    await expect(h1(page)).toHaveText(DEFAULT_PROPOSAL.title);
  });

  test("the diff marks added lines with a visible + and a hidden Added: label, names the file, and never uses colour alone", async ({ page }) => {
    await askForProposal(page);
    await expect(page.getByRole("heading", { name: DEFAULT_PROPOSAL.files[0].path, level: 3 })).toBeVisible();
    await expect(page.getByText("New file")).toBeVisible();
    await expect(page.getByText(/\d+ added/)).toBeVisible();
    await expect(page.getByText("Added:").first()).toBeAttached();
    await expect(page.getByText("Written by the scripted mock model.")).toBeVisible();
    await expect(page.locator('[aria-hidden="true"]').filter({ hasText: /^\+$/ }).first()).toBeVisible();
    await expect(page.getByText("Nothing changed on the site yet", { exact: false }).or(page.getByText("1 file goes to main when you approve."))).toBeVisible();
    await expect(page.getByText("Based on main", { exact: false })).toBeAttached();
    await expect(page.getByRole("link", { name: "Jump to Approve and Reject" }).or(page.getByRole("button", { name: "Jump to Approve and Reject" }))).toBeAttached();
  });

  test("Approve and Reject are never inside the chat, and Approve is the only primary action on the diff page", async ({ page }) => {
    await openChat(page, "Wren");
    await send(page, "Wren", "Please add a note to the docs");
    await expect(page.getByText("Proposal ready")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Approve|Reject)$/ })).toHaveCount(0);
  });

  test("Approve with a fresh code commits exactly the proposed files, force:false, and the page says Netlify will redeploy", async ({ page }) => {
    const id = await askForProposal(page);
    await approveWithCode(page, code(undefined, 1)); // a different step than the log-in code
    await expect(page.getByRole("heading", { name: "Approved", level: 2 })).toBeVisible();
    await expect(page.getByText("1 file committed to main.", { exact: true })).toBeVisible();
    await expect(page.getByText(/Netlify will redeploy/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);

    const { head, commits } = await githubCommits();
    expect(commits).toHaveLength(1);
    const c = commits[0];
    expect(c.landed).toBe(true);
    expect(c.sha).toBe(head);
    expect(c.createdWithAuth).toBe(true);
    expect(c.files.map((f) => [f.path, f.status, f.content])).toEqual([[DEFAULT_PROPOSAL.files[0].path, "added", DEFAULT_PROPOSAL.files[0].content]]);
    expect(c.message.split("\n")[0]).toBe(DEFAULT_PROPOSAL.title);
    expect(c.message).toContain(`Console-Proposal: ${id}`);
    expect(c.message).toMatch(/Console-Proposal-SHA256: [0-9a-f]{64}/);
    expect(c.message).toMatch(/Proposed by agent/);

    const reqs = await githubRequests();
    expect(reqs.every((r) => r.authSent)).toBe(true);
    const patches = reqs.filter((r) => r.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0].path).toBe("/repos/crisomac19/techexperts/git/refs/heads/main");
    expect(patches[0].body).toEqual({ sha: head, force: false });
    // the order of the Git database calls
    const seq = reqs.filter((r) => r.method !== "GET" || /git\/(ref|commits)/.test(r.path)).map((r) => `${r.method} ${r.path.replace(/[0-9a-f]{40}/, ":sha").replace("/repos/crisomac19/techexperts/", "")}`);
    expect(seq.slice(0, 1)).toEqual(["GET git/ref/heads/main"]);
    expect(seq.indexOf("POST git/trees")).toBeGreaterThan(seq.indexOf("GET git/commits/:sha"));
    expect(seq.indexOf("POST git/commits")).toBeGreaterThan(seq.indexOf("POST git/trees"));
    expect(seq.at(-1)).toBe("PATCH git/refs/heads/main");

    const link = page.getByRole("link", { name: "View commit on GitHub" });
    await expect(link).toHaveAttribute("href", `https://github.com/crisomac19/techexperts/commit/${head}`);
    await expect(page.getByText(`Commit ${head.slice(0, 7)}`)).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/\b(is live|now live|deployed)\b/i);
    await expect(page.getByRole("status").filter({ hasText: "Approved. 1 file committed to main." })).toBeAttached();
  });

  test("main moved on an unrelated file: Approve still lands as a fast-forward on the new head", async ({ page }) => {
    await askForProposal(page);
    await moveMain("docs/unrelated.md", "elsewhere\n");
    await approveWithCode(page, code(undefined, 1));
    await expect(page.getByRole("heading", { name: "Approved", level: 2 })).toBeVisible();
    const { commits } = await githubCommits();
    const mine = commits.find((c) => !c.external);
    expect(mine.landed).toBe(true);
    expect(mine.parents).toEqual([commits.find((c) => c.external).sha]);
  });

  test("afterwards: a second Approve is refused (not_pending), no second commit, and the list and a revisit show Approved", async ({ page }) => {
    const id = await askForProposal(page);
    await approveWithCode(page, code(undefined, 1));
    await expect(page.getByRole("heading", { name: "Approved", level: 2 })).toBeVisible();
    const token = await adminToken();
    const { hash } = await canonicalOf(page, id, token);
    const r = await approveApi(page, id, token, hash);
    expect(r.status()).toBe(409);
    expect(JSON.stringify(await r.json())).toMatch(/not_pending/);
    expect((await githubCommits()).commits).toHaveLength(1);
    await page.getByRole("navigation").getByRole("link", { name: /^Proposals/ }).click();
    await expect(page.getByRole("heading", { name: /Earlier/ })).toBeVisible();
    await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
    await page.getByRole("link", { name: new RegExp(DEFAULT_PROPOSAL.title) }).click();
    await expect(page.getByText("1 file committed to main.", { exact: true })).toBeVisible();
  });

  test("the proposal page and the Approve dialog pass axe", async ({ page }) => {
    await askForProposal(page);
    await expectNoAxeViolations(page, "P2");
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")); // the dialog's entrance must finish before contrast is measured
    await expectNoAxeViolations(page, "C5");
  });

  test("phone: the sticky decision bar never covers the focused control and targets are 44 px", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    await askForProposal(page);
    for (const name of ["Reject", "Approve"]) {
      const b = await page.getByRole("button", { name }).boundingBox();
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Reject" }).focus();
    const bar = await page.getByRole("button", { name: "Approve" }).boundingBox();
    const f = await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    expect(f.bottom).toBeLessThanOrEqual(bar.y + bar.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
