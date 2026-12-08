// Stored proposals (docs/04-agent-console.md section 6.2, A44, V7). THE ONLY MODULE THAT WRITES p/ KEYS, and it has no update
// function for them: p/{id} is written once with onlyIfNew. Status lives in s/{id} and changes only by compare-and-set (onlyIfMatch).
import { createHash, randomUUID } from "node:crypto";

export const STATUSES = Object.freeze(["pending", "approving", "approved", "rejected", "stale", "failed", "expired"]);
export const MAX_AGE_MS = 24 * 3600 * 1000;
export const RECONCILE_AFTER_MS = 2 * 60 * 1000;
export const MAX_CANONICAL_BYTES = 4 * 1024 * 1024; // Blobs values are capped at 5 MB
export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// @netlify/blobs 11.1.12 drops the condition when onlyIfMatch is falsy (dist/main.js:379) and reports a missing ETag header as ""
// (main.js:272). So an etag must be a non-empty string before a compare-and-set, and a write that comes back without one is
// treated as failed (Vera P2-2): never an unconditional write where a conditional one was meant.
export const isEtag = (e) => typeof e === "string" && e.length > 0;

export const sha256Hex = (text) => createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
const byteOrder = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));

// The canonical text: fixed key order, no spaces, files sorted by path in byte order.
export function canonicalize({ id, agent, title, summary, baseSha, createdAt, files }) {
  const sorted = [...files].sort((x, y) => byteOrder(x.path, y.path)).map((f) => ({
    path: f.path,
    action: f.action,
    beforeSha: f.action === "create" ? null : f.beforeSha ?? null,
    before: f.action === "create" ? null : f.before ?? null,
    content: f.action === "delete" ? null : f.content,
  }));
  return JSON.stringify({ v: 1, id, agent, title, summary, baseSha, createdAt, files: sorted });
}

export function createProposalStore(store, { now = () => new Date(), uuid = randomUUID } = {}) {
  const readStatus = async (id) => store.getWithMetadata(`s/${id}`, { type: "json", consistency: "strong" });

  return {
    // fields: { agent, title, summary, baseSha, files: [{ path, action, beforeSha, before, content }] }
    async create(fields) {
      const id = uuid();
      const createdAt = now().toISOString();
      const canonical = canonicalize({ ...fields, id, createdAt });
      if (Buffer.byteLength(canonical, "utf8") > MAX_CANONICAL_BYTES) throw new RangeError("proposal too large to store");
      const sha256 = sha256Hex(canonical);
      const w = await store.set(`p/${id}`, canonical, { onlyIfNew: true });
      if (w?.modified === false) throw new Error("proposal id collision"); // never overwrite
      const files = JSON.parse(canonical).files.map((f) => f.path);
      const status = { status: "pending", sha256, agent: fields.agent, title: fields.title, createdAt, updatedAt: createdAt, files, commitSha: null, reason: null };
      await store.set(`s/${id}`, JSON.stringify(status), { onlyIfNew: true });
      await store.set(`i/${createdAt}_${id}`, "", { onlyIfNew: true });
      return { id, sha256, canonical, createdAt };
    },
    async canonical(id) { return store.get(`p/${id}`, { type: "text", consistency: "strong" }); },
    // { data, etag } or null
    status: readStatus,
    // Compare-and-set: only if the status record still has `etag`. Returns the new record, or null if someone else won.
    // Fails closed (returns null, writes nothing) when there is no etag to match on (P2-2).
    async transition({ id, etag, from, to, patch = {} }) {
      if (!isEtag(etag)) return null;
      const cur = await readStatus(id);
      if (!cur || !isEtag(cur.etag) || cur.etag !== etag || (from && !from.includes(cur.data.status))) return null;
      const next = { ...cur.data, ...patch, status: to, updatedAt: now().toISOString() };
      if (to === "approving") next.approvingSince = next.updatedAt;
      const res = await store.set(`s/${id}`, JSON.stringify(next), { onlyIfMatch: etag });
      if (res?.modified === false || !isEtag(res?.etag)) return null; // no etag back: we can't chain the next compare-and-set
      return { data: next, etag: res.etag };
    },
    // Newest first, at most `limit`. [{ id, ...status }]
    async list(limit = 50) {
      const { blobs } = await store.list({ prefix: "i/" });
      const keys = blobs.map((b) => b.key).sort().reverse().slice(0, limit);
      const out = [];
      for (const k of keys) {
        const id = k.slice(k.lastIndexOf("_") + 1);
        const s = await readStatus(id);
        if (s) out.push({ id, etag: s.etag, ...s.data });
      }
      return out;
    },
  };
}

export const isExpired = (status, nowMs) => Date.parse(status.createdAt) + MAX_AGE_MS < nowMs;
export const needsReconcile = (status, nowMs) =>
  status.status === "approving" && Date.parse(status.approvingSince ?? status.updatedAt) + RECONCILE_AFTER_MS < nowMs;
