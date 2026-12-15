// B4 Job detail (flow spec 8): status, who has it, the actions each person may take, details, photos and History.
// Photos load here only (download() with the member's own session, shown as object URLs, revoked when the screen goes away).
import { boot } from "../core/boot.mjs";
import { getAskTimEnabled } from "../core/config.mjs";
import { watchReturnFocus, restoreReturnFocus } from "../lib/return-focus.mjs";
import { h, icon, enterScreen, announce, isOnline } from "../core/dom.mjs";
import { setBanner, clearBanner } from "../core/banner.mjs";
import { requireSession, watchSession } from "../core/session.mjs";
import { setFlash, takeFlashIf } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { setBusy, isBusy } from "../core/form.mjs";
import { watchOffline, setLastUpdated } from "../lib/offline.mjs";
import { refreshWrites, setUpdating, blockedWrite } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { getJob, jobEvents, jobPhotos, createPhotoLoader, uploadPhoto, addPhotoRow, getPro, savePro, removePro } from "../lib/board-data.mjs";
import { readCache } from "../lib/board-cache.mjs";
import { makeNames, permissions, dueText, stamp, dayStamp, newestPhoto, ACTIVE } from "../lib/board-model.mjs";
import { categoryLabel, severityLabel, repeatLabel, CHECK_COPY, UPDATING_BANNER } from "../lib/copy.mjs";
import { explain, showAlert } from "../components/report.mjs";
import { COPY as PROS } from "../lib/pros-copy.mjs";
import { createSavedPro, proCard, needsProCard } from "../components/saved-pro.mjs";
import { statusChip, bandChip } from "../components/chips.mjs";
import { makeSheet, confirmSheet } from "../components/sheet.mjs";
import { photoPicker } from "../components/photo-picker.mjs";
import { loadErrorCard, updatingCard, skeleton } from "../components/state-cards.mjs";
import { claim, start, handBack, check, assign, markDone, reopen, more, hasMore } from "../components/job-actions.mjs";
import { getPush } from "../core/push.mjs";
import { createOfferCard } from "../components/notify-card.mjs";
import { NT } from "../lib/notify-copy.mjs";
import { deviceState, offerVariant, cardAllowed, isDismissed, createDismissStore, assignedToMeBy, movedAwayFromMe } from "../lib/push-model.mjs";

