// Background job events in Blobs `console-jobs` (long-running-jobs skill; docs/04-agent-console.md section 8).
// One key per event, "{jobId}/{seq:0000}", written create-only, so two writers can never overwrite each other.
// "{id}/state" holds a handoff or resume state (the conversation in API form), readable only by the user who owns it.
export const MAX_EVENTS = 2000;
export const STATE_MAX_BYTES = 4 * 1024 * 1024;
export const STATE_TTL_MS = 24 * 3600 * 1000;
const pad = (n) => String(n).padStart(4, "0");
const SEQ_KEY = /\/(\d{4})$/;

export function createJobLog(store, jobId, { now = () => new Date() } = {}) {
  let seq = 0;
  return {
    get seq() { return seq; },
    // Returns false if the key already existed (another invocation got there first).
    async append(type, data = {}) {
      if (seq >= MAX_EVENTS) return false;
      const res = await store.set(`${jobId}/${pad(seq)}`, JSON.stringify({ seq, type, data, at: now().toISOString() }), { onlyIfNew: true });
      if (res?.modified === false) return false;
      seq += 1;
      return true;
    },
    // Continue after existing events (used by a retried invocation to write its error after them).
    async resumeAfterExisting() {
      const { blobs } = await store.list({ prefix: `${jobId}/` });
      const seqs = blobs.map((b) => SEQ_KEY.exec(b.key)).filter(Boolean).map((m) => Number(m[1]));
      seq = seqs.length ? Math.max(...seqs) + 1 : 0;
      return seqs.length;
    },
  };
}

// Events with seq > after, at most `limit`, plus whether a terminal event exists.
export async function readEvents(store, jobId, after = -1, limit = 100) {
  const { blobs } = await store.list({ prefix: `${jobId}/` });
  const seqs = blobs.map((b) => SEQ_KEY.exec(b.key)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
  const events = [];
  for (const s of seqs.filter((s) => s > after).slice(0, limit)) {
    const e = await store.get(`${jobId}/${pad(s)}`, { type: "json", consistency: "strong" });
    if (e) events.push(e);
  }
  const start = seqs.length ? await store.get(`${jobId}/0000`, { type: "json", consistency: "strong" }) : null;
  let finished = false;
  if (seqs.length) {
    const last = await store.get(`${jobId}/${pad(seqs[seqs.length - 1])}`, { type: "json", consistency: "strong" });
    finished = last?.type === "done" || last?.type === "error";
  }
  return { events, start, finished, next: events.length ? events[events.length - 1].seq : after };
}

export async function saveState(store, id, state, now = () => new Date()) {
  const text = JSON.stringify({ ...state, savedAt: now().toISOString() });
  if (Buffer.byteLength(text, "utf8") > STATE_MAX_BYTES) return false;
  const res = await store.set(`${id}/state`, text, { onlyIfNew: true });
  return res?.modified !== false;
}

export async function loadState(store, id, userId, nowMs = Date.now()) {
  const s = await store.get(`${id}/state`, { type: "json", consistency: "strong" });
  if (!s || s.owner !== userId) return null;
  if (Date.parse(s.savedAt) + STATE_TTL_MS < nowMs) return null;
  return s;
}
