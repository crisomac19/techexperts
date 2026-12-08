// T-LEAK-1 and the main-site separation (docs/decisions.md D13, D16). Static, no server needed.
// Secret shapes are built from parts so this file holds no key literal itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { SECRET_SHAPES } from "../e2e/helpers/secrets.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TEXT = /\.(html?|css|m?js|json|webmanifest|svg|txt|md|toml|xml)$/i;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === ".git" || n === ".netlify") continue; // .netlify is local dev output (git-ignored)
    const p = path.join(dir, n);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p);
const scan = (dirs, re) => dirs.flatMap((d) => walk(path.join(ROOT, d))).filter((f) => TEXT.test(f))
  .flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (re.test(l) ? [`${rel(f)}:${i + 1}`] : [])));

test("T-LEAK-1: nothing under site/ or console-site/ holds a secret-shaped string", () => {
  assert.deepEqual(scan(["site", "console-site"], SECRET_SHAPES), []);
});

test("T-LEAK-1: no server-only variable name is read in shipped front-end code", () => {
  const names = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "SUPABASE_SERVICE", "SUPABASE_SECRET", "CONSOLE_ADMIN_USER_IDS", "process.env"];
  const re = new RegExp(names.join("|"));
  assert.deepEqual(scan(["site", "console-site"], re).filter((h) => !h.endsWith("netlify.toml") && !h.startsWith("console-site/netlify.toml")), []);
});

test("T-LEAK-1: the front end never names the Claude or GitHub API hosts (only functions call them)", () => {
  assert.deepEqual(scan(["site", "console-site"], /api\.anthropic\.com|api\.github\.com/), []);
});

test("D13: the main site ships no console files and no console function", () => {
  const files = [...walk(path.join(ROOT, "site")), ...walk(path.join(ROOT, "netlify/functions")), ...walk(path.join(ROOT, "netlify/lib"))].map(rel);
  const bad = files.filter((f) => /(^|\/)console(-site)?(\/|\.|$)/i.test(f) && !f.startsWith("netlify/lib/console/") && !f.startsWith("netlify/lib/auth/"));
  assert.deepEqual(bad, []);
  assert.equal(existsSync(path.join(ROOT, "site/console")), false);
});

test("D13: the main netlify.toml neither serves nor routes the console", () => {
  const toml = readFileSync(path.join(ROOT, "netlify.toml"), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.doesNotMatch(toml, /console-site|functions-console/);
  assert.doesNotMatch(toml, /\/api\/console/);
});

test("D13: the main site's HTML, JS and CSS never link to the console host or its API", () => {
  assert.deepEqual(scan(["site"], /<console-host>|\/api\/console|console-site/), []);
});

test("D16: the console site's own netlify.toml publishes console-site and uses functions-console, not the main folders", () => {
  const p = path.join(ROOT, "console-site/netlify.toml");
  if (!existsSync(p)) return;
  const toml = readFileSync(p, "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.match(toml, /publish\s*=\s*"console-site"/);
  assert.match(toml, /functions\s*=\s*"netlify\/functions-console"/);
});
