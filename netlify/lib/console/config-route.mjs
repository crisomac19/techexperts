// Handler for GET /api/console/config (publicRoute, console: true). Exactly { supabaseUrl, publishableKey }; nothing else is read.
import { PUBLISHABLE_KEY_RE } from "../auth/index.mjs"; // Iris P5-3: the one key-shape rule, shared with the guard and public-config
import { json, methodNotAllowed, serverError } from "./respond.mjs";

export function configHandler(req, { supabaseUrl, env }) {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const url = supabaseUrl(); // https, or http only on loopback in CONTEXT=dev (ADR 0003 section 2)
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || typeof key !== "string" || !PUBLISHABLE_KEY_RE.test(key)) { // sb_publishable_ only; sb_secret_, JWT-shaped or padded keys fail closed
    console.error("[console] config route not configured: SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY"); // names only
    return serverError();
  }
  return json({ supabaseUrl: url, publishableKey: key });
}
