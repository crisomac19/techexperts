// Tiny DOM helpers. User data goes in with textContent only (never innerHTML). No inline styles: CSP default-src 'self' blocks style="".
const SVG_NS = "http://www.w3.org/2000/svg";

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

// Heroicons v2 outline (MIT) paths on the 24 px grid, plus two Hearthlist ones (offline). Always currentColor via .icon.
const ICONS = {
  "chevron-right": "M8.25 4.5l7.5 7.5-7.5 7.5",
  "check-circle": "M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  "exclamation-circle": "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z",
  "exclamation-triangle": "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z",
  "information-circle": "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z",
  "arrow-up-on-square": "M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15m0-3l-3-3m0 0l-3 3m3-3V15",
  "arrow-top-right-on-square": "M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25",
  "offline": "M3 3l18 18M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 013.2-2.1M12 20h.01M15.8 10.4A10 10 0 0119 12.5M10.5 6.2A15 15 0 0122 10",
  "refresh": "M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99",
};

export function icon(name, extraClass = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `icon ${extraClass}`.trim());
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

// One polite live region for announcements that have no visible element of their own ("Getting Hearthlist ready…").
export function announce(text) {
  let live = document.getElementById("live-status");
  if (!live) {
    live = h("div", { id: "live-status", class: "visually-hidden", role: "status", "aria-live": "polite" });
    document.body.append(live);
  }
  live.textContent = "";
  setTimeout(() => { live.textContent = text; }, 50); // a changed node is announced; an unchanged one is not
}

// Each screen: set the title and move focus to the h1 (flow spec: no autofocus on inputs, it opens the keyboard).
export function enterScreen(title, { focus = true } = {}) {
  document.title = `${title} – Hearthlist`;
  const h1 = [...document.querySelectorAll("h1")].find((el) => !el.closest("[hidden]")); // a screen can hold several states; only one is shown
  if (focus && h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
}

export const isOnline = () => navigator.onLine !== false;