const $ = (s) => document.querySelector(s);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const auth = await boot();
watchReturnFocus();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  const sb = auth.supabase;
  const root = $("#job");
  const id = new URLSearchParams(location.search).get("id") ?? "";
  const S = { me: "", household: null, members: [], job: null, events: null, photos: null, pro: null, proErr: null, loaded: false, focusStatus: false, focusSel: null, offerAssign: null, card: null };
  const dismissals = createDismissStore();
  const savedPro = createSavedPro({ auth }); // the saved business's details: one call per visit, in memory only
  const proHref = () => `/app/job/pros/?id=${encodeURIComponent(id)}`;
  let loader = createPhotoLoader(sb);
  const leave = () => loader.revokeAll();
  window.addEventListener("pagehide", leave);

  watchOffline({ onChange: (online) => { if (online && S.loaded) load({ silent: true }); else if (!online && S.loaded) drawPro(); } }); // going offline redraws the saved pro as "A pro is saved. Connect to see their details."

  const removedPage = () => {
    document.title = "Job – Hearthlist"; $("h1").textContent = "This job was removed.";
    root.removeAttribute("aria-busy");
    root.replaceChildren(h("a", { class: "btn btn--primary", href: "/app/", text: "Back to jobs" }));
    enterScreen("Job removed");
  };

  async function load({ silent = false } = {}) {
    if (!UUID.test(id)) { removedPage(); return; }
    if (!silent) root.replaceChildren(skeleton(2));
    setUpdating(false); clearBanner("updating");
    try {
      const ctx = await loadHousehold(auth);
      if (!ctx.household) { location.replace("/app/start/"); return; }
      let job, events = null, photos = null, savedAt = ctx.savedAt, cached = ctx.cached, pro = null, proErr = null;
      if (!cached) {
        try {
          job = await getJob(sb, id); savedAt = Date.now();
          if (job && job.status !== "cancelled") {
            let pr;
            [events, photos, pr] = await Promise.all([jobEvents(sb, id).catch(() => null), jobPhotos(sb, id).catch(() => null), getPro(sb, id).then((row) => ({ row }), (e) => ({ e }))]);
            if (pr.e) { proErr = pr.e.code; pro = readCache(ctx.me)?.pros?.[id] ?? null; } else pro = pr.row; // an unreadable saved pro never takes the whole job page down
          }
        } catch (e) { if (e.code !== "network_error") throw e; cached = true; }
      }
      if (cached) { const c = readCache(ctx.me); job = c?.jobs?.find((j) => j.id === id); savedAt = c?.savedAt ?? savedAt; pro = c?.pros?.[id] ?? null; if (!job) throw Object.assign(new Error("network_error"), { code: "network_error" }); }
      if (!job || job.status === "cancelled") { removedPage(); return; }
      if (S.job?.id !== job.id || !silent) leave(), (loader = createPhotoLoader(sb));
      Object.assign(S, { me: ctx.me, household: ctx.household, members: ctx.members, job, events, photos, pro, proErr, loaded: true, offline: cached });
      setLastUpdated(savedAt); // the banner shows it only while offline (spec 6.6)
      render();
    } catch (err) {
      const text = explain(err, { where: "load" }); if (text == null) return;
      if (S.loaded && silent) { if (err.code === "not_deployed") setBanner("updating", "info", UPDATING_BANNER); else toast(text); refreshWrites(); return; }
      root.removeAttribute("aria-busy");
      root.replaceChildren(err.code === "not_deployed" ? updatingCard(() => load()) : loadErrorCard("Couldn't load this job. Check your connection and try again.", () => load()));
      refreshWrites();
    }
  }
  const env = {
    get sb() { return sb; }, get me() { return S.me; }, get household() { return S.household; }, get members() { return S.members; },
    get names() { return makeNames(S.members, S.me); },
    refresh: async (o = {}) => { S.focusStatus = true; await load({ silent: true }); },
    afterRemove: () => { setFlash("job_removed"); location.replace("/app/"); },
    afterAssign: (uid) => { S.offerAssign = uid; }, // the creator just picked another member: the offer card (N1a) may show on the refresh that follows
  };

  // ---------------------------------------------------------------- render
  function render() {
    const j = S.job, names = makeNames(S.members, S.me), tz = S.household.timezone, p = permissions(j, S.me, names.ids), now = new Date();
    $("h1").textContent = j.title;
    const nm = (uid) => names.name(uid, { you: true });
    const chip = statusChip(j.status); chip.id = "status-chip"; chip.setAttribute("tabindex", "-1");
    const nodes = [];

    if (j.status === "reopened" && j.reopen_reason) {
      const who = [...(S.events ?? [])].find((e) => e.event === "reopened")?.actor_id;
      nodes.push(h("div", { class: "banner" }, icon("arrow-uturn-left"), h("div", { class: "banner__body" }, who ? `Reopened by ${names.by(who)}: "${j.reopen_reason}"` : `Reopened: "${j.reopen_reason}"`)));
    }
    nodes.push(h("div", { class: "detail__chips" }, bandChip(j.urgency_band), chip));
    const line = j.status === "done" ? `Done by ${names.by(j.completed_by)}.` : j.status === "verified" ? `Checked off. Done by ${names.by(j.completed_by)}.`
      : !j.assignee_id ? "Nobody has this yet." : j.assignee_id === S.me ? "You have this." : `${names.name(j.assignee_id)} has this.`;
    nodes.push(h("p", { text: line }));
    // v2.3 summary lines (NT-47 to NT-50). They state facts, so they are right however she got here. The lines above stay as they are.
    const summary = (text) => nodes.push(h("p", { class: "detail__summary", text }));
    const review = j.status === "done" || j.status === "verified"; // Photos move above Details for these two (Wren 10.4)
    if (j.status === "done" && p.check && j.completed_at) summary(NT.finished(names.name(j.completed_by), dayStamp(j.completed_at, tz)));
    else if (j.status === "verified" && j.verified_by) summary(NT.alreadyChecked(names.name(j.verified_by, { you: true })));
    else if (j.assignee_id === S.me && ["open", "assigned", "reopened"].includes(j.status) && assignedToMeBy(S.events, S.me, j.assignee_id)) summary(NT.gaveYou(names.name(assignedToMeBy(S.events, S.me, j.assignee_id).by)));
    else if (ACTIVE.has(j.status) && movedAwayFromMe(S.events, S.me, j.assignee_id)) summary(NT.withNow(names.name(j.assignee_id)));

    // actions (flow spec 8.2); every write control carries data-write so offline dims it
    const act = [];
    const btn = (cls, label, action, write) => h("button", { type: "button", class: `btn ${cls}`, dataset: { action, write }, text: label });
    if (p.check) act.push(btn("btn--primary", "Looks good", "check", "check"), btn("btn--secondary", "Reopen", "reopen", "reopen"));
    else if (p.waitingForOthers) nodes.push(h("p", { class: "sheet__note", text: CHECK_COPY.waiting }));
    else if (p.active) {
      if (p.claim) act.push(btn("btn--primary", j.status === "needs_pro" ? "I'll handle it" : "Claim", "claim", "claim"));
      if (p.markDone) act.push(btn(p.mine ? "btn--primary" : "btn--secondary", "Mark done", "mark-done", "done"));
      if (p.start) act.push(btn("btn--secondary", "I'm on it", "start", "who"));
      if (p.handBack) act.push(btn("btn--quiet", "Hand back", "hand-back", "who"));
      if (p.assign) act.push(btn("btn--quiet", "Assign to…", "assign", "who"));
    }
    if (act.length) nodes.push(h("div", { class: "detail__actions" }, act));
    nodes.push(h("div", { id: "pro-slot" }, proSection(j, names, tz)));
    const offer = offerCard(j, names);
    if (offer) nodes.push(offer);
    if (getAskTimEnabled() && ACTIVE.has(j.status)) { // Ask Tim row (flow E1): not on Done, Checked or removed jobs, and not at all when the feature is off
      nodes.push(h("section", { class: "card tim-row", "aria-labelledby": "tim-row-t" },
        h("div", { class: "tim-row__head" }, h("span", { class: "tim-row__mark", "aria-hidden": "true" }, icon("wrench-screwdriver")), h("p", { class: "tim-row__text", id: "tim-row-t", text: "Not sure how to fix it?" })),
        h("a", { class: "btn btn--secondary tim-row__go", href: `/app/tim/?job=${encodeURIComponent(j.id)}`, "aria-label": `Ask Tim about: ${j.title}`, dataset: { returnFocus: "ask-tim" }, text: "Ask Tim" })));
    }
    const photosSection = () => h("section", { "aria-labelledby": "p-t" }, h("h2", { class: "section-title", id: "p-t", text: "Photos" }), h("div", { class: review ? "photo-pair photo-pair--review" : "photo-pair", id: "photos" }));
    if (review) nodes.push(photosSection()); // Photos, then Details: the person came to look at the after photo

    // details
    const due = dueText(j, tz, now);
    const rows = [];
    const fact = (k, v) => v ? rows.push(h("div", { class: "facts__row" }, h("dt", { text: k }), h("dd", {}, v))) : null;
    fact("Room", j.room);
    fact("Category", categoryLabel(j.category));
    fact("Severity", severityLabel(j.severity));
    fact("Due", due ? h("span", { class: due.overdue ? "job__due--overdue" : false }, due.overdue ? icon("exclamation-circle") : null, due.text) : null);
    if (j.repeat_unit) {
      fact("Repeats", `${repeatLabel(j.repeat_unit, j.repeat_every)}. The next one is added when this one is marked done.`);
    }
    fact("Added by", `${names.name(j.created_by)}, ${dayStamp(j.created_at, tz)}`);
    fact("Notes", j.notes);
    nodes.push(h("section", { class: "card", "aria-labelledby": "d-t" }, h("h2", { class: "card__title", id: "d-t", text: "Details" }), h("dl", { class: "facts" }, rows)));

    // photos
    if (!review) nodes.push(photosSection());

    // history
    nodes.push(h("section", { class: "card", "aria-labelledby": "h-t" }, h("h2", { class: "card__title", id: "h-t", text: "History" }), h("ol", { class: "history" }, history(j, names, tz))));

    root.removeAttribute("aria-busy");
    root.replaceChildren(...nodes);
    renderPhotos(j, names, tz, p);
    // More in the navbar
    const slot = $("#navbar-more");
    slot.replaceChildren(hasMore(p) ? h("button", { type: "button", class: "navbar__action", "aria-haspopup": "dialog", dataset: { action: "more" }, text: "More" }) : "");
    refreshWrites();
    ensurePro();
    if (!render.done) { enterScreen(j.title); render.done = true; } else document.title = `${j.title} – Hearthlist`;
    restoreReturnFocus("ask-tim");
    if (S.focusStatus) { S.focusStatus = false; $("#status-chip")?.focus({ preventScroll: true }); }
    if (S.focusSel) { const el = $(S.focusSel); S.focusSel = null; el?.focus({ preventScroll: true }); }
  }

  // ---------------------------------------------------------------- the notification offer (N1a, N1b), flow spec notifications.md 4.2
  // One card per visit. After she answers it stays (as its result line) until she leaves; a refresh never rebuilds it mid-flow.
  function offerCard(j, names) {
    if (S.card?.done) return S.card.el;
    const push = getPush(), me = S.me;
    const state = deviceState({ live: push.live, hasHousehold: true, ios: push.ios, standalone: push.standalone(), supported: push.supported(), permission: push.permission(), linked: push.isLinked(me) });
    const want = offerVariant({ job: j, me, events: S.events, justAssignedTo: S.offerAssign, nameOf: (id) => names.name(id) });
    if (!want || S.offline || !cardAllowed({ state, online: isOnline(), dismissed: isDismissed(dismissals.get(me)) })) { S.card = null; return null; }
    if (S.card?.variant === want.variant) return S.card.el;
    const card = createOfferCard({
      variant: want.variant, ios: state === "ios", name: want.name, push, store: dismissals, userId: me,
      onDismiss: () => { S.card?.el.remove(); S.card = null; S.offerAssign = null; ($('[data-action="assign"]') ?? $(".detail__actions .btn") ?? $("h1"))?.focus({ preventScroll: true }); },
    });
    card.variant = want.variant;
    S.card = card;
    return card.el;
  }

  // ---------------------------------------------------------------- B12 the saved pro (and the Needs a pro card when there is none)
  function proSection(j, names, tz) {
    if (S.pro) {
      const entry = S.offline || !isOnline() ? null : savedPro.get(S.pro.placeId);
      return proCard({ pro: S.pro, entry, offline: S.offline || !isOnline(), needsPro: j.status === "needs_pro", active: ACTIVE.has(j.status), who: names.by(S.pro.savedBy), day: dayStamp(S.pro.savedAt, tz), href: proHref() });
    }
    if (j.status === "needs_pro") {
      if (S.proErr === "not_deployed") return h("section", { class: "card" }, h("p", { role: "alert", text: UPDATING_BANNER }));
      return needsProCard(proHref());
    }
    return "";
  }
  const drawPro = () => { const slot = $("#pro-slot"); if (!slot || !S.job) return; const names = makeNames(S.members, S.me); slot.replaceChildren(proSection(S.job, names, S.household.timezone)); refreshWrites(slot); };
  // One request per visit per saved business; a refresh after a claim or an edit finds the answer in memory.
  function ensurePro() { if (S.pro && !S.offline && isOnline()) savedPro.ensure(id, S.pro.placeId, drawPro) && drawPro(); }

  async function removeSavedPro(opener) {
    if (blockedWrite("remove-pro")) return;
    const j = S.job, placeId = S.pro?.placeId, undoable = j.status === "needs_pro";
    if (!undoable) { // Undo would be a second save, which only works in Needs a pro: confirm instead (flow spec 8.3)
      const ok = await confirmSheet({ title: PROS.removeAlertTitle, text: PROS.removeAlertText, confirm: PROS.removePro, cancel: PROS.keepPro, destructive: true, opener });
      if (!ok) return;
    }
    try { await removePro(sb, id); } catch (err) {
      const text = explain(err, { where: "" }); if (text) toast(err.code === "not_allowed" ? PROS.cantDo : text);
      if (err.code === "bad_state" || err.code === "not_allowed" || err.code === "not_found") await load({ silent: true });
      return;
    }
    if (undoable) {
      S.focusSel = "#find-pros";
      toast(PROS.removedToast, { ms: 8000, action: { label: PROS.undo, onClick: () => undoRemove(placeId) } });
    } else S.focusStatus = true;
    await load({ silent: true });
  }
  async function undoRemove(placeId) {
    if (blockedWrite("save-pro")) return;
    try { await savePro(sb, id, placeId); } catch (err) {
      if (err.code === "bad_state") toast(PROS.undoFail); else { const t = explain(err, { where: "" }); if (t) toast(t); }
      await load({ silent: true }); return;
    }
    toast(PROS.undoDone); S.focusSel = "#pro-h"; await load({ silent: true });
  }

  function history(j, names, tz) {
    const nm = (uid, lower) => { const n = names.name(uid, { you: true }); return lower && n === "You" ? "you" : n; };
    const when = (iso) => h("time", { datetime: iso, text: stamp(iso, tz) });
    let events = S.events;
    if (!events) { // offline: only what the job's own row remembers
      events = [{ event: "created", actor_id: j.created_by, created_at: j.created_at }];
      if (j.completed_at) events.push({ event: "done", actor_id: j.completed_by, created_at: j.completed_at });
      if (j.verified_at) events.push({ event: "verified", actor_id: j.verified_by, created_at: j.verified_at });
      events.reverse();
    }
    const firstReopen = events.find((e) => e.event === "reopened");
    return events.map((e) => {
      const a = nm(e.actor_id);
      const text = {
        created: e.assignee_id ? (e.assignee_id === e.actor_id ? `${a} added this job and took it.` : `${a} added this job for ${nm(e.assignee_id, true)}.`) : `${a} added this job.`,
        claimed: `${a} claimed it.`, assigned: `${a} assigned it to ${nm(e.assignee_id, true)}.`, unassigned: `${a} handed it back.`, started: `${a} started it.`,
        done: `${a} marked it done, with a photo.`, verified: `${a} checked it off.`, reopened: `${a} reopened it.`, needs_pro: `${a} marked it Needs a pro.`, cancelled: `${a} removed it from the board.`, pro_saved: PROS.history.pro_saved(a), pro_removed: PROS.history.pro_removed(a),
      }[e.event] ?? `${a} updated it.`;
      return h("li", {}, h("span", { text }), e === firstReopen && j.reopen_reason ? h("span", { text: `"${j.reopen_reason}"` }) : null, when(e.created_at));
    });
  }

  // ---------------------------------------------------------------- photos
  async function renderPhotos(j, names, tz, p) {
    const box = $("#photos");
    const before = newestPhoto(S.photos, "before"), after = newestPhoto(S.photos, "after"); // newest of each kind: a reopen and a redo leaves two after photos (H1)
    const tile = (kind, row) => {
      const label = kind === "before" ? "Before" : "After";
      if (S.offline || !isOnline()) return placeholder("photo--offline", "photo", "Photos need a connection.");
      if (!S.photos) return placeholder("photo--broken", "photo", "Couldn't load this photo.", () => load({ silent: true }));
      if (!row) {
        const ph = placeholder("photo--empty", "photo", kind === "before" ? "No before photo yet." : "The after photo appears when the job is done.");
        if (kind === "before" && p.active) ph.append(h("button", { type: "button", class: "btn btn--secondary btn--compact", dataset: { action: "add-photo", write: "photo" }, text: "Add a before photo" }));
        return ph;
      }
      const fig = h("figure", { class: "photo photo--loading", "aria-busy": "true" }, h("div", { class: "photo__frame" }, h("span", { class: "visually-hidden", text: "Loading photo" })));
      loader.load(row.storage_path).then((url) => {
        const alt = kind === "before" ? `Before photo for: ${j.title}, added by ${names.name(row.uploaded_by)}, ${dayStamp(row.created_at, tz)}.` : `After photo for: ${j.title}, by ${names.name(row.uploaded_by)}, ${dayStamp(row.created_at, tz)}.`;
        const b = h("button", { type: "button", class: "photo", dataset: { action: "view", url, alt, caption: kind === "after" && j.completion_note ? j.completion_note : `${label}: ${dayStamp(row.created_at, tz)}` } },
          h("span", { class: "photo__frame" }, h("img", { class: "photo__img", src: url, width: 400, height: 300, alt }), h("span", { class: "photo__label", text: label })),
          h("span", { class: "photo__caption", text: kind === "after" && j.completion_note ? j.completion_note : `${label}: ${dayStamp(row.created_at, tz)}` }));
        fig.replaceWith(b);
      }).catch(() => fig.replaceWith(placeholder("photo--broken", "photo", "Couldn't load this photo.", () => renderPhotos(j, names, tz, p))));
      return fig;
    };
    if (box.classList.contains("photo-pair--review")) box.replaceChildren(tile("after", after), tile("before", before)); // After first, in the DOM, so focus order matches the eye
    else box.replaceChildren(tile("before", before), tile("after", after));
    refreshWrites(box);
  }
  function placeholder(cls, ic, text, retry) {
    const inner = h("div", { class: "photo__placeholder" }, icon(ic), h("span", { text }));
    if (retry) { const b = h("button", { type: "button", class: "btn btn--secondary btn--compact", text: "Try again" }); b.addEventListener("click", retry); inner.append(b); }
    return h("figure", { class: `photo ${cls}` }, h("div", { class: "photo__frame" }, inner));
  }
  function viewer(url, alt, caption, opener) {
    const d = h("dialog", { class: "viewer", "aria-label": "Photo" }, h("button", { type: "button", class: "viewer__close", text: "Close" }), h("img", { class: "viewer__img", dataset: { testid: "photo-viewer-img" }, src: url, alt, width: 1600, height: 1200 }), h("p", { class: "viewer__caption", text: caption }));
    d.querySelector("button").addEventListener("click", () => d.close());
    d.addEventListener("close", () => { d.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); });
    document.body.append(d); d.showModal(); d.querySelector("button").focus();
  }

  function addBeforePhoto(opener) {
    if (blockedWrite("photo")) return;
    const s = makeSheet({ title: "Add a before photo", save: { label: "Save", form: "bp-form", write: "photo" }, opener });
    const picker = photoPicker({ label: "Photo", hint: "A before photo helps whoever takes it on." });
    const alert = h("div", { role: "alert" });
    const form = h("form", { id: "bp-form", method: "post", novalidate: true, class: "sheet__form" }, alert, picker.el);
    s.body.append(form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isBusy(s.save) || blockedWrite("photo")) return;
      const photo = picker.get();
      if (!photo) { picker.error("Take or choose a photo first."); picker.focus(); return; }
      setBusy(s.save, true, "Saving…");
      try { const path = await uploadPhoto(sb, { householdId: S.household.household_id, choreId: S.job.id, blob: photo.blob }); await addPhotoRow(sb, S.job.id, "before", path); }
      catch (err) { setBusy(s.save, false); const t = err.code === "limit_reached" ? explain(err, { where: "photo" }) : explain(err); showAlert(alert, t ?? "Couldn't save. Check your connection and try again."); return; }
      picker.destroy(); s.close(); toast("Photo added."); await load({ silent: true });
    });
    s.onClose = () => picker.destroy();
    s.open();
  }

  root.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const a = t.dataset.action, j = S.job;
    if (a === "claim") await claim(env, j);
    else if (a === "start") await start(env, j);
    else if (a === "hand-back") await handBack(env, j);
    else if (a === "check") await check(env, j);
    else if (a === "assign") assign(env, j, t);
    else if (a === "mark-done") markDone(env, j, t);
    else if (a === "reopen") reopen(env, j, t);
    else if (a === "add-photo") addBeforePhoto(t);
    else if (a === "view") viewer(t.dataset.url, t.dataset.alt, t.dataset.caption, t);
    else if (a === "remove-pro") await removeSavedPro(t);
    else if (a === "change-pro") location.assign(t.dataset.href); // the Find pros page; the capture-phase guard has already stopped this while offline
    else if (a === "retry-pro" && S.pro) { savedPro.retry(id, S.pro.placeId, drawPro); drawPro(); }
  });
  $("#navbar-more").addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const names = makeNames(S.members, S.me);
    more(env, S.job, permissions(S.job, S.me, names.ids), t);
  });
  $(".navbar__action")?.prepend(icon("chevron-left"));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.loaded) load({ silent: true }); });
  const flash = takeFlashIf(["pro_saved", "pro_replaced", "job_changed"]);
  await load();
  if (flash === "pro_saved" || flash === "pro_replaced") { toast(flash === "pro_saved" ? PROS.savedToast : PROS.replacedToast); $("#pro-h")?.focus({ preventScroll: false }); }
  else if (flash === "job_changed") toast(PROS.changed);
}
