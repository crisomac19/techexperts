// Live dependencies for the console functions, created lazily once per function instance (importing touches nothing).
import { randomUUID } from "node:crypto";
import { devBaseUrl } from "../auth/dev-override.mjs";
import { createAgentSource } from "./agents.mjs";
import { liveStores } from "./stores.mjs";
import { makeClaudeClient } from "./claude.mjs";
import { sweepExpired } from "./jobs.mjs";

export const SWEEP_WAIT_MS = 2000; // the request waits at most this long for the sweep

let live = null;
export function liveDeps() {
  return (live ??= {
    env: process.env,            // read on every call by settings.mjs, so env changes apply on the next request
    devBaseUrl,                  // ADR 0003 section 2: the only reader of DEV_* overrides
    stores: liveStores(),
    agents: createAgentSource(),
    makeClaude: makeClaudeClient,
    fetchImpl: (...a) => fetch(...a),
    now: () => new Date(),
    nowMs: () => Date.now(),
    uuid: randomUUID,
  });
}

// Vera P2-8: every authenticated console request (this runs inside requireConsoleAdmin) deletes up to 20 expired job and
// resume-state keys first. A sweep failure is logged and never fails the request; a slow sweep is not waited for past 2 s.
export const withSweep = (h) => async (req, ctx, deps) => {
  const sweep = sweepExpired(deps.stores.jobs, deps.nowMs()).catch((err) => { console.error(`[console] sweep failed: ${err?.name ?? "Error"}`); });
  let timer;
  await Promise.race([sweep, new Promise((resolve) => { timer = setTimeout(resolve, SWEEP_WAIT_MS); })]);
  clearTimeout(timer);
  return h(req, ctx, deps);
};

// Bind a handler to the live dependencies: the shape the guard wraps.
export const bind = (h) => (req, ctx) => withSweep(h)(req, ctx, liveDeps());
