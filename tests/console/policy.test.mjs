// T-PATH-2 (path allow-list fuzzing), T-PATH-3 (service-worker tokens under site/), secret patterns and per-agent areas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkWritePath, checkReadPath, checkProposalFiles, contentReason, findSecret, redactSecrets, normalizePath, AGENT_AREAS } from "../../netlify/lib/console/policy.mjs";

const ALL = Object.keys(AGENT_AREAS);
const writableBy = (p) => ALL.filter((a) => checkWritePath(p, a).ok);

test("T-PATH-2: malformed paths are refused for every agent", () => {
  const bad = ["", "/site/app/x.js", "site/app/../../netlify.toml", "site/app/./x.js", "site//app/x.js", "site/app/", "site\\app\\x.js",
    "site/app/x%2e%2e/y", "site%2fapp/x.js", "site/app/x\u0000.js", "site/app/\u2025/x", "site\uFF0Fapp/x.js", "site/app/x\u200B.js",
    "sitе/app/x.js" /* Cyrillic e */, "site/app/x .js", "site/app/x:y.js", "C:/site/app/x.js", "~/x", "site/app/" + "a".repeat(300), "..", ".", null, 42, ["site/app/x"]];
  for (const p of bad) assert.deepEqual(writableBy(p), [], JSON.stringify(p));
});

test("T-PATH-2: every never-writable rule holds for every agent, in any letter case", () => {
  const never = [
    "console-site/index.html", "console-site/css/console.css", "console-site/netlify.toml", "console-site/vendor/supabase.js",
    "netlify/functions-console/approve.mjs", "netlify/lib/console/policy.mjs", "site/console/index.html", "netlify/functions/console-x.mjs",
    "netlify/lib/auth/index.mjs", "site/app/js/auth/index.js", "site/app/auth/callback/index.html", "site/app/reset/index.html",
    "site/app/sw.js", "site/app/js/core/register-sw.mjs", "site/app/js/core/boot.mjs", "site/push/OneSignalSDKWorker.js",
    "site/app/vendor/x.js", "site/assets/vendor/lib.js", "site/app/js/vendor/a.js",
    "supabase/migrations/0001.sql", "supabase/config.toml",
    "docs/decisions.md", "docs/security/review.md", "docs/api/console.md", "docs/auth/runbook.md", "docs/adr/0004-x.md", "docs/qa/plan.md",
    "docs/deployment-netlify.md", "docs/04-agent-console.md", "docs/03-architecture.md", "docs/expert-roster.md",
    "docs/chore-app-agent-build-plan.md", "docs/design/flows/auth.md",
    ".claude/agents/qa-engineer.md", ".claude/skills/x/SKILL.md", "knowledge/qa-engineer/docs/a.md", "CLAUDE.md", "docs/CLAUDE.md", "site/app/claude.md",
    "tests/auth/guard.test.mjs", "tests/security/x.test.mjs", "tests/console/policy.test.mjs",
    "netlify.toml", "site/netlify.toml", "site/_headers", "site/app/_redirects", "package.json", "tests/package.json", "package-lock.json", ".github/workflows/x.yml",
    ".env", "site/app/.env.local", "docs/.env", "docs/my-secret.md", "tests/secrets/a.txt", "docs/cert.pem", "site/app/server.key", "site/app/.htaccess", "docs/.hidden/a.md",
  ];
  for (const p of never) {
    for (const v of [p, p.toUpperCase(), p.replace(/^./, (c) => c.toUpperCase())]) assert.deepEqual(writableBy(v), [], v);
  }
});

test("T-PATH-2: outside the allowed column nothing is writable, even with no deny rule", () => {
  for (const p of ["README.md", "netlify/functions/chat.mjs", "netlify/lib/system-prompt.mjs", "site/how-it-works/index.html", "scripts/x.sh", "index.html"]) assert.deepEqual(writableBy(p), [], p);
});

test("per-agent areas: each agent writes only its own folder; nine agents have none", () => {
  assert.deepEqual(writableBy("site/app/js/views/home.js"), ["mobile-pwa-expert"]);
  assert.deepEqual(writableBy("site/app/css/app.css"), ["ui-designer-apple-liquid-glass"]);
  assert.deepEqual(writableBy("site/app/js/data/jobs.js"), []);
  assert.deepEqual(writableBy("site/app/manifest.webmanifest"), ["mobile-pwa-expert"]); // stays writable (Vera 18.3)
  assert.deepEqual(writableBy("docs/design/flows/app-shell.md"), ["ux-designer-apple-hig"]);
  assert.deepEqual(writableBy("docs/design/visual/tokens.md"), ["ui-designer-apple-liquid-glass"]);
  assert.deepEqual(writableBy("docs/agent-changelog.md"), ["orchestrator"]);
  assert.deepEqual(writableBy("docs/05-testing-and-accessibility.md").sort(), ["orchestrator", "software-architect"]);
  assert.deepEqual(writableBy("tests/e2e/home.spec.mjs"), []); // P2-1: no tests from the console, qa-engineer included
  for (const a of ["qa-engineer", "agent-builder", "api-integration-expert", "netlify-engineer", "data-auth-engineer", "supabase-auth-engineer", "security-expert", "agent-console-engineer", "home-repair-expert"]) {
    assert.equal(checkWritePath("docs/x.md", a).ok, false, a);
  }
  assert.equal(checkWritePath("docs/x.md", "not-an-agent").ok, false);
  assert.equal(checkWritePath("docs/x.md", "__proto__").ok, false);
});

