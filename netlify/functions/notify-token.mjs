// POST /api/notify/token (ADR 0007 section 2): a 59-minute OneSignal Identity Verification JWT for the caller's OWN user id. Spec: docs/api/notify.md.
// User route: requireUser. The external id is the guard's verified user id, never anything from the request: the body is not read.
// Reads only ONESIGNAL_APP_ID, ONESIGNAL_IDV_PRIVATE_KEY (a secret, Production only) and NOTIFY_ENABLED. No RPC, no OneSignal call.
import { randomBytes } from "node:crypto";
import { requireUser } from "../lib/auth/index.mjs";
import { jsonResponse } from "../lib/pros-common.mjs";
import { isUuid, parseIdentityKey, signIdentityToken } from "../lib/onesignal.mjs";

async function handler(req, ctx) {
  const started = Date.now();
  const rid = ctx?.requestId ? String(ctx.requestId).slice(0, 64) : randomBytes(6).toString("hex");
  const done = (status, body, { headers, reason } = {}) => {
    const line = { fn: "notify-token", rid, status, ms: Date.now() - started };
    if (reason !== undefined) line.reason = reason;
    (status >= 500 ? console.error : console.log)(JSON.stringify(line)); // never the token, the key or a user id
    return jsonResponse(status, body, headers);
  };

  if (req.method !== "POST") return done(405, { error: "method_not_allowed" }, { headers: { Allow: "POST" } });
  if (process.env.NOTIFY_ENABLED === "false") return done(503, { error: "unavailable" }, { reason: "disabled" });

  const appId = process.env.ONESIGNAL_APP_ID;
  const key = parseIdentityKey(process.env.ONESIGNAL_IDV_PRIVATE_KEY);
  const missing = [];
  if (!isUuid(appId)) missing.push("ONESIGNAL_APP_ID");
  if (!key) missing.push("ONESIGNAL_IDV_PRIVATE_KEY");
  if (missing.length) {
    console.error(`notify-token: ${missing.join(", ")} not set or not valid in the Netlify environment.`); // fail closed: the app then does not call login
    return done(500, { error: "server_error", reason: "not_configured" }, { reason: "not_configured" });
  }

  const userId = ctx?.user?.id;
  if (!isUuid(userId)) return done(500, { error: "server_error" }, { reason: "bad_user" });
  try {
    return done(200, signIdentityToken({ appId, externalId: userId, key }));
  } catch {
    return done(500, { error: "server_error" }, { reason: "sign_failed" });
  }
}

export default requireUser(handler);

// No config.rateLimit (both Free-plan rules are used). A call is one local signature; the guard bounds who can make it.
export const config = { path: "/api/notify/token" };
