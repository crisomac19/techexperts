// In-app install UI (MDN "Trigger installation from your PWA"; web.dev "Installation prompt").
// Chromium only: iOS has no beforeinstallprompt, so the iOS sheet is a separate path.
export function setupInstallButton(button, { onOutcome = () => {} } = {}) {
  let deferred = null;
  button.hidden = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // keep the browser's mini-infobar away; we choose the moment
    deferred = event;
    button.hidden = false;
  });

  button.addEventListener("click", async () => {
    if (!deferred) return;
    const { outcome } = await deferred.prompt(); // "accepted" | "dismissed"
    onOutcome(outcome);
    disable(); // prompt() works once per event
  });

  window.addEventListener("appinstalled", disable); // installed via browser UI too

  function disable() {
    deferred = null;
    button.hidden = true;
  }
}

export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; // iOS
