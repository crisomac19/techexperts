// Photo field: two real file inputs, one with capture (opens the camera) and one without (opens the library), per flow spec 7.2.
// The picked file is resized and re-encoded at once (lib/photo.mjs); the preview is a blob: URL of the re-encoded image, never the original.
import { h, icon, announce } from "../core/dom.mjs";
import { setFieldError, clearFieldError } from "../core/form.mjs";
import { preparePhoto, objectUrl, revoke } from "../lib/photo.mjs";

let n = 0;

/** @returns {{ el: HTMLElement, get(): object|null, set(p): void, clear(): void, error(msg: string): void, focus(): void }} */
export function photoPicker({ label, hint, required = false, onChange } = {}) {
  const id = `pick${++n}`;
  let photo = null, previewUrl = null;
  const input = (suffix, capture) => h("input", { class: "picker__input", id: `${id}-${suffix}`, type: "file", accept: "image/*", capture: capture ? "environment" : false, "aria-describedby": `${id}-hint` });
  const takeIn = input("take", true), chooseIn = input("choose", false);
  const takeBtn = h("label", { class: "btn btn--secondary picker__button", for: takeIn.id }, icon("camera"), "Take photo");
  const chooseBtn = h("label", { class: "btn btn--secondary picker__button", for: chooseIn.id }, icon("photo"), "Choose photo");
  const row = h("div", { class: "picker__choices" }, takeIn, takeBtn, chooseIn, chooseBtn);
  const hintEl = h("span", { class: "field__hint", id: `${id}-hint`, text: hint ?? "" });
  const preview = h("div", { class: "picker__preview", hidden: true });
  const err = h("p", { class: "field__error", id: `${id}-err` });
  const el = h("div", { class: "field picker", "aria-busy": "false" },
    h("span", { class: "field__label", id: `${id}-label`, text: label }), hintEl, preview, row, err);
  el.setAttribute("role", "group"); el.setAttribute("aria-labelledby", `${id}-label`);

  function showPreview() {
    revoke(previewUrl); previewUrl = photo ? objectUrl(photo.blob) : null;
    preview.replaceChildren();
    preview.hidden = !photo; row.hidden = !!photo;
    if (!photo) return;
    const replace = h("button", { type: "button", class: "btn btn--secondary btn--compact", text: "Replace" });
    replace.addEventListener("click", () => chooseIn.click());
    const remove = h("button", { type: "button", class: "btn btn--quiet btn--compact btn--critical", text: "Remove" });
    remove.addEventListener("click", () => { api.clear(); chooseBtn.focus(); });
    preview.append(h("figure", { class: "photo" }, h("div", { class: "photo__frame" }, h("img", { class: "photo__img", src: previewUrl, width: 400, height: 300, alt: "The photo you picked" })), h("figcaption", { class: "photo__caption", text: "Ready to add." })),
      h("div", { class: "picker__actions" }, replace, remove));
  }
  async function pick(file) {
    if (!file) return;
    api.clearError();
    el.setAttribute("aria-busy", "true"); hintEl.textContent = "Preparing photo…"; announce("Preparing photo…");
    try { photo = await preparePhoto(file); showPreview(); onChange?.(photo); }
    catch { api.error("That photo couldn't be prepared. Try a different one."); }
    finally { el.setAttribute("aria-busy", "false"); hintEl.textContent = hint ?? ""; }
  }
  for (const i of [takeIn, chooseIn]) i.addEventListener("change", () => { const f = i.files?.[0]; i.value = ""; pick(f); });

  const api = {
    el,
    get: () => photo,
    set(p) { photo = p; showPreview(); },
    clear() { photo = null; showPreview(); api.clearError(); onChange?.(null); },
    // H3: both file inputs are described by the error (focus lands on Take photo, which is the first one), and it is said once in the live region.
    error(msg) {
      el.classList.add("picker--invalid");
      setFieldError(chooseIn, msg);
      takeIn.setAttribute("aria-invalid", "true");
      const ids = new Set((takeIn.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)); ids.add(err.id);
      takeIn.setAttribute("aria-describedby", [...ids].join(" "));
      announce(msg);
    },
    clearError() {
      el.classList.remove("picker--invalid"); clearFieldError(chooseIn);
      takeIn.removeAttribute("aria-invalid");
      takeIn.setAttribute("aria-describedby", `${id}-hint`);
    },
    focus() { (photo ? preview.querySelector("button") : takeIn)?.focus(); },
    destroy() { revoke(previewUrl); },
  };
  return api;
}
