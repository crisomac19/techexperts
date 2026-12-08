// P1 Proposals list and P2 Diff and decision, with the C5 Approve code dialog and the Reject sheet
// (agent-console.md sections 6 and 7, auth.md 11.7; docs/api/console.md sections 5 to 8).
// P2 parses the stored canonical text, draws the diff from that parsed object only, and hashes the same string. It never
// re-fetches between drawing and hashing; Approve sends that hash.
import { h, clear, icon, spinner, disclosure, focusTitle, uid, plural, timeText, vh, trackHeight } from "./dom.mjs";
import { parseCanonical, fileView, foldUnchanged, sha256Hex, NEW_FILE_SHOWN, foldCount, createGate, gateCaption, splitHidden, hiddenLineCount, hasHidden } from "./diff.mjs";
import { agentByName, personaOf } from "./agents.mjs";
import { sheet } from "./sheet.mjs";
import { codeField, readCode, busy, isBusy } from "./forms.mjs";
import { DENIED } from "./api.mjs";
import { goLogin, currentRoute } from "./session.mjs";

const CHIPS = {
  pending: ["Waiting for you", "clock"],
  approving: ["Approving…", null],
  approved: ["Approved", "checkCircle"],
  rejected: ["Rejected", "xCircle"],
  stale: ["Out of date", "arrowPath"],
  failed: ["Couldn't commit", "warning"],
  expired: ["Expired", "archiveBox"],
};
export function chip(status) {
  const [text, ic] = CHIPS[status] ?? ["Unknown", null];
  return h(`span.chip.chip--${CHIPS[status] ? status : "neutral"}`, ic ? icon(ic) : spinner(), h("span", text));
}
const personaFor = (ctx, name) => personaOf(agentByName(ctx.getAgents(), name) ?? { name });
const SHA_RE = /^[0-9a-f]{40}$/, REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const commitUrl = (repo, sha) => (REPO_RE.test(repo ?? "") && SHA_RE.test(sha ?? "") ? `https://github.com/${repo}/commit/${sha}` : null);

// ======================================================================= P1
export async function renderProposals(ctx) {
  const { main } = ctx;
  const list = h("div", { "aria-busy": "true" }, h("span.skeleton.skeleton--card"), h("span.skeleton.skeleton--card"), h("span.skeleton.skeleton--card"));
  const status = h("p.visually-hidden", { role: "status", "aria-live": "polite" }, "Loading proposals…");
  const reload = h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button" }, "Reload list");
  main.append(h("div.page-head",
    h("h1.page-title", { tabindex: "-1" }, "Proposals"),
    h("p.page-lede", "Changes agents have suggested. Nothing is changed until you approve."),
    h("div", reload)), status, list);
  focusTitle("Proposals", main);

  async function load(announce) {
    if (!navigator.onLine) { status.textContent = "You're offline. Connect to carry on."; return; }
    const r = await ctx.api.proposals();
    if (r.denied || !list.isConnected) return;
    clear(list);
    list.removeAttribute("aria-busy");
    if (!r.ok) {
      list.append(h("section.card", { role: "alert" }, h("p", "Couldn't load proposals. Try again in a moment."), h("button.btn.btn--secondary.btn--auto", { type: "button", onclick: () => load() }, "Try again")));
      status.textContent = "";
      return;
    }
    const all = r.json?.proposals ?? [];
    const waiting = all.filter((p) => p.status === "pending"), earlier = all.filter((p) => p.status !== "pending");
    ctx.setCount(waiting.length);
    if (!all.length) {
      list.append(h("section.card.empty",
        h("h2.empty__title", "Nothing waiting"),
        h("p.empty__text", "When an agent suggests a change, it shows up here. Nothing changes until you approve it."),
        h("a.btn.btn--primary", { href: "#/agents" }, "Go to Agents")));
    }
    const group = (title, items) => h("section.list-group",
      h("h2.section-title", `${title} (${items.length})`),
      h("ul.proposal-list", { role: "list" }, items.map((p) => h("li",
        h("a.proposal-row", { href: `#/proposals/${encodeURIComponent(p.id)}` },
          h("span.proposal-row__title", p.title ?? ""),
          h("span.proposal-row__meta", `${personaFor(ctx, p.agent)} · ${timeText(p.createdAt)}`),
          h("span.proposal-row__meta", plural(Number(p.files) || 0, "file")),
          chip(p.status))))));
    if (waiting.length) list.append(group("Waiting for you", waiting));
    else if (all.length) list.append(h("p.muted", "Nothing waiting."));
    if (earlier.length) list.append(group("Earlier", earlier));
    status.textContent = announce ? "List updated." : `${waiting.length} waiting.`;
  }
  reload.addEventListener("click", () => load(true));
  await load(false);
}

