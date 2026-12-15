// Ask Tim, browser side: pure helpers with no DOM and no network (docs/api/tim.md, docs/design/flows/ask-tim.md).
// Limits, the NDJSON reader and its reducer, the plain-text block parser, the YouTube link builder, session-storage threads,
// the gate on askTimEnabled and the error map. Nothing here makes a link from model text.
import { retryText } from "./pros-model.mjs";

// ---- limits: pinned to netlify/lib/tim-common.mjs by tests/unit/tim-model.test.mjs
export const LIMITS = Object.freeze({ question: 600, assistant: 4000, thread: 30000, bytes: 64 * 1024, questions: 10, messages: 19, counterFrom: 480 });
export const STREAM_GIVE_UP_MS = 58000;
export const TITLE_MAX = 120; // the Add job sheet's title limit
export const LEVELS = Object.freeze(["diy", "diy_careful", "pro", "emergency"]);
export const THREAD_PREFIX = "hl.tim.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isJobId = (v) => typeof v === "string" && UUID.test(v);

// ---- the gate: entries render only when askTimEnabled is exactly true (missing, "true", 1 all read as off)
export const askTimOn = (cfg) => cfg?.askTimEnabled === true;
export const showEntries = (cfg, { jobStatus } = {}) => askTimOn(cfg) && (jobStatus === undefined || !["done", "verified", "cancelled"].includes(jobStatus));

// ---- the question
export const questionLength = (s) => String(s ?? "").normalize("NFC").length; // the server counts .length after NFC (UTF-16 units), so we do too
export function checkQuestion(s) {
  const n = questionLength(s);
  if (!String(s ?? "").trim()) return { ok: false, reason: "empty", n };
  if (n > LIMITS.question) return { ok: false, reason: "too_long", n, over: n - LIMITS.question };
  return { ok: true, n, left: LIMITS.question - n };
}
/** "n left" from 480 characters, "n over" past 600, else "" (TM-23). */
export function counterText(s) {
  const n = questionLength(s);
  if (n > LIMITS.question) return { text: `${n - LIMITS.question} over`, over: true };
  if (n >= LIMITS.counterFrom) return { text: `${LIMITS.question - n} left`, over: false };
  return { text: "", over: false };
}
/** The Add job title for a general chat: the start of her question, trimmed to the title limit (flow 6.3). */
export function titleFromQuestion(q) {
  const t = String(q ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  const cut = t.slice(0, TITLE_MAX);
  const sp = cut.lastIndexOf(" ");
  return (sp > TITLE_MAX * 0.6 ? cut.slice(0, sp) : cut).trim();
}

// ---- the YouTube link, built here from a phrase the server already checked (never from model text)
export const YOUTUBE_SEARCH = "https://www.youtube.com/results?search_query=";
const QUERY_RE = /^[\p{L}\p{N} '\-,]+$/u; // the server's own rule (tim-common.mjs validVideoQuery), applied again here
export const validQuery = (q) => { if (typeof q !== "string") return false; const t = q.trim(); return t.length >= 3 && t.length <= 80 && !t.startsWith("-") && QUERY_RE.test(t); };
export const youtubeUrl = (query) => (validQuery(query) ? YOUTUBE_SEARCH + encodeURIComponent(query.trim()) : null);

// ---- NDJSON
/** Reads a ReadableStream (or any async iterable of Uint8Array/string) and yields one parsed object per line. Throws Error("bad_line") on a line that is not a JSON object. */
export async function* readNdjson(body) {
  const dec = new TextDecoder();
  let buf = "";
  const take = function* (final) {
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) yield parseLine(line); }
    if (final && buf.trim()) { const line = buf.trim(); buf = ""; yield parseLine(line); }
  };
  const chunks = typeof body?.getReader === "function" ? streamChunks(body) : body;
  for await (const c of chunks) { buf += typeof c === "string" ? c : dec.decode(c, { stream: true }); yield* take(false); }
  buf += dec.decode();
  yield* take(true);
}
async function* streamChunks(stream) {
  const r = stream.getReader();
  try { for (;;) { const { done, value } = await r.read(); if (done) return; yield value; } } finally { try { r.releaseLock(); } catch { /* released */ } }
}
function parseLine(line) {
  let o;
  try { o = JSON.parse(line); } catch { throw new Error("bad_line"); }
  if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.type !== "string") throw new Error("bad_line");
  return o;
}