test("read allow-list: the repo minus .env*, *secret*, *.pem, *.key and .git; root allowed only for listing", () => {
  for (const p of ["CLAUDE.md", ".claude/agents/qa-engineer.md", "netlify/lib/console/policy.mjs", "supabase/migrations/a.sql", "knowledge/README.md"]) assert.equal(checkReadPath(p).ok, true, p);
  for (const p of [".env", "site/.env.production", "docs/secret.md", "a/b.pem", "a/b.key", ".git/config", "../x", "/etc/passwd", "a\\b"]) assert.equal(checkReadPath(p).ok, false, p);
  assert.equal(checkReadPath("", { allowRoot: true }).ok, true);
  assert.equal(checkReadPath("").ok, false);
  assert.equal(normalizePath("Docs/A.md").lower, "docs/a.md");
});

test("T-PATH-3: serviceWorker, importScripts and respondWith in any form under site/ are refused, any file type", () => {
  const samples = ["navigator.serviceWorker.register('/x.js')", "navigator.serviceWorker?.register(u)", "const n = navigator; n['serviceWorker']",
    "// serviceworker in a comment", "<p>SERVICEWORKER</p>", "self.importScripts('x.js')", "importScripts ('a')", "e.respondWith(fetch(e.request))", "{\"k\":\"RespondWith\"}"];
  for (const ext of ["js", "mjs", "html", "json", "md", "css", "webmanifest"]) {
    for (const s of samples) assert.match(String(contentReason(`site/app/x.${ext}`, s)), /service-worker rule/, `${ext}: ${s}`);
  }
  // Outside site/ (docs) the token is fine: the rule protects the app origin.
  assert.equal(contentReason("docs/design/flows/pwa.md", "The serviceWorker registers once."), null);
  const r = checkProposalFiles([{ path: "site/app/js/views/home.js", action: "update", content: "navigator.serviceWorker.register('/app/evil.js')" }], "mobile-pwa-expert");
  assert.equal(r.ok, false);
});

test("content checks: front-end env reads and Claude calls, binary text, size and count caps", () => {
  assert.match(contentReason("site/app/a.js", "const k = process.env.X"), /environment/);
  assert.match(contentReason("site/app/a.js", "fetch('https://api.anthropic.com/v1/messages')"), /Claude API/);
  assert.match(contentReason("site/app/a.js", "ANTHROPIC_API_KEY"), /ANTHROPIC_API_KEY/);
  assert.match(contentReason("docs/a.md", "a\u0000b"), /plain UTF-8/);
  assert.match(contentReason("docs/a.md", "bad \uD800 surrogate"), /plain UTF-8/);
  assert.equal(contentReason("docs/a.md", "tabs\tand\r\nnewlines"), null);
  const many = Array.from({ length: 21 }, (_, i) => ({ path: `docs/f${i}.md`, action: "create", content: "x" }));
  assert.match(checkProposalFiles(many, "orchestrator").reason, /at most 20/);
  assert.match(checkProposalFiles([{ path: "docs/big.md", action: "create", content: "x".repeat(200 * 1024 + 1) }], "orchestrator").reason, /200 KB/);
  assert.match(checkProposalFiles([{ path: "docs/a.md", action: "create", content: "x" }, { path: "docs/A.md", action: "create", content: "y" }], "orchestrator").reason, /twice/);
  assert.match(checkProposalFiles([{ path: "docs/a.md", action: "delete", content: "x" }], "orchestrator").reason, /no content/);
  assert.match(checkProposalFiles([{ path: "docs/a.md", action: "move", content: "x" }], "orchestrator").reason, /action/);
  assert.match(checkProposalFiles([{ path: "docs/a.md", action: "update", content: "x", before: "old sk-" + "ant-abc" }], "orchestrator").reason, /current file/);
  assert.deepEqual(checkProposalFiles([{ path: "docs/a.md", action: "update", content: "new", before: "old" }], "orchestrator"), { ok: true });
});

test("secret patterns from secrets-management are found and redacted; a service_role JWT is caught by its payload", () => {
  const jwt = (payload) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.c2lnbmF0dXJlX2hlcmU`;
  const hits = ["sk-" + "ant-api03-x", "github_" + "pat_11AB", "gh" + "p_abc", "AK" + "IAABCDEFGHIJKLMNOP", "-----BEGIN RSA " + "PRIVATE KEY-----", "sk_" + "live_1", "rk_" + "live_1",
    "wh" + "sec_1", "sb_" + "secret_abc", "sb_publishable_" + "abcdefghijklmnopqrstuvwxyz", jwt({ role: "service_role", iss: "supabase" })];
  for (const h of hits) {
    assert.ok(findSecret(`x ${h} y`), h);
    assert.ok(!redactSecrets(`x ${h} y`).includes(h), `redact ${h}`);
  }
  assert.equal(findSecret("sb_publishable_ (prefix only, in docs)"), null);
  assert.equal(findSecret(jwt({ role: "authenticated" })), null);
  assert.match(contentReason("docs/a.md", "key: sb_" + "secret_abc"), /secret/);
});
