// The Account "Notifications" section (flow spec notifications.md 4 to 8, Sable's visual spec 4 to 6): every state, the two switches,
// the explainer sheet and "Turn off on this device". Nothing shows until the feature is live (app ID configured and the settings answer).
import { h, icon, announce, isOnline } from "../core/dom.mjs";
import { setBusy, isBusy } from "../core/form.mjs";
import { toast } from "../core/toast.mjs";
import { refreshWrites } from "../lib/guard.mjs";
import { OFFLINE_LINE } from "../lib/copy.mjs";
import { deviceState, platformOf, onVariant, createDismissStore, shouldLoadSdk } from "../lib/push-model.mjs";
import { loadPrefs, savePrefs } from "../lib/notify-prefs.mjs";
import { NT, failCode } from "../lib/notify-copy.mjs";
import { makeSheet } from "./sheet.mjs";
import { openInstallHelp } from "./install-help.mjs";
import { explain } from "./report.mjs";

const PILL = {
  off: ["bell-slash", NT.off], on: ["bell", NT.on], "on-none": ["bell", NT.onNone], blocked: ["lock-closed", NT.blocked],
  ios: ["device-phone-mobile", NT.needsHome], unsupported: ["no-symbol", NT.unsupported],
};

/** @param {{ root: HTMLElement, auth, push, userId: string, hasHousehold: boolean, store?: object }} o */
export function mountNotifySection({ root, auth, push, userId, hasHousehold, store = createDismissStore() }) {
  const sb = auth.supabase;
  const S = { prefs: null, prefsState: "idle", saving: false, linkFailed: false, failCode: "", hidden: false, last: null };
  let sheet = null;

  const stateNow = () => (S.hidden ? "hidden" : deviceState({
    live: push.live, hasHousehold, ios: push.ios, standalone: push.standalone(), supported: push.supported(),
    permission: push.permission(), linked: push.isLinked(userId),
  }));
  const pill = (ds) => h("p", { class: "notify__status", "data-state": ds, id: "notify-status", tabindex: "-1" }, icon(PILL[ds][0]), h("span", { text: PILL[ds][1] }));
  const gated = (el) => { el.dataset.write = "notify"; el.dataset.whyHidden = ""; return el; }; // dimmed offline by the shared write guard; the reason line is the section's

  // ---------------------------------------------------------------- render
  function render({ focusStatus = false, focusSel = null } = {}) {
    const st = stateNow();
    S.last = st;
    if (st === "hidden") { root.replaceChildren(); return; }
    if (shouldLoadSdk({ state: st, optedIn: false }) && isOnline()) push.ready().catch(() => {}); // init now so the tap can ask at once
    const card = h("div", { class: "card notify__card" });
    const parts = [];
    if (st === "ios") {
      const see = h("button", { type: "button", class: "btn btn--secondary", text: NT.seeHow });
      see.addEventListener("click", () => openInstallHelp(see));
      parts.push(pill("ios"), h("p", { class: "notify__text", text: NT.needsHomeLine }), h("div", { class: "notify__actions" }, see));
    } else if (st === "unsupported" || st === "unsupported-ios") {
      parts.push(pill("unsupported"), h("p", { class: "notify__text", text: st === "unsupported-ios" ? NT.unsupportedIos : NT.unsupportedLine }));
    } else if (st === "blocked") {
      const steps = { ios: NT.stepsIos, android: NT.stepsAndroid, computer: NT.stepsComputer }[platformOf(push)];
      parts.push(pill("blocked"), h("p", { class: "notify__text", text: NT.blockedLead }), h("p", { class: "notify__how", text: steps }), h("p", { class: "notify__note", text: NT.blockedClose }));
    } else if (st === "off") {
      parts.push(pill("off"), h("p", { class: "notify__text", text: NT.offLine }));
      if (S.linkFailed) parts.push(h("p", { class: "notify__error", role: "alert" }, icon("exclamation-circle"), h("span", { text: NT.failed })));
      if (S.linkFailed && S.failCode) parts.push(h("p", { class: "notify__note notify__code", text: failCode(S.failCode) }));
      const on = gated(h("button", { type: "button", class: "btn btn--primary", id: "notify-on", text: S.linkFailed ? NT.tryAgain : NT.turnOn }));
      on.addEventListener("click", () => onTurnOnTap(on));
      parts.push(h("div", { class: "notify__actions" }, on));
    } else { // "on"
      if (S.prefsState === "idle") loadPrefsNow();
      if (S.prefsState === "loading" || S.prefsState === "idle") {
        card.setAttribute("aria-busy", "true");
        parts.push(h("div", { class: "notify__skeleton" }, h("span", { class: "skeleton skeleton--pill" }), h("span", { class: "skeleton skeleton--line" }), h("span", { class: "skeleton skeleton--line-short" })));
      } else if (S.prefsState === "error") {
        const retry = h("button", { type: "button", class: "btn btn--secondary btn--compact", text: NT.tryAgain });
        retry.addEventListener("click", () => { S.prefsState = "idle"; render(); });
        parts.push(h("div", { class: "banner banner--error", role: "alert" }, icon("exclamation-circle"), h("div", { class: "banner__body" }, h("span", { text: NT.loadFailed }), h("div", { class: "banner__action" }, retry))));
      } else {
        const v = onVariant(S.prefs);
        parts.push(pill(v));
        if (v === "on-none") parts.push(h("p", { class: "notify__text", id: "notify-none", text: NT.onNoneLine }));
        parts.push(h("ul", { class: "switch-list" },
          switchRow("assigned", "pushAssigned", NT.assignedLabel, NT.assignedHint), switchRow("done", "pushDone", NT.doneLabel, NT.doneHint)),
          h("p", { class: "notify__note", text: NT.switchNote }));
        const off = gated(h("button", { type: "button", class: "btn btn--quiet", text: NT.turnOff }));
        off.addEventListener("click", onTurnOff);
        parts.push(h("div", { class: "notify__actions" }, off));
      }
    }
    card.append(...parts);
    root.replaceChildren(h("section", { class: "notify", "aria-labelledby": "notify-t" }, h("h2", { class: "section-title", id: "notify-t", text: NT.heading }), card));
    syncOfflineLine();
    refreshWrites(root);
    if (focusStatus) document.getElementById("notify-status")?.focus({ preventScroll: false });
    else if (focusSel) document.querySelector(focusSel)?.focus({ preventScroll: true });
  }

  // The one visible offline line (NT-43); the controls also carry it for screen readers.
  function syncOfflineLine() {
    const card = root.querySelector(".notify__card");
    root.querySelector(".notify__why")?.remove();
    if (!card || isOnline() || !card.querySelector("[data-write]")) return;
    card.append(h("p", { class: "notify__why" }, icon("offline"), h("span", { text: OFFLINE_LINE })));
  }

  // ---------------------------------------------------------------- the two switches
  function switchRow(id, key, label, hint) {
    const input = gated(h("input", { class: "switch__input", type: "checkbox", role: "switch", id: `sw-${id}`, "aria-labelledby": `sw-${id}-l`, "aria-describedby": `sw-${id}-h` }));
    input.checked = S.prefs[key];
    const word = h("span", { class: "switch__state", "aria-hidden": "true", text: input.checked ? NT.stateOn : NT.stateOff });
    const label$ = h("label", { class: "switch" }, input,
      h("span", { class: "switch__text" }, h("span", { class: "switch__label", id: `sw-${id}-l`, text: label }), h("span", { class: "switch__hint", id: `sw-${id}-h`, text: hint })),
      h("span", { class: "switch__control" }, word, h("span", { class: "switch__track", "aria-hidden": "true" }, h("span", { class: "switch__thumb" }))));
    const err = h("p", { class: "notify__error", role: "alert", hidden: true }, icon("exclamation-circle"), h("span", { text: NT.saveFailed }));
    input.addEventListener("click", (e) => { if (S.saving) e.preventDefault(); }); // taps while a save is running are ignored
    input.addEventListener("change", async () => {
      const wanted = input.checked;
      S.saving = true; label$.setAttribute("aria-busy", "true"); err.hidden = true; word.textContent = wanted ? NT.stateOn : NT.stateOff;
      try {
        S.prefs = await savePrefs(sb, { ...S.prefs, [key]: wanted });
        syncPill();
      } catch (e) {
        input.checked = !wanted; word.textContent = input.checked ? NT.stateOn : NT.stateOff; // the switch goes back
        if (e?.code === "not_authenticated") explain(e); else err.hidden = false;
      } finally { S.saving = false; label$.removeAttribute("aria-busy"); }
    });
    return h("li", {}, label$, err);
  }
  // Both alerts off changes the status word and adds one line, without rebuilding the rows (focus stays on the switch).
  function syncPill() {
    const v = onVariant(S.prefs), p = document.getElementById("notify-status");
    if (!p || p.dataset.state === v) return;
    p.dataset.state = v;
    p.replaceChildren(icon(PILL[v][0]), h("span", { text: PILL[v][1] }));
    document.getElementById("notify-none")?.remove();
    if (v === "on-none") p.after(h("p", { class: "notify__text", id: "notify-none", text: NT.onNoneLine }));
  }
  async function loadPrefsNow() {
    S.prefsState = "loading";
    try { S.prefs = await loadPrefs(sb); S.prefsState = "ready"; }
    catch (e) {
      if (e?.code === "not_deployed") { S.hidden = true; } // the settings aren't there yet: not live, so nothing shows
      else if (e?.code === "not_authenticated") { explain(e); return; }
      else S.prefsState = "error";
    }
    render();
  }

  // ---------------------------------------------------------------- turning on
  function onTurnOnTap(btn) {
    if (isBusy(btn)) return;
    if (push.permission() === "granted") { linkOnly(btn); return; } // allowed already (or Try again): no explainer, no system prompt
    openExplainer(btn);
  }
  async function linkOnly(btn) {
    setBusy(btn, true, NT.turningOn);
    const { result, code } = await push.turnOnDetailed(userId); // permission is granted, so this only links the device
    finish(result, code);
  }
  function openExplainer(opener) {
    sheet = makeSheet({ title: NT.sheetTitle, cancel: "Close", save: { label: NT.turnOn, form: "notify-none-form", write: "notify" }, opener });
    sheet.dialog.classList.add("notify-sheet");
    const go = sheet.save; go.type = "button"; go.removeAttribute("form");
    sheet.body.append(h("p", { text: NT.sheetIntro }), h("ul", { class: "notify__list" }, NT.sheetList.map((t) => h("li", { text: t }))), h("p", { class: "sheet__note", text: NT.sheetBody }));
    const err = h("p", { class: "notify__error", role: "alert", hidden: true }, icon("exclamation-circle"), h("span", { text: NT.failed }));
    const codeLine = h("p", { class: "notify__note notify__code", hidden: true });
    go.before(err, codeLine, h("p", { class: "notify__next", text: NT.sheetNext }));
    const mine = sheet;
    go.addEventListener("click", async () => {
      if (isBusy(go)) return;
      setBusy(go, true, NT.turningOn); err.hidden = true;
      codeLine.hidden = true;
      const { result: r, code } = await push.turnOnDetailed(userId); // first call in the tap: the system prompt comes from this tap
      if (r === "on" || r === "denied" || r === "later" || r === "unsupported") { mine.returnTo = null; mine.close(); finish(r, null); }
      else { setBusy(go, false); go.textContent = NT.tryAgain; err.hidden = false; codeLine.textContent = failCode(code); codeLine.hidden = !codeLine.textContent; }
    });
    sheet.open();
  }
  function finish(r, code) {
    S.linkFailed = r === "link_failed"; S.failCode = S.linkFailed ? code || "" : "";
    if (r === "on") { S.prefsState = "idle"; S.prefs = null; toast(NT.onToast); render({ focusStatus: true }); }
    else if (r === "denied") { render({ focusStatus: true }); announce(NT.blockedStatus); }
    else if (r === "later") { toast(NT.laterResult); render({ focusSel: "#notify-on" }); }
    else render({ focusSel: "#notify-on" });
  }
  async function onTurnOff(e) {
    const btn = e.currentTarget;
    if (isBusy(btn)) return;
    setBusy(btn, true, NT.turningOn);
    await push.turnOff();
    S.prefsState = "idle"; S.prefs = null;
    toast(NT.offToast);
    render({ focusStatus: true });
  }

  // ---------------------------------------------------------------- the device's own settings can change while the app is in the background
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || S.last === null || sheet?.dialog.open) return;
    const before = S.last, after = stateNow();
    if (before === after) return;
    render();
    if (before === "blocked" && after === "off") announce(NT.allowedAgain);
  });
  window.addEventListener("online", () => { if (S.prefsState === "error") { S.prefsState = "idle"; render(); } else syncOfflineLine(); });
  window.addEventListener("offline", syncOfflineLine);

  render();
  return { render };
}
