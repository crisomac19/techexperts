// One short sentence in the polite toast region (static in the page, so the live region exists before text is added).
// Optional action ("Try again"): a real button, so the toast never needs a pointer. Pauses while hovered or focused (WCAG 2.2.1).
import { h } from "./dom.mjs";

export function toast(text, { ms = 6000, action } = {}) {
  const region = document.getElementById("toasts");
  if (!region) return;
  const t = h("p", { class: "toast" }, h("span", { class: "toast__text", text }));
  if (action) {
    const b = h("button", { type: "button", class: "toast__action", text: action.label });
    b.addEventListener("click", () => { t.remove(); action.onClick(); });
    t.append(b);
  }
  region.append(t);
  let timer = setTimeout(() => t.remove(), ms);
  const pause = () => clearTimeout(timer);
  const resume = () => { timer = setTimeout(() => t.remove(), ms); };
  t.addEventListener("pointerenter", pause); t.addEventListener("pointerleave", resume);
  t.addEventListener("focusin", pause); t.addEventListener("focusout", resume);
}
