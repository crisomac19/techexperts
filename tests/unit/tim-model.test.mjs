// Ask Tim, browser side (card T20): the NDJSON reader and reducer, the safe plain-text renderer, session-storage threads,
// the YouTube link, the gate on askTimEnabled, the error map and the level fallback. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as M from "../../site/app/js/lib/tim-model.mjs";
import { TM, statusFor } from "../../site/app/js/lib/tim-copy.mjs";
import { validateConfig } from "../../site/app/js/auth/config.js";
import { askTim, TimHttpError } from "../../site/app/js/lib/tim-api.mjs";
import * as C from "../../netlify/lib/tim-common.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const JOB = "c1c1c1c1-0000-4000-8000-0000000000c1";
const enc = new TextEncoder();
const streamOf = (chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } });
const collect = async (body) => { const out = []; for await (const l of M.readNdjson(body)) out.push(l); return out; };
const lines = (...objs) => objs.map((o) => JSON.stringify(o) + "\n").join("");
const UA = "aaaaaaaa-0000-4000-8000-00000000000a", UB = "bbbbbbbb-0000-4000-8000-00000000000b";
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), keys: () => [...m.keys()] }; };

// ---- limits pinned to the function
test("the page's limits are the function's (600, 4,000, 30,000, 64 KB, 10 questions, 19 messages)", () => {
  assert.equal(M.LIMITS.question, C.MAX_USER_CHARS); assert.equal(M.LIMITS.assistant, C.MAX_ASSISTANT_CHARS); assert.equal(M.LIMITS.thread, C.MAX_TOTAL_CHARS);
  assert.equal(M.LIMITS.bytes, C.MAX_BODY_BYTES); assert.equal(M.LIMITS.questions, C.MAX_QUESTIONS); assert.equal(M.LIMITS.messages, C.MAX_MESSAGES);
  assert.equal(M.STREAM_GIVE_UP_MS, 58000);
});
test("a question: 600 sends, 601 does not, counter from 480, nothing is cut", () => {
  assert.equal(M.checkQuestion("a".repeat(600)).ok, true);
  const over = M.checkQuestion("a".repeat(601)); assert.equal(over.ok, false); assert.equal(over.over, 1);
  assert.equal(M.checkQuestion("   ").reason, "empty");
  assert.equal(M.counterText("a".repeat(479)).text, ""); assert.equal(M.counterText("a".repeat(480)).text, "120 left");
  assert.deepEqual(M.counterText("a".repeat(601)), { text: "1 over", over: true });
});
test("the title for a general chat's Add job is the start of the question, within 120 characters", () => {
  assert.equal(M.titleFromQuestion("  The   tap\nunder the sink drips "), "The tap under the sink drips");
  const t = M.titleFromQuestion("word ".repeat(60)); assert.ok(t.length <= 120 && !t.endsWith(" "));
});

