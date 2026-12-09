// Offline and "being updated" for the signed-in screens: the sticky banner with "Last updated", and the write guard.
import { watchConnection } from "../core/connection.mjs";
import { OFFLINE_LINE } from "./copy.mjs";
import { refreshWrites, installGuard } from "./guard.mjs";
import { timeText } from "./board-cache.mjs";

let savedAt = null;

/** Call after each load that shows data: `ms` is when that data was fetched (null while nothing is saved). */
export function setLastUpdated(ms) { savedAt = ms; decorate(); }

function decorate() {
  const b = document.querySelector('[data-banner="offline"]');
  if (!b) return;
  b.classList.add("banner--sticky");
  b.querySelector(".banner__meta")?.remove();
  if (savedAt) { const m = Object.assign(document.createElement("p"), { className: "banner__meta", textContent: `Last updated ${timeText(savedAt)}` }); m.dataset.testid = "last-updated"; b.querySelector(".banner__body")?.append(m); }
}

export function watchOffline({ onChange, offlineText = OFFLINE_LINE } = {}) {
  installGuard();
  watchConnection({ offlineText, onChange: (online) => { decorate(); refreshWrites(); onChange?.(online); } });
}
