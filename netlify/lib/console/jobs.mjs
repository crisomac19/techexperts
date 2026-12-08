// Background job events in Blobs `console-jobs` (long-running-jobs skill; docs/04-agent-console.md section 8).
// One key per event, "{jobId}/{seq:0000}", written create-only, so two writers can never overwrite each other.
// "{id}/state" holds a handoff or resume state (the conversation in API form), readable only by the user who owns it.
// "x/{expiresAt ISO}_{job|state}_{id}" is an expiry index (empty value): the sweep reads it to delete old data (Vera P2-8).
export const MAX_EVENTS = 2000;
export const STATE_MAX_BYTES = 4 * 1024 * 1024;
export const STATE_TTL_MS = 24 * 3600 * 1000;       // a resume state lives 24 h
export const JOB_TTL_MS = 24 * 3600 * 1000;         // any job's events live at most 24 h from its start
export const JOB_FINISHED_TTL_MS = 3600 * 1000;     // and 1 h after its done or error event (time for a page reload to re-read it)
export const RUN_STALE_MS = 2 * 60 * 1000;          // Iris P5-1: a run with no event for 2 min is presumed dead
export const RUN_DEAD_MS = 16 * 60 * 1000;          // a background function can't run past 15 min: no event for 16 min is certainly dead
export const SWEEP_MAX_KEYS = 20;                   // deletions per authenticated request
const pad = (n) => String(n).padStart(4, "0");
const SEQ_KEY = /\/(\d{4})$/;
const INDEX_KEY = /^x\/(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)_(job|state)_([0-9a-f-]{36})$/;
const iso = (ms) => new Date(ms).toISOString();

// Best effort: a missing index entry only means the data is deleted on read instead of by the sweep.
export async function markExpiry(store, kind, id, expiresMs) {
  try { await store.set(`x/${iso(expiresMs)}_${kind}_${id}`, "", { onlyIfNew: true }); }
  catch (err) { console.error(`[console] expiry index write failed: ${err?.name ?? "Error"} kind=${kind}`); }
}

export function createJobLog(store, jobId, { now = () => new Date() } = {}) {
  let seq = 0;
  return {
    get seq() { return seq; },
    // Returns false if the key already existed (another invocation got there first).
    async append(type, data = {}) {
      if (seq >= MAX_EVENTS) return false;
      const at = now();
      const res = await store.set(`${jobId}/${pad(seq)}`, JSON.stringify({ seq, type, data, at: at.toISOString() }), { onlyIfNew: true });
      if (res?.modified === false) return false;
      if (seq === 0) await markExpiry(store, "job", jobId, at.getTime() + JOB_TTL_MS);
      if (type === "done" || type === "error") await markExpiry(store, "job", jobId, at.getTime() + JOB_FINISHED_TTL_MS);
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

// Events with seq > after, at most `limit`, plus the start event, the last event and whether that one is terminal.
export async function readEvents(store, jobId, after = -1, limit = 100) {
  const { blobs } = await store.list({ prefix: `${jobId}/` });
  const seqs = blobs.map((b) => SEQ_KEY.exec(b.key)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
  const events = [];
  for (const s of seqs.filter((s) => s > after).slice(0, limit)) {
    const e = await store.get(`${jobId}/${pad(s)}`, { type: "json", consistency: "strong" });
    if (e) events.push(e);
  }
  const start = seqs.length ? await store.get(`${jobId}/0000`, { type: "json", consistency: "strong" }) : null;
  let finished = false, last = null;
  if (seqs.length) {
    last = await store.get(`${jobId}/${pad(seqs[seqs.length - 1])}`, { type: "json", consistency: "strong" });
    finished = last?.type === "done" || last?.type === "error";
  }
  return { events, start, last, finished, next: events.length ? events[events.length - 1].seq : after };
}

// Milliseconds since the last event, or Infinity when it has no readable time (treated as stale).
export function msSinceLast(r, nowMs) {
  const t = Date.parse(r?.last?.at);
  return Number.isFinite(t) ? nowMs - t : Infinity;
}

// A job is expired 24 h after its start, or 1 h after its terminal event.
export function jobExpired(r, nowMs) {
  const startAt = Date.parse(r?.start?.at);
  if (Number.isFinite(startAt) && startAt + JOB_TTL_MS <= nowMs) return true;
  return r?.finished === true && msSinceLast(r, nowMs) >= JOB_FINISHED_TTL_MS;
}

// Delete up to `budget` of a job's keys, newest first (the start event, which carries the owner, goes last).
export async function purgeJob(store, jobId, budget = SWEEP_MAX_KEYS) {
  const { blobs } = await store.list({ prefix: `${jobId}/` });
  const keys = blobs.map((b) => b.key).filter((k) => SEQ_KEY.test(k)).sort().reverse();
  let deleted = 0;
  for (const k of keys.slice(0, Math.max(0, budget))) { await store.delete(k); deleted += 1; }
  return { deleted, remaining: keys.length - deleted };
}

export async function saveState(store, id, state, now = () => new Date()) {
  const at = now();
  const text = JSON.stringify({ ...state, savedAt: at.toISOString() });
  if (Buffer.byteLength(text, "utf8") > STATE_MAX_BYTES) return false;
  const res = await store.set(`${id}/state`, text, { onlyIfNew: true });
  if (res?.modified === false) return false;
  await markExpiry(store, "state", id, at.getTime() + STATE_TTL_MS);
  return true;
}

export const deleteState = (store, id) => store.delete(`${id}/state`);

// Another user's state reads as absent (and is left alone); an expired one is deleted on read (Vera P2-8).
export async function loadState(store, id, userId, nowMs = Date.now()) {
  const s = await store.get(`${id}/state`, { type: "json", consistency: "strong" });
  if (!s || s.owner !== userId) return null;
  const saved = Date.parse(s.savedAt);
  if (!Number.isFinite(saved) || saved + STATE_TTL_MS <= nowMs) {
    await deleteState(store, id);
    return null;
  }
  return s;
}

// Delete at most `max` expired keys, oldest expiry first, using the x/ index. Index entries whose data is gone are removed too.
// Returns the number of keys deleted. Runs on every authenticated console request (deps.withSweep); errors are the caller's to log.
export async function sweepExpired(store, nowMs, max = SWEEP_MAX_KEYS) {
  const nowIso = iso(nowMs);
  const { blobs } = await store.list({ prefix: "x/" });
  const due = blobs.map((b) => INDEX_KEY.exec(b.key)).filter((m) => m && m[1] <= nowIso).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  let budget = max;
  for (const [key, , kind, id] of due) {
    if (budget <= 0) break;
    if (kind === "state") {
      await deleteState(store, id);
      budget -= 1;
    } else {
      const r = await purgeJob(store, id, budget);
      budget -= r.deleted;
      if (r.remaining > 0) break; // the rest of this job goes on the next request; keep its index entry
    }
    if (budget <= 0) break;
    await store.delete(key);
    budget -= 1;
  }
  return max - budget;
}
