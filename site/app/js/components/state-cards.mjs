// The cards that stand in for a screen's content: error, "being updated" (U1) and the not-in-a-household card (E1).
import { h, icon } from "../core/dom.mjs";

export function errorCard(title, text, onRetry) {
  const retry = h("button", { type: "button", class: "btn btn--secondary", text: "Try again" });
  retry.addEventListener("click", onRetry);
  return h("section", { class: "card", role: "alert", "aria-labelledby": "state-title" }, h("h2", { class: "card__title", id: "state-title", text: title }), h("p", { text }), retry);
}
export function loadErrorCard(text, onRetry) {
  const retry = h("button", { type: "button", class: "btn btn--secondary", text: "Try again" });
  retry.addEventListener("click", onRetry);
  return h("section", { class: "card" }, h("p", { role: "alert", text }), retry);
}
export function updatingCard(onRetry) {
  const retry = h("button", { type: "button", class: "btn btn--secondary", text: "Try again" });
  retry.addEventListener("click", onRetry);
  return h("section", { class: "card updating", role: "group", "aria-labelledby": "updating-title" },
    h("span", { class: "status-icon" }, icon("information-circle")),
    h("h2", { class: "card__title", id: "updating-title", role: "alert", text: "Hearthlist is being updated" }),
    h("p", { text: "This part is being updated. Nothing you did caused it. Try again in a little while." }), retry,
    h("details", {}, h("summary", { text: "Details" }), h("p", { text: "The shared job list isn't ready yet." })));
}
export function notInHouseholdCard() {
  return h("section", { class: "card", "aria-labelledby": "e1-title" }, h("div", { class: "empty" }, h("div", { class: "empty__art", "aria-hidden": "true" }),
    h("h2", { class: "empty__title", id: "e1-title", text: "You're not in a household" }),
    h("p", { class: "empty__text", text: "You may have left it, or this link is for a different one. You can start a new household or join one with an invite." }),
    h("a", { class: "btn btn--primary", href: "/app/start/", text: "Set up a household" })));
}
export const skeleton = (n = 3) => h("div", { "aria-busy": "true" }, Array.from({ length: n }, () => h("span", { class: "skeleton skeleton--card" })));
