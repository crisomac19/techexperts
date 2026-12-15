// Who is signed in and which household they belong to, for every screen that needs one (my_household view, ADR 0005 section 10).
// Online: read it and cache it. Offline, or when the network drops mid-load: the cached copy for this user, if there is one.
import { getMyHousehold, listMembers, DataError } from "./board-data.mjs";
import { readCache, saveCache, dropHousehold } from "./board-cache.mjs";
import { currentUserId } from "../core/session.mjs";
import { clearTimKeys } from "../auth/index.js";

/** @returns {Promise<{me: string, household: object|null, members: object[], cached: boolean, savedAt: number|null}>} Throws DataError. */
export async function loadHousehold(auth) {
  const me = await currentUserId(auth);
  const fromCache = () => {
    const c = readCache(me);
    if (!c?.household) throw new DataError("network_error");
    return { me, household: c.household, members: c.members ?? [], cached: true, savedAt: c.savedAt ?? null };
  };
  if (navigator.onLine === false) return fromCache();
  try {
    const household = await getMyHousehold(auth.supabase);
    if (!household) { // no household any more (removed, or left elsewhere): the old household's job chats go too (review v2.4 F-2)
      dropHousehold(me); clearTimKeys(globalThis.sessionStorage);
      return { me, household: null, members: [], cached: false, savedAt: null };
    }
    const members = await listMembers(auth.supabase, household.household_id);
    saveCache(me, { household, members });
    return { me, household, members, cached: false, savedAt: Date.now() };
  } catch (err) {
    if (err.code === "network_error") return fromCache();
    throw err;
  }
}
