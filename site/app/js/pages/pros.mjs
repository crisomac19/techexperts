// B11 Find pros (flow spec docs/design/flows/find-a-pro.md 5 to 7, 11 to 13; Sable's visual spec 5.2 and 5.3).
// The household's ZIP is asked once, here. The trade starts from the job's category. One POST /api/pros/search per search.
// Results live in this page's memory only: no localStorage, no sessionStorage, no IndexedDB, no service-worker cache, nothing in a log.
// Returning from a phone call never refetches: nothing here listens for visibilitychange, and a reload shows the form, not the old results.
import { boot } from "../core/boot.mjs";
import { h, icon, enterScreen, isOnline } from "../core/dom.mjs";
import { requireSession, watchSession, loginUrl } from "../core/session.mjs";
import { setFlash, takeFlashIf } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { setBusy, isBusy, setFieldError, clearFieldError } from "../core/form.mjs";
import { watchOffline } from "../lib/offline.mjs";
import { refreshWrites, setUpdating, blockedWrite } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { getJob, getPro, savePro, setZip } from "../lib/board-data.mjs";
import { readCache } from "../lib/board-cache.mjs";
import { SAFETY_KEYS } from "../lib/copy.mjs";
import { COPY, TRADES, PROS_OFFLINE_LINE } from "../lib/pros-copy.mjs";
import { tradeForCategory, tradeLabel, isStartingPointOnly, shouldAutoSearch, normalizeZip, checkDetails, failureFor } from "../lib/pros-model.mjs";
import { searchPros, ProsError } from "../lib/pros-api.mjs";
import { resultCard, panelHead, gmAttr, thirdParty, allAttributions, stateCard, honestNote } from "../components/pro-parts.mjs";
import { showAlert, explain } from "../components/report.mjs";
import { zipFailure } from "../components/zip-sheet.mjs";
import { loadErrorCard, updatingCard } from "../components/state-cards.mjs";

