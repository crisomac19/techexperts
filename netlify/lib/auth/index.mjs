// The one import for functions: `import { requireUser, requireConsoleAdmin, publicRoute, requireMachine, guardInfo } from "../lib/auth/index.mjs"`.
// Real @supabase/supabase-js, the live process.env read on every request, no injection point.
import { createClient } from "@supabase/supabase-js";
import { createGuard, guardInfo, isGuarded } from "./guard-core.mjs";

const guard = createGuard({ env: process.env, createClient, log: (m) => console.warn(`[auth] ${m}`) });
export const { requireUser, requireConsoleAdmin, publicRoute, requireMachine } = guard;
export { guardInfo, isGuarded };
