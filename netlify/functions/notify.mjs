// POST /api/notify (ADR 0007): sends the "assigned" or "done" push for a job event the caller just made. Spec: docs/api/notify.md.
// User route: requireUser. Recipients, text inputs and the idempotency key come from the notify_begin RPC, never from the body.
import { requireUser } from "../lib/auth/index.mjs";
import { handleNotify } from "../lib/notify-common.mjs";

export default requireUser(handleNotify);

// No config.rateLimit: both Free-plan rate-limit rules are used (/api/chat, /api/public-config). The limits live in the RPC
// (20 per person per rolling hour, 60 per household per rolling 24 hours).
export const config = { path: "/api/notify" };
