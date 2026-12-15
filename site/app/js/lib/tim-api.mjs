// POST /api/tim (docs/api/tim.md). Same-origin, Bearer token, NDJSON answer. Nothing here stores anything.
import { readNdjson, newAnswer, applyLine, STREAM_GIVE_UP_MS } from "./tim-model.mjs";

export class TimHttpError extends Error {
  constructor(status, error, { retryAfter, emergency } = {}) { super(error); this.status = status; this.error = error; this.retryAfter = retryAfter; this.emergency = emergency ?? null; }
}

/**
 * Sends one question and reads the answer. Calls onUpdate(answer) after every line.
 * Resolves with the final answer state (done, error or neither = cut off). Rejects with TimHttpError (a JSON error before the stream),
 * or Error("network") / Error("aborted"). `signal` is the Stop button; the 58 s give-up ends the read and resolves as cut off.
 */
export async function askTim(auth, { jobId, messages }, { onUpdate, signal, fetchImpl = globalThis.fetch, giveUpMs = STREAM_GIVE_UP_MS } = {}) {
  const token = await auth.getAccessToken();
  if (!token) throw new TimHttpError(401, "unauthorized");
  const ctl = new AbortController();
  let gaveUp = false, stopped = false;
  const timer = setTimeout(() => { gaveUp = true; ctl.abort(); }, giveUpMs);
  const onStop = () => { stopped = true; ctl.abort(); };
  if (signal) { if (signal.aborted) onStop(); else signal.addEventListener("abort", onStop, { once: true }); }
  let answer = newAnswer();
  try {
    let res;
    try {
      res = await fetchImpl("/api/tim", {
        method: "POST", cache: "no-store", credentials: "same-origin", signal: ctl.signal,
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson", Authorization: `Bearer ${token}` },
        body: JSON.stringify(jobId ? { job_id: jobId, messages } : { messages }),
      });
    } catch { if (stopped) throw new Error("aborted"); if (gaveUp) return answer; throw new Error("network"); }
    if (!res.ok) {
      let json = null;
      try { json = await res.json(); } catch { /* not JSON */ }
      const secs = Number.isInteger(json?.retry_after_seconds) ? json.retry_after_seconds : Number.parseInt(res.headers?.get?.("Retry-After") ?? "", 10);
      const em = typeof json?.emergency?.message === "string" ? json.emergency.message : null;
      throw new TimHttpError(res.status, typeof json?.error === "string" ? json.error : "server_error", { retryAfter: Number.isFinite(secs) ? secs : undefined, emergency: em });
    }
    if (!res.body) throw new Error("network");
    try {
      for await (const line of readNdjson(res.body)) { answer = applyLine(answer, line); onUpdate?.(answer); if (answer.done || answer.error) break; }
    } catch (e) {
      if (stopped) throw new Error("aborted");
      if (gaveUp || e.message === "bad_line" || e.name === "TypeError" || e.name === "AbortError") return answer; // no done and no error: cut off
      throw e;
    }
    if (stopped) throw new Error("aborted");
    return answer;
  } finally { clearTimeout(timer); signal?.removeEventListener?.("abort", onStop); if (!answer.done && !answer.error) ctl.abort(); }
}
