// Append-only audit log (agent-security control 8). User ids only: never emails, tokens, chat text or file contents.
import { randomBytes } from "node:crypto";

export async function audit(store, entry, now = () => new Date()) {
  const at = now().toISOString();
  const record = { at, ...entry };
  try {
    await store.set(`${at}_${randomBytes(6).toString("hex")}`, JSON.stringify(record), { onlyIfNew: true });
  } catch (err) {
    console.error(`[console] audit write failed: ${err?.name ?? "Error"} action=${entry.action}`);
  }
  return record;
}
