// Static checks over the repo. Each scanner is itself tested against a sample that must fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SKIP = new Set(["node_modules", ".git", ".netlify"]);

function walk(dir, pred, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(d.name)) continue;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, pred, out);
    else if (pred(d.name, p)) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p);
const SRC = /\.(mjs|js|cjs|ts|html|htm|toml|json|webmanifest)$/;
const shipped = () => ["site", "console-site", "netlify"].flatMap((d) => walk(path.join(ROOT, d), (n) => SRC.test(n)));

// ---- 1. no loopback in committed config ----
const LOOPBACK = /localhost|127\.0\.0\.1|\[::1\]/i;
export const findLoopback = (text) => LOOPBACK.test(text);

test("no committed netlify.toml, _headers, _redirects or .env* mentions localhost or 127.0.0.1", () => {
  const files = walk(ROOT, (n) => n === "netlify.toml" || n === "_headers" || n === "_redirects" || n.startsWith(".env"));
  const bad = files.filter((f) => findLoopback(fs.readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(bad, []);
});
test("the loopback scanner can fail", () => {
  assert.equal(findLoopback('connect-src https://x.supabase.co http://localhost:8888'), true);
  assert.equal(findLoopback("connect-src 'self' https://abc.supabase.co"), false);
});

// ---- 2. nothing shipped imports from tests/ or the mocks ----
const TEST_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'`][^"'`\n]*(?:\/tests\/|^tests\/|\/mocks(?:\/|["'`])|\.\.\/tests)[^"'`\n]*["'`]/m;
const TEST_IMPORT2 = /["'`](?:\.{1,2}\/)+(?:[^"'`\n]*\/)?tests\/[^"'`\n]*["'`]|["'`](?:\.{1,2}\/)+(?:[^"'`\n]*\/)?mocks\/[^"'`\n]*["'`]/;
export const importsTests = (text) => TEST_IMPORT.test(text) || (/\b(import|from|require)\b/.test(text) && TEST_IMPORT2.test(text));

test("no file under netlify/, site/ or console-site/ imports from tests/ or tests/mocks", () => {
  const bad = shipped().filter((f) => importsTests(fs.readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(bad, []);
});
test("the import scanner can fail", () => {
  assert.equal(importsTests('import { startMocks } from "../../tests/mocks/start.mjs";'), true);
  assert.equal(importsTests('const m = await import("../../tests/mocks/supabase.mjs")'), true);
  assert.equal(importsTests('const x = require("../tests/local/run.mjs")'), true);
  assert.equal(importsTests('import Anthropic from "@anthropic-ai/sdk";'), false);
  assert.equal(importsTests('import { requireUser } from "../lib/auth/guard.mjs";'), false);
});

// ---- 3. every `new Anthropic(` passes apiKey and baseURL ----
export function anthropicCalls(text) {
  const calls = [];
  const re = /new\s+Anthropic\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth > 0; i++) { if (text[i] === "(") depth++; else if (text[i] === ")") depth--; }
    calls.push(text.slice(re.lastIndex, i - 1));
  }
  return calls;
}
const incomplete = (args) => !/\bapiKey\b/.test(args) || !/\bbaseURL\b/.test(args) || !/\blogLevel\b/.test(args);

test("every new Anthropic( under netlify/, site/ and console-site/ sets apiKey, baseURL and logLevel (ADR 0003 section 3, review P1-8)", () => {
  const bad = [];
  for (const f of shipped().filter((p) => /\.(mjs|js|cjs|ts)$/.test(p))) {
    const text = fs.readFileSync(f, "utf8");
    for (const args of anthropicCalls(text)) if (incomplete(args)) bad.push(`${rel(f)}: new Anthropic(${args.trim().slice(0, 60)})`);
  }
  assert.deepEqual(bad, [], "build the client with an explicit apiKey, baseURL and logLevel (ADR 0003 section 3; the SDK reads ANTHROPIC_LOG from env)");
});
test("the Anthropic scanner can fail", () => {
  assert.equal(anthropicCalls("const c = new Anthropic();").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ apiKey: k })").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ baseURL: u })").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ apiKey: k, baseURL: u })").map(incomplete)[0], true, "logLevel is required too");
  assert.equal(anthropicCalls("new Anthropic({ apiKey: process.env.K, baseURL: devBaseUrl('X') ?? 'https://api.anthropic.com', logLevel: 'warn' })").map(incomplete)[0], false);
});

