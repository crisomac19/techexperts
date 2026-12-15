// B2 Add a job and Edit job (flow spec 7): one bottom sheet. The minimum is a title. Photos are optional and go up after the job exists.
import { h, icon, announce } from "../core/dom.mjs";
import { setBusy, isBusy, setFieldError, clearFieldError } from "../core/form.mjs";
import { makeSheet, confirmSheet } from "./sheet.mjs";
import { photoPicker } from "./photo-picker.mjs";
import { explain, showAlert } from "./report.mjs";
import { blockedWrite } from "../lib/guard.mjs";
import { CATEGORIES, SAFETY_KEYS, SEVERITY, REPEATS } from "../lib/copy.mjs";
import { notifyAfter } from "../lib/notify-api.mjs";
import { createJob, updateJob, uploadPhoto, addPhotoRow } from "../lib/board-data.mjs";

const ROOMS = ["Kitchen", "Bathroom", "Bedroom", "Living room", "Laundry", "Basement", "Attic", "Garage", "Yard", "Outside", "Whole home"];
let n = 0;

function field(label, control, { hint, id } = {}) {
  const err = h("p", { class: "field__error", id: `${id}-err` });
  return h("div", { class: "field" }, h("label", { class: "field__label", for: id, text: label }), hint ? h("span", { class: "field__hint", id: `${id}-hint`, text: hint }) : null, h("div", { class: "field__control" }, control), err);
}
const input = (id, attrs = {}) => h("input", { class: "field__input", id, ...attrs });
const select = (id, options, value) => {
  const s = h("select", { class: "field__input", id });
  for (const o of options) s.append(o);
  s.value = value; return s;
};

/**
 * @param {object} o  sb, household ({household_id, timezone}), members ([{user_id, display_name}]), me, job (to edit), title (prefill), opener,
 *                    onSaved(job: {id, title}, {photoFailed}), retryPhoto(job, photo)
 */
