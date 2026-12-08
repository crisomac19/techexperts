// Every /app/ page starts here: register the worker, wire the shell, load the settings, build the auth client.
// Returns the auth object, or null when N1 "can't start" has taken over the page.
import { getAuth } from "../auth/index.js";
import { registerServiceWorker } from "./register-sw.mjs";
import { resolveConfig } from "./config.mjs";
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
  await auth.sweepAbandonedRecovery(); // a recovery session left behind by an abandoned reset is ended on the next page load
  return auth;
}
