// The page the service worker serves when a page can't load offline. No settings, no auth: just a way to try again.
import { enterScreen } from "../core/dom.mjs";

enterScreen("You're offline");
document.addEventListener("click", (e) => { if (e.target.closest("[data-action='reload']")) location.reload(); });
