// Writes are off while offline or while the backend is being updated (ADR 0005 section 7, flow spec 11).
// A write control carries data-write="<key>" (keys in copy.mjs). When writes are blocked it gets aria-disabled="true" and data-offline
// (still focusable, still named), a reason line, and activating it announces the reason instead of acting.
import { WRITE_REASONS, UPDATING_REASON, OFFLINE_LINE } from "./copy.mjs";
import { announce } from "../core/dom.mjs";

let updating = false;
export const setUpdating = (on) => { updating = on; refreshWrites(); };
export const writesBlocked = () => updating || navigator.onLine === false;
const reasonFor = (key) => (updating ? UPDATING_REASON : WRITE_REASONS[key] ?? OFFLINE_LINE);
let n = 0;

export function refreshWrites(root = document) {
  const blocked = writesBlocked();
  root.querySelectorAll("[data-write]").forEach((el) => {
    const id = (el.dataset.writeId ??= `w${++n}`);
    const why = document.getElementById(`why-${id}`);
    if (!blocked) {
      if (el.hasAttribute("data-offline") || el.hasAttribute("data-updating")) { el.removeAttribute("aria-disabled"); el.removeAttribute("data-offline"); el.removeAttribute("data-updating"); }
      why?.remove();
      const left = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x && x !== `why-${id}`);
      if (left.length) el.setAttribute("aria-describedby", left.join(" ")); else el.removeAttribute("aria-describedby");
      return;
    }
    el.setAttribute("aria-disabled", "true");
    el.removeAttribute(updating ? "data-offline" : "data-updating");
    el.setAttribute(updating ? "data-updating" : "data-offline", "");
    const text = reasonFor(el.dataset.write);
    if (why) { why.textContent = text; return; }
    const span = document.createElement("span");
    span.id = `why-${id}`;
    // Cards and the Add button keep the line for screen readers only (the banner already says it); buttons with room show it.
    span.className = el.dataset.whyHidden === "" ? "visually-hidden" : "btn__why";
    span.textContent = text;
    if (el.classList.contains("fab") || el.dataset.whyInside === "") el.append(span); else el.after(span);
    const ids = new Set((el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)); ids.add(span.id);
    el.setAttribute("aria-describedby", [...ids].join(" "));
  });
}

// Capture-phase: runs before every other click handler on the page, so a dimmed control can never act.
export function installGuard() {
  document.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-write][data-offline], [data-write][data-updating]");
    if (!el) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    announce(reasonFor(el.dataset.write));
  }, true);
  window.addEventListener("online", () => refreshWrites());
  window.addEventListener("offline", () => refreshWrites());
}

/** Use at the top of a submit handler. True means "stop": the reason was announced. */
export function blockedWrite(key) {
  if (!writesBlocked()) return false;
  announce(updating ? UPDATING_REASON : (WRITE_REASONS[key] ?? OFFLINE_LINE));
  return true;
}