// ======================================================================= P2
export async function renderReview(ctx, id) {
  const { main, api } = ctx;
  const loading = h("div", { "aria-busy": "true" }, h("span.skeleton.skeleton--title"), h("p", "Loading the proposal…"), h("span.skeleton.skeleton--card"));
  main.append(h("a.back-link", { href: "#/proposals" }, icon("chevronLeft"), "Proposals"), loading);
  if (!navigator.onLine) { clear(loading).append(h("p", "You're offline. Connect to carry on.")); return; }
  const r = await api.proposal(id);
  if (!loading.isConnected) return;
  if (r.denied) return;
  if (r.status === 404 || r.status === 400) { clear(main); return ctx.notFound("That proposal isn't here", "It may have been removed, or the link is old.", "Back to Proposals"); }
  let proposal, hash;
  try {
    if (!r.ok) throw new Error("load");
    const canonical = r.json.canonical;
    proposal = parseCanonical(canonical);       // the diff is drawn from this object only
    hash = await sha256Hex(canonical);           // and this is the hash of the same string (never re-fetched)
    if (proposal.id !== id) throw new Error("id");
  } catch {
    clear(loading).append(h("section.card", { role: "alert" }, h("p", "Couldn't load this proposal. Try again in a moment."), h("button.btn.btn--secondary.btn--auto", { type: "button", onclick: () => window.dispatchEvent(new HashChangeEvent("hashchange")) }, "Try again")));
    return;
  }
  loading.remove();
  drawReview(ctx, { id, proposal, hash, record: r.json });
}

// Wren, flow 7.2 (only reachable if the server's own refusal is bypassed). Replaces the fold reason; never shown with it.
const HIDDEN_BLOCK = (persona) => `This proposal adds hidden characters, so Approve is off. They are marked "Hidden character" in the diff. Ask ${persona} to send a new one without them.`;

