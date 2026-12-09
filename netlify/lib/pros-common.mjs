// Shared request flow for /api/pros/search and /api/pros/saved (ADR 0006 section 2). The functions stay thin; this file holds:
// method check, kill switch (PROS_ENABLED), "not configured" check (GOOGLE_MAPS_API_KEY), body validation, the _begin RPC as the caller
// (guard's `db`: publishable key plus the caller's bearer token, never a secret key), the Google call, error mapping and one log line.
// The ZIP and the place ID come ONLY from the RPC result. Logging never holds a ZIP, details text, query, place ID, business data, user id or household id.
import { randomUUID } from "node:crypto";
import { STATUS_FOR, PlacesError, isPlaceId, TRADE_KEYS } from "./places.mjs";

export const MAX_BODY_BYTES = 1024;
export const RPC_TIMEOUT_MS = 5000;
export const MAX_DETAILS_CHARS = 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DETAILS_RE = /^[\p{L}\p{N} '\-&,.]*$/u;
const ZIP_RE = /^[0-9]{5}$/;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };
export const jsonResponse = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });

// ---- input validation (before any RPC or Google call). Unknown fields, including `zip`, are ignored. ----
export function validateChoreId(v) {
  return typeof v === "string" && UUID_RE.test(v) ? v : null;
}

// NFC, trim, collapse runs of spaces; letters, digits, spaces and ' - & , . only; 0 to 60 characters. Returns a string, or null when refused.
export function normalizeDetails(v) {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  const s = v.normalize("NFC").replace(/ {2,}/g, " ").trim();
  if (s.length > MAX_DETAILS_CHARS || !DETAILS_RE.test(s)) return null;
  return s;
}

export function validateSearchInput(body) {
  const chore_id = validateChoreId(body.chore_id);
  const trade = typeof body.trade === "string" && TRADE_KEYS.includes(body.trade) ? body.trade : null;
  const details = normalizeDetails(body.details);
  if (!chore_id || !trade || details === null) return null;
  return { chore_id, trade, details };
}

export function validateSavedInput(body) {
  const chore_id = validateChoreId(body.chore_id);
  return chore_id ? { chore_id } : null;
}