// ---- NDJSON reader
test("reads lines split across chunks, multi-byte characters and a last line with no newline", async () => {
  const text = lines({ type: "level", level: "diy" }, { type: "text", text: "Café – ok" }) + JSON.stringify({ type: "done", truncated: false });
  const bytes = enc.encode(text);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
  const got = await collect(stream);
  assert.deepEqual(got.map((l) => l.type), ["level", "text", "done"]);
  assert.equal(got[1].text, "Café – ok");
});
test("a line that is not a JSON object is an error, never skipped silently", async () => {
  await assert.rejects(collect(streamOf(["{not json}\n"])), /bad_line/);
  await assert.rejects(collect(streamOf(["[1]\n"])), /bad_line/);
  await assert.rejects(collect(streamOf(['{"x":1}\n'])), /bad_line/);
});
test("the reducer follows the stream order and ends done, error or cut off", () => {
  let a = M.newAnswer();
  for (const l of [{ type: "level", level: "diy_careful" }, { type: "text", text: "Hi " }, { type: "text", text: "there" }, { type: "video_search", query: "replace faucet cartridge" }, { type: "mystery" }, { type: "done", truncated: false }]) a = M.applyLine(a, l);
  assert.equal(a.text, "Hi there"); assert.equal(a.level, "diy_careful"); assert.equal(a.video, "replace faucet cartridge"); assert.equal(M.outcomeOf(a), "ok");
  assert.equal(M.outcomeOf(M.applyLine(a, { type: "done", truncated: true })), "truncated");
  assert.equal(M.outcomeOf(M.applyLine(M.newAnswer(), { type: "text", text: "partial" })), "cut"); // no done and no error: cut off
  assert.equal(M.outcomeOf(M.applyLine(M.newAnswer(), { type: "error", code: "upstream_timeout" })), "upstream_timeout");
  assert.equal(M.applyLine(M.newAnswer(), { type: "video_search", query: "<script>" }).video, null); // the phrase rule is applied again in the browser
  assert.equal(M.applyLine(M.newAnswer(), { type: "level", level: "weird" }).level, "pro"); // never lowered, never invented
});
test("the emergency message arrives with the level and is kept verbatim", () => {
  let a = M.applyLine(M.newAnswer(), { type: "level", level: "emergency" });
  a = M.applyLine(a, { type: "emergency", message: "Line one.\nLine two." });
  assert.equal(a.emergency, "Line one.\nLine two."); assert.equal(M.viewOf(a).emergencyCard, true);
  assert.equal(M.viewOf({ ...M.newAnswer(), emergency: "x" }).emergencyCard, true); // a message alone is enough
});

// ---- the safe renderer
test("parseBlocks makes paragraphs, ordered lists and hyphen lists, and keeps every character as text", () => {
  const b = M.parseBlocks("You can do this.\n\nYou'll need: a wrench\n1. Close the valves.\n2. Plug the drain.\n- Stop and call a pro if it leaks.\n\n**bold** [link](http://evil.example) <b>x</b>");
  assert.deepEqual(b.map((x) => x.type), ["p", "p", "ol", "ul", "p"]);
  assert.deepEqual(b[2].items, ["Close the valves.", "Plug the drain."]);
  assert.equal(b[4].text, "**bold** [link](http://evil.example) <b>x</b>"); // no Markdown, no HTML, no link: it is a string
});
test("completeLines holds back an unfinished last line (reduced motion)", () => { assert.equal(M.completeLines("One.\nTwo"), "One.\n"); assert.equal(M.completeLines("One"), ""); });

// A minimal DOM: textContent works, and any write to innerHTML or the other HTML-parsing doors throws.
class El {
  constructor(tag) { this.localName = tag; this.kids = []; this.attrs = {}; this.dataset = {}; this._t = ""; this.parent = null; }
  get children() { return this.kids; }
  get lastElementChild() { return this.kids.at(-1) ?? null; }
  get textContent() { return this.kids.length ? this.kids.map((k) => k.textContent).join("") : this._t; }
  set textContent(v) { this.kids = []; this._t = String(v); }
  append(...n) { for (let x of n) { if (typeof x === "string") x = Object.assign(new El("#text"), { _t: x }); x.parent = this; this.kids.push(x); } }
  replaceWith(n) { const i = this.parent.kids.indexOf(this); n.parent = this.parent; this.parent.kids[i] = n; }
  remove() { this.parent.kids.splice(this.parent.kids.indexOf(this), 1); }
  setAttribute(k, v) { this.attrs[k] = v; }
  set className(v) { this.attrs.class = v; }
  set innerHTML(_v) { throw new Error("innerHTML used"); }
  set outerHTML(_v) { throw new Error("outerHTML used"); }
  insertAdjacentHTML() { throw new Error("insertAdjacentHTML used"); }
}
globalThis.document = { createElement: (t) => new El(t), createElementNS: (_ns, t) => new El(t) };
const { renderText } = await import("../../site/app/js/components/tim-parts.mjs");

