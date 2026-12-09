// B12 The saved pro on the job page (flow spec 8, Sable's visual spec 5.4).
// The database holds only the place ID. The business details come from POST /api/pros/saved: once per visit to this page, held in memory
// (never localStorage, never a cache), refreshed only by "Try again". A claim, an edit or coming back from a call does not call Google again.
import { h, icon } from "../core/dom.mjs";
import { COPY } from "../lib/pros-copy.mjs";
import { failureFor, savedByText } from "../lib/pros-model.mjs";
import { getSavedPro } from "../lib/pros-api.mjs";
import { savedPanel } from "./pro-parts.mjs";

/** One per page. `get(placeId)` is { status: "loading" | "ok" | "error", pro?, failure? }. */
export function createSavedPro({ auth }) {
  const memo = new Map();
  const run = async (choreId, placeId, done) => {
    memo.set(placeId, { status: "loading" });
    try { memo.set(placeId, { status: "ok", pro: await getSavedPro(auth, choreId) }); }
    catch (err) { memo.set(placeId, { status: "error", failure: failureFor(err, "saved"), err }); }
    done();
  };
  return {
    get: (placeId) => memo.get(placeId) ?? null,
    /** Fetch when there is no answer yet. Returns true when a request was started. */
    ensure(choreId, placeId, done) { if (memo.has(placeId)) return false; run(choreId, placeId, done); return true; },
    retry(choreId, placeId, done) { run(choreId, placeId, done); },
    clear: () => memo.clear(),
  };
}

const stateBlock = ({ ic = "information-circle", error = false, text, button = null, alert = false }) =>
  h("div", { class: `pro-card__state${error ? " pro-card__state--error" : ""}`, role: alert ? "alert" : false }, icon(ic), h("div", { class: "pro-card__state-body" }, h("p", { text }), button));

/**
 * @param {object} o  pro: { placeId, savedBy, savedAt }; entry: memo entry or null; offline: boolean; status flags from the job:
 *                    needsPro (Change pro, Undo possible), active (Remove pro); who: "you" or a first name; day: "Dec 9"; href: the Find pros page for this job
 */
export function proCard({ pro, entry, offline, needsPro, active, who, day, href }) {
  let block, gone = false;
  if (offline) block = stateBlock({ text: COPY.offlinePro });
  else if (!entry || entry.status === "loading") block = h("div", { class: "pro-card__state", role: "status", "aria-busy": "true" }, h("div", { class: "pro-card__state-body" }, h("span", { class: "skeleton skeleton--title" }), h("span", { class: "skeleton skeleton--line" }), h("p", { text: COPY.loadingPro })));
  else if (entry.status === "ok") block = savedPanel(entry.pro);
  else {
    const f = entry.failure;
    const retry = h("button", { type: "button", class: "btn btn--secondary btn--compact", dataset: { action: "retry-pro" }, text: "Try again" });
    gone = f.kind === "gone";
    const text = `${f.title} ${f.text}`.trim();
    if (f.kind === "gone" || f.kind === "paused" || f.kind === "not_configured") block = stateBlock({ text });
    else block = stateBlock({ ic: "exclamation-triangle", error: f.kind === "generic" || f.kind === "server", text, button: f.action === "retry" ? retry : null, alert: true });
  }
  const manage = [];
  if (active) {
    if (needsPro) manage.push(h("div", { class: "pro-card__act" }, h("button", { type: "button", class: `btn ${gone ? "btn--secondary" : "btn--quiet"} btn--compact`, dataset: { action: "change-pro", href, write: "change-pro" }, "aria-label": COPY.changeProLabel, text: COPY.changePro })));
    manage.push(h("div", { class: "pro-card__act" }, h("button", { type: "button", class: "btn btn--quiet btn--compact btn--critical", dataset: { action: "remove-pro", write: "remove-pro" }, "aria-label": COPY.removeProLabel }, icon("trash"), COPY.removePro)));
  }
  return h("section", { class: "card pro-card", "aria-labelledby": "pro-h", dataset: { testid: "pro-card" } },
    h("h2", { class: "card__title", id: "pro-h", tabindex: "-1", text: COPY.proHeading }),
    block,
    h("p", { class: "pro-card__meta", text: savedByText(who, day) }),
    h("p", { class: "pro-card__honest", text: COPY.honest }),
    manage.length ? h("div", { class: "pro-card__manage" }, manage) : null,
    active && !needsPro ? h("p", { class: "pro-card__honest", text: COPY.changeLater }) : null);
}

/** The Needs a pro card when no pro is saved (flow spec 12.2). */
export const needsProCard = (href) => h("section", { class: "card needs-pro", "aria-labelledby": "np-h" },
  h("h2", { class: "card__title", id: "np-h", text: COPY.cardTitle }), h("p", { class: "needs-pro__text", text: COPY.cardText }),
  h("a", { class: "btn btn--primary needs-pro__go", id: "find-pros", href, text: COPY.findPros }));
