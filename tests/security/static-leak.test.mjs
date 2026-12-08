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

// What counts as "shipped code" in a file. JS and CSS: the whole file. HTML: only <script> bodies, <style> bodies and
// attribute values; visible prose and <code>/<pre> examples (the owner's setup guide must name variables and the
// <console-host> placeholder as text) are not code.
export function codeOf(file, text) {
  if (!/\.html?$/i.test(file)) return text;
  const noExamples = text.replace(/<(code|pre)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const scripts = [...noExamples.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]);
  const attrs = [...noExamples.matchAll(/<[a-z](?:"[^"]*"|'[^']*'|[^>"'])*>/gi)].flatMap((m) => [...m[0].matchAll(/\s[\w:-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => a[1] ?? a[2]));
  return [...scripts, ...attrs].join("\n");
}
const scanCode = (dirs, re) => dirs.flatMap((d) => walk(path.join(ROOT, d))).filter((f) => TEXT.test(f))
  .flatMap((f) => codeOf(f, readFileSync(f, "utf8")).split("\n").flatMap((l, i) => (re.test(l) ? [`${rel(f)}:${i + 1}`] : [])));
export const SERVER_ONLY = new RegExp(["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "SUPABASE_SERVICE", "SUPABASE_SECRET", "CONSOLE_ADMIN_USER_IDS", "process\\.env"].join("|"));
export const CONSOLE_LINK = /<console-host>|\/api\/console|console-site/;
const rel = (p) => path.relative(ROOT, p);
const scan = (dirs, re) => dirs.flatMap((d) => walk(path.join(ROOT, d))).filter((f) => TEXT.test(f))
  .flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (re.test(l) ? [`${rel(f)}:${i + 1}`] : [])));

test("T-LEAK-1: nothing under site/ or console-site/ holds a secret-shaped string", () => {
  assert.deepEqual(scan(["site", "console-site"], SECRET_SHAPES), []);
});

test("T-LEAK-1: no script or attribute in shipped front-end code reads a server-only variable", () => {
  assert.deepEqual(scanCode(["site", "console-site"], SERVER_ONLY).filter((h) => !h.endsWith("netlify.toml")), []);
});

test("T-LEAK-1 scanner can fail: a script or attribute reading GITHUB_TOKEN is caught; prose and <code> examples are not", () => {
  const bad = codeOf("x.html", "<script>const t = process.env.GITHUB_TOKEN</script>");
  assert.match(bad, SERVER_ONLY);
  assert.match(codeOf("x.html", '<div data-k="ANTHROPIC_API_KEY"></div>'), SERVER_ONLY);
  assert.match(codeOf("x.mjs", "const k = process.env.ANTHROPIC_API_KEY"), SERVER_ONLY);
  assert.doesNotMatch(codeOf("x.html", "<p>Set GITHUB_TOKEN in Netlify.</p><pre>ANTHROPIC_API_KEY=...</pre><code>process.env</code>"), SERVER_ONLY);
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

test("D13: nothing on the main site links to, loads or fetches the console host or its API", () => {
  assert.deepEqual(scanCode(["site"], CONSOLE_LINK), []);
});

test("D13 scanner can fail: href, src, action, fetch( and url( are caught; prose naming the placeholder is not", () => {
  for (const html of ['<a href="https://<console-host>/">x</a>', '<img src="https://<console-host>/a.png">', '<form action="/api/console/chat">', "<script>fetch('/api/console/agents')</script>", "<style>a{background:url(https://<console-host>/x)}</style>"]) {
    assert.match(codeOf("x.html", html), CONSOLE_LINK, html);
  }
  assert.match(codeOf("x.css", "a{background:url(/api/console/x)}"), CONSOLE_LINK);
  assert.doesNotMatch(codeOf("x.html", "<p>Open https://<console-host>/ once.</p><pre>https://<console-host>/forgot/</pre>"), CONSOLE_LINK);
});

test("D16: the console site's own netlify.toml publishes console-site and uses functions-console, not the main folders", () => {
  const p = path.join(ROOT, "console-site/netlify.toml");
  if (!existsSync(p)) return;
  const toml = readFileSync(p, "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.match(toml, /publish\s*=\s*"console-site"/);
  assert.match(toml, /functions\s*=\s*"netlify\/functions-console"/);
});
