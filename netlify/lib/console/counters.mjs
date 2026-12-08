// Approve rate limit: 10 attempts per user per clock hour (docs/04-agent-console.md section 7.5), compare-and-set increments.
import { isEtag } from "./proposals.mjs";

export const APPROVE_LIMIT_PER_HOUR = 10;

// Returns { ok: true, count } or { ok: false, retryAfter } (seconds to the next hour).
export async function takeApproveSlot(store, userId, now = () => new Date(), limit = APPROVE_LIMIT_PER_HOUR) {
  const t = now();
  const key = `approve/${userId}/${t.toISOString().slice(0, 13)}`;
  const retryAfter = Math.max(1, 3600 - (t.getUTCMinutes() * 60 + t.getUTCSeconds()));
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const count = cur?.data?.count ?? 0;
    if (count >= limit) return { ok: false, retryAfter };
    const next = JSON.stringify({ count: count + 1 });
    // P2-2: a record without an etag can't be compare-and-set (Blobs would write unconditionally): refuse, fail closed.
    if (cur && !isEtag(cur.etag)) return { ok: false, retryAfter: 5 };
    const res = cur ? await store.set(key, next, { onlyIfMatch: cur.etag }) : await store.set(key, next, { onlyIfNew: true });
    if (res?.modified === false) continue;
    if (!isEtag(res?.etag)) return { ok: false, retryAfter: 5 }; // the write's outcome can't be chained: refuse
    return { ok: true, count: count + 1 };
  }
  return { ok: false, retryAfter: 5 }; // heavy contention: refuse rather than over-count
}
