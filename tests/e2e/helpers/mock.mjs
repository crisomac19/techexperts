// Talking to the mock control endpoints, and signing in to the mock Supabase over plain HTTP for setup.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MOCK, seed, SITE, SCRATCH } from "./env.mjs";
import { totp } from "../../mocks/lib/totp.mjs";

const j = async (r) => (r.headers.get("content-type")?.includes("json") ? r.json() : r.text());
const post = (base, p, body) => fetch(`${base}/__mock${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).then(j);
const get = (base, p) => fetch(`${base}/__mock${p}`).then(j);

export async function resetMocks() {
  await Promise.all([post(MOCK.supabase, "/reset"), post(MOCK.anthropic, "/reset"), post(MOCK.github, "/reset"), post(MOCK.places, "/reset"), post(MOCK.onesignal, "/reset")]);
  clearConsoleBlobs();
}
/**
 * The console keeps proposals, jobs and the hourly Approve counter in the local Blobs store of the runner's scratch copy.
 * Leftovers break "Nothing waiting", the Proposals (n) count and the 10-Approve-per-hour budget, so every reset empties them.
 * The audit store is left alone (it is append-only). The server reads these files on demand, so deleting them is safe while it runs.
 */
export function clearConsoleBlobs() {
  if (SITE !== "console") return;
  const root = path.join(SCRATCH, "local-console", ".netlify", "blobs-serve", "entries", "unlinked");
  for (const store of ["console-proposals", "console-jobs", "console-counters"]) fs.rmSync(path.join(root, `site:${store}`), { recursive: true, force: true });
}
export const emailsFor = (to) => get(MOCK.supabase, `/emails?to=${encodeURIComponent(to)}`);
export const mint = (body) => post(MOCK.supabase, "/mint", body);
export const setRole = (id, role) => post(MOCK.supabase, `/profiles/${id}`, { role });
export const expireSession = (id) => post(MOCK.supabase, `/sessions/${id}/expire`); // not_after in the past (session time-box)
export const killSession = (id) => post(MOCK.supabase, `/sessions/${id}/kill`);
export const supabaseRequests = () => get(MOCK.supabase, "/requests");
export const anthropicRequests = () => get(MOCK.anthropic, "/requests");
export const scriptAnthropic = (body) => post(MOCK.anthropic, "/script", body);
// Google Places mock (ADR 0006 section 7)
export const placesRequests = () => get(MOCK.places, "/requests");
export const scriptPlaces = (body) => post(MOCK.places, "/script", body); // { mode: "429"|"403"|"500"|"timeout"|"badjson"|null, times?, only?, delayMs? }
export const placesFixtures = (set) => post(MOCK.places, "/fixtures", { set }); // "mixed" | "clean10" | "one" | "none"
export const placesGone = (ids) => post(MOCK.places, "/gone", { ids });
// OneSignal mock (ADR 0007 section 9)
export const onesignalRequests = () => get(MOCK.onesignal, "/requests");
export const onesignalDeliveries = () => get(MOCK.onesignal, "/deliveries");
export const scriptOnesignal = (body) => post(MOCK.onesignal, "/script", body); // { mode: "no_subscribers"|"invalid_aliases"|"400"|"401"|"403"|"429"|"500"|"badjson"|"delay"|null, times?, delayMs? }
export const githubCommits = () => get(MOCK.github, "/commits");
export const githubRequests = () => get(MOCK.github, "/requests");
export const moveMain = (p, content) => post(MOCK.github, "/move-main", { path: p, content });

/** A TOTP code for the seed secret; `steps` shifts by whole 30 s steps (the mock accepts one step of skew). */
export const code = (secret = seed().totpSecret, steps = 0) => totp(secret, Date.now() + steps * 30_000);
export const nowSec = () => Math.floor(Date.now() / 1000);

/** Password sign-in over HTTP (no browser). Returns {access_token, refresh_token, user}. */
export async function apiSignIn(who) {
  const s = seed();
  const r = await fetch(`${MOCK.supabase}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { "content-type": "application/json", apikey: s.publishableKey },
    body: JSON.stringify({ email: s.users[who].email, password: s.password }),
  });
  if (!r.ok) throw new Error(`mock sign-in failed for ${who}: ${r.status}`);
  return r.json();
}

/** Give a seeded user a verified TOTP factor, over HTTP. Returns the factor id. */
export async function enrolFactor(who) {
  const s = seed();
  const sess = await apiSignIn(who);
  const h = { "content-type": "application/json", apikey: s.publishableKey, authorization: `Bearer ${sess.access_token}` };
  const f = await (await fetch(`${MOCK.supabase}/auth/v1/factors`, { method: "POST", headers: h, body: JSON.stringify({ factor_type: "totp", friendly_name: "setup" }) })).json();
  const ch = await (await fetch(`${MOCK.supabase}/auth/v1/factors/${f.id}/challenge`, { method: "POST", headers: h, body: "{}" })).json();
  const v = await fetch(`${MOCK.supabase}/auth/v1/factors/${f.id}/verify`, { method: "POST", headers: h, body: JSON.stringify({ challenge_id: ch.id, code: code(f.totp.secret) }) });
  if (!v.ok) throw new Error(`enrol failed: ${v.status}`);
  return f.id;
}

/** A console-admin token for direct API calls. Overrides let a test age or spoil it. */
export async function adminToken(overrides = {}) {
  const t = nowSec();
  const m = await mint({
    user: "admin", aal: "aal2",
    amr: [{ method: "totp", timestamp: t }, { method: "password", timestamp: t - 30 }],
    ...overrides,
  });
  return m.access_token;
}

export const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

/** Same-origin headers a real console page sends. */
export const consoleHeaders = (token, extra = {}) => ({
  authorization: `Bearer ${token}`, "content-type": "application/json", origin: "http://localhost:8888", "sec-fetch-site": "same-origin", ...extra,
});