/** The state of one answer while its stream is read. */
export const newAnswer = () => ({ level: null, fallback: false, emergency: null, text: "", video: null, done: false, truncated: false, error: null });
/** Applies one stream line. Pure: returns a new state. Unknown line types are ignored. */
export function applyLine(a, line) {
  const s = { ...a };
  switch (line.type) {
    case "level":
      if (LEVELS.includes(line.level)) { s.level = line.level; s.fallback = line.fallback === true; }
      else { s.level = "pro"; s.fallback = true; } // an unreadable level reads as the safe one; the page never lowers
      break;
    case "emergency": if (typeof line.message === "string") s.emergency = line.message; break;
    case "text": if (typeof line.text === "string") s.text += line.text; break;
    case "video_search": if (validQuery(line.query)) s.video = line.query.trim(); break;
    case "done": s.done = true; s.truncated = line.truncated === true; break;
    case "error": s.error = typeof line.code === "string" ? line.code : "server_error"; break;
    default: break;
  }
  return s;
}
/** What the finished (or cut) stream means: "ok" | "truncated" | "cut" | an error code. An error line wins; no done and no error is cut off. */
export function outcomeOf(a) {
  if (a.error) return a.error;
  if (!a.done) return "cut";
  return a.truncated ? "truncated" : "ok";
}
/** What the page shows for a level. An emergency message always means the emergency card, whatever the level says. */
export function viewOf(a) {
  const level = a.level ?? (a.emergency ? "emergency" : null);
  const fallback = a.fallback === true && a.level === "pro";
  return {
    level,
    fallback,
    chip: level && !fallback,                                   // no chip on a fallback: "Tim's rating:" would be untrue
    emergencyCard: Boolean(a.emergency) || level === "emergency",
    safetyCard: level === "diy_careful",
    proCard: level === "pro" || level === "emergency",
    search: (level === "diy" || level === "diy_careful") && !fallback && a.video ? youtubeUrl(a.video) : null,
    footLinks: level === "diy" || level === "diy_careful",
  };
}

// ---- plain-text blocks. Paragraphs, ordered lists, hyphen lists. Nothing else, and no links.
const OL = /^\s*(\d{1,2})[.)]\s+(.*)$/;
const UL = /^\s*[-*•]\s+(.*)$/;
/** @returns {{type:"p"|"ol"|"ul", text?:string, items?:string[]}[]} */
export function parseBlocks(text) {
  const blocks = [];
  let cur = null, para = [];
  const flushPara = () => { if (para.length) { blocks.push({ type: "p", text: para.join(" ") }); para = []; } };
  const closeList = () => { cur = null; };
  for (const raw of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) { flushPara(); closeList(); continue; }
    const ol = OL.exec(raw), ul = ol ? null : UL.exec(raw);
    if (ol || ul) {
      flushPara();
      const type = ol ? "ol" : "ul";
      if (!cur || cur.type !== type) { cur = { type, items: [] }; blocks.push(cur); }
      cur.items.push((ol ?? ul)[ol ? 2 : 1].trim());
    } else { closeList(); para.push(line); }
  }
  flushPara();
  return blocks;
}
/** For reduced motion while streaming: only whole lines. The unfinished last line is held back until its newline arrives. */
export const completeLines = (text) => { const i = String(text).lastIndexOf("\n"); return i < 0 ? "" : text.slice(0, i + 1); };

