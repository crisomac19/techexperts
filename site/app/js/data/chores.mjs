// The job board (owner: data-auth-engineer). Spec: docs/api/data-job-board.md
// Reads: the `chore_board` view (urgency band, can_check) and `chore_events`, under RLS.
// Writes: one RPC per action. Each answers with the updated chore row (snake_case, as stored) or throws a DataError:
// not_found, not_allowed, bad_state (someone else acted first: refresh), bad_input, photo_missing, limit_reached.
import { assertClient, assertUuid, callRpc, run } from "./errors.mjs";

export const STATUSES = Object.freeze(["open", "assigned", "in_progress", "done", "verified", "reopened", "needs_pro", "cancelled"]);
export const ACTIVE_STATUSES = Object.freeze(["open", "assigned", "in_progress", "reopened", "needs_pro"]);
export const SAFETY_CATEGORIES = Object.freeze(["gas", "electrical_hazard", "water_leak_active", "smoke_co_detector", "broken_lock"]);
export const CATEGORIES = Object.freeze([
  ...SAFETY_CATEGORIES, "leak", "roof", "gutter", "mold",
  "plumbing", "electrical", "appliance", "heating_cooling", "walls_paint", "floors", "doors_windows",
  "yard_garden", "cleaning", "pests", "other",
]);
export const SEVERITIES = Object.freeze(["low", "normal", "high"]);
export const REPEAT_UNITS = Object.freeze({ day: { min: 1, max: 365 }, week: { min: 1, max: 52 }, month: { min: 1, max: 12 } });

/** A new job id the client can pass to createChore, so a retry after a dropped connection is safe. */
export function newChoreId() {
  return globalThis.crypto.randomUUID();
}

/**
 * The board, sorted by urgency band then due date then age. `urgency_band` is 'urgent', 'soon' or null; the number is never exposed.
 * @param {{ statuses?: string[], limit?: number }} [opts] default: every status, newest 500
 */
export async function listBoard(supabase, householdId, { statuses, limit = 500 } = {}) {
  assertClient(supabase, "listBoard");
  assertUuid(householdId, "listBoard", "householdId");
  let q = supabase.from("chore_board").select("*").eq("household_id", householdId);
  if (statuses) q = q.in("status", statuses);
  const rows = await run(
    q.order("urgency_rank", { ascending: true })
      .order("due_on", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(limit));
  return rows ?? [];
}

/** One job from the board view, or null (missing and not-yours look the same). */
export async function getChore(supabase, choreId) {
  assertClient(supabase, "getChore");
  assertUuid(choreId, "getChore", "choreId");
  return (await run(supabase.from("chore_board").select("*").eq("id", choreId).maybeSingle())) ?? null;
}

/** History of one job: who did what, oldest first. No free text. */
export async function listEvents(supabase, choreId) {
  assertClient(supabase, "listEvents");
  assertUuid(choreId, "listEvents", "choreId");
  return (await run(
    supabase.from("chore_events").select("id, event, actor_id, assignee_id, created_at").eq("chore_id", choreId).order("created_at").order("id"))) ?? [];
}

function details(d) {
  return {
    p_title: d.title, p_notes: d.notes ?? null, p_room: d.room ?? null, p_category: d.category ?? "other",
    p_severity: d.severity ?? "normal", p_due_on: d.dueOn ?? null,
    p_repeat_unit: d.repeatUnit ?? null, p_repeat_every: d.repeatEvery ?? null,
  };
}

/**
 * Create a job. dueOn is a 'YYYY-MM-DD' date in the household's timezone. A repeat needs a dueOn.
 * Pass your own `id` (newChoreId()) to make a retry idempotent. With `assigneeId` the job starts assigned.
 */
export async function createChore(supabase, householdId, d) {
  assertClient(supabase, "createChore");
  assertUuid(householdId, "createChore", "householdId");
  const args = { p_household_id: householdId, ...details(d), p_id: d.id ?? null, p_assignee_id: d.assigneeId ?? null };
  return callRpc(supabase, "create_chore", args);
}

/** Replace a job's details (creator or assignee, active jobs only). Pass every field; omitted optional ones are cleared. */
export async function updateChore(supabase, choreId, d) {
  assertClient(supabase, "updateChore");
  assertUuid(choreId, "updateChore", "choreId");
  return callRpc(supabase, "update_chore", { p_id: choreId, ...details(d) });
}

const act = (fn, who) => async (supabase, choreId) => {
  assertClient(supabase, who);
  assertUuid(choreId, who, "choreId");
  return callRpc(supabase, fn, { p_id: choreId });
};

/** Take an unassigned job. */
export const claimChore = act("claim_chore", "claimChore");
/** Assignee only: assigned or reopened to in progress. */
export const startChore = act("start_chore", "startChore");
/** Any member: flags the job for a pro (the app then offers "Find pros nearby"). */
export const markNeedsPro = act("mark_needs_pro", "markNeedsPro");
/** Creator only: cancels the job and ends its repeat series. */
export const cancelChore = act("cancel_chore", "cancelChore");
/** Any member except whoever completed it (see `can_check` on the board row). */
export const verifyChore = act("verify_chore", "verifyChore");

/** Creator or assignee. assigneeId null puts the job back on the board. The assignee must be a member. */
export async function assignChore(supabase, choreId, assigneeId = null) {
  assertClient(supabase, "assignChore");
  assertUuid(choreId, "assignChore", "choreId");
  if (assigneeId !== null) assertUuid(assigneeId, "assignChore", "assigneeId");
  return callRpc(supabase, "assign_chore", { p_id: choreId, p_assignee_id: assigneeId });
}

/** Any member except whoever completed it. A reason is required (1 to 300 characters). Not possible once verified (bad_state). */
export async function reopenChore(supabase, choreId, reason) {
  assertClient(supabase, "reopenChore");
  assertUuid(choreId, "reopenChore", "choreId");
  return callRpc(supabase, "reopen_chore", { p_id: choreId, p_reason: reason });
}

/**
 * Finish a job. The after photo must already be uploaded (see photos.mjs uploadChorePhoto); this call attaches it and
 * marks the job done in one step. Stays "done" for another member to check, unless the household has one member.
 */
export async function completeChore(supabase, choreId, { photoPath, note = null }) {
  assertClient(supabase, "completeChore");
  assertUuid(choreId, "completeChore", "choreId");
  return callRpc(supabase, "complete_chore", { p_id: choreId, p_photo_path: photoPath, p_note: note });
}

/** Group a board into the sections a screen needs. Pure; no network. */
export function groupBoard(rows, userId) {
  const g = { mine: [], open: [], toCheck: [], needsPro: [], waiting: [], finished: [] };
  for (const r of rows) {
    if (r.status === "done") (r.can_check ? g.toCheck : g.waiting).push(r);
    else if (r.status === "needs_pro") g.needsPro.push(r);
    else if (r.status === "verified" || r.status === "cancelled") g.finished.push(r);
    else if (r.assignee_id === userId) g.mine.push(r);
    else if (!r.assignee_id) g.open.push(r);
    else g.waiting.push(r);
  }
  return g;
}
