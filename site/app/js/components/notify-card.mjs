// The two contextual offers on Job detail (flow spec notifications.md 4 and 6, Sable's visual spec 7): N1a after the creator assigns someone,
// N1b when a job another member gave me is open. An offer, not an interruption: no focus, no announcement, never role="alert" or a dialog.
// The button is the system prompt's tap: push.turnOn() is the first thing the handler does. The card is hidden while offline.
import { h, icon, isOnline } from "../core/dom.mjs";
import { setBusy, isBusy } from "../core/form.mjs";
import { NT, failCode } from "../lib/notify-copy.mjs";
import { openInstallHelp } from "./install-help.mjs";

/**
 * @param {object} o  variant "assign" | "assigned"; ios: the iPhone-in-a-browser-tab variant; name: the assignee's first name (assign);
 *   push, store (dismiss store), userId; onDismiss(): called after Not now; focusBack(): where focus goes
 * @returns {{ el: HTMLElement, done: boolean }}
 */
export function createOfferCard({ variant, ios = false, name = "", push, store, userId, onDismiss }) {
  const api = { el: null, done: false };
  const headId = `nc-t-${variant}`;
  const primary = h("button", { type: "button", class: "btn btn--primary", text: ios ? NT.seeHow : NT.turnOn });
  const notNow = h("button", { type: "button", class: "btn btn--quiet", text: NT.notNow });
  const alert = h("p", { class: "notify__error", role: "alert", hidden: true }, icon("exclamation-circle"), h("span", { text: NT.failed }));
  const codeLine = h("p", { class: "notify__note notify__code", hidden: true });
  const head = variant === "assign" ? NT.assignHead(name) : NT.assignedHead;
  const body = ios ? NT.iosBody : variant === "assign" ? NT.assignBody(name) : NT.assignedBody;
  const el = h("section", { class: "card notify-card", "aria-labelledby": headId, "data-variant": ios ? "ios" : variant },
    h("div", { class: "notify-card__head" }, icon(ios ? "device-phone-mobile" : "bell"), h("h2", { class: "card__title", id: headId, text: head })),
    h("p", { text: body }), alert, codeLine,
    h("div", { class: "notify-card__actions" }, primary, notNow));
  api.el = el;

  if (!ios) push.ready().catch(() => {}); // init now, so the tap can call requestPermission() before any await

  const showResult = (kind, iconName, text) => {
    api.done = true;
    const p = h("p", { class: "notify-card__result", "data-kind": kind, tabindex: "-1" }, icon(iconName), h("span", { text }));
    el.removeAttribute("aria-labelledby"); el.setAttribute("aria-label", NT.heading);
    el.replaceChildren(p);
    p.focus({ preventScroll: true }); // the button she pressed is gone
  };

  primary.addEventListener("click", async () => {
    if (isBusy(primary)) return;
    if (ios) { openInstallHelp(primary); return; } // no system prompt here: it can't be asked outside the Home Screen app
    setBusy(primary, true, NT.turningOn);
    alert.hidden = true; codeLine.hidden = true;
    const { result, code } = await push.turnOnDetailed(userId); // the first call in the handler: requestPermission() runs inside the tap
    if (result === "on") showResult("on", "bell", NT.onResult);
    else if (result === "denied") { store.never(userId); showResult("off", "information-circle", NT.deniedResult); }
    else if (result === "later") { store.notNow(userId); showResult("later", "information-circle", NT.laterResult); }
    else { // link_failed or unsupported: the system permission may already be allowed, so Try again needs no new prompt
      setBusy(primary, false); primary.textContent = NT.tryAgain; alert.hidden = false;
      codeLine.textContent = failCode(code); codeLine.hidden = !codeLine.textContent;
    }
  });
  notNow.addEventListener("click", () => { store.notNow(userId); onDismiss?.(); });

  const sync = () => { if (!api.done) el.hidden = !isOnline(); }; // hidden offline, not dimmed
  window.addEventListener("online", sync); window.addEventListener("offline", sync); sync();
  return api;
}
