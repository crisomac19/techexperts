// Every /app/ page starts here: register the worker, wire the shell, load the settings, build the auth client.
// Returns the auth object, or null when N1 "can't start" has taken over the page.
import { getAuth } from "../auth/index.js";
import { registerServiceWorker } from "./register-sw.mjs";
import { resolveConfig, getOnesignalAppId, onesignalSwitchedOff } from "./config.mjs";
import { configurePush, retireOneSignalWorker } from "./push.mjs";
import { configureNotifyApi } from "../lib/notify-api.mjs";
import { showCantStart } from "./cant-start.mjs";
import { initChrome } from "./chrome.mjs";
import { setBanner, clearBanner } from "./banner.mjs";
import { clearDeviceData } from "./session.mjs";

export async function boot() {
  initChrome();
  registerServiceWorker({
    onUpdateReady: (apply) => setBanner("update", "info", "A new version is ready.", { actionLabel: "Reload", onAction: () => { clearBanner("update"); apply(); } }),
  });
  let auth;
  try { auth = await getAuth({ config: await resolveConfig() }); }
  catch (err) { showCantStart(err); return null; }
  auth.registerSignOutCleanup(clearDeviceData);
  startNotifications(auth);
  await auth.sweepAbandonedRecovery(); // a recovery session left behind by an abandoned reset is ended on the next page load
  return auth;
}

// Job notifications (ADR 0007, security review NT-SEC-7). Nothing here asks for permission or loads the SDK unless the app ID is set and this device
// is already on (or still linked and needs its logout). Sign-out logs the device out of OneSignal through the auth module's own cleanup list.
function startNotifications(auth) {
  const appId = getOnesignalAppId();
  if (onesignalSwitchedOff()) retireOneSignalWorker().catch(() => {}); // N9-6: kill switch confirmed by the server: drop the /push/onesignal/ worker only
  const push = configurePush({ auth, appId });
  const api = configureNotifyApi({ auth, isLive: () => Boolean(appId) });
  auth.registerSignOutCleanup(() => push.signOutCleanup()); // runs on this tab's sign-out and when another tab signs out
  auth.onAuthChange((event) => { if (event === "SIGNED_IN") auth.getUserId().then((id) => push.onSignedIn(id)).catch(() => {}); });
  window.addEventListener("online", () => { api.resendPending().catch(() => {}); });
  (async () => {
    const id = (await auth.isSignedIn()) ? await auth.getUserId() : "";
    await push.reconcile(id);                        // before any login(): finish a pending logout, or fix a wrong External ID
    if (id) await api.resendPending();               // a job change whose alert call never went out, within 10 minutes, once
  })().catch(() => {});
}
