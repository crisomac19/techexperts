// Gets the public settings (Supabase URL and publishable key) from GET /api/public-config, remembers the last good copy,
// and uses that copy only when the phone is offline. Both values are public by design (docs/api/auth.md section 7).
// If the settings can't be loaded, the caller shows N1 "Hearthlist can't start" (flow spec app-shell.md section 4).
import { validateConfig } from "../auth/index.js";

const KEY = "hl.config";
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
  try { return validateConfig(json, location.hostname); } catch { throw new StartError("bad_answer", res.status); }
}

function readSaved() {
  try { const raw = localStorage.getItem(KEY); return raw ? validateConfig(JSON.parse(raw), location.hostname) : null; } catch { return null; }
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