test("renderText puts a hostile answer in as text: no elements besides p, ol, ul and li, no attributes, no links", () => {
  const box = new El("div");
  const evil = '<img src=x onerror=alert(1)>\n\n1. <script>alert(1)</script>\n2. [click](javascript:alert(1))\n\n<a href="http://evil.example">go</a>';
  renderText(box, evil);
  const walk = (el) => [el, ...el.kids.flatMap(walk)];
  const tags = new Set(walk(box).slice(1).map((e) => e.localName));
  assert.deepEqual([...tags].sort(), ["li", "ol", "p"]);
  assert.ok(!walk(box).some((e) => e.localName === "a" || Object.keys(e.attrs).length));
  assert.equal(box.kids[0].textContent, "<img src=x onerror=alert(1)>");
  assert.equal(box.kids[1].kids[0].textContent, "<script>alert(1)</script>");
  assert.equal(box.kids[2].textContent, '<a href="http://evil.example">go</a>');
});
test("renderText updates a growing answer in place (same nodes), and drops blocks that go away", () => {
  const box = new El("div");
  renderText(box, "Step one"); const p = box.kids[0];
  renderText(box, "Step one is longer"); assert.equal(box.kids[0], p); assert.equal(p.textContent, "Step one is longer");
  renderText(box, "A\n\n1. one\n2. two"); assert.equal(box.kids.length, 2);
  renderText(box, "A"); assert.equal(box.kids.length, 1);
});
test("renderText with reduced motion shows whole lines only until the answer is final", () => {
  const box = new El("div");
  renderText(box, "Done line.\nHalf a li", { final: false, reduced: true }); assert.equal(box.textContent, "Done line.");
  renderText(box, "Done line.\nHalf a line", { final: true, reduced: true }); assert.equal(box.textContent, "Done line. Half a line");
});
test("no module of the page uses innerHTML, outerHTML, insertAdjacentHTML, document.write or eval", () => {
  for (const f of ["pages/tim.mjs", "components/tim-parts.mjs", "lib/tim-model.mjs", "lib/tim-api.mjs", "lib/tim-copy.mjs"]) {
    const src = fs.readFileSync(path.join(root, "site/app/js", f), "utf8").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|DOMParser|createContextualFragment/, f);
  }
});

// ---- the search link
test("the YouTube link is built in the browser with encodeURIComponent, from a checked phrase only", () => {
  assert.equal(M.youtubeUrl("replace kitchen faucet cartridge"), "https://www.youtube.com/results?search_query=replace%20kitchen%20faucet%20cartridge");
  assert.equal(M.youtubeUrl("it's a drip, fix"), "https://www.youtube.com/results?search_query=it's%20a%20drip%2C%20fix");
  for (const bad of ['a"b&c', "<script>alert(1)</script>", "https://evil.example/x", "ab", "x".repeat(81), "-leading", 5, null, "a&redirect=1"]) assert.equal(M.youtubeUrl(bad), null, String(bad));
  const u = new URL(M.youtubeUrl("replace faucet")); assert.equal(u.origin, "https://www.youtube.com"); assert.equal(u.pathname, "/results");
});
test("the search row shows for diy and diy_careful only, never on pro, emergency or a fallback", () => {
  const v = (level, extra = {}) => M.viewOf({ ...M.newAnswer(), level, video: "replace faucet cartridge", ...extra }).search;
  assert.ok(v("diy")); assert.ok(v("diy_careful"));
  assert.equal(v("pro"), null); assert.equal(v("emergency"), null); assert.equal(v("pro", { fallback: true }), null);
  assert.equal(M.viewOf({ ...M.newAnswer(), level: "diy" }).search, null); // no phrase, no row
});
test("the search row component is one safe link: new tab, noopener noreferrer, address from the builder", async () => {
  const { searchRow } = await import("../../site/app/js/components/tim-parts.mjs");
  const el = searchRow("replace faucet cartridge", "a1");
  const find = (e) => [e, ...e.kids.flatMap(find)]; const a = find(el).find((e) => e.localName === "a");
  assert.equal(a.attrs.target, "_blank"); assert.equal(a.attrs.rel, "noopener noreferrer");
  assert.equal(a.attrs.href, "https://www.youtube.com/results?search_query=replace%20faucet%20cartridge");
  assert.equal(a.attrs["aria-label"], "Search YouTube for replace faucet cartridge, opens in a new tab");
  assert.equal(searchRowNull(await import("../../site/app/js/components/tim-parts.mjs")), null);
});
const searchRowNull = (m) => m.searchRow("<bad>", "x");

