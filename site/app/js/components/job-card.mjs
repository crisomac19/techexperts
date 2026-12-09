// One job on the board (flow spec 6.4, Sable's .job). Solid card, whole card is the link; real buttons sit above it.
import { h, icon } from "../core/dom.mjs";
import { statusChip, bandChip } from "./chips.mjs";
import { STATUS_LABEL, BAND_LABEL } from "../lib/copy.mjs";
import { dueText, dayStamp, initials } from "../lib/board-model.mjs";
import { COPY as PROS } from "../lib/pros-copy.mjs";

/** ctx: { me, tz, names, perms(job), now, showDone } */
export function jobCard(job, ctx) {
  const p = ctx.perms(job);
  const due = dueText(job, ctx.tz, ctx.now);
  const assignee = job.assignee_id ? ctx.names.name(job.assignee_id, { you: true }) : null;
  const metaItems = [];
  if (job.room) metaItems.push(h("li", {}, icon("map-pin"), job.room));
  if ((ctx.showDone || job.status === "done") && job.completed_at) { // Ready to check cards say who finished it, and when (L1)
    const who = ctx.names.by(job.completed_by);
    metaItems.push(h("li", {}, icon("check-circle"), job.status === "verified" ? `Checked ${dayStamp(job.verified_at ?? job.completed_at, ctx.tz)}` : `Done ${dayStamp(job.completed_at, ctx.tz)} by ${who}`));
  } else if (due) metaItems.push(h("li", { class: due.overdue ? "job__due--overdue" : false }, icon(due.overdue ? "exclamation-circle" : "calendar"), due.text));
  const hasPro = !!ctx.hasPro?.(job); // a saved pro: the mark only, never a name (ADR 0006 section 3)
  if (hasPro) metaItems.push(h("li", { dataset: { testid: "pro-saved" } }, icon("bookmark"), PROS.marker));

  const nameParts = [job.title, job.room, due?.text, BAND_LABEL[job.urgency_band], STATUS_LABEL[job.status], assignee ?? "Nobody yet", hasPro ? PROS.marker.toLowerCase() : null].filter(Boolean);
  const link = h("a", { class: "job__link", href: `/app/job/?id=${encodeURIComponent(job.id)}`, "aria-label": nameParts.join(", ") }, job.title);
  const avatar = h("span", { class: "job__assignee" },
    assignee ? h("span", { class: "avatar avatar--sm", "aria-hidden": "true", text: initials(ctx.names.name(job.assignee_id)) }) : h("span", { class: "avatar avatar--sm avatar--empty", "aria-hidden": "true" }, icon("user")),
    assignee ?? "Nobody yet");

  const actions = [];
  if (!ctx.showDone) {
    if (p.claim) actions.push(quick("claim", "Claim", job));
    else if (p.mine && p.markDone) actions.push(quick("mark-done", "Mark done", job));
  }
  return h("li", { class: `job${job.urgency_band === "urgent" ? " job--urgent" : job.urgency_band === "soon" ? " job--soon" : ""}`, dataset: { id: job.id, jobId: job.id, testid: "job-card" } },
    h("div", { class: "job__top" }, h("div", { class: "job__chips" }, bandChip(job.urgency_band), statusChip(job.status)), avatar),
    h("h3", { class: "job__title" }, link),
    h("ul", { class: "job__meta" }, metaItems),
    actions.length ? h("div", { class: "job__actions" }, actions) : null);
}

// Accessible name carries the job ("Claim: Fix the faucet"); the reason line is for screen readers only (the banner says it for everyone).
function quick(action, label, job) {
  const write = action === "claim" ? "claim" : "done";
  return h("button", { type: "button", class: "btn btn--primary btn--compact", dataset: { action, id: job.id, write, whyHidden: "" }, "aria-label": `${label}: ${job.title}`, text: label });
}
