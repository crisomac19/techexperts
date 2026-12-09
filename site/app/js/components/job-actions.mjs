// What a person can do to a job: one function per row of flow spec 8.2, each a single RPC (ADR 0005 section 2).
// Shared by the board (Claim, Mark done on a card) and the detail screen. `env` is supplied by the page:
//   { sb, me, household, members, names, refresh(): Promise, afterRemove(): void }
import { h, announce, icon } from "../core/dom.mjs";
import { bannerEl } from "../core/banner.mjs";
import { initials } from "../lib/board-model.mjs";
import { setBusy, isBusy } from "../core/form.mjs";
import { toast } from "../core/toast.mjs";
import { makeSheet, confirmSheet } from "./sheet.mjs";
import { photoPicker } from "./photo-picker.mjs";
import { explain, showAlert } from "./report.mjs";
import { openJobForm } from "./job-form.mjs";
import { blockedWrite } from "../lib/guard.mjs";
import { CHECK_COPY } from "../lib/copy.mjs";
import { COPY } from "../lib/pros-copy.mjs";
import { setFlash } from "../core/flash.mjs";
import { notifyAfter } from "../lib/notify-api.mjs";
import { claimJob, assignJob, startJob, completeJob, verifyJob, reopenJob, needsPro, removeJob, uploadPhoto } from "../lib/board-data.mjs";

const ERR_WHERE = { check: "check", reopen: "check", assign: "creator", remove: "creator", edit: "creator", who: "creator" };

/** Runs one RPC, then toasts. bad_state and not_allowed also refresh, so the screen shows what the server says now. */
async function simple(env, job, key, call, okText) {
  if (blockedWrite(key)) return false;
  try { await call(); } catch (err) {
    const text = explain(err, { where: ERR_WHERE[key] ?? "" });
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
  const alert = h("div", { role: "alert" });
  const rows = [
    ...(job.assignee_id !== env.me ? [[env.me, "Me"]] : []),
    ...env.members.filter((m) => m.user_id !== env.me && m.user_id !== job.assignee_id).sort((a, b) => a.display_name.localeCompare(b.display_name)).map((m) => [m.user_id, m.display_name]),
    ...(job.assignee_id ? [[null, "Nobody (open to anyone)"]] : []),
  ];
  s.body.append(alert, h("ul", { class: "list" }, rows.map(([uid, label]) => {
    const b = h("button", { type: "button", class: "list__row list__row--action", dataset: { write: "who", whyHidden: "" } },
      uid ? h("span", { class: "avatar avatar--sm", "aria-hidden": "true", text: initials(label === "Me" ? env.names.name(env.me) : label) }) : h("span", { class: "avatar avatar--sm avatar--empty", "aria-hidden": "true" }, icon("user")), h("span", { text: label }));
    b.addEventListener("click", async () => {
      if (isBusy(b) || blockedWrite("who")) return;
      b.setAttribute("aria-busy", "true"); b.setAttribute("aria-disabled", "true");
      try { await assignJob(env.sb, job.id, uid); } catch (err) {
        b.removeAttribute("aria-busy"); b.removeAttribute("aria-disabled");
        const text = explain(err, { where: "creator" });
        if (err.code === "bad_state") { s.close(); if (text) toast(text); await env.refresh(); return; }
        showAlert(alert, text); return;
      }
      if (uid && uid !== env.me) { notifyAfter({ choreId: job.id, event: "assigned", members: env.members }); env.afterAssign?.(uid); } // not for taking it yourself or handing it back
      s.close();
      toast(uid === env.me ? `On your list: ${job.title}.` : uid ? `Assigned to ${env.names.name(uid)}.` : "Handed back to the board.");
      await env.refresh();
    });
    return h("li", {}, b);
  })));
  s.open();
}

// ---- B5 Mark done: an after photo is required
export function markDone(env, job, opener) {
  const s = makeSheet({ title: "Mark done", save: { label: "Mark done", form: "done-form", write: "done" }, opener });
  const picker = photoPicker({ label: "After photo (required)", hint: "A photo lets everyone see it's done, so nobody has to ask.", required: true });
  const note = h("textarea", { class: "field__input", id: "done-note", rows: 3, maxlength: 500 });
  const alert = h("div", { role: "alert" });
  const tipKey = "hl.ui.doneTip";
  let tip = null;
  try { if (!localStorage.getItem(tipKey)) { tip = bannerEl("info", "Tip: a clear photo of the finished job is all anyone needs."); tip.removeAttribute("role"); localStorage.setItem(tipKey, "1"); } } catch { /* skip */ }
  const form = h("form", { id: "done-form", method: "post", novalidate: true, class: "sheet__form" }, h("p", { class: "sheet__subject", text: job.title }), alert, picker.el,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "done-note", text: "Note (optional)" }), h("div", { class: "field__control" }, note)), tip);
  s.body.append(form);
  const save = s.save;
  // L4: a chosen photo or a typed note is not thrown away by a stray tap on the backdrop (same alert as Add and Edit, flow spec 12.5).
  s.guard = async () => {
    if (isBusy(save)) return false;
    if (!picker.get() && !note.value.trim()) return true;
    return confirmSheet({ title: "Discard your changes?", text: "What you've entered won't be saved.", confirm: "Discard changes", cancel: "Keep editing", destructive: true, opener: null });
  };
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
      const text = err.code === "not_authenticated" || err.code === "not_deployed" ? explain(err) : "The photo didn't upload, so the job isn't marked done yet. Check your connection and try again.";
      showAlert(alert, text); return;
    }
    try { await completeJob(env.sb, job.id, uploaded.path, note.value.trim()); } catch (err) {
      setBusy(save, false);
      const text = explain(err, { where: "done" });
      if (err.code === "photo_missing") uploaded = null;
      if (err.code === "bad_state" || err.code === "not_found") { s.close(); if (text) toast(text); await env.refresh(); return; }
      showAlert(alert, text); return;
    }
    notifyAfter({ choreId: job.id, event: "done", members: env.members }); // the server decides who is told; a one-member household sends nothing
    picker.destroy(); s.close();
    toast(`${job.title}: done. That's one less thing.`);
    env.afterDone?.(job); // the board moves focus to the next card, because this one is about to leave the list (M1)
    await env.refresh({ focusStatus: true });
  });
  s.onClose = () => picker.destroy();
  s.open();
}

