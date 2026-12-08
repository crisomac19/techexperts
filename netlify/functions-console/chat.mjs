// POST /api/console/chat: one streamed turn with one agent (docs/api/console.md section 3).
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleChat } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleChat));
// Platform rate rule 2 of 2 on the console site (docs/04-agent-console.md section 7.5).
export const config = { path: "/api/console/chat", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };
