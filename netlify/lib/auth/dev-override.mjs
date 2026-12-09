// Dev-only base-URL overrides and the one reader of SUPABASE_URL (ADR 0003 sections 2 and 3; block F dev rules).
// devBaseUrl(name): only DEV_ANTHROPIC_BASE_URL, DEV_GITHUB_API_URL, DEV_GOOGLE_PLACES_URL (ADR 0006 section 2) and DEV_ONESIGNAL_URL (ADR 0007, D34) exist; any other name throws a TypeError. The value is returned only when
// BOTH gates pass: CONTEXT === "dev" and new URL(value).hostname is exactly 127.0.0.1 or localhost (protocol http or https, trailing slash removed).
// Otherwise undefined, plus one log line (name and reason, never the value) at most once per name per instance.
// supabaseUrl(): SUPABASE_URL when it is https, or http under the same double gate; else undefined and the caller answers 500. There is no DEV_SUPABASE_URL.
export const DEV_NAMES = Object.freeze(["DEV_ANTHROPIC_BASE_URL", "DEV_GITHUB_API_URL", "DEV_GOOGLE_PLACES_URL", "DEV_ONESIGNAL_URL"]);
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

export function createDevOverride({ env = process.env, log = (m) => console.warn(`[auth] ${m}`) } = {}) {
  const logged = new Set();
  const once = (name, reason) => { if (!logged.has(name)) { logged.add(name); log(`${name} ignored: ${reason}`); } };
  const parse = (value) => { try { return new URL(String(value).trim()); } catch { return null; } };
  const loopback = (u) => LOOPBACK.has(u.hostname) && !u.username && !u.password && !u.search && !u.hash;
  const strip = (u) => u.href.replace(/\/+$/, "");

  function devBaseUrl(name) {
    if (!DEV_NAMES.includes(name)) throw new TypeError("devBaseUrl: unknown override name");
    const raw = env[name];
    if (raw === undefined || raw === "") return undefined;
    if (env.CONTEXT !== "dev") { once(name, "not dev"); return undefined; }
    const u = parse(raw);
    if (!u || (u.protocol !== "http:" && u.protocol !== "https:")) { once(name, "unparseable"); return undefined; }
    if (!loopback(u)) { once(name, "not loopback"); return undefined; }
    return strip(u);
  }

  function supabaseUrl() {
    const raw = env.SUPABASE_URL;
    if (typeof raw !== "string" || raw.trim() === "") { once("SUPABASE_URL", "not set"); return undefined; }
    const u = parse(raw);
    if (!u || u.username || u.password || u.search || u.hash || u.pathname.replace(/\/+$/, "") !== "") { once("SUPABASE_URL", "unparseable"); return undefined; }
    if (u.protocol === "https:") return u.origin;
    if (u.protocol === "http:") {
      if (env.CONTEXT !== "dev") { once("SUPABASE_URL", "http outside dev"); return undefined; }
      if (!loopback(u)) { once("SUPABASE_URL", "not loopback"); return undefined; }
      return u.origin;
    }
    once("SUPABASE_URL", "unparseable");
    return undefined;
  }
  return { devBaseUrl, supabaseUrl };
}

// What functions import: bound to the live process.env.
const live = createDevOverride();
export const devBaseUrl = live.devBaseUrl;
export const supabaseUrl = live.supabaseUrl;