// ---- the level fallback (Wren §5.2, TM-75)
test("fallback: true gives the Pro card TM-75, no chip, no search link, and TM-75 as the status; missing means false", () => {
  const fb = M.applyLine(M.newAnswer(), { type: "level", level: "pro", fallback: true });
  const real = M.applyLine(M.newAnswer(), { type: "level", level: "pro" });
  const withVideo = { ...fb, video: "replace faucet cartridge" };
  assert.deepEqual([M.viewOf(fb).fallback, M.viewOf(fb).chip, M.viewOf(withVideo).search, M.viewOf(fb).proCard], [true, false, null, true]);
  assert.deepEqual([M.viewOf(real).fallback, M.viewOf(real).chip, M.viewOf(real).proCard], [false, true, true]);
  assert.equal(statusFor(M.viewOf(fb)), TM["TM-75"]); assert.equal(statusFor(M.viewOf(real)), "Tim says this one is best left to a pro.");
  assert.equal(M.applyLine(M.newAnswer(), { type: "level", level: "pro", fallback: "yes" }).fallback, false); // only exactly true counts
  assert.equal(M.applyLine(M.newAnswer(), { type: "level", level: "diy", fallback: true }).fallback, true); // the reducer keeps it...
  assert.equal(M.viewOf(M.applyLine(M.newAnswer(), { type: "level", level: "diy", fallback: true })).fallback, false); // ...but only a pro level can be a fallback
});
test("the Pro card shows TM-75 under the TM-30 heading, in .tim-pro__body, only on a fallback", async () => {
  const { proCard } = await import("../../site/app/js/components/tim-parts.mjs");
  const find = (e) => [e, ...e.kids.flatMap(find)];
  const bodies = (el) => find(el).filter((e) => e.attrs.class === "tim-pro__body").map((e) => e.textContent);
  assert.deepEqual(bodies(proCard({ action: "find", href: "/x", fallback: true })), [TM["TM-30"].body, TM["TM-75"]]);
  assert.deepEqual(bodies(proCard({ action: "find", href: "/x", fallback: false })), [TM["TM-30"].body]);
  const order = find(proCard({ action: "add", href: "/x", fallback: true })).map((e) => e.localName);
  assert.ok(order.indexOf("button") > order.lastIndexOf("p")); // buttons after the fixed paragraphs
});

// ---- the gate on askTimEnabled
test("entries render only when askTimEnabled is exactly true; Done, Checked and Removed jobs never show the row", () => {
  for (const cfg of [undefined, null, {}, { askTimEnabled: false }, { askTimEnabled: "true" }, { askTimEnabled: 1 }]) assert.equal(M.showEntries(cfg), false, JSON.stringify(cfg));
  assert.equal(M.showEntries({ askTimEnabled: true }), true);
  for (const s of ["open", "assigned", "in_progress", "reopened", "needs_pro"]) assert.equal(M.showEntries({ askTimEnabled: true }, { jobStatus: s }), true, s);
  for (const s of ["done", "verified", "cancelled"]) assert.equal(M.showEntries({ askTimEnabled: true }, { jobStatus: s }), false, s);
});
test("the flag comes from the validated config: absent reads false, a string is refused, and the pages read it from core/config.mjs", () => {
  const base = { supabaseUrl: "https://abc.supabase.co", publishableKey: "sb_publishable_abc" };
  assert.equal(validateConfig(base, "x.example").askTimEnabled, false);
  assert.equal(validateConfig({ ...base, askTimEnabled: true }, "x.example").askTimEnabled, true);
  assert.throws(() => validateConfig({ ...base, askTimEnabled: "true" }, "x.example"), /config_invalid/);
  const read = (f) => fs.readFileSync(path.join(root, "site/app", f), "utf8");
  assert.match(read("js/core/config.mjs"), /askTim = cfg\.askTimEnabled === true/);
  assert.match(read("js/pages/board.mjs"), /if \(getAskTimEnabled\(\)\) \$\("\.navbar"\)/);
  assert.match(read("js/pages/job.mjs"), /getAskTimEnabled\(\) && ACTIVE\.has\(j\.status\)/);
  assert.match(read("js/pages/tim.mjs"), /if \(!getAskTimEnabled\(\)\)/);
});

