// Small DOM helpers for the console. Every piece of data is written with textContent (through h()), never as HTML:
// agent text, prompts, paths, proposal titles and diffs are all untrusted (docs/04-agent-console.md section 3 and 6.3).
// No HTML-string APIs are used anywhere in console-site/js/console/ (checked by a test).

const SVG = "http://www.w3.org/2000/svg";

// Heroicons outline (MIT), 24 x 24, stroke = currentColor (docs/design/visual/console.md section 1).
export const ICONS = Object.freeze({
  chevronDown: "m19.5 8.25-7.5 7.5-7.5-7.5",
  chevronLeft: "M15.75 19.5 8.25 12l7.5-7.5",
  clock: "M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  checkCircle: "M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  xCircle: "m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  arrowPath: "M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99",
  warning: "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z",
  archiveBox: "m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z",
  info: "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z",
  errorCircle: "M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z",
  document: "M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z",
  folder: "M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z",
  noSymbol: "M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636",
  wifi: "M8.288 15.038a5.25 5.25 0 0 1 7.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 0 1 1.06 0Z",
});

export function icon(name, cls = "icon") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  p.setAttribute("d", ICONS[name] ?? ICONS.info);
  svg.append(p);
  return svg;
}

export function spinner() {
  const s = document.createElement("span");
  s.className = "spinner";
  s.setAttribute("aria-hidden", "true");
  return s;
}

/** h("p.small.muted", { id: "x", onclick }, "text", child) : tag with classes, attributes and children. Strings become text nodes. */
export function h(spec, attrs, ...kids) {
  const [tag, ...classes] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = String(v);
    else if (k === "hidden") el.hidden = Boolean(v);
    else if (k === "value") el.value = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };
export const vh = (text) => h("span.visually-hidden", text);

/** Logo: the landing page's house and flame, no hex in the markup (console.md section 1). */
export function logo() {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "brand__mark");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("aria-hidden", "true");
  for (const [cls, d] of [["logo__house", "M4 15 16 5l12 10v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"], ["logo__flame", "M16 26c-3 0-5-2-5-4.6 0-2.6 2.6-4 3.4-6.4.6 1.8 1.6 2.4 2.4 3 .3-1 .4-2 .2-3 2.3 1.6 4 3.8 4 6.4 0 2.6-2 4.6-5 4.6z"]]) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("class", cls);
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

/** A disclosure: button[aria-expanded] + panel. The label flips Show/Hide when labels.open is given. */
export function disclosure({ label, openLabel, panel, id }) {
  // panel may be a function: it is built on first open (agent prompts are long; nothing is in the page until asked for)
  const panelEl = h("div.disclosure__panel", { id, hidden: true }, typeof panel === "function" ? null : panel);
  let build = typeof panel === "function" ? panel : null;
  const text = h("span", label);
  const btn = h("button.disclosure__button", { type: "button", "aria-expanded": "false", "aria-controls": id }, text, icon("chevronDown"));
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") !== "true";
    if (open && build) { append(panelEl, [build()]); build = null; }
    btn.setAttribute("aria-expanded", String(open));
    panelEl.hidden = !open;
    if (openLabel) text.textContent = open ? openLabel : label;
  });
  return h("div.disclosure", btn, panelEl);
}

/** Move focus to the screen's h1 (tabindex -1) and set the document title (agent-console.md section 8.5). */
export function focusTitle(title, root = document) {
  if (title) document.title = `${title} – Hearthlist`;
  const h1 = root.querySelector("h1");
  if (h1) { if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: false }); }
}

let seq = 0;
export const uid = (p = "c") => `${p}-${++seq}`;

export function timeText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace("AM", "a.m.").replace("PM", "p.m.");
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Yesterday ${t}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${t}`;
}
export const clock = (d = new Date()) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace("AM", "a.m.").replace("PM", "p.m.");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Keep a CSS length variable on <html> equal to an element's measured height (Sable P4 2b: the stylesheet's
 * --decision-h and --composer-h stay as fallbacks). While `applies(el)` is false or the element is off the page,
 * the variable is removed so the stylesheet value is used again. CSSOM only, so the CSP needs no 'unsafe-inline'.
 * `reattaches`: keep watching after the element leaves the page (a cached chat comes back); otherwise stop then.
 */
export function trackHeight(el, name, { applies = () => true, reattaches = false } = {}) {
  if (typeof ResizeObserver !== "function") return null;
  const root = document.documentElement.style;
  const ro = new ResizeObserver(() => {
    if (!el.isConnected) { root.removeProperty(name); if (!reattaches) ro.disconnect(); return; }
    const px = Math.ceil(el.getBoundingClientRect().height);
    if (px > 0 && applies(el)) root.setProperty(name, `${px}px`); else root.removeProperty(name);
  });
  ro.observe(el);
  return ro;
}
