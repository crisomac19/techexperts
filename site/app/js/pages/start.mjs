// F1 to F3 first run (flow spec 5): choose, start a household, or join with a code. No tab bar. One page, three views.
import { boot } from "../core/boot.mjs";
import { h, enterScreen, announce, isOnline } from "../core/dom.mjs";
import { requireSession, watchSession, logOut } from "../core/session.mjs";
import { takeFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { setFlash } from "../core/flash.mjs";
import { validate, setBusy, isBusy, setFieldError, clearFieldError, armForms, showAlert as formAlert, clearAlert } from "../core/form.mjs";
import { watchOffline } from "../lib/offline.mjs";
import { blockedWrite, refreshWrites, setUpdating } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { createHousehold, redeemInvite, normalizeInviteCode } from "../lib/board-data.mjs";
import { codeFromText } from "../lib/board-model.mjs";
import { explain } from "../components/report.mjs";
import { loadErrorCard, updatingCard } from "../components/state-cards.mjs";

const $ = (s) => document.querySelector(s);
const CARRY = "hl.carry.invite";
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  watchOffline();
  const sb = auth.supabase;
  const views = ["loading", "choice", "create", "join", "error"];
  const show = (name, { focus = true } = {}) => {
    for (const v of views) $(`#v-${v}`).hidden = v !== name;
    const titles = { choice: "Set up", create: "Start a household", join: "Join a household" };
    if (titles[name]) enterScreen(titles[name], { focus });
    refreshWrites();
  };
  const carried = () => { try { return sessionStorage.getItem(CARRY) ?? ""; } catch { return ""; } };
  const clearCarry = () => { try { sessionStorage.removeItem(CARRY); } catch { /* skip */ } };
  const wantsJoin = new URLSearchParams(location.search).get("join") === "1" || !!carried();

  async function firstName() {
    try { const { data } = await sb.auth.getSession(); const m = data.session?.user?.user_metadata ?? {}; return String(m.given_name ?? m.full_name ?? m.name ?? "").trim().split(/\s+/)[0] ?? ""; } catch { return ""; }
  }

  async function start() {
    show("loading", { focus: false });
    setUpdating(false);
    let ctx;
    const slow = setTimeout(() => announce("Checking your household…"), 1000); // 12.2: said once, only if it takes a moment
    try { ctx = await loadHousehold(auth); clearTimeout(slow); } catch (err) {
      clearTimeout(slow);
      const t = explain(err, { where: "load" }); if (t == null) return;
      $("#v-error").replaceChildren(err.code === "not_deployed" ? updatingCard(start) : loadErrorCard("Couldn't check your household. Check your connection and try again.", start));
      show("error", { focus: false }); return;
    }
    if (ctx.household && !wantsJoin) { location.replace("/app/"); return; }
    const name = ctx.household?.my_display_name || await firstName();
    $("#hh-me").value ||= name; $("#j-me").value ||= name;
    if (wantsJoin) { $("#j-code").value = carried(); show("join", { focus: false }); (carried() ? ($("#j-me").value ? $("#join-form button[type=submit]") : $("#j-me")) : $("#j-code")).focus(); document.title = "Join a household – Hearthlist"; }
    else show("choice");
  }

  // ---- create (F2)
  const createForm = $("#create-form"), createBtn = createForm.querySelector("button[type=submit]");
  createForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(createBtn) || blockedWrite("setup")) return;
    clearAlert();
    const hn = $("#hh-name"), me = $("#hh-me");
    if (!validate([
      { input: hn, test: (v) => v.trim() !== "", message: () => "Add a name for your household." },
      { input: me, test: (v) => v.trim() !== "", message: () => "Add the name we should show to the others." },
    ])) return;
    setBusy(createBtn, true, "Creating…");
    try { await createHousehold(sb, { name: hn.value.trim(), displayName: me.value.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }); }
    catch (err) {
      setBusy(createBtn, false);
      if (err.code === "already_in_household") { location.replace("/app/"); return; }
      const t = explain(err); if (t) formAlert(err.code === "not_deployed" ? t : "Couldn't create your household. Check your connection and try again.");
      return;
    }
    setFlash("household_created");
    location.replace("/app/");
  });

  // ---- join (F3)
  const joinForm = $("#join-form"), joinBtn = joinForm.querySelector("button[type=submit]"), code = $("#j-code"), jme = $("#j-me");
  const MSG = {
    invalid_code: "That code didn't work. It may have expired or been used already. Check it, or ask for a new invite.",
    too_many_attempts: "Too many tries. Wait about 15 minutes, then try again.",
    household_full: "This household is full, so it can't take anyone else yet.",
    bad_input: "Add the name we should show to the others.",
  };
  [code, jme].forEach((i) => i.addEventListener("input", () => clearFieldError(i)));
  joinForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(joinBtn) || blockedWrite("setup")) return;
    $("#join-card").replaceChildren();
    clearFieldError(code); clearFieldError(jme);
    const text = code.value.trim();
    if (!text) { setFieldError(code, "Paste the link or type the code."); code.focus(); return; }
    if (!jme.value.trim()) { setFieldError(jme, MSG.bad_input); jme.focus(); return; }
    const normalized = normalizeInviteCode(codeFromText(text));
    if (!normalized) { clearCarry(); setFieldError(code, MSG.invalid_code); code.focus(); return; } // not even shaped like a code: no request, no failed try
    setBusy(joinBtn, true, "Joining…"); announce("Joining…");
    let r;
    try { r = await redeemInvite(sb, normalized, jme.value.trim()); } catch (err) {
      setBusy(joinBtn, false);
      const t = explain(err); if (t) setFieldError(code, err.code === "not_deployed" ? t : "Couldn't check that invite. Check your connection and try again.");
      code.focus(); return;
    }
    if (r.ok) { clearCarry(); setFlash("joined"); location.replace("/app/"); return; }
    setBusy(joinBtn, false);
    if (r.error === "already_in_household") {
      const card = h("section", { class: "card", role: "group", "aria-labelledby": "ah-t" }, h("p", { id: "ah-t", text: "You're already in a household with people or jobs in it. Leave it first if you'd like to join this one." }),
        h("div", { class: "card__actions" }, h("a", { class: "btn btn--primary", href: "/app/household/", text: "Go to Household" }), h("button", { type: "button", class: "btn btn--quiet", text: "Not now" })));
      card.querySelector("button").addEventListener("click", () => { card.remove(); code.focus(); });
      $("#join-card").replaceChildren(card); card.querySelector("a").focus(); return;
    }
    if (r.error === "invalid_code") clearCarry();
    const target = r.error === "bad_input" ? jme : code;
    setFieldError(target, MSG[r.error] ?? MSG.invalid_code); target.focus();
  });

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-action]"); if (!t) return;
    const a = t.dataset.action;
    if (a === "show-create") show("create");
    else if (a === "show-join") { show("join", { focus: false }); document.title = "Join a household – Hearthlist"; code.focus(); }
    else if (a === "back") show("choice");
    else if (a === "logout") logOut(auth);
  });
  armForms();
  const flash = takeFlash();
  if (flash === "password_updated") toast("Password updated. You're logged in, and other devices are logged out.");
  if (flash === "email_confirmed") toast("Email confirmed.");
  if (flash === "left") toast("You left the household.");
  if (flash === "household_deleted") toast("Household deleted.");
  await start();
}
