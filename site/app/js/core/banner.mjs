// Banners (flow spec: offline, logged out, update ready, Google cancelled). Each has an icon and words; colour only tints.
import { h, icon } from "./dom.mjs";

const ICON = { info: "information-circle", success: "check-circle", warning: "exclamation-triangle", error: "exclamation-circle", offline: "offline" };

export function bannerEl(kind, text, { actionLabel, onAction } = {}) {
  const body = h("div", { class: "banner__body" }, h("span", { text }));
  if (actionLabel) {
    const btn = h("button", { type: "button", class: "btn btn--quiet", text: actionLabel });
    btn.addEventListener("click", onAction);
    body.append(h("div", { class: "banner__action" }, btn));
  }
  return h("div", { class: `banner banner--${kind}`, role: "status" }, icon(ICON[kind]), body);
}

// Where banners go: auth screens have a slot above the card; app screens have one under the h1.
function slot() {
  let el = document.getElementById("banners");
  if (el) return el;
  el = h("div", { id: "banners", class: "stack" });
  const card = document.querySelector(".auth__card");
  if (card) { el.className = "auth__banner stack"; card.before(el); }
  else document.querySelector("main h1")?.after(el);
  return el;
}

export function setBanner(key, kind, text, opts) {
  clearBanner(key);
  const el = bannerEl(kind, text, opts);
  el.dataset.banner = key;
  slot().append(el);
  return el;
}

export function clearBanner(key) {
  document.querySelectorAll(`[data-banner="${key}"]`).forEach((n) => n.remove());
  const s = document.getElementById("banners");
  if (s && !s.children.length) s.remove(); // no empty slot, so no stray gap
}