// ---- B6 Reopen
export function reopen(env, job, opener) {
  const s = makeSheet({ title: "Reopen this job", save: { label: "Reopen", form: "reopen-form", write: "reopen" }, opener });
  const reason = h("textarea", { class: "field__input", id: "reopen-reason", rows: 3, maxlength: 300, "aria-describedby": "reopen-hint reopen-err" });
  const err = h("p", { class: "field__error", id: "reopen-err" });
  const alert = h("div", { role: "alert" });
  const chips = ["Not finished yet", "Needs another look", "It came back"].map((t) => {
    const b = h("button", { type: "button", class: "suggest", text: t });
    b.addEventListener("click", () => { reason.value = t; reason.focus(); });
    return b;
  });
  const form = h("form", { id: "reopen-form", method: "post", novalidate: true, class: "sheet__form" }, h("p", { class: "sheet__subject", text: job.title }), alert,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "reopen-reason", text: "What still needs doing?" }), h("span", { class: "field__hint", id: "reopen-hint", text: "A short note is plenty. It shows on the job." }), h("div", { class: "field__control" }, reason), err),
    h("div", { class: "suggest-list" }, chips));
  s.body.append(form);
  const save = s.save;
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

// ---- B8 Needs a pro (find-a-pro flow 12.2): the primary, Mark and find pros, is the pinned footer; Only mark it is the quiet one in the body.
export function needsAPro(env, job, opener) {
  const s = makeSheet({ title: "Needs a pro", cancel: "Close", save: { label: COPY.markAndFind, form: "np-form", write: "search" }, opener });
  const alert = h("div", { role: "alert" });
  const only = h("button", { type: "button", class: "btn btn--quiet btn--compact sheet__alt", dataset: { write: "job" }, text: COPY.onlyMark });
  const form = h("form", { id: "np-form", method: "post", novalidate: true });
  s.body.append(h("p", { class: "sheet__body", text: COPY.sheetBody }), alert, only, form);
  const both = [only, s.save];
  async function mark(tapped, key, then) {
    if (both.some(isBusy) || blockedWrite(key)) return;
    const other = both.find((b) => b !== tapped);
    setBusy(tapped, true, COPY.marking); other.setAttribute("aria-disabled", "true");
    alert.replaceChildren();
    try { await needsPro(env.sb, job.id); } catch (err) {
      setBusy(tapped, false); other.removeAttribute("aria-disabled");
      const msg = explain(err, { where: "job" });
      if (err.code === "bad_state") { s.close(); if (msg) toast(msg); await env.refresh(); return; }
      showAlert(alert, msg); return;
    }
    await then();
  }
  only.addEventListener("click", () => mark(only, "job", async () => { s.close(); toast(COPY.marked); await env.refresh({ focusStatus: true }); }));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    mark(s.save, "search", async () => { s.returnTo = null; s.close(); setFlash("needs_pro_marked"); location.assign(`/app/job/pros/?id=${encodeURIComponent(job.id)}`); }); // the page opens on the h1 and searches by itself
  });
  s.open();
}

// ---- B9 Remove from board (alert; final in v2)
export async function remove(env, job, opener) {
  if (blockedWrite("remove")) return;
  const ok = await confirmSheet({ title: "Remove this job?", text: `It leaves the board for everyone.${job.repeat_unit ? " It also stops the repeats." : ""}`, confirm: "Remove job", cancel: "Keep job", destructive: true, opener });
  if (!ok) return;
  try { await removeJob(env.sb, job.id); } catch (err) {
    const text = explain(err, { where: "creator" }); if (text) toast(text);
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
  s.open();
}
export const hasMore = (p) => p.edit || p.needsPro || p.remove;

export function edit(env, job, opener) {
  openJobForm({ sb: env.sb, household: env.household, members: env.members, me: env.me, job, opener, onSaved: async () => { toast("Saved."); await env.refresh(); } });
}
export { CHECK_COPY };
