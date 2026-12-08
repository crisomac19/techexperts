// One short sentence in the polite toast region (static in the page, so the live region exists before text is added).
import { h } from "./dom.mjs";

export function toast(text, { ms = 6000 } = {}) {
  const region = document.getElementById("toasts");
  if (!region) return;
  const t = h("p", { class: "toast", text });
  region.append(t);
  setTimeout(() => t.remove(), ms);
}
