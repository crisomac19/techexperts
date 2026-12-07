// POST /api/console/run : validates the request, then starts the background worker.
// Shape per Netlify docs: default export (Request, Context) -> Response, plus `config`.
export const config = {
  path: "/api/console/run",
  method: "POST",
};

const REQUIRED_ENV = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "CONSOLE_SESSION_SECRET"];
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

// Injected so tests can run without Netlify; production uses the defaults.
export const deps = {
  env: process.env,
  checkSession: async (_req) => false, // real one: security-expert example 02
  startBackground: async (url, body) => fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
};

export default async (req, context) => {
  const missing = REQUIRED_ENV.filter((k) => !deps.env[k]);
  if (missing.length) {
    console.error(`console-run: missing env vars: ${missing.join(", ")}`); // names only, never values
    return json(500, { error: "Console is not configured." });
  }
  if (!(await deps.checkSession(req))) return json(401, { error: "Please sign in again." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Send JSON." }); }
  const task = typeof body?.task === "string" ? body.task.trim() : "";
  if (!task || task.length > 4000) return json(400, { error: "Describe the task in 1 to 4000 characters." });

  const runId = crypto.randomUUID(); // the server picks the Blobs key, never the client
  const res = await deps.startBackground(new URL("/api/console/worker", deps.env.URL ?? req.url).href, { runId, task });
  if (res.status !== 202) return json(502, { error: "Could not start the run." });
  return json(202, { runId, poll: `/api/console/runs/${runId}` });
};
