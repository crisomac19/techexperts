// Find pros nearby: the household ZIP and one saved pro per job (owner: data-auth-engineer). Spec: docs/api/data-pros.md
// Only the Google place ID is stored (ADR 0006 section 3). Names, phones and ratings come from the Netlify functions
// (/api/pros/search, /api/pros/saved), never from here. Reads go through RLS; every write is a security definer RPC.
// Errors are DataError: not_found, not_allowed, bad_state, bad_input (see docs/api/data-job-board.md section 5).
import { assertClient, assertUuid, callRpc, run } from "./errors.mjs";

const ZIP = /^[0-9]{5}$/;
// Google place ID shape, as the database check: 1 to 512 characters of letters, digits, underscore and hyphen.
const PLACE_ID = /^[A-Za-z0-9_-]{1,512}$/;

/** True for a US five-digit ZIP. Pure; screens use it to check the field before calling setHouseholdZip. */
export function isZip(value) {
  return typeof value === "string" && ZIP.test(value.trim());
}

/** True for a plausible Google place ID (the database check, so a screen can refuse early). */
export function isPlaceId(value) {
  return typeof value === "string" && PLACE_ID.test(value);
}

const toChorePro = (r) => ({ choreId: r.chore_id, householdId: r.household_id, placeId: r.place_id, savedBy: r.saved_by, savedAt: r.saved_at });

/**
 * Set the household's ZIP (any member), or clear it with null. Errors: bad_input (not five digits), not_found (not your household).
 * @param {{ householdId: string, zip: string | null }} args
 */
export async function setHouseholdZip(supabase, { householdId, zip }) {
  assertClient(supabase, "setHouseholdZip");
  assertUuid(householdId, "setHouseholdZip", "householdId");
  await callRpc(supabase, "set_household_zip", { p_household_id: householdId, p_zip: zip ?? null });
}

/**
 * The saved pro row of one job, or null. The row only (place ID, who saved it, when): the business details come from
 * POST /api/pros/saved. Missing and not-yours look the same (null).
 * @returns {Promise<null | { choreId: string, householdId: string, placeId: string, savedBy: string | null, savedAt: string }>}
 */
export async function getChorePro(supabase, choreId) {
  assertClient(supabase, "getChorePro");
  assertUuid(choreId, "getChorePro", "choreId");
  const row = await run(supabase.from("chore_pros").select("chore_id, household_id, place_id, saved_by, saved_at").eq("chore_id", choreId).maybeSingle());
  return row ? toChorePro(row) : null;
}

/** Every saved pro of the household (for "Pro saved" marks on the board). Place IDs only. */
export async function listChorePros(supabase, householdId) {
  assertClient(supabase, "listChorePros");
  assertUuid(householdId, "listChorePros", "householdId");
  const rows = await run(
    supabase.from("chore_pros").select("chore_id, household_id, place_id, saved_by, saved_at").eq("household_id", householdId).order("saved_at"));
  return (rows ?? []).map(toChorePro);
}

/**
 * Save (or change) the job's pro. Any member, only while the job is Needs a pro (else bad_state). A bad place ID is bad_input.
 * Saving the same place again is a no-op. Writes a `pro_saved` event (actor only, no place ID).
 * @returns {Promise<{ choreId: string, householdId: string, placeId: string, savedBy: string | null, savedAt: string }>}
 */
export async function saveChorePro(supabase, { choreId, placeId }) {
  assertClient(supabase, "saveChorePro");
  assertUuid(choreId, "saveChorePro", "choreId");
  return toChorePro(await callRpc(supabase, "save_chore_pro", { p_chore_id: choreId, p_place_id: placeId }));
}

/** Remove the job's saved pro. Any member, while the job is active (else bad_state; also bad_state when none is saved). Writes `pro_removed`. */
export async function removeChorePro(supabase, choreId) {
  assertClient(supabase, "removeChorePro");
  assertUuid(choreId, "removeChorePro", "choreId");
  await callRpc(supabase, "remove_chore_pro", { p_chore_id: choreId });
}
