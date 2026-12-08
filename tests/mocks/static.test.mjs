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
const incomplete = (args) => !/\bapiKey\b/.test(args) || !/\bbaseURL\b/.test(args);

test("every new Anthropic( under netlify/, site/ and console-site/ sets both apiKey and baseURL", () => {
  const bad = [];
  for (const f of shipped().filter((p) => /\.(mjs|js|cjs|ts)$/.test(p))) {
    const text = fs.readFileSync(f, "utf8");
    for (const args of anthropicCalls(text)) if (incomplete(args)) bad.push(`${rel(f)}: new Anthropic(${args.trim().slice(0, 60)})`);
  }
  assert.deepEqual(bad, [], "build the client with an explicit apiKey and baseURL (ADR 0003 section 3)");
});
test("the Anthropic scanner can fail", () => {
  assert.equal(anthropicCalls("const c = new Anthropic();").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ apiKey: k })").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ baseURL: u })").map(incomplete)[0], true);
  assert.equal(anthropicCalls("new Anthropic({ apiKey: process.env.K, baseURL: devBaseUrl('X') ?? 'https://api.anthropic.com' })").map(incomplete)[0], false);
});
