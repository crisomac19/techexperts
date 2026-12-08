import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
const R = new URL("../..", import.meta.url).pathname.replace(/\/$/, ""); // repo root (was an absolute path when moved here)
const { diffLines, foldUnchanged, fileView, parseCanonical, sha256Hex, splitLines } = await import(`${R}/console-site/js/console/diff.mjs`);
const { ndjson, splitCodeBlocks, toHistory } = await import(`${R}/console-site/js/console/stream.mjs`);
const { denial } = await import(`${R}/console-site/js/console/api.mjs`);

const apply = (lines) => lines.filter((l) => l.op !== "-").map((l) => l.text);
const undo = (lines) => lines.filter((l) => l.op !== "+").map((l) => l.text);
test("diff reproduces both sides exactly (random fuzz)", () => {
  for (let i = 0; i < 300; i++) {
    const mk = () => Array.from({ length: Math.floor(Math.random() * 30) }, () => "abcde"[Math.floor(Math.random() * 5)]).join("\n");
    const a = mk(), b = mk();
    const d = diffLines(a, b);
    assert.deepEqual(apply(d), splitLines(b));
    assert.deepEqual(undo(d), splitLines(a));
  }
});
test("diff is minimal on a simple edit and numbers lines", () => {
  const d = diffLines("a\nb\nc\n", "a\nB\nc\n");
  assert.deepEqual(d.map((l) => l.op + l.text), [" a", "-b", "+B", " c"]);
  assert.equal(d[2].newNo, 2);
});
test("create and delete", () => {
  assert.deepEqual(fileView({ path: "x", action: "create", before: null, content: "1\n2\n" }).added, 2);
  assert.deepEqual(fileView({ path: "x", action: "delete", before: "1\n2\n", content: null }).removed, 2);
});
test("whitespace-only change is a change", () => {
  assert.equal(fileView({ path: "x", action: "update", before: "a\n", content: "a \n" }).added, 1);
});
test("big file starts folded", () => {
  const before = Array.from({ length: 500 }, (_, i) => `l${i}`).join("\n");
  assert.equal(fileView({ path: "x", action: "update", before, content: before.replaceAll("l", "m") }).big, true);
});
test("unchanged runs fold with 3 lines of context", () => {
  const a = Array.from({ length: 40 }, (_, i) => `l${i}`).join("\n");
  const b = a.replace("l20", "X");
  const f = foldUnchanged(diffLines(a, b));
  const folds = f.filter((x) => x.fold);
  assert.equal(folds.length, 2);
  assert.equal(f.filter((x) => !x.fold && x.op === " ").length, 6);
});
test("parseCanonical refuses non-v1", () => {
  assert.throws(() => parseCanonical('{"v":2,"files":[],"title":"t"}'));
  assert.throws(() => parseCanonical('{"v":1,"files":[{"path":"a","action":"chmod"}],"title":"t"}'));
});
test("sha256Hex equals node's", async () => {
  const s = '{"v":1,"title":"é ✓"}';
  assert.equal(await sha256Hex(s), crypto.createHash("sha256").update(s, "utf8").digest("hex"));
});
test("ndjson splits across chunks and skips broken lines", async () => {
  const enc = new TextEncoder();
  const chunks = ['{"type":"te', 'xt","text":"a"}\nnot json\n{"type":"done"', "}\n"];
  const body = new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } });
  const out = [];
  for await (const e of ndjson(body)) out.push(e.type);
  assert.deepEqual(out, ["text", "done"]);
});
test("code blocks", () => {
  assert.deepEqual(splitCodeBlocks("a\n```js\nx()\n```\nb").map((p) => p.type), ["text", "code", "text"]);
});
test("history alternates, starts and ends with user, respects caps", () => {
  const h = toHistory([{ role: "assistant", content: "x" }, { role: "user", content: "a" }, { role: "user", content: "b" }, { role: "assistant", content: "" }, { role: "user", content: "c" }]);
  assert.deepEqual(h.map((t) => t.role), ["user", "assistant", "user"]);
  const many = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(3000) }));
  many.push({ role: "user", content: "last" });
  const c = toHistory(many);
  assert.ok(c.length <= 40 && c[0].role === "user" && c.at(-1).content === "last");
  assert.ok(c.reduce((n, t) => n + t.content.length, 0) <= 100000);
});
test("guard answers map to screens", () => {
  assert.equal(denial(401, {}), "ended");
  assert.equal(denial(403, { code: "mfa_required" }), "mfa");
  assert.equal(denial(403, { code: "session_too_old" }), "too_old");
  assert.equal(denial(403, { code: "fresh_mfa_required" }), "fresh");
  assert.equal(denial(403, { error: "forbidden" }), "s9");
  assert.equal(denial(404, {}), null);
});
test("copies are byte-identical", () => {
  assert.ok(fs.readFileSync(`${R}/console-site/css/console.css`).equals(fs.readFileSync(`${R}/docs/design/visual/css/console.css`)));
  const v = fs.readFileSync(`${R}/console-site/js/vendor/supabase-js-2.120.0.esm.min.js`);
  assert.equal(crypto.createHash("sha256").update(v).digest("hex"), "6ab0652365522185250d2340323a7afe46a4a3e3053b27eea1fb3e078862e0b7");
  for (const f of ["client", "config", "flows", "index", "mfa", "safe-next"]) assert.ok(fs.readFileSync(`${R}/console-site/js/auth/${f}.js`).equals(fs.readFileSync(`${R}/site/app/js/auth/${f}.js`)), f);
});
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === ".netlify" ? [] : e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
test("no inline script or style, no secrets, no innerHTML, no localStorage", () => {
  for (const f of walk(`${R}/console-site`)) {
    const s = fs.readFileSync(f, "utf8");
    if (f.endsWith(".html")) {
      assert.doesNotMatch(s, /<script(?![^>]*\bsrc=)[^>]*>/i, f);
      assert.doesNotMatch(s, /<style|\sstyle=|\son[a-z]+=/i, f);
    }
    if (f.includes("/js/console/") || f.includes("/js/pages/")) {
      assert.doesNotMatch(s, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|eval\(|new Function/, f);
    }
    if (!f.includes("/vendor/")) assert.doesNotMatch(s, /sb_secret_|service_role|sk-ant-|ghp_|github_pat_|ANTHROPIC_API_KEY|GITHUB_TOKEN/, f);
  }
});
