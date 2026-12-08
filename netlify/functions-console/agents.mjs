// GET /api/console/agents (docs/api/console.md section 2).
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleAgents } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleAgents));
export const config = { path: "/api/console/agents" };