// ---- 4. no included_files entry may pull tests/ into a function bundle (review P1-11) ----
export function includedFiles(toml) {
  const out = [];
  const re = /included_files\s*=\s*\[([\s\S]*?)\]/g;
  let m;
  while ((m = re.exec(toml))) out.push(...[...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]));
  return out;
}
const touchesTests = (g) => /(^|\/)(tests?|mocks)(\/|\*|$)/.test(g.replace(/^\.?\//, "")) || g === "**" || g === "**/*" || g === "*";

test("no netlify.toml included_files entry names tests/ or tests/mocks (or the whole repo)", () => {
  const bad = walk(ROOT, (n) => n.endsWith(".toml")).flatMap((f) => includedFiles(fs.readFileSync(f, "utf8")).filter(touchesTests).map((g) => `${rel(f)}: ${g}`));
  assert.deepEqual(bad, []);
});
test("the included_files scanner can fail", () => {
  assert.deepEqual(includedFiles('[functions]\n included_files = ["tests/**", "knowledge/**"]').filter(touchesTests), ["tests/**"]);
  assert.deepEqual(includedFiles('included_files = ["**"]').filter(touchesTests), ["**"]);
  assert.deepEqual(includedFiles('included_files = [".claude/agents/**", "docs/agent-brains.md"]').filter(touchesTests), []);
});

// ---- 5. GITHUB_TOKEN: one console module reads it, nothing on the main site does ----
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
export const readsGithubToken = (t) => /GITHUB_TOKEN/.test(stripComments(t));

test("exactly one module under netlify/lib/console reads GITHUB_TOKEN (at most one while the console is unbuilt)", () => {
  const readers = walk(path.join(ROOT, "netlify/lib/console"), (n) => /\.(mjs|js)$/.test(n)).filter((f) => readsGithubToken(fs.readFileSync(f, "utf8"))).map(rel);
  assert.ok(readers.length <= 1, `GITHUB_TOKEN is read in more than one module: ${readers.join(", ")}`);
  const consoleBuilt = walk(path.join(ROOT, "netlify/functions-console"), (n) => /\.mjs$/.test(n)).length > 0;
  if (consoleBuilt) assert.equal(readers.length, 1, "the console exists but no module under netlify/lib/console reads GITHUB_TOKEN");
});

test("nothing on the main site reads GITHUB_TOKEN (netlify/functions, site/, and netlify/lib outside console)", () => {
  const files = [
    ...walk(path.join(ROOT, "netlify/functions"), (n) => /\.(mjs|js)$/.test(n)),
    ...walk(path.join(ROOT, "site"), (n) => /\.(mjs|js)$/.test(n)), // code only: guide HTML may name the variable in setup steps (a mention, not a read)
    ...walk(path.join(ROOT, "netlify/lib"), (n) => /\.(mjs|js)$/.test(n)).filter((f) => !rel(f).startsWith("netlify/lib/console/")),
  ];
  assert.deepEqual(files.filter((f) => readsGithubToken(fs.readFileSync(f, "utf8"))).map(rel), []);
});
test("the GITHUB_TOKEN scanner can fail", () => {
  assert.equal(readsGithubToken("const t = process.env.GITHUB_TOKEN;"), true);
  assert.equal(readsGithubToken("const { GITHUB_TOKEN } = env;"), true);
  assert.equal(readsGithubToken("// D28: GITHUB_TOKEN only\nconst x = 1;"), false);
});
