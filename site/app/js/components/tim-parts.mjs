// Ask Tim's building blocks (Sable's class contract, docs/design/visual/ask-tim.md section 10). Model text only ever goes in through
// textContent: no innerHTML, no links made from it, no attributes taken from it.
import { h, icon } from "../core/dom.mjs";
import { parseBlocks, completeLines, youtubeUrl } from "../lib/tim-model.mjs";
import { TM, LEVEL_WORDS, LEVEL_ICON } from "../lib/tim-copy.mjs";

/** Draws Tim's plain text into `box` (the .tim-text element) as p, ol and ul, reusing nodes so a growing answer does not re-run the fade. */
export function renderText(box, text, { final = true, reduced = false } = {}) {
  const src = !final && reduced ? completeLines(text) : String(text ?? "");
  const blocks = parseBlocks(src);
  blocks.forEach((b, i) => {
    let el = box.children[i];
    const tag = b.type;
    if (!el || el.localName !== tag) { const fresh = h(tag); if (el) el.replaceWith(fresh); else box.append(fresh); el = fresh; }
    if (tag === "p") { if (el.textContent !== b.text) el.textContent = b.text; return; }
    b.items.forEach((t, j) => {
      let li = el.children[j];
      if (!li) { li = h("li"); el.append(li); }
      if (li.textContent !== t) li.textContent = t;
    });
    while (el.children.length > b.items.length) el.lastElementChild.remove();
  });
  while (box.children.length > blocks.length) box.lastElementChild.remove();
}

export const levelChip = (level) => h("span", { class: "chip", dataset: { level } }, icon(LEVEL_ICON[level]), h("span", { class: "visually-hidden", text: TM["TM-74"] }), LEVEL_WORDS[level]);

/** Make it safe first (TM-33). `message` is the server's text, shown as plain text; omitted when empty. Call 911 only where the screen is touch. */
export function emergencyCard({ message, touch, live }) {
  const C = TM["TM-33"];
  const card = h("section", { class: "tim-safe", role: live ? "alert" : false, "aria-label": C.title },
    h("div", { class: "tim-safe__head" }, h("span", { class: "tim-safe__badge", "aria-hidden": "true" }, icon("hand-raised")), h("p", { class: "tim-safe__title", text: C.title })),
    h("p", { class: "tim-safe__line", text: C.line }));
  if (message && message.trim()) card.append(h("p", { class: "tim-safe__message", text: message }));
  if (touch) card.append(h("a", { class: "btn tim-call", href: "tel:911" }, icon("phone"), C.call));
  return card;
}

export const carefulCard = () => h("section", { class: "tim-note", "aria-label": TM["TM-32"].title },
  h("div", { class: "tim-note__head" }, icon("information-circle"), h("p", { class: "tim-note__title", text: TM["TM-32"].title })), h("p", { text: TM["TM-32"].body }));

/** The pro card. `action`: "find" (button that opens Needs a pro), "find-link" (a link to Find pros), "add" (Add job and find pros), "saved" (back to the job), or null (job done: no button). */
export function proCard({ action, href, fallback }) {
  if (action === "saved") {
    return h("section", { class: "tim-pro", "aria-label": TM["TM-31"].title }, h("div", { class: "tim-pro__head" }, icon("wrench-screwdriver"), h("p", { class: "tim-pro__title", text: TM["TM-31"].title })),
      h("p", { class: "tim-pro__body", text: TM["TM-31"].body }), h("a", { class: "btn btn--secondary", href, text: TM["TM-31"].button }));
  }
  const C = TM["TM-30"];
  const card = h("section", { class: "tim-pro", "aria-label": C.title }, h("div", { class: "tim-pro__head" }, icon("wrench-screwdriver"), h("p", { class: "tim-pro__title", text: C.title })), h("p", { class: "tim-pro__body", text: C.body }));
  if (fallback) card.append(h("p", { class: "tim-pro__body", dataset: { testid: "tim-fallback" }, text: TM["TM-75"] }));
  if (action === "find-link") card.append(h("a", { class: "btn btn--primary", href, text: C.find }));
  else if (action === "find") card.append(h("button", { type: "button", class: "btn btn--primary", dataset: { action: "needs-pro" }, text: C.find }));
  else if (action === "add") card.append(h("button", { type: "button", class: "btn btn--primary", dataset: { action: "add-job" }, text: C.add }));
  return card;
}

/** "Want to see it done?" and the one search link. The address is built here from a checked phrase, never taken from the model. */
export function searchRow(query, id) {
  const url = youtubeUrl(query);
  if (!url) return null;
  const q = query.trim();
  return h("section", { class: "tim-videos", "aria-labelledby": `${id}-vt` },
    h("h3", { class: "tim-videos__title", id: `${id}-vt`, text: TM["TM-41"] }),
    h("a", { class: "tim-link", href: url, target: "_blank", rel: "noopener noreferrer", "aria-label": TM["TM-44"].name(q) },
      icon("magnifying-glass"), h("span", { class: "tim-link__text" }, h("span", { class: "tim-link__label", text: TM["TM-44"].label }), h("span", { class: "tim-link__query", text: q })), icon("arrow-top-right-on-square")),
    h("p", { class: "tim-fineprint", text: TM["TM-45"] }));
}

/** A banner inside an answer. kind "error" is the error style; others are plain. `live` adds the single role="alert". */
export function noticeEl({ text, error = false, live = false, status = false, retry = null, newChat = null, link = null }) {
  const body = h("div", { class: "banner__body" }, h("span", { text }));
  const acts = [];
  if (retry) acts.push(h("button", { type: "button", class: "btn btn--secondary btn--compact", dataset: { action: "retry" }, text: TM.retry }));
  if (newChat) acts.push(h("button", { type: "button", class: "btn btn--secondary btn--compact", dataset: { action: "new-chat" }, text: TM["TM-35"].button }));
  if (link) acts.push(h("a", { class: "btn btn--secondary btn--compact", href: link.href, text: link.text }));
  if (acts.length) body.append(h("div", { class: "banner__action" }, acts));
  return h("div", { class: `banner${error ? " banner--error" : ""}`, role: live ? "alert" : status ? "status" : false }, icon(error ? "exclamation-circle" : "information-circle"), body);
}

export const youBubble = (text) => h("article", { class: "msg msg--you" }, h("h3", { class: "visually-hidden", text: TM["TM-26"] }), h("p", { class: "msg__bubble", text }));
export const timHead = () => h("div", { class: "msg__head" }, h("span", { class: "msg__mark", "aria-hidden": "true" }, icon("wrench-screwdriver")), h("span", { class: "msg__who" }, TM["TM-25"][0], " ", h("span", { class: "msg__role", text: TM["TM-25"][1] })));
export const thinkingEl = () => h("p", { class: "tim-thinking" }, h("span", { class: "tim-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), TM["TM-27"]);
