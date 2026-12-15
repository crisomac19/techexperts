// G1 Household (flow spec 9): members, invite, leave, fair share (counts only, fixed order, never ranked).
import { boot } from "../core/boot.mjs";
import { h, icon, enterScreen, isOnline } from "../core/dom.mjs";
import { setBanner, clearBanner } from "../core/banner.mjs";
import { requireSession, watchSession } from "../core/session.mjs";
import { setFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { watchOffline, setLastUpdated } from "../lib/offline.mjs";
import { refreshWrites, setUpdating, blockedWrite } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { fairShare, liveInvite, revokeInvite, leaveHousehold } from "../lib/board-data.mjs";
import { removeMember } from "../data/index.mjs";
import { clearTimKeys } from "../auth/index.js";
import { readCache, saveCache, dropHousehold } from "../lib/board-cache.mjs";
import { initials, dayStamp } from "../lib/board-model.mjs";
import { UPDATING_BANNER } from "../lib/copy.mjs";
import { explain } from "../components/report.mjs";
import { confirmSheet } from "../components/sheet.mjs";
import { openInvite } from "../components/invite-sheet.mjs";
import { openZipSheet } from "../components/zip-sheet.mjs";
import { COPY as PROS } from "../lib/pros-copy.mjs";
import { loadErrorCard, updatingCard, skeleton } from "../components/state-cards.mjs";

// Owner-only "Remove" next to other members (remove_member, an addition to ADR 0005 that Theo and Vera are still reviewing).
// Set to false to hide it everywhere; nothing else depends on it.
const ENABLE_REMOVE_MEMBER = false;

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  const sb = auth.supabase;
  const root = $("#household");
  const S = { me: "", household: null, members: [], fair: [], invite: null, loaded: false, focus: null };
  watchOffline({ onChange: (online) => { if (online && S.loaded) load({ silent: true }); } });

  async function load({ silent = false } = {}) {
    if (!silent) root.replaceChildren(skeleton(2));
    setUpdating(false); clearBanner("updating");
    try {
      const ctx = await loadHousehold(auth);
      if (!ctx.household) { location.replace("/app/start/"); return; }
      let fair, invite, savedAt = ctx.savedAt, cached = ctx.cached;
      if (!cached) {
        try { [fair, invite] = await Promise.all([fairShare(sb, ctx.household.household_id), liveInvite(sb, ctx.household.household_id)]); savedAt = Date.now(); saveCache(ctx.me, { fair, invite }); }
        catch (e) { if (e.code !== "network_error") throw e; cached = true; }
      }
      if (cached) { const c = readCache(ctx.me); fair = c?.fair ?? []; invite = c?.invite ?? null; savedAt = c?.savedAt ?? savedAt; }
      Object.assign(S, { me: ctx.me, household: ctx.household, members: ctx.members, fair, invite, loaded: true });
      setLastUpdated(savedAt); // the banner shows it only while offline
      render();
    } catch (err) {
      const text = explain(err, { where: "load" }); if (text == null) return;
      if (S.loaded && silent) { if (err.code === "not_deployed") setBanner("updating", "info", UPDATING_BANNER); else toast(text); refreshWrites(); return; }
      root.removeAttribute("aria-busy");
      root.replaceChildren(err.code === "not_deployed" ? updatingCard(() => load()) : loadErrorCard("Couldn't load your household. Check your connection and try again.", () => load()));
      refreshWrites();
    }
  }

  const ordered = (list, key) => [...list].sort((a, b) => (a.user_id === S.me ? -1 : b.user_id === S.me ? 1 : 0) || String(a[key]).localeCompare(String(b[key])));
  const label = (m) => (m.user_id === S.me ? `${m.display_name} (you)` : m.display_name);

  function render() {
    const hh = S.household, alone = S.members.length <= 1;
    const isOwner = hh.my_role === "owner";
    const nodes = [h("h2", { class: "card__title", text: hh.name })];

    nodes.push(h("section", { "aria-labelledby": "m-t" }, h("h2", { class: "section-title", id: "m-t", text: "Members" }),
      h("ul", { class: "list" }, ordered(S.members, "display_name").map((m) => h("li", { class: "member", dataset: { testid: "member-row", userId: m.user_id } },
        h("span", { class: "avatar", "aria-hidden": "true", text: initials(m.display_name) }),
        h("div", { class: "member__main" }, h("p", { class: "member__name", text: label(m) })),
        ENABLE_REMOVE_MEMBER && isOwner && m.user_id !== S.me ? h("button", { type: "button", class: "btn btn--quiet btn--compact btn--critical member__action", dataset: { action: "remove-member", id: m.user_id, write: "leave", whyHidden: "" }, "aria-label": `Remove ${m.display_name} from the household`, text: "Remove" }) : null)))));
    if (alone) nodes.push(h("p", { class: "empty__hint", text: "It's just you for now. Invite someone you live with and the list is shared." }));
    nodes.push(h("button", { type: "button", class: "btn btn--primary", id: "invite-btn", dataset: { action: "invite", write: "invite" }, text: "Invite someone" }));

    if (S.invite) {
      const tz = hh.timezone;
      nodes.push(h("section", { class: "card", "aria-labelledby": "i-t" }, h("h2", { class: "card__title", id: "i-t", text: "Invite waiting" }),
        h("p", { class: "invite__meta", text: `Made ${dayStamp(S.invite.created_at, tz)} · expires ${dayStamp(S.invite.expires_at, tz)}` }),
        h("div", { class: "invite__actions" }, h("button", { type: "button", class: "btn btn--secondary", dataset: { action: "invite", write: "invite" }, text: "Make a new invite" }), h("button", { type: "button", class: "btn btn--secondary", dataset: { action: "cancel-invite", write: "cancel-invite" }, text: "Cancel invite" }))));
    }

    const rows = ordered(S.fair.length ? S.fair : S.members.map((m) => ({ user_id: m.user_id, display_name: m.display_name, completed_30d: 0 })), "display_name");
    const anyDone = rows.some((r) => r.completed_30d > 0);
    nodes.push(h("section", { class: "card fair", "aria-labelledby": "fs" }, h("h2", { class: "card__title", id: "fs", text: "Finished in the last 30 days" }),
      anyDone ? h("ul", { class: "fair__list" }, rows.map((r) => h("li", { class: "fair__row" }, h("span", { class: "fair__name", text: label(r) }), h("span", { class: "fair__count", dataset: { testid: "fair-share-count" }, text: `${r.completed_30d} ${r.completed_30d === 1 ? "job" : "jobs"}` }))))
        : h("p", { class: "empty__hint", text: "Nothing finished in the last 30 days yet. Finished jobs show up here." }),
      h("p", { class: "fair__note", text: "Counts jobs marked done. Jobs come in all sizes, so this isn't a score." })));

    // G5 Pro search area (find-a-pro flow 5.5): the household's ZIP. Any member may add, edit or remove it.
    const zip = hh.zip;
    const zipBtn = h("button", { type: "button", class: "btn btn--secondary btn--compact", id: "zip-btn", dataset: { action: "zip", write: "zip" }, "aria-label": zip ? PROS.g5EditLabel : false, text: zip ? PROS.g5Edit : PROS.g5Add });
    nodes.push(h("section", { class: `card zip-card${zip ? "" : " zip-card--empty"}`, "aria-labelledby": "g5-h" }, h("h2", { class: "card__title", id: "g5-h", text: PROS.g5Title }),
      zip ? null : h("p", { class: "zip-card__hint", text: PROS.g5Empty }),
      h("div", { class: "zip-card__row" }, zip ? h("div", { class: "zip-card__main" }, h("span", { class: "zip-card__label", text: PROS.zipLabel }), h("span", { class: "zip__value", dataset: { testid: "zip-value" }, text: zip })) : null, zipBtn),
      zip ? h("p", { class: "zip-card__hint", text: PROS.g5Hint }) : null));

    nodes.push(h("ul", { class: "list" }, h("li", {}, h("button", { type: "button", class: "list__row list__row--action list__row--critical", dataset: { action: "leave", write: "leave", whyHidden: "" } }, icon("x-mark"), h("span", { text: "Leave household" })))));
    root.removeAttribute("aria-busy");
    root.replaceChildren(...nodes);
    refreshWrites(root);
    if (!render.done) { enterScreen("Household"); render.done = true; }
    if (S.focus) { $(S.focus)?.focus({ preventScroll: true }); S.focus = null; }
  }

  async function leave(opener) {
    if (blockedWrite("leave")) return;
    const hh = S.household, many = hh.member_count > 1;
    if (!many && hh.has_chores) { await confirmSheet({ title: "This household can't be closed yet", text: "You're the only member, and it still has jobs. Deleting a household isn't available yet.", confirm: "Got it", info: true, opener }); return; }
    const ok = many
      ? await confirmSheet({ title: "Leave this household?", text: "You'll lose access to its jobs and photos. Jobs assigned to you go back to the board. To come back, you'll need a new invite.", confirm: "Leave household", cancel: "Stay", destructive: true, opener })
      : await confirmSheet({ title: "Delete this household?", text: "You're the only member and there are no jobs yet. Leaving closes this household.", confirm: "Delete household", cancel: "Cancel", destructive: true, opener });
    if (!ok) return;
    try { const r = await leaveHousehold(sb, hh.household_id); setFlash(r.householdDeleted ? "household_deleted" : "left"); }
    catch (err) {
      if (err.code === "not_allowed") { await confirmSheet({ title: "This household can't be closed yet", text: "You're the only member, and it still has jobs. Deleting a household isn't available yet.", confirm: "Got it", info: true, opener }); return; }
      const t = explain(err); if (t) toast(err.code === "request_failed" || err.code === "network_error" ? "Couldn't leave the household. Check your connection and try again." : t); return;
    }
    clearTimKeys(window.sessionStorage); // the old household's job chats must not outlive membership
    dropHousehold(S.me);
    location.replace("/app/start/");
  }

  async function removeOther(id, opener) {
    if (blockedWrite("leave")) return;
    const m = S.members.find((x) => x.user_id === id); if (!m) return;
    const ok = await confirmSheet({ title: `Remove ${m.display_name}?`, text: `${m.display_name} will lose access to the household's jobs and photos. Their jobs go back to the board.`, confirm: "Remove", cancel: "Keep", destructive: true, opener });
    if (!ok) return;
    try { await removeMember(sb, { householdId: S.household.household_id, userId: id }); } catch (err) { const t = explain(err); if (t) toast(err.code === "not_allowed" ? "You can't do that." : "Couldn't remove them. Check your connection and try again."); return; }
    toast(`${m.display_name} was removed.`); S.focus = "#invite-btn"; await load({ silent: true });
  }

  root.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const a = t.dataset.action;
    if (a === "invite") {
      // M2: making an invite reloads the page, which replaces the opener. Hand focus back to "Invite someone" when the sheet closes.
      const sheet = openInvite({ sb, household: S.household, opener: t, onMade: () => load({ silent: true }) });
      if (sheet) { sheet.returnTo = null; sheet.onClose = () => $("#invite-btn")?.focus({ preventScroll: true }); }
    }
    else if (a === "cancel-invite") {
      try { await revokeInvite(sb, S.household.household_id); } catch (err) { const x = explain(err); if (x) toast("Couldn't cancel the invite. Check your connection and try again."); return; }
      toast("Invite cancelled."); S.focus = "#invite-btn"; await load({ silent: true });
    } else if (a === "leave") leave(t);
    else if (a === "remove-member") removeOther(t.dataset.id, t);
    else if (a === "zip") {
      openZipSheet({ sb, household: S.household, opener: t, onSaved: () => { S.focus = "#zip-btn"; load({ silent: true }); } }); // a cancel returns focus to the opener itself; a save re-renders, so focus goes by selector
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.loaded) load({ silent: true }); });
  await load();
}
