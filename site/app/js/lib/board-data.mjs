// Thin data layer for the job board: every read and write the screens make, over supabase-js with the member's own session.
// Ada owns site/app/js/data/. When her modules land, swap this file's bodies for imports from there; the names and shapes
// below are what every screen uses (RPC and view names are ADR 0005 sections 1, 2, 3, 5 and 10).
// Errors are always a DataError whose `code` is one of: not_found, not_allowed, bad_state, bad_input, photo_missing,
// limit_reached, session, updating (migrations not run yet), network, unknown. Raw server text is never shown.

const SERVER_CODES = new Set(["not_found", "not_allowed", "bad_state", "bad_input", "photo_missing", "limit_reached"]);
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]); // function or table not found: the owner hasn't run the migrations

export class DataError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

function toError(error, status) {
  const msg = String(error?.message ?? "");
  if (MISSING.has(error?.code)) return new DataError("updating");
  if (SERVER_CODES.has(msg)) return new DataError(msg);
  if (msg === "not_authenticated" || error?.code === "PGRST301" || error?.code === "28000" || status === 401 || /jwt/i.test(msg)) return new DataError("session");
  if (!error?.code && (status === 0 || /fetch|network|load failed/i.test(msg) || navigator.onLine === false)) return new DataError("network");
  return new DataError("unknown", error?.code);
}
async function run(promise) {
  let r;
  try { r = await promise; } catch { throw new DataError("network"); }
  if (r.error) throw toError(r.error, r.status);
  return r.data;
}
const rpc = (sb, fn, args) => run(sb.rpc(fn, args));

// ---- reads
export async function getMyHousehold(sb) {
  const rows = await run(sb.from("my_household").select("household_id,name,timezone,my_role,my_display_name,member_count,has_chores").limit(1));
  return rows?.[0] ?? null;
}
export const listMembers = (sb) => run(sb.from("household_members").select("household_id,user_id,display_name,role").order("display_name"));
export function listBoard(sb) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const open = "open,assigned,in_progress,reopened,needs_pro,done";
  return run(sb.from("chore_board").select("*")
    .or(`status.in.(${open}),and(status.eq.verified,completed_at.gte.${since})`)
    .order("urgency_rank", { ascending: true }).order("due_on", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true }).limit(600));
}
export const getJob = (sb, id) => run(sb.from("chore_board").select("*").eq("id", id).maybeSingle());
export const jobEvents = (sb, id) => run(sb.from("chore_events").select("id,event,actor_id,assignee_id,created_at").eq("chore_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }));
export const jobPhotos = (sb, id) => run(sb.from("chore_photos").select("id,kind,storage_path,uploaded_by,created_at").eq("chore_id", id).order("created_at", { ascending: true }));
export const fairShare = (sb) => run(sb.from("household_fair_share").select("household_id,user_id,display_name,completed_30d"));
export async function liveInvite(sb, householdId) {
  const rows = await run(sb.from("household_invites").select("id,created_at,expires_at")
    .eq("household_id", householdId).is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1));
  return rows?.[0] ?? null;
}

// ---- household and invites
export const createHousehold = (sb, { name, timezone, displayName }) => rpc(sb, "create_household", { p_name: name, p_timezone: timezone, p_display_name: displayName });
export const setDisplayName = (sb, householdId, name) => rpc(sb, "set_display_name", { p_household_id: householdId, p_name: name });
export async function createInvite(sb, householdId) {
  const rows = await rpc(sb, "create_invite", { p_household_id: householdId });
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row?.code) throw new DataError("unknown");
  return { code: row.code, expiresAt: row.expires_at };
}
export const revokeInvite = (sb, householdId) => rpc(sb, "revoke_invite", { p_household_id: householdId });
/** Returns { ok: true, household_id, household_name } or { ok: false, error } (ADR 0005 section 5: failures are returned, not raised). */
export const redeemInvite = (sb, code, displayName) => rpc(sb, "redeem_invite", { p_code: code, p_display_name: displayName });
export const leaveHousehold = (sb, householdId) => rpc(sb, "leave_household", { p_household_id: householdId });

// ---- jobs: one RPC per action (ADR 0005 section 2)
export const createJob = (sb, j) => rpc(sb, "create_chore", {
  p_household_id: j.householdId, p_id: j.id, p_title: j.title, p_notes: j.notes || null, p_room: j.room || null, p_category: j.category || "other", p_severity: j.severity || "normal",
  p_due_on: j.dueOn || null, p_repeat_unit: j.repeatUnit || null, p_repeat_every: j.repeatEvery || null, p_assignee_id: j.assigneeId || null,
});
export const updateJob = (sb, j) => rpc(sb, "update_chore", {
  p_id: j.id, p_title: j.title, p_category: j.category || "other", p_severity: j.severity || "normal", p_notes: j.notes || null, p_room: j.room || null,
  p_due_on: j.dueOn || null, p_repeat_unit: j.repeatUnit || null, p_repeat_every: j.repeatEvery || null,
});
export const claimJob = (sb, id) => rpc(sb, "claim_chore", { p_id: id });
export const assignJob = (sb, id, userId) => rpc(sb, "assign_chore", { p_id: id, p_assignee_id: userId ?? null });
export const startJob = (sb, id) => rpc(sb, "start_chore", { p_id: id });
export const completeJob = (sb, id, photoPath, note) => rpc(sb, "complete_chore", { p_id: id, p_photo_path: photoPath, p_note: note || null });
export const verifyJob = (sb, id) => rpc(sb, "verify_chore", { p_id: id });
export const reopenJob = (sb, id, reason) => rpc(sb, "reopen_chore", { p_id: id, p_reason: reason });
export const needsPro = (sb, id) => rpc(sb, "mark_needs_pro", { p_id: id });
export const removeJob = (sb, id) => rpc(sb, "cancel_chore", { p_id: id }); // "cancelled" in the database, "Removed" on screen
export const addPhotoRow = (sb, id, kind, path) => rpc(sb, "add_chore_photo", { p_id: id, p_kind: kind, p_photo_path: path });

// ---- photos (private bucket; members read with download(), never a URL)
const BUCKET = "chore-photos";
export async function uploadPhoto(sb, { householdId, choreId, blob, ext }) {
  const path = `household/${householdId}/chore/${choreId}/${crypto.randomUUID()}.${ext}`;
  let r;
  try { r = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false }); } catch { throw new DataError("network"); }
  if (r.error) throw toError({ message: r.error.message, code: undefined }, Number(r.error.statusCode ?? r.error.status ?? 0) || undefined);
  return path;
}
export async function downloadPhoto(sb, path) {
  let r;
  try { r = await sb.storage.from(BUCKET).download(path); } catch { throw new DataError("network"); }
  if (r.error || !r.data) throw new DataError(navigator.onLine === false ? "network" : "unknown");
  return r.data;
}
