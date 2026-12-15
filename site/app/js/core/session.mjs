// Session helpers for the signed-in screens. The server decides access; this only chooses what to show and where to go.
import { setFlash } from "./flash.mjs";
import { safeNext, clearTimKeys } from "../auth/index.js";

export const loginUrl = (next) => `/app/login/?next=${encodeURIComponent(safeNext(next))}`;
export const nextFromQuery = () => safeNext(new URLSearchParams(location.search).get("next"));

let loggingOut = false;

// A dead session leaves no household data behind on this device (only the board cache; the carried invite code must survive the login).
const dropBoardCache = () => { try { localStorage.removeItem("hl.data.board.v1"); } catch { /* blocked */ } };

// Sign-out cleanup (registerSignOutCleanup): drop anything cached for the household on this device.
// Convention for later features: household data lives in localStorage keys starting "hl.data." or the IndexedDB database "hl-outbox".
export async function clearDeviceData() {
  try { Object.keys(localStorage).filter((k) => k.startsWith("hl.data.")).forEach((k) => localStorage.removeItem(k)); } catch { /* blocked */ }
  try { indexedDB?.deleteDatabase("hl-outbox"); } catch { /* none */ }
  try { sessionStorage.removeItem("hl.carry.email"); sessionStorage.removeItem("hl.carry.invite"); } catch { /* blocked */ }
}

export async function requireSession(auth) {
  const had = auth.hasStoredSession(); // asked before isSignedIn(), which may drop a dead session
  if (await auth.isSignedIn()) return true;
  if (had) { setFlash("expired"); dropBoardCache(); clearTimKeys(sessionStorage); } // a cold start with a dead session (refresh refused): S8, not a plain log in
  location.replace(loginUrl(location.pathname + location.search));
  return false;
}

// A session that dies while a signed-in screen is open (revoked elsewhere, refresh failed) goes to S8.
export function watchSession(auth) {
  auth.onAuthChange((event) => {
    if (event === "SIGNED_OUT" && !loggingOut) { setFlash("expired"); dropBoardCache(); location.replace(loginUrl(location.pathname + location.search)); }
  });
}

export async function logOut(auth) {
  loggingOut = true;
  await auth.signOut(); // runs cleanups even on error
  setFlash("logged_out");
  location.replace("/app/login/");
}

// For display only: the signed-in account's email ("" when signed out). Never logged or stored.
export const currentEmail = (auth) => auth.getEmail();

// The signed-in user's id, for reads that filter by it (getOwnProfile). Never displayed or logged.
export const currentUserId = (auth) => auth.getUserId();
