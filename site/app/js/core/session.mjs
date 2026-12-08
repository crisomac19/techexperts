// Session helpers for the signed-in screens. The server decides access; this only chooses what to show and where to go.
import { setFlash } from "./flash.mjs";
import { safeNext } from "../auth/index.js";

export const loginUrl = (next) => `/app/login/?next=${encodeURIComponent(safeNext(next))}`;
export const nextFromQuery = () => safeNext(new URLSearchParams(location.search).get("next"));

let loggingOut = false;

// Sign-out cleanup (registerSignOutCleanup): drop anything cached for the household on this device.
// Convention for later features: household data lives in localStorage keys starting "hl.data." or the IndexedDB database "hl-outbox".
export async function clearDeviceData() {
  try { Object.keys(localStorage).filter((k) => k.startsWith("hl.data.")).forEach((k) => localStorage.removeItem(k)); } catch { /* blocked */ }
  try { indexedDB?.deleteDatabase("hl-outbox"); } catch { /* none */ }
  try { sessionStorage.removeItem("hl.carry.email"); } catch { /* blocked */ }
}

export async function requireSession(auth) {
  if (await auth.isSignedIn()) return true;
  location.replace(loginUrl(location.pathname));
  return false;
}

// A session that dies while a signed-in screen is open (revoked elsewhere, refresh failed) goes to S8.
export function watchSession(auth) {
  auth.onAuthChange((event) => {
    if (event === "SIGNED_OUT" && !loggingOut) { setFlash("expired"); location.replace(loginUrl(location.pathname)); }
  });
}

export async function logOut(auth) {
  loggingOut = true;
  await auth.signOut(); // runs cleanups even on error
  setFlash("logged_out");
  location.replace("/app/login/");
}

// For display only. Needs getEmail() from the auth module (asked of Iris); until then read the stored session once.
export async function currentEmail(auth) {
  if (typeof auth.getEmail === "function") return auth.getEmail();
  const { data } = await auth.supabase.auth.getSession();
  return data.session?.user?.email ?? "";
}

// The signed-in user's id, for reads that filter by it (getOwnProfile). Needs getUserId() from the auth module (asked of Iris);
// until then read the stored session once. Never displayed or logged.
export async function currentUserId(auth) {
  if (typeof auth.getUserId === "function") return auth.getUserId();
  const { data } = await auth.supabase.auth.getSession();
  return data.session?.user?.id ?? "";
}
