// Bottom sheets and alerts on <dialog> (flow spec 14): focus moves in, is trapped by showModal(), Escape means Cancel,
// a tap on the backdrop means Cancel, focus returns to the opener. One sheet at a time; the page behind is inert.
import { h } from "../core/dom.mjs";
import { refreshWrites } from "../lib/guard.mjs";

let n = 0;

export function makeSheet({ title, opener = document.activeElement } = {}) {
  const id = `sheet-${++n}`;
  const titleEl = h("h2", { class: "sheet__title", id: `${id}-t`, tabindex: "-1", text: title });
  const body = h("div", { class: "sheet__body stack" });
  const actions = h("div", { class: "sheet__actions" });
  const dialog = h("dialog", { class: "sheet", "aria-labelledby": `${id}-t` }, h("div", { class: "sheet__handle", "aria-hidden": "true" }), titleEl, body, actions);
  const api = { dialog, titleEl, body, actions, guard: null, onClose: null, returnTo: opener };
  // `guard()` may return false to keep the sheet open (the "Discard this job?" check).
  api.tryClose = async () => { if (api.guard && (await api.guard()) === false) return; dialog.close(); };
  api.close = () => dialog.close();
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); api.tryClose(); });
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) api.tryClose();
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    api.onClose?.();
    const back = api.returnTo;
    if (back?.isConnected) back.focus({ preventScroll: true });
  });
  api.open = (focusEl) => {
    document.body.append(dialog);
    dialog.showModal();
    refreshWrites(dialog);
    (focusEl ?? titleEl).focus({ preventScroll: true });
    return api;
  };
  return api;
}

/** A confirm alert (HIG Alerts). Resolves true when the destructive/primary button is chosen. The safe choice has focus. */
export function confirmSheet({ title, text, subject, confirm, cancel = "Cancel", destructive = false, info = false, opener } = {}) {
  return new Promise((resolve) => {
    const s = makeSheet({ title, opener });
    let answer = false;
    s.body.append(h("p", {}, text, subject ? [" ", h("span", { class: "sheet__subject", text: subject })] : null));
    const safe = h("button", { type: "button", class: "btn btn--secondary", text: info ? confirm : cancel });
    if (info) { safe.addEventListener("click", () => s.close()); s.actions.append(safe); }
    else {
      const ok = h("button", { type: "button", class: `btn ${destructive ? "btn--destructive" : "btn--primary"}`, text: confirm });
      ok.addEventListener("click", () => { answer = true; s.close(); });
      safe.addEventListener("click", () => s.close());
      s.actions.append(ok, safe);
    }
    s.onClose = () => resolve(answer);
    s.open(safe);
  });
}

/** Busy state for sheet buttons without losing focus (aria-busy, not disabled). */
export const alertSlot = () => h("div", { role: "alert", class: "sheet__alert" });
