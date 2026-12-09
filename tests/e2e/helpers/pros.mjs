// Find pros nearby (ADR 0006): setup over HTTP (no browser) and the two function calls, for the API-level specs, plus the invented fixtures.
// The function runs for real under `netlify dev`; Google is the Places mock (tests/mocks/google-places.mjs), Supabase the SQL-backed mock.
import crypto from "node:crypto";
import { MOCK, seed, ORIGIN } from "./env.mjs";
import { placesRequests } from "./mock.mjs";

export { placesRequests };
export const MIXED_IDS = ["ChIJmixed_01", "ChIJmixed_02", "ChIJmixed_03", "ChIJmixed_04", "ChIJmixed_06", "ChIJmixed_08", "ChIJmixed_09", "ChIJmixed_10"]; // what reaches the screen from the default set (the closed place and the foreign maps link are dropped)
export const CLEAN_IDS = Array.from({ length: 10 }, (_, i) => `ChIJclean-${String(i + 1).padStart(2, "0")}`);

const json = (r) => r.json();
const ctl = (p, body) => fetch(`${MOCK.supabase}/__mock${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

/** A confirmed user signed in over HTTP: { id, email, token, password }. */
export async function person(label) {
  const email = `${label}-${crypto.randomBytes(3).toString("hex")}@hearthlist.test`;
  const made = await json(await ctl("/users", { email }));
  const s = seed();
  const r = await fetch(`${MOCK.supabase}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json", apikey: s.publishableKey }, body: JSON.stringify({ email, password: s.password }) });
  if (!r.ok) throw new Error(`mock sign-in failed: ${r.status}`);
  const t = await r.json();
  return { id: made.id ?? t.user.id, email, token: t.access_token, password: s.password };
}

/** PostgREST RPC as the person (their token and the publishable key, so RLS and the RPC's own checks apply). Returns { status, body }. */
export async function rpc(who, name, args = {}) {
  const r = await fetch(`${MOCK.supabase}/rest/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json", apikey: seed().publishableKey, authorization: `Bearer ${who.token}` }, body: JSON.stringify(args) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
export const mustRpc = async (who, name, args) => { const r = await rpc(who, name, args); if (r.status >= 300) throw new Error(`${name} failed: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };

/** Read a table or view as the person. */
export async function select(who, table, query = "") {
  const r = await fetch(`${MOCK.supabase}/rest/v1/${table}?${query}`, { headers: { apikey: seed().publishableKey, authorization: `Bearer ${who.token}` } });
  return { status: r.status, body: await r.json() };
}

/**
 * A household of two (owner "sam", member "alex"), with a ZIP unless `zip: null`, and a job. `status: "needs_pro"` (default) marks it.
 * Returns { sam, alex, hid, cid }.
 */
export async function household({ zip = "94110", status = "needs_pro", category = "plumbing", title = "Fix the dripping faucet" } = {}) {
  const sam = await person("sam"), alex = await person("alex");
  const h = await mustRpc(sam, "create_household", { p_name: "Our home", p_timezone: "America/Los_Angeles", p_display_name: "Sam" });
  const hid = (await select(sam, "my_household", "select=household_id")).body[0].household_id;
  void h;
  const invite = await mustRpc(sam, "create_invite", { p_household_id: hid });
  const code = Array.isArray(invite) ? invite[0].code : invite.code;
  await mustRpc(alex, "redeem_invite", { p_code: code, p_display_name: "Alex" });
  if (zip) await mustRpc(sam, "set_household_zip", { p_household_id: hid, p_zip: zip });
  const chore = await mustRpc(sam, "create_chore", { p_household_id: hid, p_title: title, p_category: category });
  const cid = Array.isArray(chore) ? chore[0].id : chore.id;
  if (status === "needs_pro") await mustRpc(sam, "mark_needs_pro", { p_id: cid });
  return { sam, alex, hid, cid };
}

/** The two function calls, as the browser makes them: same origin, JSON, bearer token. Returns { status, headers, body }. */
async function call(path, who, body, { origin = ORIGIN, method = "POST" } = {}) {
  const r = await fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${who.token}`, ...(origin ? { origin } : {}) }, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const text = await r.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: r.status, headers: r.headers, body: parsed };
}
export const proSearch = (who, body, opts) => call("/api/pros/search", who, body, opts);
export const proSaved = (who, body, opts) => call("/api/pros/saved", who, body, opts);

/** Every place-ish thing a stored value might carry: used by the "no Google data on the device or in the database" scans. */
export const GOOGLE_WORDS = /Example (Plumbing|Electric|Roofing|Services)|555-01\d\d|example\.test|maps\.google\.com|source\.example/;