export function openJobForm({ sb, household, members, me, job = null, title = "", titleNote = "", opener, onSaved, onPhotoRetry }) {
  const edit = !!job;
  const id = `jf${++n}`;
  const s = makeSheet({ title: edit ? "Edit job" : "Add a job", save: { label: "Save", form: id, write: "save" }, opener });
  const alert = h("div", { role: "alert" });
  const f = {};
  f.title = input(`${id}-title`, { type: "text", maxlength: 120, autocomplete: "off", enterkeyhint: "done", placeholder: "e.g. Fix the dripping faucet", value: job?.title ?? title });
  const titleField = field("What needs doing?", f.title, { id: `${id}-title`, hint: titleNote || undefined }); // titleNote: "Started from your question..." (Ask Tim, TM-38)
  if (titleNote) f.title.setAttribute("aria-describedby", `${id}-title-hint`);
  const picker = edit ? null : photoPicker({ label: "Photo (optional)", hint: "A before photo helps whoever takes it on." });

  // Who's on it (add only; editing never changes people)
  let whoBlock = null, whoNote = null;
  if (!edit) {
    const others = members.filter((m) => m.user_id !== me).sort((a, b) => a.display_name.localeCompare(b.display_name));
    const opts = [["", "Open to anyone"], [me, "Me"], ...others.map((m) => [m.user_id, m.display_name])];
    whoNote = h("p", { class: "field__hint", "aria-live": "polite" });
    whoBlock = h("fieldset", { class: "choices" }, h("legend", { class: "field__label", text: "Who's on it?" }),
      opts.map(([v, label], i) => h("label", { class: "choice" }, h("input", { type: "radio", name: `${id}-who`, value: v, checked: i === 0 }), h("span", { text: label }))), whoNote);
    whoBlock.addEventListener("change", () => {
      const v = whoBlock.querySelector("input:checked").value;
      const m = members.find((x) => x.user_id === v);
      whoNote.textContent = v && v !== me && m ? `It will show on ${m.display_name}'s list.` : "";
    });
  }

  // More details
  f.room = input(`${id}-room`, { type: "text", maxlength: 40, list: `${id}-rooms`, placeholder: "e.g. Kitchen", value: job?.room ?? "" });
  const rooms = h("datalist", { id: `${id}-rooms` }, ROOMS.map((r) => h("option", { value: r })));
  f.category = h("select", { class: "field__input", id: `${id}-cat` }, CATEGORIES.map(([g, items]) => h("optgroup", { label: g }, items.map(([k, l]) => h("option", { value: k, text: l })))));
  f.category.value = job?.category ?? "other";
  const safety = h("p", { class: "sheet__note", role: "note", hidden: true, text: "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board." });
  f.severity = select(`${id}-sev`, SEVERITY.map(([k, l]) => h("option", { value: k, text: l })), job?.severity ?? "normal");
  f.due = input(`${id}-due`, { type: "date", value: job?.due_on ?? "" });
  const clearDue = h("button", { type: "button", class: "btn btn--quiet btn--compact", text: "Clear" });
  clearDue.addEventListener("click", () => { f.due.value = ""; f.due.focus(); });
  const dueField = field("Due date (optional)", f.due, { id: `${id}-due` });
  dueField.querySelector("label").replaceWith(h("div", { class: "field__head" }, h("label", { class: "field__label", for: `${id}-due`, text: "Due date (optional)" }), clearDue));
  f.repeat = select(`${id}-rep`, REPEATS.map(([k, l]) => h("option", { value: k, text: l })), (REPEATS.find((r) => r[2] === job?.repeat_unit && r[3] === job?.repeat_every) ?? REPEATS[0])[0]);
  const drift = h("p", { class: "sheet__note", hidden: true, text: "Short months move this earlier. A job due on the 31st lands on the 28th after February and stays there." });
  f.notes = h("textarea", { class: "field__input", id: `${id}-notes`, rows: 3, maxlength: 1000 }); f.notes.value = job?.notes ?? "";
  const syncHints = () => {
    safety.hidden = !SAFETY_KEYS.has(f.category.value);
    const day = f.due.value ? Number(f.due.value.slice(8)) : 0;
    drift.hidden = !(f.repeat.value.startsWith("month") && day >= 29);
  };
  [f.category, f.due, f.repeat].forEach((el) => el.addEventListener("change", syncHints));
  const details = h("details", { class: "disclosure", open: edit }, h("summary", {}, icon("chevron-right"), "More details"),
    h("div", { class: "stack" },
      field("Room", f.room, { id: `${id}-room` }), rooms,
      field("Category", f.category, { id: `${id}-cat` }), safety,
      field("How serious is it?", f.severity, { id: `${id}-sev` }),
      dueField,
      field("Repeat", f.repeat, { id: `${id}-rep` }), drift,
      field("Notes (optional)", f.notes, { id: `${id}-notes` })));
  syncHints();

  const form = h("form", { id, method: "post", novalidate: true, class: "sheet__form" }, alert, titleField, picker?.el, whoBlock, details);
  s.body.append(form);
  const save = s.save;
  const snapshot = () => JSON.stringify([f.title.value, f.room.value, f.category.value, f.severity.value, f.due.value, f.repeat.value, f.notes.value, whoBlock?.querySelector("input:checked").value ?? "", !!picker?.get()]);
  const start = snapshot();
  s.guard = async () => {
    if (isBusy(save) || snapshot() === start) return true;
    return confirmSheet({ title: edit ? "Discard your changes?" : "Discard this job?", text: "What you've entered won't be saved.", confirm: edit ? "Discard changes" : "Discard job", cancel: "Keep editing", destructive: true, opener: null });
  };

  f.title.addEventListener("input", () => clearFieldError(f.title));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(save)) return;
    if (blockedWrite("save")) return;
    alert.replaceChildren();
    clearFieldError(f.title); clearFieldError(f.due);
    const t = f.title.value.trim();
    if (!t) { setFieldError(f.title, "Add a name for this job."); f.title.focus(); return; }
    const rep = REPEATS.find((r) => r[0] === f.repeat.value);
    if (rep[2] && !f.due.value) { details.open = true; setFieldError(f.due, "Pick a due date so we know when to repeat it."); f.due.focus(); return; }
    const data = { id: job?.id ?? crypto.randomUUID(), householdId: household.household_id, title: t, notes: f.notes.value.trim(), room: f.room.value.trim(), category: f.category.value, severity: f.severity.value, dueOn: f.due.value, repeatUnit: rep[2], repeatEvery: rep[3], assigneeId: whoBlock?.querySelector("input:checked").value || null };
    setBusy(save, true, "Saving…"); form.setAttribute("aria-busy", "true"); announce("Saving…");
    try {
      if (edit) await updateJob(sb, data); else await createJob(sb, data);
    } catch (err) {
      setBusy(save, false); form.removeAttribute("aria-busy");
      const text = explain(err, { where: err.code === "not_allowed" ? "creator" : "" });
      if (text) showAlert(alert, text);
      return;
    }
    if (!edit && data.assigneeId && data.assigneeId !== me) notifyAfter({ choreId: data.id, event: "assigned", members }); // created for someone else
    let photoFailed = false;
    const photo = picker?.get();
    if (photo) {
      try {
        const path = await uploadPhoto(sb, { householdId: data.householdId, choreId: data.id, blob: photo.blob, ext: photo.ext });
        await addPhotoRow(sb, data.id, "before", path);
      } catch { photoFailed = true; }
    }
    picker?.destroy();
    s.returnTo = opener;
    s.close();
    onSaved?.({ id: data.id, title: t }, { photoFailed, photo, edit });
  });
  s.onClose = () => picker?.destroy();
  s.open(f.title);
  // The sheet's own submit button is outside the form element's subtree: nothing to arm, the handler is bound before it is shown.
  return s;
}

/** Retry for a photo that didn't upload after the job was saved. */
export async function retryBeforePhoto(sb, { householdId, choreId, photo }) {
  const path = await uploadPhoto(sb, { householdId, choreId, blob: photo.blob, ext: photo.ext });
  await addPhotoRow(sb, choreId, "before", path);
}
