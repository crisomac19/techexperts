// Install help (flow spec app-shell.md section 6). Android and desktop Chromium: the real prompt from beforeinstallprompt.
// iPhone and iPad: instructions only, there is no install API. Installing is not a permission; nothing here asks for one.
import { h, icon } from "./dom.mjs";
import { getOnesignalAppId } from "./config.mjs";
import { NT } from "../lib/notify-copy.mjs";

const DISMISS_KEY = "hl.install.dismissed";
const DAYS_30 = 30 * 24 * 3600 * 1000;
let deferred = null;
let installed = false;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn());

// Registered when this module loads, so an early event is not missed.
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; tell(); });
window.addEventListener("appinstalled", () => { deferred = null; installed = true; tell(); });

export const onInstallChange = (fn) => listeners.add(fn);
export const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ua = navigator.userAgent;
const isIos = () => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/.test(ua);

// "installed" | "ios" | "prompt" | "manual-android" | "manual-other"
export function installKind() {
  if (isStandalone() || installed) return "installed";
  if (isIos()) return "ios";
  if (deferred) return "prompt";
  return isAndroid() ? "manual-android" : "manual-other";
}

export function wasDismissedRecently() {
  try { const t = Number(localStorage.getItem(DISMISS_KEY)); return t > 0 && Date.now() - t < DAYS_30; } catch { return false; }
}
export function rememberDismissed() { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* blocked */ } }

// Runs the browser's own dialog. Must be called from a tap. Returns "accepted" | "dismissed" | "failed".
export async function runInstall() {
  const ev = deferred;
  deferred = null;
  if (!ev) return "failed";
  try {
    const res = await ev.prompt();
    return (res?.outcome ?? (await ev.userChoice).outcome) === "accepted" ? "accepted" : "dismissed";
  } catch { return "failed"; }
}

// Title and body nodes for the card and the sheet. `kind` from installKind().
export function installContent(kind, { onInstall } = {}) {
  if (kind === "ios") {
    return {
      title: "Add Hearthlist to your Home Screen",
      nodes: [h("ol", {},
        h("li", {}, "Tap Share (or open the page menu, then tap Share). ", icon("arrow-up-on-square")),
        h("li", { text: "Scroll down and tap Add to Home Screen." }),
        h("li", { text: "Leave Open as Web App on, if you see it, then tap Add." }),
        h("li", { text: "Open Hearthlist from your Home Screen." }),
        getOnesignalAppId() ? h("li", { text: NT.installStep }) : null)], // NT-52: only once job notifications are live
    };
  }
  if (kind === "prompt") {
    const btn = h("button", { type: "button", class: "btn btn--primary", text: "Install" });
    btn.addEventListener("click", () => onInstall?.(btn));
    return { title: "Install Hearthlist", nodes: [h("p", { text: "Open it from its own icon, full screen, like any other app." }), btn] };
  }
  return { title: "Install Hearthlist", nodes: [h("p", { text: "Open your browser's menu, then tap Install app or Add to Home screen." })] };
}