const $ = (s) => document.querySelector(s);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  const sb = auth.supabase;
  const root = $("#pros"), statusEl = $("#pros-status");
  const id = new URLSearchParams(location.search).get("id") ?? "";
  const navType = performance.getEntriesByType?.("navigation")?.[0]?.type ?? "navigate"; // "navigate" only when she came from a link; reload and Back are not an arrival
  const jobUrl = () => `/app/job/?id=${encodeURIComponent(id)}`;
  const S = { me: "", household: null, job: null, zip: null, trade: "handyman", details: "", savedPlaceId: null, view: { kind: "none" }, hasSearched: false, notKept: false, searching: false, editingZip: false, gen: 0 };
  const say = (t) => { statusEl.textContent = ""; setTimeout(() => { statusEl.textContent = t; }, 50); }; // a changed node is announced; an unchanged one is not

  watchOffline({ offlineText: PROS_OFFLINE_LINE }); // no automatic search when the connection comes back: she presses Search (it spends quota)

  const removedPage = () => {
    document.title = "Find pros – Hearthlist"; $("h1").textContent = "This job was removed.";
    root.removeAttribute("aria-busy");
    root.replaceChildren(h("a", { class: "btn btn--primary", href: "/app/", text: "Back to jobs" }));
    enterScreen("Job removed");
  };
  const toSession = () => { setFlash("expired"); location.replace(loginUrl(location.pathname + location.search)); };
  const toJob = (flash) => { setFlash(flash); location.replace(jobUrl()); };

  // ---------------------------------------------------------------- loading the job
  async function load() {
    if (!UUID.test(id)) { removedPage(); return; }
    try {
      const ctx = await loadHousehold(auth);
      if (!ctx.household) { location.replace("/app/start/"); return; }
      let job, pro = null, cached = ctx.cached;
      if (!cached) {
        try { job = await getJob(sb, id); pro = await getPro(sb, id).catch(() => null); } catch (e) { if (e.code !== "network_error") throw e; cached = true; }
      }
      if (cached) { const c = readCache(ctx.me); job = c?.jobs?.find((j) => j.id === id); pro = c?.pros?.[id] ?? null; if (!job) throw Object.assign(new Error("network_error"), { code: "network_error" }); }
      if (!job || job.status === "cancelled") { removedPage(); return; }
      if (job.status !== "needs_pro") { toJob("job_changed"); return; } // search and save work only while the job is Needs a pro
      Object.assign(S, { me: ctx.me, household: ctx.household, job, zip: ctx.household.zip ?? null, trade: tradeForCategory(job.category), savedPlaceId: pro?.placeId ?? null });
      start();
    } catch (err) {
      const text = explain(err, { where: "load" }); if (text == null) return;
      root.removeAttribute("aria-busy");
      root.replaceChildren(err.code === "not_deployed" ? updatingCard(() => load()) : loadErrorCard("Couldn't load this job. Check your connection and try again.", () => load()));
      refreshWrites();
    }
  }

  function start() {
    const back = $("#back");
    back.href = jobUrl(); back.textContent = S.job.title; back.setAttribute("aria-label", `Back to ${S.job.title}`); back.prepend(icon("chevron-left"));
    root.removeAttribute("aria-busy");
    const nodes = [];
    if (SAFETY_KEYS.has(S.job.category)) nodes.push(h("div", { class: "banner pros-note", role: "note" }, icon("information-circle"), h("div", { class: "banner__body" }, h("p", { text: COPY.safety }))));
    S.topEl = h("div", { class: "stack" }); S.belowEl = h("div", { class: "stack" });
    nodes.push(S.topEl, S.belowEl);
    root.replaceChildren(...nodes);
    if (takeFlashIf(["needs_pro_marked"])) toast(COPY.marked);
    if (S.zip && navType !== "navigate") S.notKept = true; // reload or Back: results are never kept
    renderTop(); renderBelow();
    enterScreen("Find pros");
    if (shouldAutoSearch({ navType, zip: S.zip, category: S.job.category, online: isOnline() })) runSearch({ auto: true });
  }

  // ---------------------------------------------------------------- the ZIP ask, the ZIP line and the form
  function zipField({ id: fid, value = "", hintId, errId }) {
    const input = h("input", { class: "field__input field__input--zip", id: fid, type: "text", inputmode: "numeric", autocomplete: "postal-code", maxlength: "10", placeholder: "12345", value, "aria-describedby": `${hintId} ${errId}` });
    const err = h("p", { class: "field__error", id: errId, role: "alert" });
    return { input, err };
  }
  function zipAsk() {
    const { input, err } = zipField({ id: "zip", hintId: "zip-h", errId: "zip-e" });
    const alert = h("div", { role: "alert" });
    const btn = h("button", { type: "submit", class: "btn btn--primary", dataset: { write: "save" }, text: COPY.askButton });
    const form = h("form", { class: "stack", novalidate: true }, alert,
      h("div", { class: "field" }, h("label", { class: "field__label", for: "zip", text: COPY.zipLabel }), h("div", { class: "field__control" }, input), h("p", { class: "field__hint", id: "zip-h", text: COPY.zipHint }), err), btn);
    form.addEventListener("submit", (e) => { e.preventDefault(); saveZip(input, btn, alert, "ask"); });
    return h("section", { class: "card zip-ask", "aria-labelledby": "za-h" }, h("h2", { class: "card__title", id: "za-h", text: COPY.askTitle }), h("p", { class: "zip-ask__text", text: COPY.askText }), form);
  }
  function zipLine() {
    if (!S.editingZip) {
      const change = h("button", { type: "button", class: "btn btn--quiet btn--compact", id: "zip-change", dataset: { write: "zip" }, "aria-label": COPY.changeLabel, text: COPY.change });
      change.addEventListener("click", () => { if (blockedWrite("zip")) return; S.editingZip = true; renderTop(); $("#zip-edit")?.focus(); });
      return h("p", { class: "zip-line" }, h("span", { class: "zip-line__text" }, `${COPY.searchingNear} `, h("span", { class: "zip-line__zip", text: S.zip })), change);
    }
    const { input, err } = zipField({ id: "zip-edit", value: S.zip, hintId: "zip-eh", errId: "zip-ee" });
    const alert = h("div", { role: "alert" });
    const save = h("button", { type: "submit", class: "btn btn--primary btn--compact", dataset: { write: "zip" }, text: "Save" });
    const cancel = h("button", { type: "button", class: "btn btn--quiet btn--compact", text: "Cancel" });
    cancel.addEventListener("click", () => { S.editingZip = false; renderTop(); $("#zip-change")?.focus(); });
    const form = h("form", { class: "zip-edit", novalidate: true }, alert,
      h("div", { class: "field" }, h("label", { class: "field__label", for: "zip-edit", text: COPY.zipLabel }), h("div", { class: "field__control" }, input), err), h("p", { class: "field__hint", id: "zip-eh", text: COPY.changeNote }), h("div", { class: "zip-edit__actions" }, save, cancel));
    form.addEventListener("submit", (e) => { e.preventDefault(); saveZip(input, save, alert, "edit"); });
    return form;
  }
  function formCard() {
    const select = h("select", { class: "field__input", id: "trade", "aria-describedby": "trade-h" }, TRADES.map(([k, l]) => h("option", { value: k, text: l })));
    select.value = S.trade;
    select.addEventListener("change", () => { S.trade = select.value; });
    const words = h("input", { class: "field__input", id: "words", maxlength: "60", autocomplete: "off", value: S.details, "aria-describedby": "words-h words-e" });
    words.addEventListener("input", () => { S.details = words.value; });
    const wordsErr = h("p", { class: "field__error", id: "words-e", role: "alert" });
    const btn = h("button", { type: "submit", class: "btn btn--primary", id: "search-btn", dataset: { write: "search" }, text: S.hasSearched ? COPY.searchAgain : COPY.search });
    const form = h("form", { class: "stack", novalidate: true },
      h("div", { class: "field" }, h("label", { class: "field__label", for: "trade", text: COPY.tradeLabel }), h("div", { class: "field__control" }, select),
        h("p", { class: "field__hint", id: "trade-h", text: isStartingPointOnly(S.job.category) ? COPY.tradeHintOther : COPY.tradeHint })),
      h("div", { class: "field" }, h("label", { class: "field__label", for: "words", text: COPY.detailsLabel }), h("div", { class: "field__control" }, words), h("p", { class: "field__hint", id: "words-h", text: COPY.detailsHint }), wordsErr), btn);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (isBusy(btn) || blockedWrite("search")) return;
      clearFieldError(words);
      const d = checkDetails(words.value);
      if (!d.ok) { setFieldError(words, COPY.detailsBad); words.focus(); return; }
      S.details = d.value;
      runSearch({ auto: false });
    });
    return h("div", { class: "card pros-form" }, h("div", {}, zipLine()), form);
  }
  function renderTop() { S.topEl.replaceChildren(S.zip ? formCard() : zipAsk()); refreshWrites(S.topEl); }

  async function saveZip(input, btn, alertSlot, mode) {
    if (isBusy(btn) || blockedWrite(btn.dataset.write)) return;
    clearFieldError(input); alertSlot.replaceChildren();
    const z = normalizeZip(input.value);
    if (!z.ok) { setFieldError(input, z.error === "empty" ? COPY.zipEmpty : COPY.zipBad); input.focus(); return; }
    setBusy(btn, true, COPY.saving);
    try { await setZip(sb, S.household.household_id, z.zip); } catch (err) {
      setBusy(btn, false);
      const t = zipFailure(err); if (t == null) return;
      if (err.code === "not_deployed") { S.view = { kind: "updating" }; renderBelow(); return; }
      showAlert(alertSlot, t); return;
    }
    S.zip = S.household.zip = z.zip; S.editingZip = false;
    renderTop();
    if (mode === "edit") $("#zip-change")?.focus({ preventScroll: true });
    if (!isStartingPointOnly(S.job.category) || S.hasSearched) runSearch({ auto: true, prefix: COPY.zipSaved });
    else { S.view = { kind: "ready" }; renderBelow(); say(COPY.zipSaved); }
  }

  // ---------------------------------------------------------------- below the form: the note, then loading, results or a state
  function renderBelow() {
    const v = S.view, kids = [];
    if (!S.zip) { S.belowEl.replaceChildren(v.kind === "updating" ? updatingCard(() => { S.view = { kind: "none" }; renderBelow(); }) : ""); return; }
    if (v.kind === "ready") kids.push(h("p", { class: "empty__hint", text: COPY.ready }));
    if (S.notKept && v.kind === "none") kids.push(h("p", { class: "empty__hint", text: COPY.notKept }));
    kids.push(honestNote()); // Hearthlist's own words: always visible with the form, and outside Google's panel
    if (v.kind === "loading") kids.push(loadingEl(v));
    else if (v.kind === "results") kids.push(resultsEl(v));
    else if (v.kind === "state") kids.push(v.el);
    else if (v.kind === "updating") kids.push(updatingCard(() => runSearch({ auto: false })));
    S.belowEl.replaceChildren(...kids);
    refreshWrites(S.belowEl);
  }
  const skel = () => h("li", { class: "pros-skel" }, h("span", { class: "skeleton skeleton--title" }), h("span", { class: "skeleton skeleton--line-short" }), h("span", { class: "skeleton skeleton--line" }),
    h("div", { class: "pros-skel__actions" }, h("span", { class: "skeleton" }), h("span", { class: "skeleton" }), h("span", { class: "skeleton" })));
  const loadingEl = (v) => h("section", { class: "pros-results", "aria-busy": "true" }, h("h2", { class: "pros-results__title", id: "load-t", text: `Finding pros near ${v.zip}…` }), h("ul", { class: "pros-skeleton", "aria-hidden": "true" }, [skel(), skel(), skel()]));
  function resultsEl(v) {
    const attrs = allAttributions(v.results);
    return h("section", { class: "pros-results pros-results--in", "aria-labelledby": "res-h" },
      h("h2", { class: "pros-results__title", id: "res-h", tabindex: "-1", text: `Results for ${tradeLabel(v.trade).toLowerCase()} near ${v.zip}` }),
      h("div", { class: "gm-panel" }, panelHead(attrs), h("ul", { class: "pros-list" }, v.results.map((p) => resultCard(p, { saved: p.place_id === S.savedPlaceId }))), h("div", { class: "gm-panel__foot" }, gmAttr(), thirdParty(attrs))));
  }
  const retryBtn = () => { const b = h("button", { type: "button", class: "btn btn--secondary", text: "Try again" }); b.addEventListener("click", () => runSearch({ auto: false })); return b; };
  const backBtn = () => h("a", { class: "btn btn--secondary", href: jobUrl(), text: "Back to the job" });
  function failureCard(f) {
    const ic = f.kind === "rate" ? "clock" : f.kind === "paused" || f.kind === "not_configured" ? "information-circle" : "exclamation-triangle";
    return stateCard({ icon: ic, error: f.kind === "generic" || f.kind === "server" || f.kind === "bad_input", title: f.title, text: f.text, button: f.action === "retry" ? retryBtn() : f.action === "back" ? backBtn() : null });
  }

  function syncSearchBtn(busy) {
    const btn = $("#search-btn"); if (!btn) return;
    setBusy(btn, busy, COPY.searching);
    if (!busy) { btn.textContent = S.hasSearched ? COPY.searchAgain : COPY.search; delete btn.dataset.label; }
  }

  // ---------------------------------------------------------------- the search
  async function runSearch({ auto, prefix = "" }) {
    if (S.searching) return;
    if (!isOnline()) { blockedWrite("search"); return; }
    S.searching = true; S.notKept = false;
    const gen = ++S.gen, trade = S.trade, zip = S.zip, details = S.details;
    S.view = { kind: "loading", zip }; renderBelow(); syncSearchBtn(true);
    say(`${prefix ? `${prefix} ` : ""}Finding pros near ${zip}…`);
    const slow = setTimeout(() => { const t = $("#load-t"); if (t && gen === S.gen) { t.textContent = `Finding pros near ${zip}… This is taking a little longer.`; say("This is taking a little longer."); } }, 8000);
    let focusResults = false;
    try {
      const results = await searchPros(auth, { choreId: id, trade, details });
      if (gen !== S.gen) return;
      S.hasSearched = true;
      const label = tradeLabel(trade).toLowerCase();
      if (!results.length) {
        S.view = { kind: "state", el: stateCard({ icon: "magnifying-glass", title: `Nothing found for ${label} near ${zip}.`, text: "Try a different trade, or fewer words. If the ZIP code isn't right, change it.", alert: false }) };
        say(`Nothing found for ${label} near ${zip}.`);
      } else {
        S.view = { kind: "results", results, trade, zip };
        say(`${results.length === 1 ? "1 result" : `${results.length} results`} for ${label} near ${zip}.`);
        focusResults = !auto; // she pressed Search: move to the results. On arrival she hasn't acted, so focus stays put
      }
    } catch (err) {
      if (gen !== S.gen) return;
      const f = failureFor(err instanceof ProsError ? err : new ProsError("network"), "search");
      if (f.kind === "session") { toSession(); return; }
      if (f.kind === "removed") { removedPage(); return; }
      if (f.kind === "changed") { toJob("job_changed"); return; }
      if (f.kind === "zip") { S.zip = S.household.zip = null; S.view = { kind: "none" }; renderTop(); renderBelow(); say(COPY.askTitle); return; }
      S.view = { kind: "state", el: failureCard(f) };
    } finally {
      clearTimeout(slow);
      if (gen === S.gen) { S.searching = false; renderBelow(); syncSearchBtn(false); }
    }
    if (focusResults) $("#res-h")?.focus({ preventScroll: false });
  }

  // ---------------------------------------------------------------- Save to this job
  root.addEventListener("click", async (e) => {
    const btn = e.target.closest('button[data-action="save-pro"]'); if (!btn) return;
    const li = btn.closest("li.pro"), pro = S.view.results?.find((p) => p.place_id === li?.dataset.placeId);
    if (!pro || isBusy(btn) || blockedWrite("save-pro")) return;
    li.querySelector(".pro__error")?.remove();
    setBusy(btn, true, "Saving…");
    try { await savePro(sb, id, pro.place_id); } catch (err) {
      setBusy(btn, false);
      if (err.code === "bad_state") { toJob("job_changed"); return; }
      if (err.code === "not_found") { removedPage(); return; }
      const text = explain(err); if (text == null) return;
      const msg = err.code === "not_allowed" ? COPY.cantDo : err.code === "not_deployed" ? text : COPY.cantSavePro;
      btn.after(h("p", { class: "pro__error", role: "alert" }, icon("exclamation-triangle"), h("span", { text: msg })));
      return;
    }
    // Back to the job. The business name stays in this page's memory only (it is Google's, so it is not carried across pages): the job page toasts without it.
    setFlash(S.savedPlaceId && S.savedPlaceId !== pro.place_id ? "pro_replaced" : "pro_saved");
    location.assign(jobUrl());
  });

  setUpdating(false);
  await load();
}