// ---- threads in sessionStorage
test("thread keys are hl.tim.v1.job.<uuid> and hl.tim.v1.general, and round-trip with the draft", () => {
  assert.equal(M.threadKey(JOB), `hl.tim.v1.job.${JOB}`); assert.equal(M.threadKey(null), "hl.tim.v1.general");
  const st = memStore(); const t = M.emptyThread(UA);
  t.messages.push({ role: "user", content: "Can I fix this?" }, { role: "assistant", content: "Yes.", level: "diy", fallback: false, emergency: null, video: "fix tap", state: "ok", code: null });
  t.draft = "next";
  assert.ok(M.saveThread(st, JOB, t)); assert.deepEqual(st.keys(), [`hl.tim.v1.job.${JOB}`]);
  assert.deepEqual(M.loadThread(st, JOB, UA), t);
  assert.deepEqual(M.loadThread(st, null, UA), M.emptyThread(UA)); // the general chat is separate
  M.clearThread(st, JOB); assert.deepEqual(st.keys(), []);
});
test("saving an empty thread removes the key; garbage or a wrong version loads as empty; storage errors never throw", () => {
  const st = memStore(); M.saveThread(st, null, { v: 1, uid: UA, messages: [{ role: "user", content: "x" }], draft: "" }); M.saveThread(st, null, M.emptyThread(UA)); assert.deepEqual(st.keys(), []);
  st.setItem("hl.tim.v1.general", "{oops"); assert.deepEqual(M.loadThread(st, null, UA), M.emptyThread(UA));
  st.setItem("hl.tim.v1.general", JSON.stringify({ v: 2, uid: UA, messages: [] })); assert.deepEqual(M.loadThread(st, null, UA), M.emptyThread(UA));
  st.setItem("hl.tim.v1.general", JSON.stringify({ v: 1, uid: UA, messages: [{ role: "system", content: "x" }, { role: "assistant", content: "ok", level: "<b>", video: "<script>", emergency: 5 }] }));
  const m = M.loadThread(st, null, UA).messages; assert.equal(m.length, 1); assert.equal(m[0].level, null); assert.equal(m[0].video, null); assert.equal(m[0].emergency, null);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("blocked"); } };
  assert.deepEqual(M.loadThread(broken, null, UA), M.emptyThread(UA)); assert.equal(M.saveThread(broken, null, { v: 1, uid: UA, messages: [{ role: "user", content: "x" }], draft: "" }), false); M.clearThread(broken, null);
});
test("only text, level and the video phrase are kept; nothing but the finished pairs and the new question goes to the server", () => {
  const t = M.emptyThread();
  t.messages.push({ role: "user", content: "Q1" }, { role: "assistant", content: "A1", state: "ok", level: "diy" }, { role: "user", content: "Q2" }, { role: "assistant", content: "partial", state: "stopped" });
  const out = M.apiMessages(t, "Q3");
  assert.deepEqual(out, [{ role: "user", content: "Q1" }, { role: "assistant", content: "A1" }, { role: "user", content: "Q3" }]);
  for (const m of out) assert.deepEqual(Object.keys(m).sort(), ["content", "role"]);
});
test("apiMessages stays inside the server's caps: alternating roles, 4,000 per answer, 30,000 total, 19 messages", () => {
  const t = M.emptyThread();
  for (let i = 0; i < 9; i++) t.messages.push({ role: "user", content: "q".repeat(600) }, { role: "assistant", content: "a".repeat(5000), state: "ok" });
  const out = M.apiMessages(t, "last");
  assert.equal(out.length, 19);
  assert.ok(out.every((m, i) => m.role === (i % 2 === 0 ? "user" : "assistant")) && out.at(-1).role === "user");
  assert.ok(out.filter((m) => m.role === "assistant").every((m) => m.content.length <= 4000));
  assert.ok(out.reduce((n, m) => n + m.content.length, 0) <= 30000);
  assert.equal(C.validateBody({ messages: out }).error, undefined); // the real validator accepts what the page builds
});
test("a chat is full after ten answered questions", () => {
  const t = M.emptyThread(); for (let i = 0; i < 10; i++) t.messages.push({ role: "user", content: "q" }, { role: "assistant", content: "a", state: "ok" });
  assert.equal(M.threadFull(t), true); t.messages.pop(); t.messages.push({ role: "assistant", content: "a", state: "cut" }); assert.equal(M.threadFull(t), false);
});

