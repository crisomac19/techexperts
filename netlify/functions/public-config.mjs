// GET /api/public-config (AU-11): the Supabase project URL and publishable key for the static app, plus (ADR 0007 section 5) the OneSignal App ID and (ADR 0008 section 6) the Ask Tim switch.
// All values are public by design. Public route: no token. The URL comes only from supabaseUrl() (ADR 0003 section 2),
// the key only from SUPABASE_PUBLISHABLE_KEY. `onesignalAppId` is ONESIGNAL_APP_ID when it is a UUID and NOTIFY_ENABLED is not "false", else null.
// `askTimEnabled` is true only when ASK_TIM_ENABLED is exactly "true" (it reads the switch, never ANTHROPIC_API_KEY).
// Those five env vars are the only ones read here. Never returns anything but these four fields.
import { publicRoute, PUBLISHABLE_KEY_RE } from "../lib/auth/index.mjs";
import { supabaseUrl } from "../lib/auth/dev-override.mjs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });

async function handler(req) {
  if (req.method !== "GET") return json(405, { error: "method_not_allowed" }, { Allow: "GET" });

  const url = supabaseUrl(); // https, or http only under CONTEXT=dev on loopback; else undefined
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url) {
    console.error("public-config: SUPABASE_URL is missing or not allowed."); // names only, never values
    return json(500, { error: "server_error" });
  }
  if (typeof key !== "string" || !PUBLISHABLE_KEY_RE.test(key)) { // one key-shape rule, shared with the guard; rejects sb_secret_ and eyJ too
    console.error("public-config: SUPABASE_PUBLISHABLE_KEY is missing or is not a sb_publishable_ key.");
    return json(500, { error: "server_error" });
  }
  // The OneSignal App ID is public (it is in every page that loads the SDK). A bad or missing value, or the kill switch, gives null: the app then offers no notifications.
  const appId = process.env.ONESIGNAL_APP_ID;
  const onesignalAppId = process.env.NOTIFY_ENABLED !== "false" && typeof appId === "string" && UUID_RE.test(appId) ? appId : null;
  const askTimEnabled = process.env.ASK_TIM_ENABLED === "true";
  return json(200, { supabaseUrl: url, publishableKey: key, onesignalAppId, askTimEnabled });
}

export default publicRoute(handler);

export const config = {
  path: "/api/public-config",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