function drawReview(ctx, { id, proposal, hash, record }) {
  const { main } = ctx;
  const persona = personaFor(ctx, proposal.agent);
  const views = proposal.files.map(fileView);
  const added = views.reduce((n, v) => n + v.added, 0), removed = views.reduce((n, v) => n + v.removed, 0);
  const nFiles = views.length;
  const statusLive = h("p.visually-hidden", { role: "status", "aria-live": "polite" });
  const resultSlot = h("div");

  // Approve waits until every folded part is open (Vera P2-13, flow 7.2). Reject is never gated.
  const gate = createGate(views.reduce((n, v) => n + foldCount(v), 0));
  // Belt and braces (Vera P2-14): an added line with a hidden character keeps Approve gated for good. The server
  // refuses such proposals already, so this only shows if that check is ever bypassed.
  const hiddenAdded = views.some((v) => v.lines.some((l) => l.op === "+" && hasHidden(l.text)));
  const captionId = uid("decision-caption");
  const caption = h("p.decision__caption", { id: captionId }, gateCaption(null, nFiles)); // "Checking the diff…" until drawn
  const rejectBtn = h("button.btn.btn--secondary", { type: "button" }, "Reject");
  const approveBtn = h("button.btn.btn--primary", { type: "button", "aria-disabled": "true", "aria-describedby": captionId }, "Approve");
  const openNextBtn = h("button.link.link--block", { type: "button", hidden: true }, "Open next");
  const decision = h("div.decision.decision--bar", { id: uid("decision") },
    caption,
    h("dl.decision__summary", h("div", h("dt", "Files"), h("dd", String(nFiles))), h("div", h("dt", "Added"), h("dd", String(added))), h("div", h("dt", "Removed"), h("dd", String(removed)))),
    h("div.decision__actions", rejectBtn, approveBtn),
    openNextBtn);
  // A link, not a button, so "Approve" alone names one button on the page. It never changes the hash route.
  const jump = h("a.skip-link", { href: `#/proposals/${encodeURIComponent(id)}`, onclick: (e) => { e.preventDefault(); rejectBtn.focus(); } }, "Jump to Approve and Reject");

  const onFoldOpened = (key) => { gate.open(key); updateGate(); };
  const filesEl = h("div", views.map((v, i) => fileSection(v, i, onFoldOpened)));
  const review = h("div.review",
    h("div.review__main",
      h("div.page-head",
        h("h1.page-title", { tabindex: "-1" }, proposal.title),
        h("p.page-meta", `${persona} · ${timeText(proposal.createdAt)}`),
        h("p.page-meta", `${plural(nFiles, "file")} · ${plural(added, "line")} added, ${removed} removed`),
        jump),
      resultSlot,
      h("h2.section-title", "Summary"),
      h("p.summary-text", proposal.summary ?? ""),
      disclosure({ id: uid("details"), label: "Details", panel: [h("p.small.mono", `Based on main ${String(proposal.baseSha ?? "").slice(0, 7)}`), h("p.small.mono", `Checksum ${hash.slice(0, 12)}`)] }),
      h("h2.section-title", `Files (${nFiles})`),
      filesEl),
    h("aside.review__aside", { "aria-label": "Decision" }, decision));
  main.append(review, statusLive);
  updateGate(true); // the diff is drawn: the count is known
  // The phone and tablet bar is fixed: its real height becomes --decision-h (the stylesheet value is the fallback).
  trackHeight(decision, "--decision-h", { applies: (el) => getComputedStyle(el).position === "fixed" });
  focusTitle(`Proposal: ${proposal.title.slice(0, 60)}`, main);

  // Polite "{n} left." at most once a second; the last value wins. "Everything is open" is said once.
  let lastSaid = 0, sayTimer = 0, doneSaid = false;
  function sayLeft(text) {
    clearTimeout(sayTimer);
    const wait = Math.max(0, lastSaid + 1000 - Date.now());
    sayTimer = setTimeout(() => { lastSaid = Date.now(); announce(text); }, wait);
  }
  function updateGate(initial = false) {
    const left = gate.left();
    caption.textContent = hiddenAdded ? HIDDEN_BLOCK(persona) : gateCaption(left, nFiles);
    openNextBtn.hidden = left === 0 || hiddenAdded; // Open next belongs to the fold reason, which the hidden-character reason replaces
    if (left > 0 || hiddenAdded) approveBtn.setAttribute("aria-disabled", "true"); else approveBtn.removeAttribute("aria-disabled");
    if (hiddenAdded) return;
    if (initial) return;
    if (left > 0) sayLeft(`${left} left.`);
    else if (!doneSaid) { doneSaid = true; sayLeft("Everything is open. You can approve."); }
  }
  // The first "Hidden character" chip, opening folded parts in page order until one is on the page.
  function focusFirstHiddenChar() {
    let chip = filesEl.querySelector(".hidden-char");
    for (let b = filesEl.querySelector(".diff__fold"); !chip && b; b = filesEl.querySelector(".diff__fold")) {
      openFold(b);
      chip = filesEl.querySelector(".hidden-char");
    }
    if (chip) { chip.setAttribute("tabindex", "-1"); chip.focus(); }
  }
  // Open next: the first closed part in page order; focus goes to its first line.
  openNextBtn.addEventListener("click", () => {
    const b = filesEl.querySelector(".diff__fold");
    if (!b) return;
    const first = openFold(b);
    if (first) { first.setAttribute("tabindex", "-1"); first.focus(); }
  });

  // Status panels replace the bar (7.5 to 7.7). The diff stays readable.
  const announce = (t) => { statusLive.textContent = ""; setTimeout(() => { statusLive.textContent = t; }, 60); };
  const back = (label, href) => h("a.btn.btn--secondary.btn--auto", { href }, label);
  const backToChat = () => back(`Back to chat with ${persona}`, `#/agents/${encodeURIComponent(proposal.agent)}`);
  const reloadBtn = () => h("button.btn.btn--secondary.btn--auto", { type: "button", onclick: () => window.dispatchEvent(new HashChangeEvent("hashchange")) }, "Reload proposal");
  function panel(kind, title, lines, actions = [], ic) {
    decision.remove();
    clear(resultSlot).append(h(`section.result.result--${kind}`,
      h("h2.result__title", ic ? icon(ic) : null, title),
      lines.map((l) => (l instanceof Node ? l : h("p", l))),
      actions.length ? h("div.btn-row", actions) : null));
  }
  function approvedPanel(sha, repo) {
    const url = commitUrl(repo, sha);
    panel("success", "Approved", [
      nFiles === 1 ? "1 file committed to main." : `${nFiles} files committed to main.`,
      url ? h("p", h("a.link", { href: url }, "View commit on GitHub")) : null,
      SHA_RE.test(sha ?? "") ? h("p.result__commit.mono", `Commit ${sha.slice(0, 7)}`) : null,
      "Netlify will redeploy the site from this commit. It isn't live until the build finishes. You can watch it on the site's Deploys page in Netlify.",
    ].filter(Boolean), [], "checkCircle");
  }
  function statusPanel(status, rec = {}) {
    if (status === "approved") return approvedPanel(rec.commitSha, rec.repo);
    if (status === "rejected") return panel("neutral", "Rejected", [`${persona} can send a new version.`], [], "xCircle");
    if (status === "stale") return panel("warning", "Out of date", [`The site changed since this was proposed. Nothing was committed. Ask ${persona} to redo it.`], [backToChat()], "arrowPath");
    if (status === "expired") return panel("neutral", "Expired", [`This proposal expired after 24 hours. Ask ${persona} to send it again.`], [backToChat()], "archiveBox");
    if (status === "failed") return panel("error", "Couldn't commit", ["Nothing was committed.", rec.reason ? String(rec.reason) : null].filter(Boolean), [back("Back to Proposals", "#/proposals")], "warning");
    if (status === "approving") return panel("warning", "Approving…", ["This approval is taking longer than usual. Reload to check whether the commit landed."], [reloadBtn()]);
    return undefined;
  }
  if (record.status !== "pending") statusPanel(record.status, record);

  // ---------- Reject ----------
  rejectBtn.addEventListener("click", async () => {
    if (!navigator.onLine) return announce("You're offline. Connect and try again. Nothing was sent.");
    const ok = await sheet({ title: "Reject this proposal?", body: `It can't be reopened. ${persona} can send a new one.`, confirm: "Reject", destructive: true });
    if (!ok) return undefined;
    busy(rejectBtn, true, "Rejecting…");
    const r = await ctx.api.reject(id);
    busy(rejectBtn, false);
    if (r.denied) return undefined;
    if (r.ok) { statusPanel("rejected"); focusTitle(null, main); announce("Rejected."); ctx.refreshCount(); return undefined; }
    if (r.status === 409) { panel("neutral", "Already handled", ["This proposal was already handled.", h("p", chip(r.json?.status))], [back("Back to Proposals", "#/proposals")]); return undefined; }
    announce(r.offline ? "You're offline. Connect and try again. Nothing was sent." : "Couldn't reject. Try again in a moment.");
    return undefined;
  });

  // ---------- Approve: C5 ----------
  approveBtn.addEventListener("click", () => {
    // aria-disabled, not disabled, so it stays focusable with its reason; a tap or Enter while gated goes to Open next
    if (hiddenAdded) { announce(caption.textContent); focusFirstHiddenChar(); return; } // Reject stays available
    if (approveBtn.getAttribute("aria-disabled") === "true") { if (!openNextBtn.hidden) openNextBtn.focus(); return; }
    openApprove();
  });
  function openApprove() {
    const tid = uid("c5-title"), bid = uid("c5-body");
    const code = codeField(uid("c5-code"));
    const alertBox = h("div", { role: "alert" });
    const cancel = h("button.btn.btn--secondary", { type: "button" }, "Cancel");
    const submit = h("button.btn.btn--primary", { type: "submit" }, "Approve");
    const form = h("form.sheet__form", { method: "post", novalidate: true }, code.field, alertBox, h("div.sheet__actions.sheet__actions--row", cancel, submit));
    const dlg = h("dialog.sheet", { "aria-labelledby": tid, "aria-describedby": bid },
      h("div.sheet__handle", { "aria-hidden": "true" }),
      h("h2.sheet__title", { id: tid }, "Enter the 6-digit code to approve"),
      h("p.sheet__body", { id: bid }, `${proposal.title}. ${nFiles === 1 ? "1 file will" : `${nFiles} files will`} be committed to main.`),
      form);
    let sending = false, outcome = null;
    const say = (msg) => { clear(alertBox); if (msg) alertBox.append(h("div.banner.banner--error", icon("errorCircle"), h("div.banner__body", h("span", msg)))); };
    cancel.addEventListener("click", () => { if (!sending) dlg.close(); });
    dlg.addEventListener("cancel", (e) => { if (sending) e.preventDefault(); });
    dlg.addEventListener("close", () => {
      dlg.remove();
      if (outcome) outcome(); else approveBtn.focus();
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (sending || isBusy(submit)) return;
      say("");
      const c = readCode(code.input.value);
      if (c.error) return code.show(c.error);
      if (!navigator.onLine) return say("You're offline. Connect and try again. Nothing was sent.");
      sending = true;
      cancel.setAttribute("aria-disabled", "true");
      busy(submit, true, "Checking code…");
      try {
        const v = await ctx.auth.mfa.stepUp({ code: c.code });
        if (v.status !== "verified") { code.wrong(); return undefined; }
        busy(submit, false); busy(submit, true, "Approving…");
        const r = await ctx.api.approve(id, hash, v.accessToken);
        return handle(r);
      } catch { say("Couldn't approve. Nothing was committed. Try again in a moment."); return undefined; }
      finally { sending = false; cancel.removeAttribute("aria-disabled"); busy(submit, false); }
    });
    const closeWith = (fn) => { outcome = fn; dlg.close(); };
    function handle(r) {
      const d = r.denied, e = r.json?.error;
      if (r.ok && r.json?.status === "approved") {
        return closeWith(() => {
          approvedPanel(r.json.commit?.sha, r.json.repo);
          focusTitle(null, main);
          announce(`Approved. ${nFiles === 1 ? "1 file" : `${nFiles} files`} committed to main.`);
          ctx.refreshCount();
        });
      }
      if (d === DENIED.ENDED) return closeWith(async () => { try { await ctx.auth.signOut(); } catch { /* cleared anyway */ } goLogin("approve", currentRoute()); });
      if (d === DENIED.TOO_OLD) return closeWith(async () => { try { await ctx.auth.signOut(); } catch { /* cleared anyway */ } goLogin("limit", currentRoute()); });
      if (d === DENIED.MFA) return closeWith(() => window.location.reload());
      if (d === DENIED.FRESH) { code.reset(); return code.show("Enter a new code from your app."); }
      if (d === DENIED.S9) return closeWith(() => import("./session.mjs").then((m) => m.showS9()));
      if (r.offline || r.network) return say("You're offline. Connect and try again. Nothing was sent.");
      if (r.status === 404) return closeWith(() => { clear(main); ctx.notFound("That proposal isn't here", "It may have been removed, or the link is old.", "Back to Proposals"); });
      if (r.status === 400) return closeWith(() => panel("error", "Couldn't approve", ["Couldn't approve. Nothing was committed. Reload and try again."], [reloadBtn()]));
      if (r.status === 409 && e === "hash_mismatch") return closeWith(() => panel("error", "Changed after you opened it", ["This proposal changed after you opened it. Nothing was committed. Reload it and read it again."], [reloadBtn()]));
      if (r.status === 409 && e === "not_pending") return closeWith(() => panel("neutral", "Already handled", ["This proposal was already handled.", h("p", chip(r.json?.status))], [back("Back to Proposals", "#/proposals")]));
      if (r.status === 409 && e === "stale") return closeWith(() => statusPanel("stale"));
      if (r.status === 410) return closeWith(() => statusPanel("expired"));
      if (r.status === 422) return closeWith(() => panel("error", "Breaks a safety rule", ["This proposal breaks a safety rule, so it can't be committed. Nothing was changed.", r.json?.message ? String(r.json.message) : null].filter(Boolean), [back("Back to Proposals", "#/proposals")]));
      if (r.status === 429) { submit.hidden = true; return say("That's the limit of 10 approvals an hour. Try again later."); }
      if (r.status === 502) {
        // 502 github_error leaves the proposal pending (token problem) or failed (GitHub refused the change): read it again.
        return closeWith(async () => {
          const s = await ctx.api.proposal(id);
          if (s.ok && s.json?.status === "failed") return panel("error", "Couldn't commit", [`GitHub refused the change. Nothing was changed. Ask ${persona} to redo it.`], [backToChat()], "warning");
          return panel("error", "GitHub didn't accept the commit", ["GitHub didn't accept the commit. Nothing was changed. The GitHub token on the console site may have expired or lost access. Once it is fixed, reload this proposal and approve again."], [reloadBtn()]);
        });
      }
      if (r.status === 503 && e === "audit_unavailable") { code.reset(); return say("Couldn't approve. Nothing was committed. Try again in a moment."); }
      if (r.status === 503) { code.reset(); return say(`GitHub asked us to wait. Try again in ${r.retryAfter ?? 30} seconds.`); }
      code.reset();
      return say("Couldn't approve. Nothing was committed. Try again in a moment.");
    }
    document.body.append(dlg);
    dlg.showModal();
    code.input.focus();
  }
}

