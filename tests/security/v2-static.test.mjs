// Static checks for the v2 job board (Vera's pass 2, docs/security/v2-review-job-board.md section 6.6) and the repo hygiene rule
// "no .netlify/ folder inside the repo" (JB-P2-4). No server needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const APP = path.join(ROOT, "site/app");

function walk(dir, skip, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (skip(n, p)) continue;
    statSync(p).isDirectory() ? walk(p, skip, out) : out.push(p);
  }
  return out;
}
const inVendor = (p) => p.split(path.sep).includes("vendor");

test("T-JB-P2-1: the Remove member control stays off until the owner decides (ENABLE_REMOVE_MEMBER is false or gone)", () => {
  const src = readFileSync(path.join(APP, "js/pages/household.mjs"), "utf8");
  const m = /\bENABLE_REMOVE_MEMBER\s*=\s*(\w+)/.exec(src);
  if (!m) {
    // The flag is gone: then the control must be gone too.
    assert.doesNotMatch(src, /remove-member|removeMember/, "the flag was deleted but the remove-member code is still there");
    return;
  }
  assert.equal(m[1], "false", "household.mjs ships the Remove member button: set ENABLE_REMOVE_MEMBER to false (JB-P2-1)");
});

test("T-JB-P2-4: site/app has no HTML-string sinks, signed or public URLs, inline script or style, or inline handlers (outside vendor/)", () => {
  const files = walk(APP, (n, p) => inVendor(p));
  assert.ok(files.length > 20, "walked the app");
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
  const sinks = /\b(innerHTML|outerHTML|insertAdjacentHTML|createSignedUrl|createSignedUrls|getPublicUrl)\b|document\.write\b|\beval\s*\(|new\s+Function\s*\(/;
  const bad = [];
  for (const f of files) {
    const rel = path.relative(ROOT, f);
    const text = readFileSync(f, "utf8");
    if (/\.m?js$/.test(f)) {
      const code = stripComments(text);
      const hit = sinks.exec(code);
      if (hit) bad.push(`${rel}: ${hit[0]}`);
      if (/\.style\.|\.style\s*=|cssText|setAttribute\(\s*["']style["']/.test(code)) bad.push(`${rel}: writes an inline style from JS`);
    } else if (/\.html?$/.test(f)) {
      const html = text.replace(/<!--[\s\S]*?-->/g, "");
      for (const m of html.matchAll(/<script\b([^>]*)>/gi)) if (!/\bsrc\s*=/.test(m[1])) bad.push(`${rel}: inline <script>`);
      if (/<style\b/i.test(html)) bad.push(`${rel}: <style> element`);
      for (const m of html.matchAll(/<[a-z][^>]*>/gi)) {
        if (/\sstyle\s*=/i.test(m[0])) bad.push(`${rel}: style= attribute`);
        if (/\son[a-z]+\s*=/i.test(m[0])) bad.push(`${rel}: inline event handler`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test("JB-P2-4: no .netlify folder anywhere inside the repo (netlify dev must run on the scratch copy)", () => {
  const found = findNetlify(ROOT);
  assert.deepEqual(found, [], "a .netlify folder exists inside the repo: stop any process using it and delete it (it is local state)");
});

function findNetlify(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === ".git") continue;
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) continue;
    if (n === ".netlify") out.push(path.relative(ROOT, p)); else findNetlify(p, out);
  }
  return out;
}
