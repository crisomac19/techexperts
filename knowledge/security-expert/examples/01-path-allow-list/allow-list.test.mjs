import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPath, checkProposal } from "./allow-list.mjs";

test("allowed paths pass", () => {
  for (const p of ["site/app/index.html", "site/app/js/jobs.js", "docs/notes.md", "site/console/console.css", "supabase/migrations/20261207_add_chore_index.sql"]) {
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

test("only site/console/*.css is writable inside site/console/", () => {
  for (const p of ["site/console/app.js", "site/console/index.html", "site/console/vendor/supabase.js", "site/console/vendor/x.css",
    "site/console/auth/callback/index.html", "site/console/login/index.html", "site/console/.css.js", "site/console/CONSOLE.CSS.js"]) {
    assert.equal(checkPath(p).ok, false, p);
  }
  assert.equal(checkPath("site/console/theme.css").ok, true);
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
  assert.deepEqual(checkPath("supabase/config.toml"), { ok: false, reason: "outside allowed folders" });
  assert.deepEqual(checkPath("supabase/tests/profiles.test.sql"), { ok: false, reason: "outside allowed folders" });
});

test("V6: a migration that touches profiles, roles, grants, policies, triggers, security definer or auth is refused", () => {
  const mig = (content) => checkProposal([{ path: "supabase/migrations/20261207_x.sql", content }]);
  assert.equal(mig("create index chores_due_idx on public.chores (due_date);").ok, true);
  for (const bad of [
    "alter table public.profiles add column display_name text;",
    "update public.profiles set role = 'super_admin';",
    "grant update on public.profiles to authenticated;",
    "create policy p on public.chores for select using (true);",
    "create function f() returns void language sql security  definer as $$ select 1 $$;",
    "create or replace function private.handle_new_user() returns trigger set search_path = '' as $$ begin end $$;",
    "create trigger t before update on public.chores for each row execute function f();",
    "select * from auth.users;",
    "REVOKE ALL ON public.chores FROM anon;",
  ]) {
    const r = mig(bad);
    assert.equal(r.ok, false, bad);
    assert.match(r.reason, /security review/);
  }
});

test("proposal limits: count, duplicates (also by case), size", () => {
  const f = (path, content = "x") => ({ path, content });
  assert.equal(checkProposal([f("site/app/a.js")]).ok, true);
  assert.equal(checkProposal(Array.from({ length: 21 }, (_, i) => f(`site/app/${i}.js`))).ok, false);
  assert.match(checkProposal([f("site/app/a.js"), f("site/app/a.js")]).reason, /duplicate/);
  assert.match(checkProposal([f("site/app/a.js"), f("site/app/A.js")]).reason, /duplicate/);
  assert.match(checkProposal([f("site/app/big.js", "x".repeat(200_001))]).reason, /too large/);
  assert.match(checkProposal([f("site/app/a.js"), f(".claude/x.md")]).reason, /protected/);
});
