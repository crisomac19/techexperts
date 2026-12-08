// Append-only audit log (agent-security control 8). User ids only: never emails, tokens, chat text or file contents.
import { randomBytes } from "node:crypto";

// Best effort: a failure is logged and the caller carries on. Used for entries written after the decisive step.
export async function audit(store, entry, now = () => new Date()) {
  const r = await auditRequired(store, entry, now);
  return r.record;
}

// Required: { ok, record }. ok is false when the write threw or did not happen. Approve writes `approve_started` this way and
// stops (503, proposal left pending) on failure, so no commit can land without an audit record (Vera P2-7).
export async function auditRequired(store, entry, now = () => new Date()) {
  const at = now().toISOString();
  const record = { at, ...entry };
  try {
    const res = await store.set(`${at}_${randomBytes(6).toString("hex")}`, JSON.stringify(record), { onlyIfNew: true });
    if (res?.modified === false) throw new Error("audit key collision");
    return { ok: true, record };
  } catch (err) {
    console.error(`[console] audit write failed: ${err?.name ?? "Error"} action=${entry.action}`);
    return { ok: false, record };
  }
}
