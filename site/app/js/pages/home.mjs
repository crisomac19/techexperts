// H1 Home (flow spec app-shell.md section 5) with the install card (section 6). v1 shows the truth: you're in, and what exists today.
import { boot } from "../core/boot.mjs";
import { h, enterScreen, isOnline } from "../core/dom.mjs";
import { watchConnection } from "../core/connection.mjs";
import { requireSession, watchSession, currentUserId } from "../core/session.mjs";
import { takeFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { installKind, installContent, onInstallChange, runInstall, rememberDismissed, wasDismissedRecently } from "../core/install.mjs";
import { getOwnProfile } from "../data/profile.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  let showInstallCard = () => {};
  watchConnection({ offlineText: "You're offline. Everything here still works.", onChange: () => showInstallCard() });

  const view = (id) => { for (const v of ["loading", "error", "content"]) $(`#home-${v}`).hidden = v !== id; };

  async function render() {
    view("content");
    enterScreen("Home");
    // Does the account have its profile row? Read with her own session; the role is never shown. Skipped offline.
    if (isOnline()) {
      try { if (!(await getOwnProfile(auth.supabase, await currentUserId(auth)))) throw new Error("no_profile"); }
      catch { view("error"); enterScreen("Home"); }
    }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-action='retry']")) { view("loading"); render(); }
  });

  const flash = takeFlash();
  if (flash === "password_updated") toast("Password updated. You're logged in, and other devices are logged out.");
  if (flash === "email_confirmed") toast("Email confirmed.");
  await render();

  // Install card: only after the screen has painted, only in the browser (not the installed app), never offline.
  const slot = $("#install-slot");
  let manualOnly = false;
  showInstallCard = () => {
    if (slot.contains(document.activeElement)) return; // never pull focus out from under her
    slot.replaceChildren();
    const kind = manualOnly && installKind() === "prompt" ? "manual-android" : installKind();
    if (!isOnline() || kind === "installed" || kind === "manual-other" || wasDismissedRecently()) return;
    const { title, nodes } = installContent(kind, {
      onInstall: async (btn) => {
        btn.setAttribute("aria-busy", "true");
        const outcome = await runInstall();
        if (outcome === "failed") manualOnly = true; // the prompt threw: fall back to the manual wording, no error message
        else if (outcome === "dismissed") rememberDismissed();
        showInstallCard();
      },
    });
    const notNow = h("button", { type: "button", class: "btn btn--quiet", text: "Not now" });
    notNow.addEventListener("click", () => { rememberDismissed(); slot.replaceChildren(); $("#greeting-title").focus(); });
    slot.append(h("section", { class: "card", "aria-labelledby": "install-title" }, h("h2", { class: "card__title", id: "install-title", text: title }), ...nodes, notNow));
  };
  onInstallChange(() => {
    if (installKind() === "installed") toast(/Android/.test(navigator.userAgent) ? "Installed. Open Hearthlist from your home screen." : "Installed.");
    showInstallCard();
  });
  setTimeout(showInstallCard, 600);
}
