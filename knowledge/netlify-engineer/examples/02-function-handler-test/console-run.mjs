// POST /api/console/run : validates the request, then starts the background worker.
// Shape per Netlify docs: default export (Request, Context) -> Response, plus `config`.
export const config = {
  path: "/api/console/run",
  method: "POST",
};

const REQUIRED_ENV = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]; // no password or session secret, no Supabase secret key
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

// Injected so tests can run without Netlify; production uses the defaults.
export const deps = {
  env: process.env,
  // real one: requireConsoleAdmin(req, { approve }) from netlify/lib/auth (function-auth-guard): Bearer token, role from profiles,
  // aal2, 12 h limit, session-liveness RPC. Returns null to continue, or the 401/403 Response to send.
  checkAdmin: async (_req) => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
  startBackground: async (url, body) => fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
};

export default async (req, context) => {
  const missing = REQUIRED_ENV.filter((k) => !deps.env[k]);
  if (missing.length) {
    console.error(`console-run: missing env vars: ${missing.join(", ")}`); // names only, never values
    return json(500, { error: "Console is not configured." });
  }
  const denied = await deps.checkAdmin(req);
  if (denied) return json(denied.status, { error: denied.status === 401 ? "Please sign in again." : "Not available." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Send JSON." }); }
  const task = typeof body?.task === "string" ? body.task.trim() : "";
  if (!task || task.length > 4000) return json(400, { error: "Describe the task in 1 to 4000 characters." });

  const runId = crypto.randomUUID(); // the server picks the Blobs key, never the client
  const res = await deps.startBackground(new URL("/api/console/worker", deps.env.URL ?? req.url).href, { runId, task });
  if (res.status !== 202) return json(502, { error: "Could not start the run." });
  return json(202, { runId, poll: `/api/console/runs/${runId}` });
};
