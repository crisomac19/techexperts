// POST /api/console/proposals/:id/approve (docs/api/console.md section 7). Fresh TOTP and one getUser in the guard.
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleApprove } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleApprove), { approve: true });
export const config = { path: "/api/console/proposals/:id/approve" };
