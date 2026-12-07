import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPath, checkProposal } from "./allow-list.mjs";

test("allowed paths pass", () => {
  for (const p of ["site/app/index.html", "site/app/js/jobs.js", "docs/notes.md", "site/console/app.js"]) {
    assert.equal(checkPath(p).ok, true, p);
  }
});

test("traversal, absolute and encoded tricks are refused", () => {
  for (const p of ["../etc/passwd", "site/app/../../netlify/functions/chat.mjs", "/site/app/x.js", "C:/x", "site\\app\\x.js",
    "site/app/./x.js", "site//app/x.js", "site/app/x.js\u0000.png", "", "a".repeat(301), null, 42]) {
    assert.equal(checkPath(p).ok, false, String(p));
  }
});

test("guard files and folders are refused even if they look allowed", () => {
  for (const p of [".claude/agents/orchestrator.md", "knowledge/security-expert/docs/x.md", "netlify/functions/console.mjs",
    "netlify.toml", ".github/workflows/ci.yml", "site/app/.env", ".env.local", "site/_headers", "package.json"]) {
    assert.equal(checkPath(p).ok, false, p);
  }
});

test("everything else outside the allowed folders is refused", () => {
  assert.deepEqual(checkPath("README.md"), { ok: false, reason: "outside allowed folders" });
});

test("proposal limits: count, duplicates, size", () => {
  const f = (path, content = "x") => ({ path, content });
  assert.equal(checkProposal([f("site/app/a.js")]).ok, true);
  assert.equal(checkProposal(Array.from({ length: 21 }, (_, i) => f(`site/app/${i}.js`))).ok, false);
  assert.match(checkProposal([f("site/app/a.js"), f("site/app/a.js")]).reason, /duplicate/);
  assert.match(checkProposal([f("site/app/big.js", "x".repeat(200_001))]).reason, /too large/);
  assert.match(checkProposal([f("site/app/a.js"), f(".claude/x.md")]).reason, /protected/);
});
