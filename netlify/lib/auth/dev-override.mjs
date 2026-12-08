// Dev-only base-URL overrides (block F dev rules). The only names allowed are DEV_ANTHROPIC_BASE_URL, DEV_GITHUB_API_URL and DEV_SUPABASE_URL.
// A value is used only when CONTEXT === "dev" AND its host is exactly 127.0.0.1 or localhost (no user info, no query, no fragment).
// Otherwise undefined, with one log line that never contains the value. Unset variable: undefined, no log.
const NAMES = new Set(["DEV_ANTHROPIC_BASE_URL", "DEV_GITHUB_API_URL", "DEV_SUPABASE_URL"]);
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

function loopbackUrl(value) {
  let u;
  try { u = new URL(String(value).trim()); } catch { return undefined; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
  if (!LOOPBACK.has(u.hostname) || u.username || u.password || u.search || u.hash) return undefined;
  return u.href.replace(/\/+$/, "");
}

export function devBaseUrl(name, { env = process.env, log = (m) => console.warn(m) } = {}) {
  if (!NAMES.has(name)) { log("dev override refused: unknown name"); return undefined; }
  const raw = env[name];
  if (raw === undefined || raw === "") return undefined;
  const ok = env.CONTEXT === "dev" ? loopbackUrl(raw) : undefined;
  if (ok === undefined) log(`dev override ignored: ${name} (needs CONTEXT=dev and a 127.0.0.1 or localhost host)`);
  return ok;
}

// The guard's rule for SUPABASE_URL: https always; plain http only in CONTEXT=dev and only for 127.0.0.1 or localhost (Quinn's mock).
export function supabaseUrlOk(url, env = process.env) {
  if (typeof url !== "string" || url === "") return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol === "https:") return true;
  return env.CONTEXT === "dev" && u.protocol === "http:" && LOOPBACK.has(u.hostname);
}
