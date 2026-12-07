// netlify/lib/email.mjs shape: the only module that talks to Resend.
// Retries network errors, 429 and 5xx with backoff, reusing ONE Idempotency-Key for all attempts,
// so a retry after a lost response can't send the same email twice. 4xx (except 429) is final.
export const RESEND_URL = "https://api.resend.com/emails";

export async function sendEmail(msg, {
  apiKey, idempotencyKey, fetchImpl = fetch, endpoint = RESEND_URL,
  attempts = 3, baseDelayMs = 250, timeoutMs = 8000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  allowList, // while not signed off: only these recipients may receive mail
}) {
  if (!apiKey) throw new Error("RESEND_API_KEY missing");
  if (!idempotencyKey || idempotencyKey.length > 256) throw new Error("idempotencyKey required (max 256 chars)");
  const to = Array.isArray(msg.to) ? msg.to : [msg.to];
  if (allowList && !to.every((addr) => allowList.includes(addr))) {
    return { ok: false, error: "recipient_not_allowed" }; // no messages to real people without sign-off
  }
  const body = JSON.stringify({ from: msg.from, to, subject: msg.subject, html: msg.html });

  for (let i = 1; i <= attempts; i++) {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST", body, signal: AbortSignal.timeout(timeoutMs),
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      });
    } catch (err) {
      if (i === attempts) return { ok: false, error: "network", attempts: i };
      await sleep(baseDelayMs * 2 ** (i - 1));
      continue;
    }
    if (res.ok) return { ok: true, id: (await res.json()).id, attempts: i };
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || i === attempts) return { ok: false, error: `http_${res.status}`, attempts: i };
    const after = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : baseDelayMs * 2 ** (i - 1));
  }
}
