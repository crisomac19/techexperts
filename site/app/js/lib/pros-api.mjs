// The two function calls for "Find pros nearby" (docs/api/pros.md). Same-origin POST with the member's access token as a Bearer token.
// Results are returned to the caller and kept in page memory only: nothing here writes to localStorage, sessionStorage, IndexedDB or a cache.
export const TIMEOUT_MS = 12000; // the function's worst case is 13 s server side; the person waits at most 12 s (flow spec 6.5)

export class ProsError extends Error {
  /** code: the function's `error`, or "network" / "timeout" / "unauthorized" for what happened before an answer. */
  constructor(code, { status = 0, reason, retryAfter } = {}) {
    super(code);
    this.name = "ProsError";
    this.code = code; this.status = status; this.reason = reason; this.retryAfter = retryAfter;
  }
}

export async function callPros(auth, path, body, { timeoutMs = TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  const token = await auth.getAccessToken();
  if (!token) throw new ProsError("unauthorized", { status: 401 });
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  let res;
  try {
    res = await fetchImpl(path, {
      method: "POST", cache: "no-store", credentials: "same-origin", signal: ctl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ProsError(timedOut ? "timeout" : "network");
  } finally { clearTimeout(timer); }
  let json = null;
  try { json = await res.json(); } catch { /* not JSON: handled below */ }
  if (!res.ok) {
    const seconds = Number.isInteger(json?.retry_after_seconds) ? json.retry_after_seconds : Number.parseInt(res.headers?.get?.("Retry-After") ?? "", 10);
    throw new ProsError(typeof json?.error === "string" ? json.error : "server_error", { status: res.status, reason: json?.reason, retryAfter: Number.isFinite(seconds) ? seconds : undefined });
  }
  return json;
}

/** @returns {Promise<object[]>} 0 to 10 results in Google's order. */
export async function searchPros(auth, { choreId, trade, details }, opts) {
  const body = { chore_id: choreId, trade };
  if (details) body.details = details;
  const json = await callPros(auth, "/api/pros/search", body, opts);
  if (!Array.isArray(json?.results)) throw new ProsError("upstream_error", { status: 200 });
  return json.results;
}

/** @returns {Promise<object>} the saved pro's current details. Called once per visit to the job (flow spec 8.2). */
export async function getSavedPro(auth, choreId, opts) {
  const json = await callPros(auth, "/api/pros/saved", { chore_id: choreId }, opts);
  if (!json?.pro || typeof json.pro !== "object") throw new ProsError("upstream_error", { status: 200 });
  return json.pro;
}