// ---- threads in sessionStorage (ADR 0008 section 7): hl.tim.v1.job.<uuid> and hl.tim.v1.general
export const threadKey = (jobId) => (jobId ? `hl.tim.v1.job.${jobId}` : "hl.tim.v1.general");
// Each thread carries the signed-in user's id (uid). The session is shared across tabs through localStorage but a thread lives in one tab's sessionStorage,
// so a restored tab can hold another account's chat: a thread whose uid isn't the signed-in user's is dropped on load and before every send (review v2.4 F-1).
export const emptyThread = (uid = "") => ({ v: 1, uid, messages: [], draft: "" });
/** True only when the thread was made by this signed-in user. An empty uid on either side never matches. */
export const ownsThread = (thread, uid) => typeof uid === "string" && uid !== "" && thread?.uid === uid;
export function loadThread(storage, jobId, uid) {
  try {
    const t = JSON.parse(storage.getItem(threadKey(jobId)) ?? "null");
    if (!t) return emptyThread(uid);
    if (!ownsThread(t, uid)) { clearThread(storage, jobId); return emptyThread(uid); } // someone else's chat, or one saved before uids: gone
    if (t.v !== 1 || !Array.isArray(t.messages)) return emptyThread(uid);
    const messages = t.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").map(cleanMessage);
    return { v: 1, uid, messages, draft: typeof t.draft === "string" ? t.draft.slice(0, 2000) : "" };
  } catch { return emptyThread(uid); }
}
function cleanMessage(m) {
  if (m.role === "user") return { role: "user", content: m.content };
  return {
    role: "assistant", content: m.content,
    level: LEVELS.includes(m.level) ? m.level : null, fallback: m.fallback === true,
    emergency: typeof m.emergency === "string" ? m.emergency : null, video: validQuery(m.video) ? m.video : null,
    state: ["ok", "stopped", "cut", "truncated", "error"].includes(m.state) ? m.state : "ok", code: typeof m.code === "string" ? m.code : null,
  };
}
export function saveThread(storage, jobId, thread) {
  try {
    if (!thread.messages.length && !thread.draft) storage.removeItem(threadKey(jobId));
    else storage.setItem(threadKey(jobId), JSON.stringify({ v: 1, uid: thread.uid ?? "", messages: thread.messages, draft: thread.draft ?? "" }));
    return true;
  } catch { return false; } // storage blocked or full: the chat just isn't kept
}
export function clearThread(storage, jobId) { try { storage.removeItem(threadKey(jobId)); } catch { /* blocked */ } }
/** Questions that got a complete answer (the ones the server counts toward the ten per chat). */
export const answeredCount = (thread) => thread.messages.filter((m) => m.role === "assistant" && m.state === "ok").length;
export const threadFull = (thread) => answeredCount(thread) >= LIMITS.questions;

/** The messages sent to /api/tim: finished question and answer pairs, then the new question. Roles alternate; sizes are kept inside the server's caps. */
export function apiMessages(thread, question) {
  const out = [];
  const m = thread.messages;
  for (let i = 0; i + 1 < m.length; i++) {
    if (m[i].role === "user" && m[i + 1].role === "assistant" && m[i + 1].state === "ok" && m[i + 1].content.trim()) {
      out.push({ role: "user", content: m[i].content }, { role: "assistant", content: m[i + 1].content.slice(0, LIMITS.assistant) });
      i++;
    }
  }
  out.push({ role: "user", content: question });
  let total = out.reduce((n, x) => n + x.content.length, 0);
  for (let i = 1; i < out.length - 1 && total > LIMITS.thread; i += 2) { const keep = out[i].content.slice(0, 1000); total -= out[i].content.length - keep.length; out[i].content = keep; }
  return out.slice(-LIMITS.messages);
}

// ---- errors before the stream, and stream error codes, to the page's state (flow 12.3). Never a status or a code on screen.
/** @returns {{kind: string, copy: string, retry?: boolean, newChat?: boolean, goto?: string, seconds?: number}} */
export function failureFor({ status = 0, error = "", code = "", retryAfter } = {}) {
  if (code) {
    if (code === "declined") return { kind: "declined", copy: "TM-59" };
    if (code === "upstream_error") return { kind: "couldnt", copy: "TM-52", retry: true };
    if (code === "upstream_timeout") return { kind: "cut", copy: "TM-53", retry: true };
    return { kind: "server", copy: "TM-55", retry: true };
  }
  if (status === 0) return { kind: "couldnt", copy: "TM-52", retry: true };
  if (status === 400 && error === "thread_full") return { kind: "full", copy: "TM-36", newChat: true };
  if (status === 400) return { kind: "bad", copy: "TM-64", retry: true, newChat: true };
  if (status === 401) return { kind: "session", copy: "TM-62" };
  if (status === 403 && error === "no_household") return { kind: "no_household", copy: "TM-63", goto: "/app/start/" };
  if (status === 404) return { kind: "removed", copy: "TM-61" };
  if (status === 429) {
    const s = Number.isInteger(retryAfter) && retryAfter > 0 ? retryAfter : null;
    return s ? { kind: "rate", copy: "TM-56", seconds: s, time: retryText(s) } : { kind: "rate", copy: "TM-67" };
  }
  if (status === 503) return { kind: "paused", copy: "TM-57" };
  return { kind: "server", copy: "TM-55", retry: true }; // 403 other, 405, 500 and anything else
}
