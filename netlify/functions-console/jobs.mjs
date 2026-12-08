// GET /api/console/jobs/:id?after=n: poll a background run (docs/api/console.md section 4).
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleJob } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleJob));
export const config = { path: "/api/console/jobs/:id" };
