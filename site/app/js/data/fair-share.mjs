// "Fair share" (owner: data-auth-engineer): how many jobs each member completed in the last 30 days. Counts only.
// Source: the `household_fair_share` view. A job that is reopened stops counting until it is done again.
import { assertClient, assertUuid, run } from "./errors.mjs";

/** @returns {Promise<{ userId: string, displayName: string, completed30d: number }[]>} every current member, even with 0; sorted by name */
export async function getFairShare(supabase, householdId) {
  assertClient(supabase, "getFairShare");
  assertUuid(householdId, "getFairShare", "householdId");
  const rows = await run(
    supabase.from("household_fair_share").select("user_id, display_name, completed_30d").eq("household_id", householdId));
  return (rows ?? [])
    .map((r) => ({ userId: r.user_id, displayName: r.display_name, completed30d: r.completed_30d }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
