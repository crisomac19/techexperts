// Job notification switches (owner: data-auth-engineer). Spec: docs/api/data-notify.md. ADR 0007 section 4.
// Two per-ACCOUNT switches: push_assigned and push_done. No row means both on. The browser permission and the OneSignal
// link are per device and live in the push module, not here. Reads go through RLS (own row only); the write is an RPC.
// There is deliberately NO wrapper for notify_begin: only the /api/notify function calls it, as the caller.
// Errors are DataError: bad_input, not_authenticated, network_error, not_deployed (see docs/api/data-job-board.md section 5).
import { assertClient, callRpc, run } from "./errors.mjs";

/** What a person has when no row exists yet: both alerts on. */
export const DEFAULT_NOTIFICATION_PREFS = Object.freeze({ pushAssigned: true, pushDone: true });

const toPrefs = (r) => ({ pushAssigned: r.push_assigned, pushDone: r.push_done });

/**
 * The caller's switches. Never throws for a missing row: no row means both on.
 * @returns {Promise<{ pushAssigned: boolean, pushDone: boolean }>}
 */
export async function getNotificationPrefs(supabase) {
  assertClient(supabase, "getNotificationPrefs");
  const row = await run(supabase.from("notification_prefs").select("push_assigned, push_done").maybeSingle());
  return row ? toPrefs(row) : { ...DEFAULT_NOTIFICATION_PREFS };
}

/**
 * Save the caller's switches. Pass one or both: a switch you leave out keeps its current value (the database function
 * takes both, so this reads the row first; two quick toggles from two devices can race, last write wins).
 * Anything but a boolean is refused here as bad_input, as the database refuses a null.
 * @param {{ pushAssigned?: boolean, pushDone?: boolean }} next
 * @returns {Promise<{ pushAssigned: boolean, pushDone: boolean }>} what is stored now
 */
export async function setNotificationPrefs(supabase, next = {}) {
  assertClient(supabase, "setNotificationPrefs");
  const { pushAssigned, pushDone } = next ?? {};
  for (const v of [pushAssigned, pushDone]) {
    if (v !== undefined && typeof v !== "boolean") throw Object.assign(new TypeError("setNotificationPrefs: switches must be booleans"), { code: "bad_input" });
  }
  if (pushAssigned === undefined && pushDone === undefined) {
    throw Object.assign(new TypeError("setNotificationPrefs: pass pushAssigned, pushDone or both"), { code: "bad_input" });
  }
  const current = pushAssigned !== undefined && pushDone !== undefined ? DEFAULT_NOTIFICATION_PREFS : await getNotificationPrefs(supabase);
  const row = await callRpc(supabase, "set_notification_prefs", {
    p_push_assigned: pushAssigned ?? current.pushAssigned,
    p_push_done: pushDone ?? current.pushDone,
  });
  return toPrefs(row);
}
