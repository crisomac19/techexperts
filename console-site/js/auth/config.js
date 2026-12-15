// The Supabase URL and publishable key come from GET /api/public-config (Rafa). Both are public by design. The base shape is { supabaseUrl, publishableKey };
// `askTimEnabled` (a boolean, ADR 0008) may be added as a fourth key and is exposed as a boolean (false when the server doesn't send it, e.g. during a rollout).
// `onesignalAppId` is split off by site/app/js/core/config.mjs before this runs, so it is still refused here.
// This module refuses anything that is not that shape: a secret key, a legacy JWT-style key, or an http URL (except loopback when the page itself is on loopback).
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

export function validateConfig(cfg, pageHostname) {
  const keys = cfg && typeof cfg === "object" && !Array.isArray(cfg) ? Object.keys(cfg).filter((k) => k !== "askTimEnabled").sort().join(",") : "";
  if (keys !== "publishableKey,supabaseUrl") throw new Error("config_invalid");
  const { supabaseUrl, publishableKey } = cfg;
  if ("askTimEnabled" in cfg && typeof cfg.askTimEnabled !== "boolean") throw new Error("config_invalid"); // exactly true or false: no "true", no 1, no null
  if (typeof supabaseUrl !== "string" || typeof publishableKey !== "string") throw new Error("config_invalid");
  let u;
  try { u = new URL(supabaseUrl); } catch { throw new Error("config_invalid"); }
  const devLoopback = u.protocol === "http:" && LOOPBACK.has(u.hostname) && LOOPBACK.has(pageHostname);
  if (u.protocol !== "https:" && !devLoopback) throw new Error("config_invalid");
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) throw new Error("config_invalid"); // refuses secret keys, legacy keys and anything else
  return { supabaseUrl: u.origin, publishableKey, askTimEnabled: cfg.askTimEnabled === true };
}

export async function loadPublicConfig({ fetchImpl = globalThis.fetch, pageHostname = globalThis.location?.hostname, path = "/api/public-config" } = {}) {
  let res;
  try { res = await fetchImpl(path, { method: "GET", cache: "no-store", credentials: "omit", headers: { accept: "application/json" } }); }
  catch { throw new Error("config_failed"); } // offline or unreachable: worth a retry
  if (res.status === 404) throw new Error("config_unavailable"); // the route is off (console disabled, wrong host): "this page isn't available"
  if (!res.ok) throw new Error("config_failed");
  let json;
  try { json = await res.json(); } catch { throw new Error("config_invalid"); }
  return validateConfig(json, pageHostname);
}
