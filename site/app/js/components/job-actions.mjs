// What a person can do to a job: one function per row of flow spec 8.2, each a single RPC (ADR 0005 section 2).
// Shared by the board (Claim, Mark done on a card) and the detail screen. `env` is supplied by the page:
//   { sb, me, household, members, names, refresh(): Promise, afterRemove(): void }
import { h, announce } from "../core/dom.mjs";
import { setBusy, isBusy } from "../core/form.mjs";
import { toast } from "../core/toast.mjs";
import { makeSheet, confirmSheet } from "./sheet.mjs";
import { photoPicker } from "./photo-picker.mjs";
import { explain, showAlert } from "./report.mjs";
import { openJobForm } from "./job-form.mjs";
import { blockedWrite } from "../lib/guard.mjs";
import { CHECK_COPY } from "../lib/copy.mjs";
import { claimJob, assignJob, startJob, completeJob, verifyJob, reopenJob, needsPro, removeJob, uploadPhoto } from "../lib/board-data.mjs";

const ERR_WHERE = { check: "check", reopen: "check", assign: "creator", remove: "creator", edit: "creator" };

/** Runs one RPC, then toasts. bad_state and not_allowed also refresh, so the screen shows what the server says now. */
async function simple(env, job, key, call, okText) {
  if (blockedWrite(key)) return false;
  try { await call(); } catch (err) {
    const text = explain(err, { where: ERR_WHERE[key] ?? "", creatorName: env.names.name(job.created_by) });
    if (text) toast(text);
    if (err.code === "bad_state" || err.code === "not_allowed" || err.code === "not_found") await env.refresh();
    return false;
  }
  if (okText) toast(okText);
  await env.refresh();
  return true;
}

export const claim = (env, job) => simple(env, job, "claim", () => claimJob(env.sb, job.id), `On your list: ${job.title}.`);
export const start = (env, job) => simple(env, job, "who", () => startJob(env.sb, job.id), "Marked as in progress.");
export const handBack = (env, job) => simple(env, job, "who", () => assignJob(env.sb, job.id, null), "Handed back to the board.");
export const check = (env, job) => simple(env, job, "check", () => verifyJob(env.sb, job.id), `${job.title} is checked off.`);

// ---- B7 Assign
export function assign(env, job, opener) {
  const s = makeSheet({ title: "Assign this job", opener });
  const rows = [
    ...(job.assignee_id !== env.me ? [[env.me, "Me"]] : []),
    ...env.members.filter((m) => m.user_id !== env.me && m.user_id !== job.assignee_id).sort((a, b) => a.display_name.localeCompare(b.display_name)).map((m) => [m.user_id, m.display_name]),
    ...(job.assignee_id ? [[null, "Nobody (open to anyone)"]] : []),
  ];
  s.body.append(h("div", { class: "stack" }, rows.map(([uid, label]) => {
    const b = h("button", { type: "button", class: "btn btn--secondary", dataset: { write: "who" }, text: label });
    b.addEventListener("click", async () => {
      if (isBusy(b) || blockedWrite("who")) return;
      setBusy(b, true, "Assigning…");
      try { await assignJob(env.sb, job.id, uid); } catch (err) {
        setBusy(b, false);
        const text = explain(err, { where: "creator", creatorName: env.names.name(job.created_by) }); if (text) showAlert(alert, text);
        if (err.code === "bad_state") { s.close(); toast(text); await env.refresh(); }
        return;
      }
      s.close();
      toast(uid === env.me ? `On your list: ${job.title}.` : uid ? `Assigned to ${env.names.name(uid)}.` : "Handed back to the board.");
      await env.refresh();
    });
    return b;
  })));
  const alert = h("div", { role: "alert" }); s.body.prepend(alert);
  const cancel = h("button", { type: "button", class: "btn btn--secondary", text: "Cancel" }); cancel.addEventListener("click", () => s.close());
  s.actions.append(cancel);
  s.open();
}

