// B1 The Jobs board (flow spec 6): groups, filters, quick Claim and Mark done, Add job, invite and install cards.
// Reads come from the household's chore_board view (RLS) and are cached for offline; every write is an RPC (lib/board-data.mjs).
import { boot } from "../core/boot.mjs";
import { getAskTimEnabled } from "../core/config.mjs";
import { watchReturnFocus, restoreReturnFocus } from "../lib/return-focus.mjs";
import { h, icon, enterScreen, announce, isOnline } from "../core/dom.mjs";
import { setBanner, clearBanner } from "../core/banner.mjs";
import { requireSession, watchSession } from "../core/session.mjs";
import { takeFlash, setFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { installKind, installContent, onInstallChange, runInstall, rememberDismissed, wasDismissedRecently } from "../core/install.mjs";
import { watchOffline, setLastUpdated } from "../lib/offline.mjs";
import { refreshWrites, setUpdating } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { listBoard, listPros } from "../lib/board-data.mjs";
import { readCache, saveCache } from "../lib/board-cache.mjs";
import { makeNames, permissions, viewFor } from "../lib/board-model.mjs";
import { UPDATING_BANNER } from "../lib/copy.mjs";
import { explain } from "../components/report.mjs";
import { jobCard } from "../components/job-card.mjs";
import { openJobForm, retryBeforePhoto } from "../components/job-form.mjs";
import { openInvite } from "../components/invite-sheet.mjs";
import { claim, markDone } from "../components/job-actions.mjs";
import { errorCard, loadErrorCard, updatingCard, skeleton } from "../components/state-cards.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  const sb = auth.supabase;
  const root = $("#board");
  const S = { me: "", household: null, members: [], jobs: [], pros: {}, filter: "all", savedAt: null, loaded: false, focus: null };
  const INVITE_KEY = "hl.ui.inviteCardUntil";

  watchOffline({ onChange: (online) => { if (online && S.loaded) load({ silent: true }); } });

  watchReturnFocus();
  // Ask Tim (flow E2): a trailing button in the navigation bar, only when the config says askTimEnabled is true. Off means not rendered at all.
  if (getAskTimEnabled()) $(".navbar")?.append(h("a", { class: "navbar__action navbar__action--tim", href: "/app/tim/", "aria-label": "Ask Tim, a home repair helper", dataset: { returnFocus: "ask-tim" } }, icon("wrench-screwdriver"), "Ask Tim"));

  // ---------------------------------------------------------------- loading
  async function load({ silent = false } = {}) {
    clearTimeout(S.loadingTimer);
    if (!silent) {
      root.replaceChildren(filterBar({ disabled: true }), skeleton()); // 6.5: the title, the filters and the skeletons
      S.loadingTimer = setTimeout(() => announce("Loading jobs…"), 1000); // said once, only if it takes a moment
    }
    setUpdating(false); clearBanner("updating");
    try {
      const ctx = await loadHousehold(auth);
      if (!ctx.household) { location.replace("/app/start/"); return; }
      let jobs, pros, savedAt = ctx.savedAt, cached = ctx.cached;
      if (!cached) {
        try {
          jobs = await listBoard(sb, ctx.household.household_id); savedAt = Date.now();
          pros = await listPros(sb, ctx.household.household_id).catch(() => readCache(ctx.me)?.pros ?? {}); // place IDs only: the "Pro saved" mark. A failure just leaves the old marks
          saveCache(ctx.me, { jobs, pros });
        }
        catch (e) { if (e.code !== "network_error") throw e; cached = true; }
      }
      if (cached) { jobs = readCache(ctx.me)?.jobs; if (!jobs && !S.loaded) throw Object.assign(new Error("network_error"), { code: "network_error" }); jobs ??= S.jobs; pros = readCache(ctx.me)?.pros ?? S.pros; savedAt = readCache(ctx.me)?.savedAt ?? savedAt; }
      Object.assign(S, { me: ctx.me, household: ctx.household, members: ctx.members, jobs, pros: pros ?? {}, savedAt });
      S.loaded = true;
      setLastUpdated(savedAt); // the banner shows it only while offline
      clearTimeout(S.loadingTimer);
      render();
    } catch (err) { fail(err, silent); }
  }
  function fail(err, silent) {
    clearTimeout(S.loadingTimer);
    const text = explain(err, { where: "load" });
    if (text == null) return; // session ended: the page is leaving
    if (S.loaded && silent) { if (err.code === "not_deployed") setBanner("updating", "info", UPDATING_BANNER); else toast(text); refreshWrites(); return; }
    document.title = "Jobs – Hearthlist";
    root.replaceChildren(err.code === "not_deployed" ? updatingCard(() => load()) : err.code === "network_error" && !isOnline()
      ? loadErrorCard("You're offline and nothing is saved on this phone yet. Connect and try again.", () => load())
      : loadErrorCard("Couldn't load the board. Check your connection and try again.", () => load()));
    refreshWrites();
  }
  const env = {
    get sb() { return sb; }, get me() { return S.me; }, get household() { return S.household; }, get members() { return S.members; },
    get names() { return makeNames(S.members, S.me); },
    refresh: async () => { await load({ silent: true }); },
    afterRemove: () => { toast("Removed from the board."); load({ silent: true }); },
    // M1: after Mark done the card leaves the list, so focus goes to the next card's quick action, else the one before, else "All caught up" (or the title).
    afterDone: (job) => {
      const cards = [...root.querySelectorAll("li.job")], i = cards.findIndex((c) => c.dataset.id === job.id);
      const withAction = (c) => c.dataset.id !== job.id && c.querySelector(".job__actions button");
      const next = cards.slice(i + 1).find(withAction) ?? cards.slice(0, Math.max(i, 0)).reverse().find(withAction);
      S.focus = next ? `[data-id="${next.dataset.id}"] .job__actions button` : "#caught-up";
    },
  };

  // ---------------------------------------------------------------- rendering
  function render() {
    const names = makeNames(S.members, S.me), tz = S.household.timezone, now = new Date();
    const ctx = { me: S.me, tz, names, now, perms: (j) => permissions(j, S.me, names.ids), hasPro: (j) => !!S.pros[j.id] };
    const v = viewFor(S.filter, S.jobs, S.me, now);
    const empty = !S.jobs.length && S.filter === "all";
    const nodes = [filterBar(), freshRow(), empty ? null : addButton()]; // on the empty board the card's Add job is the one primary action (6.8)
    const top = topCard();
    if (top) nodes.push(top);
    if (!S.jobs.length && S.filter === "all") nodes.push(emptyBoard());
    else if (!v.count) nodes.push(emptyFilter());
    else if (v.flat) nodes.push(h("section", { class: "job-group", "aria-label": "Done jobs" }, h("ul", { class: "job-list" }, v.flat.map((j) => jobCard(j, { ...ctx, showDone: true })))));
    else {
      const group = (title, list, id) => list.length ? h("section", { class: "job-group", "aria-labelledby": id }, h("h2", { class: "section-title", id, text: `${title} · ${list.length}` }), h("ul", { class: "job-list" }, list.map((j) => jobCard(j, ctx)))) : null;
      nodes.push(group("Ready to check", v.ready, "g-ready"), group("Urgent", v.urgent, "g-urgent"), group("Soon", v.soon, "g-soon"), group("Everything else", v.rest, "g-rest"));
    }
    const hadFocus = S.focus; S.focus = null;
    root.removeAttribute("aria-busy");
    root.replaceChildren(...nodes.filter(Boolean));
    refreshWrites(root);
    if (!enterScreen.done) { enterScreen("Jobs"); enterScreen.done = true; }
    if (hadFocus) (root.querySelector(hadFocus) ?? $("h1")).focus?.({ preventScroll: true });
    else restoreReturnFocus("ask-tim");
  }

  const FILTERS = [["all", "All"], ["mine", "Mine"], ["unassigned", "Unassigned"], ["done", "Done"]];
  function filterBar({ disabled = false } = {}) {
    const bar = h("div", { class: "filters", role: "radiogroup", "aria-label": "Show" }, FILTERS.map(([k, label]) =>
      h("button", { type: "button", class: "filter", role: "radio", "aria-checked": String(S.filter === k), "aria-disabled": disabled ? "true" : false, tabindex: S.filter === k ? "0" : "-1", dataset: { filter: k }, text: label })));
    return bar;
  }
  function freshRow() {
    const t = "Updated"; // "Last updated {time}" lives in the offline banner only (visual spec 8)
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(S.savedAt ?? Date.now()));
    return h("div", { class: "board__fresh" }, h("span", { text: `${t} ${time}` }), h("button", { type: "button", class: "btn btn--quiet btn--compact", dataset: { action: "refresh" } }, icon("refresh"), "Refresh"));
  }
  const addButton = () => h("button", { type: "button", class: "fab", "aria-haspopup": "dialog", dataset: { action: "add", write: "add", whyHidden: "" } }, icon("plus"), h("span", { class: "fab__label", text: "Add job" }));

  function emptyBoard() {
    const ideas = ["Replace HVAC filter", "Test smoke alarms", "Clean gutters"];
    return h("section", { class: "card" }, h("div", { class: "empty" }, h("div", { class: "empty__art", "aria-hidden": "true" }),
      h("h2", { class: "empty__title", text: "Nothing on the list yet." }),
      h("p", { class: "empty__text", text: "Every home has a list. Add the first thing on your mind. It only needs a name." }),
      h("div", { class: "empty__actions" }, h("button", { type: "button", class: "btn btn--primary", dataset: { action: "add", write: "add" }, text: "Add job" }),
        h("p", { class: "empty__hint", id: "ideas-h", text: "Ideas to start" }),
        h("div", { class: "suggest-list", role: "group", "aria-labelledby": "ideas-h" }, ideas.map((t) => h("button", { type: "button", class: "suggest", dataset: { action: "idea", idea: t, write: "add" }, text: t }))))));
  }
  function emptyFilter() {
    if (S.filter === "all") {
      return h("section", { class: "card" }, h("div", { class: "empty" }, h("div", { class: "empty__art", "aria-hidden": "true" }), h("h2", { class: "empty__title", id: "caught-up", tabindex: "-1", text: "All caught up." }), h("p", { class: "empty__text", text: "Nothing is waiting." }),
        h("button", { type: "button", class: "link link--block", dataset: { action: "show-done" }, text: "See finished jobs" })));
    }
    const line = { mine: "Nothing on your list. Take one from Unassigned, or enjoy the quiet.", unassigned: "Every job has someone on it.", done: "Nothing finished yet. Finished jobs show up here for 30 days." }[S.filter];
    return h("p", { class: "empty__hint", text: line });
  }

  // One card at a time above the list (flow spec 6.7): the invite card first, then the install card.
  function topCard() {
    if (!S.jobs.length || S.filter !== "all") return null;
    let until = 0; try { until = Number(localStorage.getItem(INVITE_KEY)) || 0; } catch { /* skip */ }
    if (S.household.member_count === 1 && Date.now() > until) {
      return h("section", { class: "card", "aria-labelledby": "inv-t" }, h("h2", { class: "card__title", id: "inv-t", text: "Jobs are easier to share. Invite someone you live with." }),
        h("div", { class: "card__actions" }, h("button", { type: "button", class: "btn btn--primary", dataset: { action: "invite", write: "invite" }, text: "Invite someone" }), h("button", { type: "button", class: "btn btn--quiet", dataset: { action: "invite-later" }, text: "Not now" })));
    }
    return installCard();
  }
  let manualOnly = false;
  function installCard() {
    const kind = manualOnly && installKind() === "prompt" ? "manual-android" : installKind();
    if (!isOnline() || kind === "installed" || kind === "manual-other" || wasDismissedRecently()) return null;
    const { title, nodes } = installContent(kind, { onInstall: async (btn) => {
      btn.setAttribute("aria-busy", "true");
      const outcome = await runInstall();
      if (outcome === "failed") manualOnly = true; else if (outcome === "dismissed") rememberDismissed();
      if (S.loaded) render();
    } });
    const notNow = h("button", { type: "button", class: "btn btn--quiet", text: "Not now" });
    notNow.addEventListener("click", () => { rememberDismissed(); render(); $("h1").focus(); });
    return h("section", { class: "card", "aria-labelledby": "install-title" }, h("h2", { class: "card__title", id: "install-title", text: title }), ...nodes, notNow);
  }
  onInstallChange(() => {
    if (installKind() === "installed") toast(/Android/.test(navigator.userAgent) ? "Installed. Open Hearthlist from your home screen." : "Installed.");
    if (S.loaded) render();
  });

  // ---------------------------------------------------------------- events
  const jobOf = (el) => S.jobs.find((j) => j.id === el.closest("[data-id]")?.dataset.id || j.id === el.dataset.id);
  function openAdd(opener, title = "") {
    openJobForm({ sb, household: S.household, members: S.members, me: S.me, title, opener,
      onSaved: async (job, { photoFailed, photo }) => {
        await load({ silent: true });
        if (photoFailed) {
          toast(`Added: ${job.title}. The photo didn't upload.`, { action: { label: "Try again", onClick: async () => {
            try { await retryBeforePhoto(sb, { householdId: S.household.household_id, choreId: job.id, photo }); toast("Photo added."); } catch { toast("The photo didn't upload. You can add it later from the job."); }
          } } });
        } else toast(`Added: ${job.title}.`);
        document.querySelector(".fab")?.focus();
      } });
  }
  root.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const a = t.dataset.action;
    if (t.dataset.filter) { if (!S.loaded || t.getAttribute("aria-disabled") === "true") return; S.filter = t.dataset.filter; S.focus = `[data-filter="${S.filter}"]`; render(); const n = viewFor(S.filter, S.jobs, S.me, new Date()).count; announce(`Showing ${n} ${n === 1 ? "job" : "jobs"}.`); return; }
    if (a === "refresh") { await load({ silent: true }); if (!isOnline()) announce("You're offline."); return; }
    if (a === "add") openAdd(t);
    else if (a === "idea") openAdd(t, t.dataset.idea);
    else if (a === "show-done") { S.filter = "done"; S.focus = '[data-filter="done"]'; render(); }
    else if (a === "invite") openInvite({ sb, household: S.household, opener: t, onMade: () => {} });
    else if (a === "invite-later") { try { localStorage.setItem(INVITE_KEY, String(Date.now() + 30 * 86400000)); } catch { /* skip */ } render(); $("h1").focus(); }
    else if (a === "claim") { const j = jobOf(t); if (j) { S.focus = `[data-id="${j.id}"] .job__link`; await claim(env, j); } }
    else if (a === "mark-done") { const j = jobOf(t); if (j) markDone(env, j, t); }
  });
  // Arrow keys move inside the filter group (radiogroup pattern).
  root.addEventListener("keydown", (e) => {
    const t = e.target.closest?.(".filter"); if (!t || !["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const all = [...root.querySelectorAll(".filter")], i = all.indexOf(t), step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    all[(i + step + all.length) % all.length].click();
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.loaded) load({ silent: true }); });

  const flash = takeFlash();
  await load();
  if (!S.household && flash) setFlash(flash); // no household: load() is sending her to /app/start/, which shows it
  if (flash === "password_updated") toast("Password updated. You're logged in, and other devices are logged out.");
  if (flash === "email_confirmed") toast("Email confirmed.");
  if (flash === "job_removed") toast("Removed from the board.");
  if (flash === "household_created") toast("Household created.");
  if (flash === "joined") toast(`You're in. Welcome to ${S.household?.name ?? "your household"}.`);
}
