// Live dependencies for the console functions, created lazily once per function instance (importing touches nothing).
import { randomUUID } from "node:crypto";
import { devBaseUrl } from "../auth/dev-override.mjs";
import { createAgentSource } from "./agents.mjs";
import { liveStores } from "./stores.mjs";
import { makeClaudeClient } from "./claude.mjs";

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

// Bind a handler to the live dependencies: the shape the guard wraps.
export const bind = (h) => (req, ctx) => h(req, ctx, liveDeps());
