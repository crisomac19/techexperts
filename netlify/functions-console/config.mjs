// GET /api/console/config: the one public console route (docs/04-agent-console.md section 2.1; docs/api/console.md section 1).
// The guard wrapper checks the canonical host and CONSOLE_ENABLED (404) and Sec-Fetch-Site before this runs.
import { publicRoute } from "../lib/auth/index.mjs";
import { supabaseUrl } from "../lib/auth/dev-override.mjs";
import { configHandler } from "../lib/console/config-route.mjs";

export default publicRoute((req) => configHandler(req, { supabaseUrl, env: process.env }), { console: true });
export const config = { path: "/api/console/config", method: ["GET"] };