// ---- the error map (flow 12.3)
test("every status, error and stream code maps to one copy id, and none shows a code or status", () => {
  const f = (o) => M.failureFor(o);
  assert.equal(f({ code: "declined" }).copy, "TM-59"); assert.equal(f({ code: "upstream_error" }).copy, "TM-52");
  assert.equal(f({ code: "upstream_timeout" }).copy, "TM-53"); assert.equal(f({ code: "server_error" }).copy, "TM-55");
  assert.equal(f({ status: 0 }).copy, "TM-52");
  assert.equal(f({ status: 400, error: "thread_full" }).copy, "TM-36"); assert.equal(f({ status: 400, error: "bad_input" }).copy, "TM-64");
  assert.equal(f({ status: 401 }).kind, "session"); assert.equal(f({ status: 403, error: "no_household" }).goto, "/app/start/");
  assert.equal(f({ status: 403, error: "forbidden" }).copy, "TM-55"); assert.equal(f({ status: 404 }).copy, "TM-61");
  assert.equal(f({ status: 405 }).copy, "TM-55"); assert.equal(f({ status: 500 }).copy, "TM-55");
  assert.equal(f({ status: 503 }).copy, "TM-57");
  assert.deepEqual([f({ status: 429, retryAfter: 1234 }).copy, f({ status: 429, retryAfter: 1234 }).time], ["TM-56", "21 minutes"]);
  assert.equal(f({ status: 429 }).copy, "TM-67"); assert.equal(f({ status: 429, retryAfter: 0 }).copy, "TM-67");
  assert.equal(TM["TM-56"]("2 hours"), "That's a lot of questions for now. Try again in about 2 hours.");
});

