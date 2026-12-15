// Gets the public settings (Supabase URL and publishable key) from GET /api/public-config, remembers the last good copy,
// and uses that copy only when the phone is offline. Both values are public by design (docs/api/auth.md section 7).
// If the settings can't be loaded, the caller shows N1 "Hearthlist can't start" (flow spec app-shell.md section 4).
import { validateConfig } from "../auth/index.js";

const KEY = "hl.config";
const PUSH_KEY = "hl.config.push"; // the OneSignal app ID, kept apart because the auth module's validateConfig accepts exactly two fields
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let appId = null;
let serverSaysOff = false;
let askTim = false;

/** Ask Tim is on only when the config said askTimEnabled: true. Missing, offline with nothing saved, or any other value reads as off (ADR 0008). */
export const getAskTimEnabled = () => askTim;

/** The public OneSignal app ID, or null when job notifications are not live (feature off, not configured, or not known yet). */
export const getOnesignalAppId = () => appId;
/** True only when a successful /api/public-config answer in this page load had onesignalAppId exactly null (N9-6). Not true offline, not from the saved copy. */
export const onesignalSwitchedOff = () => serverSaysOff;
const cleanAppId = (v) => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null);
// Splits /api/public-config into what the auth module validates (unchanged) and the app ID (ADR 0007 section 5: a UUID or null).
function splitConfig(json) {
  if (!json || typeof json !== "object" || Array.isArray(json) || !("onesignalAppId" in json)) return { base: json, id: null };
  const { onesignalAppId, ...base } = json;
  return { base, id: cleanAppId(onesignalAppId) };
}
const TIMEOUT_MS = 15000;

export class StartError extends Error {
  constructor(kind, status) { super(kind); this.kind = kind; this.status = status; } // kind: "no_answer" | "bad_answer" | "offline"
}

const timeoutSignal = () => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined);

async function fetchConfig() {
  let res;
  try {
    res = await fetch("/api/public-config", { method: "GET", cache: "no-store", credentials: "omit", headers: { accept: "application/json" }, signal: timeoutSignal() });
  } catch { throw new StartError("no_answer"); }
  if (!res.ok) throw new StartError("bad_answer", res.status);
  let json;
  try { json = await res.json(); } catch { throw new StartError("bad_answer", res.status); }
  const { base, id } = splitConfig(json);
  let cfg;
  try { cfg = validateConfig(base, location.hostname); } catch { throw new StartError("bad_answer", res.status); }
  appId = id;
  askTim = cfg.askTimEnabled === true;
  serverSaysOff = json.onesignalAppId === null;
  try { if (id) localStorage.setItem(PUSH_KEY, id); else localStorage.removeItem(PUSH_KEY); } catch { /* blocked */ }
  return cfg;
}

function readSaved() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const cfg = validateConfig(JSON.parse(raw), location.hostname);
    appId = cleanAppId(localStorage.getItem(PUSH_KEY));
    askTim = cfg.askTimEnabled === true; // offline: the last answer we got
    return cfg;
  } catch { return null; }
}

export async function resolveConfig() {
  try {
    const cfg = await fetchConfig();
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage blocked: fine, we just can't start offline */ }
    return cfg;
  } catch (err) {
    if (navigator.onLine === false) {
      const saved = readSaved();
      if (saved) return saved;
      throw new StartError("offline");
    }
    throw err;
  }
}
