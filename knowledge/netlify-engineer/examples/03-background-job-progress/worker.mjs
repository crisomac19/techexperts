// Background worker (config.background: true): 15-minute limit, empty 202 to the caller,
// retried after 1 and 3 minutes on error -> must be idempotent. Progress goes to Netlify Blobs.
import { getStore as netlifyGetStore } from "@netlify/blobs";

export const config = { path: "/api/console/worker", background: true };
export const deps = { getStore: (opts) => netlifyGetStore(opts), now: () => Date.now(), work: async () => {} };
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BUDGET_MS = 13 * 60 * 1000; // stop well before the 15-minute hard limit

export default async (req) => {
  const { runId, task } = await req.json();
  if (!RUN_ID.test(runId)) return; // never use an unvalidated key
  const store = deps.getStore({ name: "console-runs", consistency: "strong" });

  // Idempotency: only the first invocation claims the run; Netlify's retries see the claim and stop.
  const claimed = await store.setJSON(`runs/${runId}/claim`, { at: deps.now() }, { onlyIfNew: true });
  if (claimed && claimed.modified === false) return;

  const started = deps.now();
  const events = [];
  const emit = async (type, data = {}) => {
    events.push({ t: deps.now() - started, type, ...data });
    await store.setJSON(`runs/${runId}/events`, events);
  };

  await emit("started");
  try {
    await deps.work({ task, emit, deadline: started + BUDGET_MS, now: deps.now });
    await emit("done");
  } catch (err) {
    await emit("failed", { message: String(err.message).slice(0, 200) });
  }
};

// GET /api/console/runs/:id (sync function) reads with strong consistency so polls see fresh events.
export async function readRun(runId) {
  if (!RUN_ID.test(runId)) return null;
  return deps.getStore({ name: "console-runs", consistency: "strong" }).get(`runs/${runId}/events`, { type: "json" });
}