// ---- the client against a stubbed /api/tim
const auth = { getAccessToken: async () => "tok" };
const res = (status, body, headers = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
test("askTim sends job_id, role and content only, with the token, and reads the stream to done", async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return new Response(streamOf([lines({ type: "level", level: "diy" }, { type: "text", text: "Hi" }, { type: "done", truncated: false })]), { status: 200 }); };
  const a = await askTim(auth, { jobId: JOB, messages: [{ role: "user", content: "Q" }] }, { fetchImpl });
  assert.equal(M.outcomeOf(a), "ok"); assert.equal(seen.url, "/api/tim");
  assert.deepEqual(JSON.parse(seen.init.body), { job_id: JOB, messages: [{ role: "user", content: "Q" }] });
  assert.equal(seen.init.headers.Authorization, "Bearer tok"); assert.equal(seen.init.credentials, "same-origin");
  await askTim(auth, { jobId: null, messages: [{ role: "user", content: "Q" }] }, { fetchImpl });
  assert.equal("job_id" in JSON.parse(seen.init.body), false);
});
test("askTim: JSON errors carry the 429 time and the emergency message; a cut stream resolves as cut off", async () => {
  await assert.rejects(askTim(auth, { messages: [] }, { fetchImpl: async () => res(429, { error: "rate_limited", retry_after_seconds: 1234, emergency: { message: "Get out." } }) }),
    (e) => e instanceof TimHttpError && e.status === 429 && e.retryAfter === 1234 && e.emergency === "Get out.");
  await assert.rejects(askTim(auth, { messages: [] }, { fetchImpl: async () => res(404, { error: "not_found" }) }), (e) => e.status === 404 && e.emergency === null);
  await assert.rejects(askTim(auth, { messages: [] }, { fetchImpl: async () => { throw new TypeError("offline"); } }), /network/);
  const cut = await askTim(auth, { messages: [] }, { fetchImpl: async () => new Response(streamOf([lines({ type: "text", text: "half" })]), { status: 200 }) });
  assert.equal(M.outcomeOf(cut), "cut"); assert.equal(cut.text, "half");
  const bad = await askTim(auth, { messages: [] }, { fetchImpl: async () => new Response(streamOf(["garbage\n"]), { status: 200 }) });
  assert.equal(M.outcomeOf(bad), "cut");
});
test("askTim gives up at the deadline and counts the answer as cut off; Stop aborts", async () => {
  const hang = (init) => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(lines({ type: "text", text: "so far" }))); init.signal.addEventListener("abort", () => c.error(new DOMException("x", "AbortError"))); } }), { status: 200 });
  const a = await askTim(auth, { messages: [] }, { fetchImpl: async (_u, init) => hang(init), giveUpMs: 30 });
  assert.equal(M.outcomeOf(a), "cut"); assert.equal(a.text, "so far");
  const ctl = new AbortController();
  const p = askTim(auth, { messages: [] }, { fetchImpl: async (_u, init) => hang(init), signal: ctl.signal, onUpdate: () => ctl.abort() });
  await assert.rejects(p, /aborted/);
});

// ---- review v2.4 F-1: a thread belongs to the user who made it
test("F-1: a thread saved by user A loads empty and is removed when user B is signed in", () => {
  const st = memStore(); const t = M.emptyThread(UA); t.messages.push({ role: "user", content: "private question" }); t.draft = "draft";
  M.saveThread(st, JOB, t); M.saveThread(st, null, t);
  const b = M.loadThread(st, JOB, UB);
  assert.deepEqual(b, M.emptyThread(UB)); assert.equal(st.getItem(M.threadKey(JOB)), null); // gone from storage, not just hidden
  assert.deepEqual(st.keys(), [M.threadKey(null)]); // only the key that was loaded is dropped here; clearTimKeys handles the rest
  assert.equal(M.loadThread(st, null, UA).messages.length, 1); // the owner still gets it
});
test("F-1: a thread with no uid (old format), or a load with no signed-in user, is dropped", () => {
  const st = memStore(); st.setItem(M.threadKey(null), JSON.stringify({ v: 1, messages: [{ role: "user", content: "x" }], draft: "" }));
  assert.deepEqual(M.loadThread(st, null, UA), M.emptyThread(UA)); assert.deepEqual(st.keys(), []);
  const t = M.emptyThread(UA); t.messages.push({ role: "user", content: "x" }); M.saveThread(st, null, t);
  assert.equal(M.loadThread(st, null, "").messages.length, 0); assert.deepEqual(st.keys(), []);
});
test("F-1: ownsThread is the send-time check; an empty uid never matches", () => {
  const t = M.emptyThread(UA);
  assert.equal(M.ownsThread(t, UA), true); assert.equal(M.ownsThread(t, UB), false);
  assert.equal(M.ownsThread(t, ""), false); assert.equal(M.ownsThread(M.emptyThread(""), ""), false); assert.equal(M.ownsThread(t, undefined), false);
});
test("F-1: the page checks the owner before every send, with no question sent on a mismatch", () => {
  const src = fs.readFileSync(path.join(root, "site/app/js/pages/tim.mjs"), "utf8");
  const check = src.indexOf("M.ownsThread(S.thread, now)"), asks = src.indexOf("await askTim(");
  assert.ok(check > 0 && asks > check, "ownsThread is checked before askTim");
  assert.match(src, /M\.loadThread\(store, jobId, uid\)/);
});

