// Calls to /api/console/*. Identity is only the Supabase access token in Authorization: Bearer (no cookie; credentials: "omit").
// Every answer is turned into one plain outcome the screens map to copy (docs/api/console.md section 0, Wren 7.7).
// The server decides everything; nothing here is access control.

export const DENIED = Object.freeze({ ENDED: "ended", TOO_OLD: "too_old", MFA: "mfa", FRESH: "fresh", S9: "s9" });

/** Map a guard answer to what the page does next. Returns null when the status is not a guard denial. */
export function denial(status, body) {
  if (status === 401) return DENIED.ENDED;
  if (status === 403) {
    if (body?.code === "mfa_required") return DENIED.MFA;
    if (body?.code === "session_too_old") return DENIED.TOO_OLD;
    if (body?.code === "fresh_mfa_required") return DENIED.FRESH;
    return DENIED.S9;
  }
  return null;
}

export function createApi({ getToken, fetchImpl = (...a) => globalThis.fetch(...a), onDenied = () => {} }) {
  async function call(path, { method = "GET", body, token, signal, raw = false, ownDenials = false } = {}) {
    if (globalThis.navigator && navigator.onLine === false) return { ok: false, offline: true, status: 0 };
    const t = token ?? (await getToken());
    if (!t) { if (!ownDenials) onDenied(DENIED.ENDED); return { ok: false, status: 401, denied: DENIED.ENDED }; }
    const headers = { accept: raw ? "application/x-ndjson" : "application/json", authorization: `Bearer ${t}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    let res;
    try {
      res = await fetchImpl(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", credentials: "omit", redirect: "error", signal });
    } catch (e) {
      if (e?.name === "AbortError") return { ok: false, aborted: true, status: 0 };
      return { ok: false, network: true, status: 0, offline: globalThis.navigator?.onLine === false };
    }
    if (raw && res.ok) return { ok: true, status: res.status, res };
    let json = null;
    try { json = res.status === 202 ? null : await res.json(); } catch { /* not JSON: treated as a server error below */ }
    const d = res.ok ? null : denial(res.status, json);
    const retryAfter = Number(res.headers.get("retry-after")) || null;
    // 404 from the guard (console off, wrong host) is S9; a handler's 404 for an unknown id is shown in place by the caller.
    if (d && d !== DENIED.FRESH && !ownDenials) onDenied(d);
    return { ok: res.ok, status: res.status, json, denied: d, retryAfter };
  }
  return {
    call,
    agents: () => call("/api/console/agents"),
    proposals: () => call("/api/console/proposals"),
    proposal: (id) => call(`/api/console/proposals/${encodeURIComponent(id)}`),
    approve: (id, sha256, token) => call(`/api/console/proposals/${encodeURIComponent(id)}/approve`, { method: "POST", body: { sha256 }, token, ownDenials: true }),
    reject: (id) => call(`/api/console/proposals/${encodeURIComponent(id)}/reject`, { method: "POST", body: {} }),
    chat: (agent, messages, signal) => call("/api/console/chat", { method: "POST", body: { agent, messages }, signal, raw: true }),
    run: (body) => call("/api/console/run", { method: "POST", body }),
    job: (id, after) => call(`/api/console/jobs/${encodeURIComponent(id)}?after=${after}`),
  };
}
