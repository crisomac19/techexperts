import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPath, checkProposal, FORBIDDEN_CONTENT } from "./allow-list.mjs";

test("allowed paths pass", () => {
  for (const p of ["site/app/index.html", "site/app/js/jobs.js", "site/app/css/app.css", "site/assets/logo.svg", "docs/notes.md"]) {
    assert.equal(checkPath(p).ok, true, p);
  }
});

test("traversal, absolute and encoded tricks are refused", () => {
  for (const p of ["../etc/passwd", "site/app/../../netlify/functions/chat.mjs", "/site/app/x.js", "C:/x", "site\\app\\x.js",
    "site/app/./x.js", "site//app/x.js", "site/app/x.js\u0000.png", "", "a".repeat(301), null, 42,
    "site/app/%2e%2e/x", "site/app/%2Fetc", "site/app/js/%5cauth", "site/app/x\u2215y.js", "site/app/x\uFF0Fy.js", "site/app/\u202ex.js"]) {
    assert.equal(checkPath(p).ok, false, String(p));
  }
});

test("guard files and folders are refused even if they look allowed", () => {
  for (const p of [".claude/agents/orchestrator.md", "knowledge/security-expert/docs/x.md", "netlify/functions/console.mjs",
    "netlify.toml", ".github/workflows/ci.yml", "site/app/.env", ".env.local", "site/_headers", "package.json"]) {
    assert.equal(checkPath(p).ok, false, p);
  }
});

