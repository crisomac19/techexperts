// Handler for GET /api/console/config (publicRoute, console: true). Exactly { supabaseUrl, publishableKey }; nothing else is read.
import { json, methodNotAllowed, serverError } from "./respond.mjs";

export function configHandler(req, { supabaseUrl, env }) {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const url = supabaseUrl(); // https, or http only on loopback in CONTEXT=dev (ADR 0003 section 2)
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || typeof key !== "string" || key.startsWith("sb_secret_") || !key.startsWith("sb_publishable_")) {
    console.error("[console] config route not configured: SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY"); // names only
    return serverError();
  }
  return json({ supabaseUrl: url, publishableKey: key });
}
