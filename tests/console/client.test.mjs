import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
const R = new URL("../..", import.meta.url).pathname.replace(/\/$/, ""); // repo root (was an absolute path when moved here)
const { diffLines, foldUnchanged, fileView, parseCanonical, sha256Hex, splitLines, foldCount, createGate, gateCaption, splitHidden, hasHidden, hiddenLineCount, codePointLabel } = await import(`${R}/console-site/js/console/diff.mjs`);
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

// ---------- W4-IC: Approve gate (Vera P2-13) and hidden characters (Vera P2-14) ----------
const lines = (n, p = "l") => Array.from({ length: n }, (_, i) => `${p}${i}`).join("\n");
test("P2-13: every folded part counts, small files count as opened", () => {
  assert.equal(foldCount(fileView({ path: "a", action: "create", before: null, content: lines(10) })), 0);
  assert.equal(foldCount(fileView({ path: "a", action: "create", before: null, content: lines(250) })), 1);     // Show the rest
  assert.equal(foldCount(fileView({ path: "a", action: "delete", before: lines(250), content: null })), 1);     // Show the rest
  assert.equal(foldCount(fileView({ path: "a", action: "create", before: null, content: lines(450) })), 2);     // big fold + Show the rest
  const two = fileView({ path: "a", action: "update", before: lines(40), content: lines(40).replace("l20", "X") });
  assert.equal(foldCount(two), 2);                                                                              // two unchanged folds
  const big = fileView({ path: "a", action: "update", before: lines(500), content: `${lines(20)}\n${lines(450, "m")}\n${lines(60, "z")}` });
  assert.equal(big.big, true);
  assert.equal(foldCount(big), 1 + foldUnchanged(big.lines).filter((x) => x.fold).length);                      // big fold + its inner folds, known up front
});
test("P2-13: the gate only counts down, once per part, and the caption follows it", () => {
  const g = createGate(3);
  assert.equal(g.left(), 3);
  assert.equal(g.open("0:0"), 2);
  assert.equal(g.open("0:0"), 2, "the same part twice counts once");
  assert.equal(g.open("1:0"), 1);
  assert.equal(g.open("1:1"), 0);
  assert.equal(g.open("9:9"), 0, "never below 0");
  assert.equal(createGate(0).left(), 0);
  assert.equal(gateCaption(null, 2), "Checking the diff…");
  assert.equal(gateCaption(3, 2), "Open all folded parts to approve. 3 left.");
  assert.equal(gateCaption(1, 2), "Open all folded parts to approve. 1 left.");
  assert.equal(gateCaption(0, 1), "1 file goes to main when you approve.");
  assert.equal(gateCaption(0, 4), "4 files go to main when you approve.");
});
test("P2-13: Approve is aria-disabled (focusable), never disabled, and Reject is not gated", () => {
  const src = fs.readFileSync(`${R}/console-site/js/console/proposals.mjs`, "utf8");
  assert.match(src, /const approveBtn = h\("button\.btn\.btn--primary", \{ type: "button", "aria-disabled": "true", "aria-describedby": captionId \}, "Approve"\)/);
  assert.doesNotMatch(src, /approveBtn\.disabled|rejectBtn\.(disabled|setAttribute\("aria-disabled")/);
  // belt and braces: an added line with a hidden character keeps Approve gated whatever the fold count
  assert.match(src, /const hiddenAdded = views\.some\(\(v\) => v\.lines\.some\(\(l\) => l\.op === "\+" && hasHidden\(l\.text\)\)\);/);
  assert.match(src, /if \(left > 0 \|\| hiddenAdded\) approveBtn\.setAttribute\("aria-disabled", "true"\)/);
  // Wren 7.2: the exact reason, which replaces the fold reason; Approve announces it and focuses the first chip
  assert.ok(src.includes('const HIDDEN_BLOCK = (persona) => `This proposal adds hidden characters, so Approve is off. They are marked "Hidden character" in the diff. Ask ${persona} to send a new one without them.`;'));
  assert.match(src, /caption\.textContent = hiddenAdded \? HIDDEN_BLOCK\(persona\) : gateCaption\(left, nFiles\);/);
  assert.match(src, /if \(hiddenAdded\) \{ announce\(caption\.textContent\); focusFirstHiddenChar\(\); return; \}/);
});
test("P2-14: bidi controls, zero-width, controls and tags become visible tokens; the text keeps everything else", () => {
  const listed = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];
  const more = [0x200e, 0x200f, 0x061c, 0x2028, 0x2029, 0x00ad, 0x0000, 0x001b, 0x007f, 0x0085, 0xe0041, 0xe007f];
  for (const cp of [...listed, ...more]) {
    const ch = String.fromCodePoint(cp);
    const parts = splitHidden(`a${ch}b`);
    assert.deepEqual(parts, [{ text: "a" }, { hidden: codePointLabel(ch) }, { text: "b" }], cp.toString(16));
    assert.ok(hasHidden(`x${ch}`));
  }
  assert.equal(codePointLabel("‮"), "U+202E");
  assert.equal(codePointLabel("﻿"), "U+FEFF");
  assert.equal(codePointLabel("­"), "U+00AD");
  assert.equal(codePointLabel(String.fromCodePoint(0xe0041)), "U+E0041");
  // ordinary text is untouched: tabs, accents, emoji, CJK, RTL letters (not controls)
  for (const t of ["a\tb", "café", "naïve 🙂", "日本語", "שלום", "Ünïcödé"]) { assert.deepEqual(splitHidden(t), [{ text: t }]); assert.equal(hasHidden(t), false); }
  // a fuzzed line: text parts never contain a hidden character, and text + tokens rebuild the original
  for (let i = 0; i < 300; i++) {
    const pool = ["a", "b", " ", "\t", "é", "‮", "⁦", "​", "﻿", "⁠", "🙂", String.fromCodePoint(0xe0020)];
    const s = Array.from({ length: 1 + (i % 25) }, (_, k) => pool[(i * 7 + k * 13) % pool.length]).join("");
    const parts = splitHidden(s);
    for (const p of parts) if ("text" in p) assert.equal(hasHidden(p.text), false);
    const rebuilt = parts.map((p) => ("text" in p ? p.text : String.fromCodePoint(parseInt(p.hidden.slice(2), 16)))).join("");
    assert.equal(rebuilt, s);
  }
  assert.equal(hiddenLineCount(fileView({ path: "a", action: "create", before: null, content: "ok\nbad‮\nfine\n​x​" })), 2);
});

