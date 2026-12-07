// POST /api/console/run : validates the request, then starts the background worker.
// Shape per Netlify docs: default export (Request, Context) -> Response, plus `config`.
// File location in the real repo (Option A): netlify/functions-console/run.mjs. The default export is the guard wrapper's return value
// (the canonical form, Vera F7a): `export default requireConsoleAdmin(handler)`. The handler never runs unless the guard passes.
export const config = {
  path: "/api/console/run",
  method: "POST",
};

const REQUIRED_ENV = ["ANTHROPIC_API_KEY", "CONSOLE_GITHUB_TOKEN", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]; // no password or session secret, no Supabase secret key
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

// Real one: import { requireConsoleAdmin } from "../lib/auth/guard.mjs" (function-auth-guard): 404 gate (host, CONSOLE_ENABLED), Origin, Bearer
// token, aal2, role from profiles, 12 h limit, session-liveness RPC; it answers 404, 401 or 403 itself. This stand-in denies everything, so the
// example fails closed when the real guard is not wired.
const requireConsoleAdmin = (h, _opts) => async (_req, _ctx) => new Response('{"error":"unauthorized"}', { status: 401 });

// Injected so tests can run without Netlify; production uses the defaults.
export const deps = {
  env: process.env,
  startBackground: async (url, body) => fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
};

export async function handler(req, _context) {
  const missing = REQUIRED_ENV.filter((k) => !deps.env[k]);
  if (missing.length) {
    console.error(`console-run: missing env vars: ${missing.join(", ")}`); // names only, never values
    return json(500, { error: "Console is not configured." });
  }
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Send JSON." }); }
  const task = typeof body?.task === "string" ? body.task.trim() : "";
  if (!task || task.length > 4000) return json(400, { error: "Describe the task in 1 to 4000 characters." });

  const runId = crypto.randomUUID(); // the server picks the Blobs key, never the client
  const res = await deps.startBackground(new URL("/api/console/worker", deps.env.URL ?? req.url).href, { runId, task });
  if (res.status !== 202) return json(502, { error: "Could not start the run." });
  return json(202, { runId, poll: `/api/console/runs/${runId}` });
}

export default requireConsoleAdmin(handler);
