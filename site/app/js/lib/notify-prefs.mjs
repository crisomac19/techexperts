// The two alert switches, per account (ADR 0007 section 4, D33 (7) Q2). A thin adapter over the data layer (data-auth-engineer's
// getNotificationPrefs / setNotificationPrefs in js/data/). No row means both on. If the data layer or the migration is not there yet,
// this throws DataError("not_deployed"), and the Account section treats that as "not live" and shows nothing.
import * as D from "../data/index.mjs";
import { normalizePrefs } from "./push-model.mjs";

const notDeployed = () => new D.DataError("not_deployed");

/** @returns {Promise<{ pushAssigned: boolean, pushDone: boolean }>} */
export async function loadPrefs(sb) {
  if (typeof D.getNotificationPrefs !== "function") throw notDeployed();
  return normalizePrefs(await D.getNotificationPrefs(sb));
}

/** Saves both values (the RPC takes both). @returns {Promise<{ pushAssigned: boolean, pushDone: boolean }>} */
export async function savePrefs(sb, { pushAssigned, pushDone }) {
  if (typeof D.setNotificationPrefs !== "function") throw notDeployed();
  const row = await D.setNotificationPrefs(sb, { pushAssigned, pushDone });
  return row ? normalizePrefs(row) : { pushAssigned, pushDone };
}