// Every fold button carries an opener; openFold() runs it (from a click or from Open next) and returns the first new line.
const OPENERS = new WeakMap();
function openFold(b) { const fn = OPENERS.get(b); return fn ? fn() : null; }
function foldBtn(label, key, reveal, onFoldOpened) {
  const b = h("button.diff__fold", { type: "button" }, label);
  let done = false;
  OPENERS.set(b, () => {
    if (done) return null;
    done = true;
    const nodes = reveal();
    b.replaceWith(...nodes);
    onFoldOpened(key);
    return nodes.find((n) => n instanceof Element && n.matches(".diff__line")) ?? nodes.find((n) => n instanceof Element) ?? null;
  });
  b.addEventListener("click", () => {
    const first = openFold(b);
    if (first) { first.setAttribute("tabindex", "-1"); first.focus(); } // the button is gone: keep focus in the diff
  });
  return b;
}

function fileSection(v, index, onFoldOpened) {
  const badge = { new: ["badge--new", "New file"], changed: ["badge--changed", "Changed"], deleted: ["badge--deleted", "Deleted"] }[v.kind];
  const counts = v.kind === "new" ? `${v.added} added` : v.kind === "deleted" ? `${v.removed} removed` : `${v.added} added, ${v.removed} removed`;
  const hiddenLines = hiddenLineCount(v);
  const notOpened = h("span.chip.chip--neutral", "Not opened yet");
  const diff = h("div.diff");
  const meta = h("div.diff-file__meta", h(`span.badge.${badge[0]}`, badge[1]), h("span", counts), v.big ? notOpened : null);
  const hiddenNote = hiddenLines > 0
    ? h("p.diff-file__meta", icon("warning"), hiddenLines === 1 ? "1 line has hidden characters." : `${hiddenLines} lines have hidden characters.`)
    : null;
  const section = h("section.diff-file", { "data-path": v.path }, h("h3.diff-file__path.mono", v.path), meta, hiddenNote, diff);
  let n = 0;
  const key = () => `${index}:${n++}`;
  const body = () => {
    const out = [];
    if (v.kind === "changed") {
      for (const item of foldUnchanged(v.lines)) {
        if (!item.fold) { out.push(line(item)); continue; }
        const lines = item.fold;
        out.push(foldBtn(`Show ${plural(lines.length, "unchanged line")}`, key(), () => lines.map(line), onFoldOpened));
      }
    } else {
      v.lines.slice(0, NEW_FILE_SHOWN).forEach((l) => out.push(line(l)));
      const rest = v.lines.slice(NEW_FILE_SHOWN);
      if (rest.length) out.push(foldBtn(`Show the rest (${rest.length} more lines)`, key(), () => rest.map(line), onFoldOpened));
    }
    return out;
  };
  if (v.big) {
    const note = h("p.diff__fold-note", "This file has many changes, so it starts folded.");
    const b = foldBtn(`${v.added + v.removed} changed lines. Show the changes.`, key(), () => { notOpened.remove(); note.remove(); return body(); }, onFoldOpened);
    diff.append(note, b);
  } else diff.append(...body());
  return section;
}

// Hidden and direction-changing characters become a visible chip in place (Vera P2-14). The stored text is not touched.
function lineText(text) {
  return splitHidden(text).map((part) => (part.hidden
    ? h("span.chip.chip--pending.hidden-char", icon("warning"), `Hidden character ${part.hidden}`)
    : document.createTextNode(part.text)));
}

function line(l) {
  const kind = l.op === "+" ? ".diff__line--add" : l.op === "-" ? ".diff__line--del" : "";
  return h(`div.diff__line${kind}`,
    h("span.diff__ln", { "aria-hidden": "true" }, l.newNo ?? ""),
    h("span.diff__mark", { "aria-hidden": "true" }, l.op === " " ? " " : l.op),
    h("span.diff__text", l.op === "+" ? vh("Added: ") : l.op === "-" ? vh("Removed: ") : null, lineText(l.text)));
}
