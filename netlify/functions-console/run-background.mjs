// POST /api/console/run: background run, up to 15 min; Netlify answers 202 before this runs, so the guard repeats inside it
// (docs/api/console.md section 4). Background by file name suffix and by config.
import { requireConsoleAdmin } from "../lib/auth/index.mjs";
import { bind } from "../lib/console/deps.mjs";
import { handleRun } from "../lib/console/handlers.mjs";

export default requireConsoleAdmin(bind(handleRun));
// Platform rate rule 1 of 2 on the console site.
export const config = { path: "/api/console/run", background: true, rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] } };