test("A41: no console code is writable, CSS included (console-site/, netlify/functions-console/ and the legacy site/console/)", () => {
  for (const p of ["console-site/index.html", "console-site/app.js", "console-site/x.css", "console-site/theme.css", "console-site/login/index.html", "console-site/vendor/supabase.js",
    "console-site/netlify.toml", "netlify/functions-console/run.mjs", "netlify/functions-console/x.mjs", "netlify/lib/console/policy.mjs",
    "site/console/x.css", "site/console/theme.css", "site/console/app.js", "Console-Site/X.CSS", "CONSOLE-SITE/theme.css"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
});

test("A42: nothing under supabase/ is writable, with no migration screen (a regex cannot read SQL that runs as postgres)", () => {
  for (const p of ["supabase/migrations/20261207_add_chore_index.sql", "supabase/migrations/x.sql", "supabase/config.toml", "supabase/tests/profiles.test.sql", "Supabase/Migrations/x.sql"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
  assert.match(checkProposal([{ path: "supabase/migrations/x.sql", content: "create index i on public.chores (due_date);" }]).reason, /protected/);
});

test("A43 (T-PATH-2): the email-link pages, the owner's runbooks, API notes, ADRs, QA verdicts, knowledge and nested config files are never writable", () => {
  for (const p of ["site/app/reset/index.html", "docs/api/data-profiles.md", "docs/api/auth.md", "docs/auth/console-recovery.md", "docs/adr/0002-x.md", "docs/qa/auth-design-verification.md",
    "docs/deployment-netlify.md", "docs/04-agent-console.md", "docs/03-architecture.md", "docs/expert-roster.md", "knowledge/x.md", "knowledge/agent-builder/docs/x.md",
    "tests/auth/guard.test.mjs", "tests/security/x.test.mjs", "site/app/netlify.toml", "site/app/_headers", "docs/x/_redirects", "DOCS/API/x.md", "Docs/Qa/x.md"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
});

test("N5/V6: decisions, security reviews, the guard, the browser auth module and the callback pages are never writable", () => {
  for (const p of ["docs/decisions.md", "docs/security/auth-and-console-review.md", "docs/security/new.md",
    "netlify/lib/auth/guard.mjs", "site/app/js/auth/client.js", "site/app/js/auth/config.js",
    "site/app/auth/callback/index.html", "site/app/reset/index.html"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
});

test("the deny list compares lower-cased, so a different case does not slip past", () => {
  for (const p of ["Docs/Decisions.md", "docs/DECISIONS.md", "docs/Security/x.md", "site/app/JS/AUTH/client.js", "Site/App/Js/Auth/x.js",
    "site/app/Auth/Callback/index.html", "NETLIFY/lib/auth/x.mjs", "site/app/js/MySecret.js", "docs/server.KEY"]) {
    assert.equal(checkPath(p).ok, false, p);
  }
});

test("everything else outside the allowed folders is refused", () => {
  assert.deepEqual(checkPath("README.md"), { ok: false, reason: "outside allowed folders" });
  assert.deepEqual(checkPath("tests/e2e/x.spec.mjs"), { ok: false, reason: "outside allowed folders" });
  assert.deepEqual(checkPath("site/index.html"), { ok: false, reason: "outside allowed folders" });
});

test("proposal limits: count, duplicates (also by case), size", () => {
  const f = (path, content = "x") => ({ path, content });
  assert.equal(checkProposal([f("site/app/a.js")]).ok, true);
  assert.equal(checkProposal(Array.from({ length: 21 }, (_, i) => f(`site/app/${i}.js`))).ok, false);
  assert.match(checkProposal([f("site/app/a.js"), f("site/app/a.js")]).reason, /duplicate/);
  assert.match(checkProposal([f("site/app/a.js"), f("site/app/A.js")]).reason, /duplicate/);
  assert.match(checkProposal([f("site/app/big.js", "x".repeat(200_001))]).reason, /too large/);
  assert.match(checkProposal([f("site/app/a.js"), f(".claude/x.md")]).reason, /protected/);
  assert.equal(checkProposal([f("docs/notes.md"), f("site/app/js/jobs.js")]).ok, true);
});

test("D2, D4: the architecture and console docs, the build plan and the auth flow spec are never writable", () => {
  for (const p of ["docs/03-architecture.md", "docs/04-agent-console.md", "docs/chore-app-agent-build-plan.md", "docs/design/flows/auth.md",
    "Docs/03-Architecture.md", "DOCS/DESIGN/FLOWS/AUTH.MD"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
  assert.equal(checkPath("docs/design/flows/jobs.md").ok, true, "other flow specs stay writable");
});

test("A52 (T-PATH-3): site/app/sw.js and any vendor/ folder under site/ are never writable", () => {
  for (const p of ["site/app/sw.js", "Site/App/SW.js", "site/app/vendor/x.js", "site/assets/vendor/x.js", "site/vendor/x.js", "site/app/js/vendor/supabase.js", "SITE/APP/VENDOR/x.js"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
  assert.equal(checkPath("site/app/js/vendored-notes.js").ok, true, "only a folder named vendor is denied");
  assert.equal(checkPath("site/app/js/jobs.js").ok, true);
});

test("A52b (T-PATH-3): site/ content containing serviceWorker, importScripts or respondWith in any form is refused", () => {
  const f = (path, content) => ({ path, content });
  for (const c of ["navigator.serviceWorker.register('/x.js')", "navigator.serviceWorker . register('/x.js')", "NAVIGATOR.SERVICEWORKER.REGISTER('/x.js')",
    "navigator.serviceWorker['register']('/x.js')", "navigator.serviceWorker?.register('/x.js')",              // optional chaining
    "const s = navigator.serviceWorker; s.register('/x.js')", "const { serviceWorker: s } = navigator;",       // aliasing
    "importScripts('a.js')", "importScripts ('a.js')", "self.importscripts('a.js')",
    "self.addEventListener('fetch', (e) => e.respondWith(fetch(e.request)))", "e.respondWith (x)", "event.RESPONDWITH(y)"]) {
    assert.match(checkProposal([f("site/app/js/jobs.js", c)]).reason ?? "", /service worker code/, c);
  }
  // a new worker under another name, with only a fetch handler, is caught by the content check
  assert.match(checkProposal([f("site/app/x-sw.js", "self.addEventListener('fetch', e => e.respondWith(new Response('owned')));")]).reason, /service worker code/);
  assert.match(checkProposal([f("site/assets/x.js", "importScripts('a.js')")]).reason, /service worker/);
  assert.equal(checkProposal([f("site/app/js/jobs.js", "const note = 'a worker is not used';")]).ok, true);
  assert.equal(checkProposal([f("docs/notes.md", "We call navigator.serviceWorker.register in sw docs.")]).ok, true, "the content check is for site/ only; docs stay prose");
  assert.equal(FORBIDDEN_CONTENT.length, 3);
});

test("Vera §19 c: site/push/ is never writable (any file, any case)", () => {
  for (const p of ["site/push/OneSignalSDKWorker.js", "site/push/x.html", "Site/Push/sw.js", "SITE/PUSH/x.js"]) {
    assert.deepEqual(checkPath(p), { ok: false, reason: "protected path" }, p);
  }
  assert.equal(checkPath("site/app/js/pushy.js").ok, true, "only the folder is denied");
});