// ---- B5 Mark done: an after photo is required
export function markDone(env, job, opener) {
  const s = makeSheet({ title: "Mark done", opener });
  const picker = photoPicker({ label: "After photo (required)", hint: "A photo lets everyone see it's done, so nobody has to ask.", required: true });
  const note = h("textarea", { class: "field__input", id: "done-note", rows: 3, maxlength: 500 });
  const alert = h("div", { role: "alert" });
  const tipKey = "hl.ui.doneTip";
  let tip = null;
  try { if (!localStorage.getItem(tipKey)) { tip = h("p", { class: "field__hint", text: "Tip: a clear photo of the finished job is all anyone needs." }); localStorage.setItem(tipKey, "1"); } } catch { /* skip */ }
  const form = h("form", { id: "done-form", method: "post", novalidate: true, class: "stack" }, h("p", { class: "sheet__subject", text: job.title }), alert, picker.el,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "done-note", text: "Note (optional)" }), h("div", { class: "field__control" }, note)), tip);
  s.body.append(form);
  const save = h("button", { type: "submit", form: "done-form", class: "btn btn--primary", dataset: { write: "done" }, text: "Mark done" });
  const cancel = h("button", { type: "button", class: "btn btn--secondary", text: "Cancel" }); cancel.addEventListener("click", () => s.tryClose());
  s.actions.append(save, cancel);
  s.guard = () => isBusy(save) ? false : true;
  let uploaded = null; // { photo, path }: a retry after a failed finish reuses the upload instead of adding another
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(save) || blockedWrite("done")) return;
    alert.replaceChildren(); picker.clearError();
    const photo = picker.get();
    if (!photo) { picker.error("Add an after photo to finish this job."); picker.focus(); return; }
    setBusy(save, true, "Uploading photo…"); announce("Uploading photo…");
    try {
      if (uploaded?.photo !== photo) uploaded = { photo, path: await uploadPhoto(env.sb, { householdId: env.household.household_id, choreId: job.id, blob: photo.blob, ext: photo.ext }) };
    } catch (err) {
      setBusy(save, false); save.textContent = "Try again";
      const text = err.code === "session" || err.code === "updating" ? explain(err) : "The photo didn't upload, so the job isn't marked done yet. Check your connection and try again.";
      showAlert(alert, text); return;
    }
    try { await completeJob(env.sb, job.id, uploaded.path, note.value.trim()); } catch (err) {
      setBusy(save, false);
      const text = explain(err, { where: "done" });
      if (err.code === "photo_missing") uploaded = null;
      if (err.code === "bad_state" || err.code === "not_found") { s.close(); if (text) toast(text); await env.refresh(); return; }
      showAlert(alert, text); return;
    }
    picker.destroy(); s.close();
    toast(`${job.title}: done. That's one less thing.`);
    await env.refresh({ focusStatus: true });
  });
  s.onClose = () => picker.destroy();
  s.open();
}

// ---- B6 Reopen
export function reopen(env, job, opener) {
  const s = makeSheet({ title: "Reopen this job", opener });
  const reason = h("textarea", { class: "field__input", id: "reopen-reason", rows: 3, maxlength: 300, "aria-describedby": "reopen-hint reopen-err" });
  const err = h("p", { class: "field__error", id: "reopen-err" });
  const alert = h("div", { role: "alert" });
  const chips = ["Not finished yet", "Needs another look", "It came back"].map((t) => {
    const b = h("button", { type: "button", class: "btn btn--secondary btn--compact", text: t });
    b.addEventListener("click", () => { reason.value = t; reason.focus(); });
    return b;
  });
  const form = h("form", { id: "reopen-form", method: "post", novalidate: true, class: "stack" }, h("p", { class: "sheet__subject", text: job.title }), alert,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "reopen-reason", text: "What still needs doing?" }), h("span", { class: "field__hint", id: "reopen-hint", text: "A short note is plenty. It shows on the job." }), h("div", { class: "field__control" }, reason), err),
    h("div", { class: "picker__actions" }, chips));
  s.body.append(form);
  const save = h("button", { type: "submit", form: "reopen-form", class: "btn btn--primary", dataset: { write: "reopen" }, text: "Reopen" });
  const cancel = h("button", { type: "button", class: "btn btn--secondary", text: "Cancel" }); cancel.addEventListener("click", () => s.tryClose());
  s.actions.append(save, cancel);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(save) || blockedWrite("reopen")) return;
    alert.replaceChildren();
    const text = reason.value.trim();
    const field = reason.closest(".field");
    if (!text) { field.classList.add("field--invalid"); reason.setAttribute("aria-invalid", "true"); err.replaceChildren("Add a short note so the next person knows what's left."); reason.focus(); return; }
    field.classList.remove("field--invalid"); reason.removeAttribute("aria-invalid"); err.replaceChildren();
    setBusy(save, true, "Reopening…");
    try { await reopenJob(env.sb, job.id, text); } catch (e2) {
      setBusy(save, false);
      const msg = explain(e2, { where: "reopen" });
      if (e2.code === "bad_state" || e2.code === "not_allowed") { s.close(); if (msg) toast(msg); await env.refresh(); return; }
      showAlert(alert, msg); return;
    }
    s.close(); toast("Reopened. The note is on the job."); await env.refresh({ focusStatus: true });
  });
  s.open(reason);
}

