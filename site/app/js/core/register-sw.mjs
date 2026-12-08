// The ONLY place the app registers its service worker (ADR 0003 section 7). Whole folder js/core/ is never console-writable.
// Scope is /app/. A new worker waits; the page shows "A new version is ready" and only a tap on Reload activates it.
let reloading = false;
let asked = false; // true only after she taps Reload: the first install also fires controllerchange (clients.claim) and must not reload the page

export function registerServiceWorker({ onUpdateReady } = {}) {
  if (!("serviceWorker" in navigator)) return;
  const start = async () => {
    let reg;
    try { reg = await navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }); }
    catch { return; }
    if (!reg) return; // the app works without it; installing and offline just don't
    const offer = (worker) => {
      // Only an update (a worker already controls this page). The very first install needs no banner.
      if (!navigator.serviceWorker.controller || !worker) return;
      onUpdateReady?.(() => { asked = true; worker.postMessage({ type: "SKIP_WAITING" }); });
    };
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const next = reg.installing;
      next?.addEventListener("statechange", () => { if (next.state === "installed") offer(next); });
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading || !asked) return;
      reloading = true;
      location.reload();
    });
  };
  if (document.readyState === "complete") start(); else window.addEventListener("load", start, { once: true });
}
