// OneSignal client for the two job alerts and the Identity Verification token (ADR 0007). The only module that talks to OneSignal.
//   sendPush(...)             POST {base}/notifications?c=push     header "Authorization: Key <App API key>"
//   signIdentityToken(...)    ES256 JWT for OneSignal.login(externalId, jwt), signed with node:crypto
// Rules: ONE request, an 8 s timeout, NO retry here. OneSignal asks for 100 s between attempts (their rate-limits page), far past a 60 s function,
// so a 429, 5xx or timeout is retried only by the browser's next-load retry with the SAME idempotency_key, which OneSignal deduplicates for 30 days.
// The key goes only in the Authorization header and is never logged. OneSignal's response body is never logged (its `errors` can list external IDs).
// Sources (checked 2026-12-09): documentation.onesignal.com/reference/push-notification, /reference/idempotent-notification-requests,
// /reference/rate-limits, /docs/en/identity-verification, /docs/en/push (web push topic: max 64 characters).
import { createPrivateKey, sign } from "node:crypto";
import { devBaseUrl } from "./auth/dev-override.mjs";

export const DEFAULT_BASE_URL = "https://api.onesignal.com";
export const DEV_BASE_URL_NAME = "DEV_ONESIGNAL_URL"; // fourth devBaseUrl() name (D34); never set in Netlify
export const TIMEOUT_MS = 8000;
export const TTL_SECONDS = 86400; // a phone that was off for a weekend must not buzz about stale jobs
export const TOKEN_LIFETIME_SECONDS = 3540; // OneSignal rejects exp more than 1 hour ahead; 60 s of margin for clock skew
export const MAX_RECIPIENTS = 50; // far above a household (8); the API allows 20,000 per request
const MAX_BODY_CHARS = 1_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);

// code: "upstream_error" (502) | "upstream_timeout" (504) | "server_error" (500). reason: our own label for the log. http: OneSignal's status, for the log only.
export class OneSignalError extends Error {
  constructor(code, { reason, http } = {}) {
    super(code);
    this.name = "OneSignalError";
    this.code = code;
    this.reason = reason;
    this.http = http;
  }
}

const baseUrl = () => devBaseUrl(DEV_BASE_URL_NAME) ?? DEFAULT_BASE_URL;

// Collapse key (Wren section 9): one alert per job and kind on the lock screen. OneSignal documents a 64 character maximum; ours are 41 and 45.
// Open item: web push topics follow RFC 8030 (32 base64url characters) at the push services; whether OneSignal rewrites a longer topic is checked on a real send.
export const webPushTopic = (event, choreId) => `${event}:${choreId}`;

/**
 * One create-message call. Returns { outcome: "sent" } (200 with an id) or { outcome: "no_subscribers" } (200 without an id: valid request, nobody subscribed).
 * Throws OneSignalError for everything else. Every value in `payload` is built by the caller from the RPC result, never from the request.
 * payload = { appId, apiKey, recipients: [uuid], heading, content, url, topic, idempotencyKey }
 */
export async function sendPush({ appId, apiKey, recipients, heading, content, url, topic, idempotencyKey }, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof apiKey !== "string" || apiKey === "" || !isUuid(appId)) throw new OneSignalError("server_error", { reason: "not_configured" });
  if (!Array.isArray(recipients) || recipients.length === 0 || recipients.length > MAX_RECIPIENTS || !recipients.every(isUuid)
    || !isUuid(idempotencyKey) || typeof heading !== "string" || typeof content !== "string" || typeof topic !== "string"
    || typeof url !== "string" || !url.startsWith("https://")) {
    throw new OneSignalError("server_error", { reason: "bad_payload" });
  }
  const body = JSON.stringify({
    app_id: appId,
    target_channel: "push",
    include_aliases: { external_id: recipients },
    headings: { en: heading },
    contents: { en: content },
    url,
    web_push_topic: topic,
    ttl: TTL_SECONDS,
    idempotency_key: idempotencyKey,
  });

  let res;
  try {
    res = await fetchImpl(`${baseUrl()}/notifications?c=push`, {
      method: "POST",
      redirect: "error", // never forward the Authorization header to another host
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Key ${apiKey}` },
      body,
    });
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    throw new OneSignalError(timedOut ? "upstream_timeout" : "upstream_error", { reason: timedOut ? "timeout" : "network" });
  }

  const http = res.status;
  if (http === 401 || http === 403) throw new OneSignalError("server_error", { reason: "onesignal_auth", http }); // our key or plan, not the caller's problem
  if (http === 429 || http >= 500) throw new OneSignalError("upstream_error", { reason: "onesignal_retryable", http });
  if (http < 200 || http > 299) throw new OneSignalError("upstream_error", { reason: "onesignal_rejected", http }); // other 4xx: a retry cannot help

  let parsed;
  try {
    const text = await res.text();
    if (text.length > MAX_BODY_CHARS) throw new Error("too big");
    parsed = JSON.parse(text);
  } catch {
    throw new OneSignalError("upstream_error", { reason: "unreadable_body", http });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new OneSignalError("upstream_error", { reason: "unreadable_body", http });
  // 200 with an id: created (some recipients may still be listed under errors.invalid_aliases). 200 without an id: valid but nobody to send to.
  // The text of `errors` is not specified, so it is neither matched nor logged.
  if (typeof parsed.id === "string" && parsed.id !== "") return { outcome: "sent" };
  return { outcome: "no_subscribers" };
}

// ---- Identity Verification (docs/en/identity-verification): ES256, claims iss (App ID), exp (seconds, at most 1 hour ahead), identity.external_id ----
const b64u = (v) => Buffer.from(v).toString("base64url");

// One format only (NT-SEC-6 c): the PEM as OneSignal downloads it, base64-encoded onto one line. Returns a KeyObject, or null when the value is missing,
// is not base64 of a PEM, does not parse, or is not an EC prime256v1 private key. The parse error's text is never kept.
export function parseIdentityKey(raw) {
  if (typeof raw !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw.trim())) return null;
  try {
    const pem = Buffer.from(raw.trim(), "base64").toString("utf8");
    if (!pem.startsWith("-----BEGIN")) return null;
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    return key;
  } catch { return null; }
}

export function signIdentityToken({ appId, externalId, key, now = Date.now() }) {
  if (!isUuid(appId) || !isUuid(externalId) || !key) throw new OneSignalError("server_error", { reason: "not_configured" });
  const iat = Math.floor(now / 1000);
  const head = b64u(JSON.stringify({ alg: "ES256", typ: "JWT" }));
  const payload = b64u(JSON.stringify({ iss: appId, iat, exp: iat + TOKEN_LIFETIME_SECONDS, identity: { external_id: externalId } }));
  const sig = sign("sha256", Buffer.from(`${head}.${payload}`), { key, dsaEncoding: "ieee-p1363" }); // JWS wants raw r||s, not DER
  return { token: `${head}.${payload}.${b64u(sig)}`, expires_in: TOKEN_LIFETIME_SECONDS };
}