// ---- B8 Needs a pro (placeholder: Pro Match isn't built)
export function needsAPro(env, job, opener) {
  const s = makeSheet({ title: "Needs a pro", opener });
  const alert = h("div", { role: "alert" });
  s.body.append(alert, h("p", { text: "Pro Match isn't available yet." }), h("p", { text: "It's the part of Hearthlist that will help you find a local pro. For now, Hearthlist can't find or book one for you." }), h("p", { text: "You can keep this job on the board, marked Needs a pro, so it isn't forgotten." }));
  const keep = h("button", { type: "button", class: "btn btn--primary", dataset: { write: "job" }, text: "Keep on the board" });
  const close = h("button", { type: "button", class: "btn btn--secondary", text: "Close" }); close.addEventListener("click", () => s.close());
  keep.addEventListener("click", async () => {
    if (isBusy(keep) || blockedWrite("job")) return;
    setBusy(keep, true, "Saving…");
    try { await needsPro(env.sb, job.id); } catch (err) {
      setBusy(keep, false);
      const msg = explain(err, { where: "job" });
      if (err.code === "bad_state") { s.close(); if (msg) toast(msg); await env.refresh(); return; }
      showAlert(alert, msg); return;
    }
    s.close(); toast("Marked as Needs a pro."); await env.refresh({ focusStatus: true });
  });
  s.actions.append(keep, close);
  s.open();
}

// ---- B9 Remove from board (alert; final in v2)
export async function remove(env, job, opener) {
  if (blockedWrite("remove")) return;
  const ok = await confirmSheet({ title: "Remove this job?", text: `It leaves the board for everyone.${job.repeat_unit ? " It also stops the repeats." : ""}`, confirm: "Remove job", cancel: "Keep job", destructive: true, opener });
  if (!ok) return;
  try { await removeJob(env.sb, job.id); } catch (err) {
    const text = explain(err, { where: "remove", creatorName: env.names.name(job.created_by) }); if (text) toast(text);
    if (err.code === "bad_state" || err.code === "not_allowed") await env.refresh();
    return;
  }
  env.afterRemove();
}

// ---- More (action sheet) and Edit
export function more(env, job, perms, opener) {
  const s = makeSheet({ title: "More", opener });
  const item = (label, write, fn) => {
    const b = h("button", { type: "button", class: `btn ${label === "Remove from board" ? "btn--quiet btn--critical" : "btn--secondary"}`, dataset: { write }, text: label });
    b.addEventListener("click", () => { s.returnTo = null; s.close(); fn(); });
    return b;
  };
  const list = [];
  if (perms.edit) list.push(item("Edit job", "edit", () => edit(env, job, opener)));
  if (perms.needsPro) list.push(item("Needs a pro", "job", () => needsAPro(env, job, opener)));
  if (perms.remove) list.push(item("Remove from board", "remove", () => remove(env, job, opener)));
  s.body.append(h("div", { class: "stack" }, list));
  const cancel = h("button", { type: "button", class: "btn btn--secondary", text: "Cancel" }); cancel.addEventListener("click", () => s.close());
  s.actions.append(cancel);
  s.open();
}
export const hasMore = (p) => p.edit || p.needsPro || p.remove;

export function edit(env, job, opener) {
  openJobForm({ sb: env.sb, household: env.household, members: env.members, me: env.me, job, opener, onSaved: async () => { toast("Saved."); await env.refresh(); } });
}
export { CHECK_COPY };