// ---- T34: Quinn's Ask Tim gate findings
const srcOf = (p) => fs.readFileSync(path.join(root, p), "utf8");
test("F1: the page starts watching the connection only after everything syncSend reads exists", () => {
  const s = srcOf("site/app/js/pages/tim.mjs");
  const at = s.indexOf("watchOffline({ offlineText");
  assert.equal(s.split("watchOffline({ offlineText").length, 2, "one call");
  for (const needle of ['const input = h("textarea"', "const counter =", "const err =", "const why =", "const sendBtn =", "const vars =", "const paint =", "const autosize ="]) {
    const i = s.indexOf(needle); assert.ok(i > 0 && i < at, `${needle} must come before watchOffline`);
  }
});
test("F3: after an emergency the error line is role=status, not a second alert; without one it stays the alert", async () => {
  const { noticeEl } = await import("../../site/app/js/components/tim-parts.mjs");
  assert.equal(noticeEl({ text: "x", error: true, live: true }).attrs.role, "alert");
  assert.equal(noticeEl({ text: "x", error: true, status: true }).attrs.role, "status");
  assert.ok(!noticeEl({ text: "x", error: true }).attrs.role);
  const s = srcOf("site/app/js/pages/tim.mjs");
  assert.equal((s.match(/live: live && !m\.emergency, status: live && !!m\.emergency/g) ?? []).length, 2); // both stream-state notices
});
test("F4: the Back link keeps its label in .navbar__back-text and the full title in its accessible name", () => {
  const s = srcOf("site/app/js/pages/tim.mjs");
  assert.match(s, /class: "navbar__back-text"/);
  assert.match(s, /setBack\(S\.job\.title, `Back to \$\{S\.job\.title\}`\)/);
});
test("F6: a 400 bad_input offers Try again and New chat, and the notice block passes both through", () => {
  const f = M.failureFor({ status: 400, error: "bad_input" });
  assert.deepEqual([f.retry, f.newChat], [true, true]);
  assert.ok(!/f\.kind !== "bad"/.test(srcOf("site/app/js/pages/tim.mjs")));
});
test("F2: return-focus flag is one-shot and set only by a click on a marked link", async () => {
  const mem = memStore(); let handler = null, target = null;
  globalThis.window = { sessionStorage: mem };
  const link = { dataset: { returnFocus: "ask-tim" }, focus() { this.focused = true; } };
  globalThis.document = { addEventListener: (_t, fn) => { handler = fn; }, querySelector: (q) => (q === '[data-return-focus="ask-tim"]' ? target : null) };
  const R = await import("../../site/app/js/lib/return-focus.mjs");
  R.watchReturnFocus();
  handler({ target: { closest: () => null } });
  assert.equal(mem.getItem("hl.data.focus"), null);
  assert.equal(R.restoreReturnFocus("ask-tim"), false);
  handler({ target: { closest: () => link } });
  assert.equal(mem.getItem("hl.data.focus"), "ask-tim");
  assert.equal(R.restoreReturnFocus("other"), false); // another key leaves the flag alone
  assert.equal(R.restoreReturnFocus("ask-tim"), false); // the element is not drawn yet: flag kept
  assert.equal(mem.getItem("hl.data.focus"), "ask-tim");
  target = link;
  assert.equal(R.restoreReturnFocus("ask-tim"), true); assert.equal(link.focused, true);
  assert.equal(mem.getItem("hl.data.focus"), null); assert.equal(R.restoreReturnFocus("ask-tim"), false);
  delete globalThis.window;
});
