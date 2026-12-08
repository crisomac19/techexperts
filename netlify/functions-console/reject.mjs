// POST /api/console/proposals/:id/reject (docs/api/console.md section 8).
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleReject } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleReject));
export const config = { path: "/api/console/proposals/:id/reject" };
