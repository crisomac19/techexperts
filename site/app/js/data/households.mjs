// Households and members (owner: data-auth-engineer). Spec: docs/api/data-job-board.md
// Reads go through RLS (views and tables, select only); every write is a security definer RPC.
import { assertClient, assertUuid, callRpc, run } from "./errors.mjs";

/**
 * The caller's household, or null before they have one. One row of the `my_household` view.
 * @returns {Promise<null | { householdId: string, name: string, timezone: string, myRole: 'owner'|'member',
 *   myDisplayName: string, memberCount: number, hasChores: boolean, zip: string | null }>}
 */
export async function getMyHousehold(supabase) {
  assertClient(supabase, "getMyHousehold");
  const row = await run(
    supabase.from("my_household").select("household_id, name, timezone, my_role, my_display_name, member_count, has_chores, zip").maybeSingle());
  if (!row) return null;
  return {
    householdId: row.household_id, name: row.name, timezone: row.timezone, myRole: row.my_role,
    myDisplayName: row.my_display_name, memberCount: row.member_count, hasChores: row.has_chores, zip: row.zip ?? null,
  };
}

/** Members of the caller's household, oldest first. @returns {Promise<{ userId: string, displayName: string, role: string, joinedAt: string }[]>} */
export async function listMembers(supabase, householdId) {
  assertClient(supabase, "listMembers");
  assertUuid(householdId, "listMembers", "householdId");
  const rows = await run(
    supabase.from("household_members").select("user_id, display_name, role, joined_at").eq("household_id", householdId).order("joined_at"));
  return (rows ?? []).map((r) => ({ userId: r.user_id, displayName: r.display_name, role: r.role, joinedAt: r.joined_at }));
}

/** The browser's IANA timezone, for createHousehold. Falls back to UTC. */
export function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Create the caller's household (they become its owner). Errors: already_in_household, bad_input.
 * @returns {Promise<string>} the new household id
 */
export async function createHousehold(supabase, { name, displayName, timezone = browserTimezone() }) {
  assertClient(supabase, "createHousehold");
  return callRpc(supabase, "create_household", { p_name: name, p_timezone: timezone, p_display_name: displayName });
}

export async function setDisplayName(supabase, { householdId, name }) {
  assertClient(supabase, "setDisplayName");
  assertUuid(householdId, "setDisplayName", "householdId");
  await callRpc(supabase, "set_display_name", { p_household_id: householdId, p_name: name });
}

/**
 * Leave the household. The last member may leave only when there are no jobs (then it is deleted): otherwise not_allowed.
 * @returns {Promise<{ householdDeleted: boolean, newOwner: string | null }>}
 */
export async function leaveHousehold(supabase, householdId) {
  assertClient(supabase, "leaveHousehold");
  assertUuid(householdId, "leaveHousehold", "householdId");
  const r = await callRpc(supabase, "leave_household", { p_household_id: householdId });
  return { householdDeleted: !!r?.household_deleted, newOwner: r?.new_owner ?? null };
}

/** Owner only: remove another member (their unfinished jobs return to the board). */
export async function removeMember(supabase, { householdId, userId }) {
  assertClient(supabase, "removeMember");
  assertUuid(householdId, "removeMember", "householdId");
  assertUuid(userId, "removeMember", "userId");
  await callRpc(supabase, "remove_member", { p_household_id: householdId, p_user_id: userId });
}
