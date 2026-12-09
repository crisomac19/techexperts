// G6 ZIP code sheet (flow spec 5.5): set, change or remove the household's ZIP. Any member. The primary (Save) is the pinned footer (v2.1).
// The ZIP is a household setting, not Google data: it may sit in the board cache. It is never a street address or a location.
import { h } from "../core/dom.mjs";
import { setBusy, isBusy, setFieldError, clearFieldError } from "../core/form.mjs";
import { toast } from "../core/toast.mjs";
import { makeSheet, confirmSheet } from "./sheet.mjs";
import { explain, showAlert } from "./report.mjs";
import { blockedWrite } from "../lib/guard.mjs";
import { setZip } from "../lib/board-data.mjs";
import { COPY } from "../lib/pros-copy.mjs";
import { normalizeZip } from "../lib/pros-model.mjs";

/** Text for a failed ZIP write; null when the page is already leaving (session ended). */
export function zipFailure(err) {
  if (err?.code === "bad_input") return COPY.zipBad;
  const t = explain(err);
  if (t == null) return null;
  return err?.code === "not_deployed" ? t : COPY.zipCantSave;
}

export function openZipSheet({ sb, household, opener, onSaved }) {
  if (blockedWrite("zip")) return null;
  const current = household.zip ?? "";
  const s = makeSheet({ title: COPY.zipLabel, save: { label: "Save", form: "g6-form", write: "zip" }, opener });
  const input = h("input", { class: "field__input field__input--zip", id: "g6-z", type: "text", inputmode: "numeric", autocomplete: "postal-code", maxlength: "10", value: current, "aria-describedby": "g6-h g6-e" });
  const err = h("p", { class: "field__error", id: "g6-e", role: "alert" });
  const alert = h("div", { role: "alert" });
  const remove = current ? h("button", { type: "button", class: "btn btn--quiet btn--compact btn--critical sheet__remove", dataset: { write: "zip" }, text: COPY.g6Remove }) : null;
  const form = h("form", { id: "g6-form", method: "post", novalidate: true, class: "sheet__form" }, alert,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "g6-z", text: COPY.zipLabel }), h("div", { class: "field__control" }, input), h("p", { class: "field__hint", id: "g6-h", text: COPY.g6Hint }), err), remove);
  s.body.append(form);
  s.guard = async () => (isBusy(s.save) ? false : input.value.trim() === current ? true
    : confirmSheet({ title: "Discard your changes?", text: "What you've entered won't be saved.", confirm: "Discard changes", cancel: "Keep editing", destructive: true, opener: null }));

  const write = async (zip, done, busyBtn) => {
    setBusy(busyBtn, true, COPY.saving);
    try { await setZip(sb, household.household_id, zip); } catch (e) {
      setBusy(busyBtn, false);
      const t = zipFailure(e);
      if (t != null) showAlert(alert, t);
      return;
    }
    s.returnTo = null; s.close(); toast(done); onSaved?.();
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(s.save) || blockedWrite("zip")) return;
    alert.replaceChildren(); clearFieldError(input);
    const z = normalizeZip(input.value);
    if (!z.ok) { setFieldError(input, z.error === "empty" ? COPY.zipEmpty : COPY.zipBad); input.focus(); return; }
    await write(z.zip, COPY.zipSaved, s.save);
  });
  remove?.addEventListener("click", () => { if (!isBusy(remove) && !blockedWrite("zip")) write(null, COPY.zipRemoved, remove); });
  s.open(input);
  return s;
}
