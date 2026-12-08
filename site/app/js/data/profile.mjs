// Read-only access to the caller's own public.profiles row (owner: data-auth-engineer).
// The Supabase client is passed in by the caller (publishable key + the user's session), so RLS
// decides what is visible: a user can only ever see their own row. This module never writes:
// clients have no INSERT/UPDATE/DELETE grant on profiles, and the role lock trigger refuses changes.
// Spec: docs/api/data-profiles.md

/**
 * @param {{ from: (table: string) => any }} supabase  a supabase-js client with the user's session
 * @returns {Promise<{ role: 'user' | 'super_admin' } | null>}  null when there is no row
 * @throws {Error} when the query itself fails (the caller decides how to show it)
 */
export async function getOwnProfile(supabase) {
  if (!supabase || typeof supabase.from !== "function") {
    throw new TypeError("getOwnProfile: a supabase client is required");
  }
  // RLS limits this to the caller's own row; select only the column we return.
  const { data, error } = await supabase.from("profiles").select("role").maybeSingle();
  if (error) throw new Error("profile_read_failed");
  if (!data) return null;
  return { role: data.role };
}
