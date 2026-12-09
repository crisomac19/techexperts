// POST /api/notify flow (ADR 0007 section 2), in this order: method, kill switch (NOTIFY_ENABLED), keys and site URL, body (1 KB), notify_begin RPC, OneSignal.
// The recipients, the idempotency key, the title and the actor's name come ONLY from the RPC (called as the caller, publishable key plus the caller's bearer token).
// Nothing from the request body except the job id and the event name is used; `recipients`, `title` and any other field are ignored.
// One log line per request, whitelisted fields only: never a job, user or household id, a recipient, a title, a name, the idempotency key or OneSignal's answer.
import { randomBytes } from "node:crypto";
import { jsonResponse, validateChoreId, readBody, fromRpcError, retrySeconds, RPC_TIMEOUT_MS } from "./pros-common.mjs";
import { sendPush, webPushTopic, OneSignalError, isUuid, MAX_RECIPIENTS } from "./onesignal.mjs";
import { buildAlertText } from "./notify-text.mjs";

export const EVENTS = Object.freeze(["assigned", "done"]);
const SKIPS = new Set(["self", "opted_out", "stale", "no_recipients", "already_sent", "recipient_limit"]); // what the RPC may report; anything else is not logged
const API_KEY_RE = /^[\x21-\x7e]+$/; // goes into a header: printable, no spaces

export function validateNotifyInput(body) {
  const chore_id = validateChoreId(body.chore_id);
  const event = typeof body.event === "string" && EVENTS.includes(body.event) ? body.event : null;
  return chore_id && event ? { chore_id, event } : null;
}

// The job link: this site's own origin (https only) plus /app/job/?id=<job id>. Returns null when URL is unset or not https.
export function jobUrl(siteUrl, choreId) {
  try {
    const u = new URL(siteUrl);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return `${u.origin}/app/job/?id=${choreId}`;
  } catch { return null; }
}

function logLine({ fn, rid, status, ms, event, recipients, onesignalHttp, skip, reason }) {
  const line = { fn, rid, status, ms };
  if (event !== undefined) line.event = event;
  if (recipients !== undefined) line.recipients = recipients;
  if (onesignalHttp !== undefined) line.onesignal_http = onesignalHttp;
  if (skip !== undefined) line.skip = skip;
  if (reason !== undefined) line.reason = reason;
  (status >= 500 ? console.error : console.log)(JSON.stringify(line));
}

// The RPC RETURNS these (so its claim row commits). Anything else with ok:false is a bad shape.
function fromRpcResult(data) {
  if (!data || typeof data !== "object" || data.ok !== false) return null;
  if (data.error === "not_found") return { status: 404, body: { error: "not_found" }, reason: "not_found" };
  if (data.error === "no_event") return { status: 409, body: { error: "no_event" }, reason: "no_event" };
  if (data.error === "rate_limited") {
    const s = retrySeconds(data.retry_after_seconds);
    return { status: 429, body: { error: "rate_limited", retry_after_seconds: s }, headers: { "Retry-After": String(s) }, reason: "rate_limited" };
  }
  return { status: 500, body: { error: "server_error" }, reason: "rpc_bad_shape" };
}

export async function handleNotify(req, ctx) {
  const started = Date.now();
  const fn = "notify";
  const rid = ctx?.requestId ? String(ctx.requestId).slice(0, 64) : randomBytes(6).toString("hex");
  let event;
  const done = (status, body, { headers, ...log } = {}) => {
    logLine({ fn, rid, status, ms: Date.now() - started, event, ...log });
    return jsonResponse(status, body, headers);
  };

  if (req.method !== "POST") return done(405, { error: "method_not_allowed" }, { headers: { Allow: "POST" } });

  // Kill switch: only the exact value "false" turns it off; unset means on. No RPC, no OneSignal call.
  if (process.env.NOTIFY_ENABLED === "false") return done(503, { error: "unavailable" }, { reason: "disabled" });

  // Keys and the site URL, before the RPC, so a missing key claims no event. Names are logged, never values.
  const appId = process.env.ONESIGNAL_APP_ID;
  const apiKey = process.env.ONESIGNAL_REST_API_KEY;
  const siteUrl = process.env.URL;
  const missing = [];
  if (!isUuid(appId)) missing.push("ONESIGNAL_APP_ID");
  if (typeof apiKey !== "string" || !API_KEY_RE.test(apiKey)) missing.push("ONESIGNAL_REST_API_KEY");
  if (jobUrl(siteUrl, "x") === null) missing.push("URL");
  if (missing.length) {
    console.error(`notify: ${missing.join(", ")} not set or not valid in the Netlify environment.`);
    return done(500, { error: "server_error", reason: "not_configured" }, { reason: "not_configured" });
  }

  const raw = await readBody(req);
  const input = raw ? validateNotifyInput(raw) : null;
  if (!input) return done(400, { error: "bad_input" }, { reason: "bad_input" });
  event = input.event;

  const db = ctx?.db;
  if (!db || typeof db.rpc !== "function") return done(500, { error: "server_error" }, { reason: "no_db" });

  let rpc;
  try {
    rpc = await db.rpc("notify_begin", { p_chore_id: input.chore_id, p_event: input.event }).abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS));
  } catch {
    return done(500, { error: "server_error" }, { reason: "rpc_failed" });
  }
  if (rpc.error) {
    const f = fromRpcError(rpc.error);
    return done(f.status, f.body, { reason: f.reason });
  }
  const refused = fromRpcResult(rpc.data);
  if (refused) return done(refused.status, refused.body, { headers: refused.headers, reason: refused.reason });
  const d = rpc.data;
  if (!d || typeof d !== "object" || d.ok !== true || !Array.isArray(d.recipients)) return done(500, { error: "server_error" }, { reason: "rpc_bad_shape" });

  // NT-SEC-4 (b): ONE 200 body for every non-error outcome, sent or skipped alike, so the caller cannot learn who has an alert off. The detail goes only to the log.
  const OK = { result: "ok" };
  if (d.recipients.length === 0) {
    return done(200, OK, { recipients: 0, skip: SKIPS.has(d.skip) ? d.skip : undefined });
  }
  const text = isUuid(d.idempotency_key) && d.recipients.length <= MAX_RECIPIENTS && d.recipients.every(isUuid)
    ? buildAlertText(input.event, { title: d.title, actorName: d.actor_name })
    : null;
  if (!text) return done(500, { error: "server_error" }, { reason: "rpc_bad_shape" });

  try {
    const { outcome } = await sendPush({
      appId, apiKey,
      recipients: d.recipients,
      heading: text.heading,
      content: text.content,
      url: jobUrl(siteUrl, input.chore_id),
      topic: webPushTopic(input.event, input.chore_id),
      idempotencyKey: d.idempotency_key,
    });
    return done(200, OK, { recipients: d.recipients.length, skip: outcome === "sent" ? undefined : "no_subscribers" });
  } catch (err) {
    if (err instanceof OneSignalError) {
      const status = err.code === "upstream_timeout" ? 504 : err.code === "upstream_error" ? 502 : 500;
      const body = status === 500 ? { error: "server_error" } : { error: err.code };
      return done(status, body, { recipients: d.recipients.length, onesignalHttp: err.http, reason: err.reason });
    }
    return done(502, { error: "upstream_error" }, { recipients: d.recipients.length, reason: "unexpected" }); // never log err.message
  }
}
