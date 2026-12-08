// GET /api/console/proposals and GET /api/console/proposals/:id (docs/api/console.md sections 5 and 6).
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleProposals } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleProposals));
export const config = { path: ["/api/console/proposals", "/api/console/proposals/:id"] };