export async function readBody(req) {
  let raw;
  try { raw = await req.text(); } catch { return null; }
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return null;
  try {
    const body = JSON.parse(raw);
    return body !== null && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

// ---- RPC failure mapping. The _begin RPCs RETURN { ok: false, error } so their attempt row commits; a raised error is mapped too. ----
export function retrySeconds(v) {
  const n = Math.ceil(Number(v));
  return Number.isFinite(n) ? Math.min(86400, Math.max(1, n)) : 60;
}

const RETURNED = {
  not_found: [404, "not_found"],
  bad_state: [409, "bad_state"],
  zip_missing: [409, "zip_missing"],
};
const RAISED = { not_found: 404, not_allowed: 403, bad_state: 409, bad_input: 400, not_authenticated: 401 };

function fromRpcResult(data) {
  if (data && typeof data === "object" && data.ok === false) {
    if (data.error === "rate_limited") {
      const s = retrySeconds(data.retry_after_seconds);
      return { status: 429, body: { error: "rate_limited", retry_after_seconds: s }, headers: { "Retry-After": String(s) }, reason: "rate_limited" };
    }
    const hit = RETURNED[data.error];
    if (hit) return { status: hit[0], body: { error: hit[1] }, reason: hit[1] };
  }
  return null;
}

export function fromRpcError(error) {
  const status = RAISED[String(error?.message ?? "")];
  if (status === 401) return { status, body: { error: "unauthorized" }, reason: "rpc_raised" };
  if (status === 403) return { status, body: { error: "forbidden" }, reason: "rpc_raised" };
  if (status) return { status, body: { error: status === 404 ? "not_found" : status === 409 ? "bad_state" : "bad_input" }, reason: "rpc_raised" };
  const missing = error?.code === "PGRST202" || error?.code === "42P01"; // migration not run on this project
  return { status: 500, body: { error: "server_error" }, reason: missing ? "rpc_not_deployed" : "rpc_error" };
}

// One log line per request. Whitelisted fields only; a caller cannot add a ZIP, place ID, name, user id or household id by accident.
function logLine({ fn, rid, status, ms, googleHttp, googleStatus, results, reason }) {
  const line = { fn, rid, status, ms };
  if (googleHttp !== undefined) line.google_http = googleHttp;
  if (googleStatus !== undefined) line.google_status = googleStatus;
  if (results !== undefined) line.results = results;
  if (reason !== undefined) line.reason = reason;
  (status >= 500 ? console.error : console.log)(JSON.stringify(line));
}

/**
 * spec = {
 *   fn: "pros-search" | "pros-saved",
 *   validate(body) -> input | null,
 *   rpc: "pro_search_begin" | "pro_details_begin",
 *   resultKey: "zip" | "place_id", okValue(value) -> boolean   // what the RPC must return on ok:true
 *   google({ apiKey, value, input }) -> Promise<payload>        // throws PlacesError
 *   respond(payload) -> { body, count }
 * }
 */
export async function handleProsRequest(req, ctx, spec) {
  const started = Date.now();
  const rid = ctx?.requestId ?? randomUUID();
  const done = (status, body, { headers, ...log } = {}) => {
    logLine({ fn: spec.fn, rid, status, ms: Date.now() - started, ...log });
    return jsonResponse(status, body, headers);
  };

  if (req.method !== "POST") return done(405, { error: "method_not_allowed" }, { headers: { Allow: "POST" } });

  // Kill switch: only the exact value "false" turns the feature off; unset means on. No RPC, no Google call.
  if (process.env.PROS_ENABLED === "false") return done(503, { error: "unavailable" }, { reason: "disabled" });

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (typeof apiKey !== "string" || apiKey === "") {
    console.error("pros: GOOGLE_MAPS_API_KEY is not set in the Netlify environment."); // name only, never a value
    return done(500, { error: "server_error", reason: "not_configured" }, { reason: "not_configured" });
  }

  const raw = await readBody(req);
  const input = raw ? spec.validate(raw) : null;
  if (!input) return done(400, { error: "bad_input" }, { reason: "bad_input" });

  const db = ctx?.db;
  if (!db || typeof db.rpc !== "function") return done(500, { error: "server_error" }, { reason: "no_db" });

  // The ZIP or the place ID comes from the database, never from the request.
  let rpc;
  try {
    rpc = await db.rpc(spec.rpc, { p_chore_id: input.chore_id }).abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS));
  } catch {
    return done(500, { error: "server_error" }, { reason: "rpc_failed" });
  }
  if (rpc.error) {
    const f = fromRpcError(rpc.error);
    return done(f.status, f.body, { reason: f.reason });
  }
  const refused = fromRpcResult(rpc.data);
  if (refused) return done(refused.status, refused.body, { headers: refused.headers, reason: refused.reason });
  const value = rpc.data?.ok === true ? rpc.data[spec.resultKey] : undefined;
  if (!spec.okValue(value)) return done(500, { error: "server_error" }, { reason: "rpc_bad_shape" });

  try {
    const payload = await spec.google({ apiKey, value, input });
    const { body, count } = spec.respond(payload);
    return done(200, body, { results: count });
  } catch (err) {
    if (err instanceof PlacesError) {
      const status = STATUS_FOR[err.code] ?? 502;
      const body = { error: err.code };
      return done(status, body, { googleHttp: err.googleHttp, googleStatus: err.googleStatus, reason: err.reason ?? err.code });
    }
    return done(502, { error: "upstream_error" }, { reason: "unexpected" }); // never log err.message: it may carry the query
  }
}

export const zipOk = (v) => typeof v === "string" && ZIP_RE.test(v);
export const placeIdOk = isPlaceId;
