// DOM for Google content (Sable's recipes, visual spec 5): the attribution, the Google panel and one business. Used by the results list (B11)
// and the saved pro card (B12). Everything from Google goes in through textContent (via h) and only http(s) / tel / sms links are built.
import { h, icon } from "../core/dom.mjs";
import { setFieldError, clearFieldError } from "../core/form.mjs";
import { showAlert } from "./report.mjs";
import { COPY } from "../lib/pros-copy.mjs";
import { ratingText, splitPhone, telHref, smsHref, safeHttpUrl, safeMapsUrl } from "../lib/pros-model.mjs";

/** The attribution is exactly "Google Maps": text for now (visual spec 4.2); swap for the logo files before real households use it. */
export const gmAttr = () => h("span", { class: "gm-attr", translate: "no", text: "Google Maps" });

const external = { target: "_blank", rel: "noopener noreferrer" };

/** Third-party attributions that came with the results, shown next to the Google Maps mark (ADR 0006 section 5.2). */
export function thirdParty(attributions) {
  const seen = new Set(), items = [];
  for (const a of attributions ?? []) {
    const name = typeof a?.provider === "string" ? a.provider.trim() : "";
    if (!name) continue;
    const uri = safeHttpUrl(a.provider_uri);
    const key = `${name}|${uri ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(h("li", {}, uri ? h("a", { class: "link", href: uri, ...external, text: name }) : name));
  }
  return items.length ? h("ul", { class: "gm-third" }, items) : null;
}
export const allAttributions = (pros) => pros.flatMap((p) => p.attributions ?? []);

export const panelHead = (attributions) => h("div", { class: "gm-panel__head" }, gmAttr(), thirdParty(attributions));

const rating = (pro) => {
  const r = ratingText(pro);
  return h("p", { class: "pro__rating" }, h("span", { "aria-hidden": "true", text: r.visible }), h("span", { class: "visually-hidden", text: r.spoken }));
};
const phone = (pro) => {
  const parts = splitPhone(pro.phone_display);
  return parts.length ? h("p", { class: "pro__phone" }, parts.flatMap((t, i) => (i ? [" ", h("span", { class: "pro__phone-part", text: t })] : [h("span", { class: "pro__phone-part", text: t })])))
    : h("p", { class: "pro__phone pro__phone--none", text: COPY.noPhone });
};
const reviewsLink = (pro) => {
  const href = safeMapsUrl(pro.maps_url);
  return href ? h("a", { class: "link pro__reviews", href, ...external, "aria-label": `${COPY.reviews} for ${pro.name}, opens in a new tab` }, COPY.reviews, " ", icon("arrow-top-right-on-square")) : null;
};
/** Call, Text (the CSS hides it on pointer-only devices), Website. Real links, never script. */
export function actionsRow(pro) {
  const tel = telHref(pro.phone_href), sms = smsHref(pro.phone_href), site = safeHttpUrl(pro.website);
  const items = [];
  if (tel) items.push(h("a", { class: "btn btn--secondary btn--compact", href: tel, "aria-label": `Call: ${pro.name}` }, icon("phone", "pro__ic-lead"), "Call"));
  if (sms) items.push(h("a", { class: "btn btn--secondary btn--compact pro__text", href: sms, "aria-label": `Text: ${pro.name}` }, icon("chat-bubble-left", "pro__ic-lead"), "Text"));
  if (site) items.push(h("a", { class: "btn btn--secondary btn--compact", href: site, ...external, "aria-label": `Website: ${pro.name}, opens in a new tab` }, icon("globe-alt", "pro__ic-lead"), "Website ", icon("arrow-top-right-on-square", "pro__ic-ext")));
  return items.length ? h("div", { class: "pro__actions" }, items) : null;
}

/** One business in the results list (visual spec 5.3). `saved`: this is the business already saved on the job. */
export function resultCard(pro, { saved = false } = {}) {
  return h("li", { class: "pro", dataset: { placeId: pro.place_id, testid: "pro-result" } },
    h("h3", { class: "pro__name", text: pro.name }),
    pro.area ? h("p", { class: "pro__area", text: pro.area }) : null,
    rating(pro), reviewsLink(pro), phone(pro), actionsRow(pro),
    saved ? h("p", { class: "pro__saved" }, icon("bookmark"), COPY.savedBtn)
      : h("button", { type: "button", class: "btn btn--primary pro__save", dataset: { action: "save-pro", write: "save-pro" }, "aria-label": `${COPY.save}: ${pro.name}`, text: COPY.save }));
}

/** The loaded saved pro, inside Google's panel (visual spec 5.4; order and strings from flow spec 12.7). */
export function savedPanel(pro) {
  return h("div", { class: "gm-panel", dataset: { testid: "saved-pro-panel" } }, panelHead(pro.attributions),
    h("div", { class: "gm-panel__body" },
      h("h3", { class: "pro__name", text: pro.name }),
      pro.area ? h("p", { class: "pro__area", text: pro.area }) : null,
      rating(pro), phone(pro), actionsRow(pro), reviewsLink(pro)));
}

/** A state that replaces the results: no Google content, no panel, no attribution. `alert` speaks the title once (visual spec 5.2). */
export function stateCard({ icon: ic = "information-circle", error = false, title, text, alert = true, button = null }) {
  const id = `st-${Math.random().toString(36).slice(2, 8)}`;
  return h("section", { class: "card pros-state", role: "group", "aria-labelledby": id, dataset: { testid: "pros-state" } },
    h("span", { class: `status-icon${error ? " status-icon--error" : ""}` }, icon(ic)),
    h("h2", { class: "card__title pros-state__title", id, role: alert ? "alert" : false, text: title }),
    text ? " " : null, // a space between the two block texts, so the title and the line read as one sentence in any text view
    text ? h("p", { class: "pros-state__text", text }) : null, button);
}

/** The honest note: Hearthlist's words, outside and above Google's panel. */
export const honestNote = () => h("div", { class: "banner pros-note", role: "note", dataset: { testid: "pros-note" } }, icon("information-circle"), h("div", { class: "banner__body" }, COPY.note.map((t) => h("p", { text: t }))));

// Live-region errors that only exist while there is something to say: an empty role="alert" element is noise, so the role is added with the text.
export function proFieldError(input, message) { setFieldError(input, message); input.closest(".field").querySelector(".field__error").setAttribute("role", "alert"); }
export function proFieldClear(input) { clearFieldError(input); input.closest(".field").querySelector(".field__error").removeAttribute("role"); }
export function proAlert(slot, text) { slot.setAttribute("role", "alert"); showAlert(slot, text); }
