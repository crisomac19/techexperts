// Bottom sheets and alerts on <dialog> (flow spec 14, Sable's recipes). Sheets have a toolbar (Cancel, title) and, when there is a primary action, a footer pinned to the bottom with the one Save button.
// Focus moves in, is trapped by showModal(), Escape means Cancel, a tap on the backdrop means Cancel, focus returns to the opener.
import { h } from "../core/dom.mjs";
import { refreshWrites, writesBlocked } from "../lib/guard.mjs";
import { OFFLINE_LINE, UPDATING_BANNER } from "../lib/copy.mjs";

let n = 0;
const backdropHit = (dialog, e) => {
  if (e.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right;
};

/**
 * @param {object} o  title; cancel: label of the leading button ("Cancel" or "Close"); save: { label, form, write } for the trailing button, or null
 * @returns {{dialog, titleEl, body, save, guard, onClose, returnTo, tryClose, close, open}}
 */
export function makeSheet({ title, cancel = "Cancel", save = null, opener = document.activeElement } = {}) {
  const id = `sheet-${++n}`;
  const titleEl = h("h2", { class: "sheet__title", id: `${id}-t`, tabindex: "-1", text: title });
  const cancelBtn = h("button", { type: "button", class: "btn btn--quiet btn--compact sheet__cancel", text: cancel });
  const saveBtn = save ? h("button", { type: "submit", form: save.form, class: "btn btn--primary sheet__save", dataset: { write: save.write, whyHidden: "" }, text: save.label }) : null;
  const note = h("p", { class: "sheet__note", hidden: true });
  const body = h("div", { class: "stack" });
  const dialog = h("dialog", { class: "sheet", "aria-labelledby": `${id}-t` }, h("div", { class: "sheet__handle", "aria-hidden": "true" }),
    h("div", { class: "sheet__bar" }, cancelBtn, titleEl), note, body, saveBtn ? h("div", { class: "sheet__footer" }, saveBtn) : null);
  const api = { dialog, titleEl, body, save: saveBtn, cancelBtn, guard: null, onClose: null, returnTo: opener };
  // `guard()` may return false to keep the sheet open (the "Discard this job?" check).
  api.tryClose = async () => { if (api.guard && (await api.guard()) === false) return; dialog.close(); };
  api.close = () => dialog.close();
  cancelBtn.addEventListener("click", () => api.tryClose());
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); api.tryClose(); });
  dialog.addEventListener("click", (e) => { if (backdropHit(dialog, e)) api.tryClose(); });
  // The one line at the top of a sheet while changes are off (flow spec 11); the Save button also carries its own reason for screen readers.
  const syncNote = () => { const on = writesBlocked(); note.hidden = !on || !save; note.textContent = on ? (navigator.onLine === false ? OFFLINE_LINE : UPDATING_BANNER) : ""; refreshWrites(dialog); };
  window.addEventListener("online", syncNote); window.addEventListener("offline", syncNote);
  dialog.addEventListener("close", () => {
    window.removeEventListener("online", syncNote); window.removeEventListener("offline", syncNote);
    dialog.remove();
    api.onClose?.();
    const back = api.returnTo;
    if (back?.isConnected) back.focus({ preventScroll: true });
  });
  api.open = (focusEl) => {
    document.body.append(dialog);
    dialog.showModal();
    syncNote();
    (focusEl ?? titleEl).focus({ preventScroll: true });
    return api;
  };
  return api;
}

/** A centred alert (HIG Alerts, Sable's dialog.alert). Resolves true when the confirm button is chosen. The safe choice has focus.
 *  `info: true` shows one "Got it"-style button. */
export function confirmSheet({ title, text, confirm, cancel = "Cancel", destructive = false, info = false, opener = document.activeElement } = {}) {
  return new Promise((resolve) => {
    const id = `alert-${++n}`;
    let answer = false;
    const safe = h("button", { type: "button", class: "btn btn--secondary", text: info ? confirm : cancel });
    const buttons = [safe];
    if (!info) {
      const ok = h("button", { type: "button", class: `btn ${destructive ? "btn--destructive" : "btn--primary"}`, text: confirm });
      ok.addEventListener("click", () => { answer = true; dialog.close(); });
      buttons.unshift(ok);
    }
    const dialog = h("dialog", { class: "alert", "aria-labelledby": `${id}-t`, "aria-describedby": `${id}-b` },
      h("h2", { class: "alert__title", id: `${id}-t`, text: title }), h("p", { class: "alert__body", id: `${id}-b`, text }), h("div", { class: "alert__actions" }, buttons));
    safe.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); resolve(answer); });
    document.body.append(dialog);
    dialog.showModal();
    safe.focus();
  });
}