// ---------- T21: the shared validator now allows an optional askTimEnabled; the console route still sends two keys ----------
test("console config: the two-key answer from /api/console/config still validates, askTimEnabled reads false, the client gets only url + key", async () => {
  const { validateConfig, loadPublicConfig } = await import(`${R}/console-site/js/auth/config.js`);
  const { createAuthClient } = await import(`${R}/console-site/js/auth/client.js`);
  const two = { supabaseUrl: "https://abc.supabase.co", publishableKey: "sb_publishable_x" };
  assert.deepEqual(validateConfig(two, "console.example"), { ...two, askTimEnabled: false });
  const fetchImpl = async (p) => { assert.equal(p, "/api/console/config"); return new Response(JSON.stringify(two), { status: 200 }); };
  const cfg = await loadPublicConfig({ fetchImpl, pageHostname: "console.example", path: "/api/console/config" });
  const calls = [];
  await createAuthClient({ config: cfg, createClient: (...a) => { calls.push(a); return {}; }, storage: {}, storageKey: "k" });
  assert.deepEqual(calls[0].slice(0, 2), [two.supabaseUrl, two.publishableKey]);
  for (const bad of [{ ...two, askTimEnabled: "true" }, { ...two, askTimEnabled: null }, { ...two, extra: 1 }, [two]]) assert.throws(() => validateConfig(bad, "console.example"), /config_invalid/);
});
test("console sign-out: the shared hl.tim. cleanup leaves the console's own sessionStorage keys alone", async () => {
  const { createAuth } = await import(`${R}/console-site/js/auth/index.js`);
  const m = new Map([["hl-console-auth-token", "t"], ["hl.console.draft.theo", "d"], ["hl.console.job.theo", "j"], ["hl.tim.v1.general", "x"]]);
  const storage = { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const supabase = { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) } };
  const auth = createAuth({ supabase, storage });
  assert.equal((await auth.signOut()).status, "signed_out");
  assert.deepEqual([...m.keys()].sort(), ["hl-console-auth-token", "hl.console.draft.theo", "hl.console.job.theo"]);
});
// ---------- T29: a successful log-in now also clears hl.tim. keys; on the console that is a no-op for its own keys ----------
test("console log-in: the shared hl.tim. cleanup on success leaves the console's token, drafts, jobs, email and auth keys alone", async () => {
  const { createAuth, TIM_PREFIX } = await import(`${R}/console-site/js/auth/index.js`);
  assert.equal(TIM_PREFIX, "hl.tim.");
  const own = ["hl-console-auth-token", "hl.console.draft.theo", "hl.console.job.theo", "hl.console.email", "hl.auth.next", "hl.auth.recovery", "hl-main-origin"];
  for (const k of own) assert.ok(!k.startsWith(TIM_PREFIX), k); // no console key can ever match the prefix
  const mk = () => {
    const m = new Map([...own.map((k) => [k, "v"]), ["hl.tim.v1.general", "x"], ["hl.tim.v1.job.1", "y"]]);
    return { m, storage: { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } };
  };
  const supa = (error) => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signInWithPassword: async () => ({ error }) } });
  const ok = mk();
  assert.equal((await createAuth({ supabase: supa(null), storage: ok.storage }).signIn({ email: "owner@example.com", password: "pw-long-enough" })).status, "signed_in");
  assert.deepEqual([...ok.m.keys()].sort(), [...own].sort());
  const bad = mk(); // a failed log-in changes nothing
  assert.equal((await createAuth({ supabase: supa({ status: 400 }), storage: bad.storage }).signIn({ email: "owner@example.com", password: "x" })).status, "failed");
  assert.equal(bad.m.size, own.length + 2);
  const blocked = { get length() { throw new Error("blocked"); }, key() { throw new Error("blocked"); } }; // storage blocked: log-in still succeeds
  assert.equal((await createAuth({ supabase: supa(null), storage: blocked }).signIn({ email: "owner@example.com", password: "pw-long-enough" })).status, "signed_in");
});
