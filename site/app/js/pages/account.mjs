// A1 Account (flow spec app-shell.md section 7) and the install sheet I2. Shows the email, the install help, the info links and Log out.
// No role, no "admin" badge, no link to anything else (A13).
import { boot } from "../core/boot.mjs";
import { h, icon, enterScreen } from "../core/dom.mjs";
import { requireSession, watchSession, currentEmail, logOut } from "../core/session.mjs";
import { takeFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { setDisplayName } from "../lib/board-data.mjs";
import { watchOffline } from "../lib/offline.mjs";
import { makeSheet } from "../components/sheet.mjs";
import { explain, showAlert } from "../components/report.mjs";
import { installKind, installContent, onInstallChange, runInstall } from "../core/install.mjs";
import { getPush } from "../core/push.mjs";
import { mountNotifySection } from "../components/notify-section.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  watchOffline();
  const view = (id) => { for (const v of ["loading", "error", "content"]) $(`#account-${v}`).hidden = v !== id; };
  const sheet = $("#install-sheet");

  function renderDevice() {
    const list = $("#device-list");
    if (installKind() === "installed") { list.replaceChildren(h("li", {}, h("span", { class: "list__row", text: "Installed on this device." }))); return; }
    const row = h("button", { type: "button", class: "list__row list__row--action", "data-action": "open-install" }, h("span", { text: "Install Hearthlist" }), icon("chevron-right"));
    list.replaceChildren(h("li", {}, row));
  }

  function fillSheet() {
    const kind = installKind();
    const { title, nodes } = installContent(kind, { onInstall: async (btn) => { btn.setAttribute("aria-busy", "true"); await runInstall(); sheet.close(); } });
    $("#install-sheet-title").textContent = title;
    $("#install-sheet-body").replaceChildren(...nodes);
  }

  let hctx = null;
  async function renderName() {
    try { hctx = await loadHousehold(auth); } catch { hctx = null; }
    const list = $("#name-list");
    if (!hctx?.household) { list.hidden = true; return; }
    $("#account-name").textContent = hctx.household.my_display_name || "";
    list.hidden = false;
  }

  // v2.3: the Notifications section. Only with a household, and only when the feature is live (app ID set); otherwise it renders nothing.
  let notifyMounted = false;
  async function mountNotify() {
    if (notifyMounted) return;
    notifyMounted = true;
    try { mountNotifySection({ root: $("#notify-slot"), auth, push: getPush(), userId: await auth.getUserId(), hasHousehold: Boolean(hctx?.household) }); } catch { /* the section is an extra: the rest of Account works without it */ }
  }

  function editName(opener) {
    const input = h("input", { class: "field__input", id: "edit-name-input", name: "name", type: "text", autocomplete: "nickname", maxlength: "40", "aria-describedby": "edit-name-hint", value: hctx.household.my_display_name || "" });
    const slot = h("div", { role: "alert" });
    const form = h("form", { id: "edit-name-form", method: "post", novalidate: "" },
      h("div", { class: "field" }, h("label", { class: "field__label", for: "edit-name-input", text: "What should we call you?" }),
        h("span", { class: "field__hint", id: "edit-name-hint", text: "Everyone in the household sees it." }),
        h("div", { class: "field__control" }, input)), slot);
    const sh = makeSheet({ title: "Your name", save: { label: "Save", form: "edit-name-form", write: "name" }, opener });
    sh.body.append(form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) { showAlert(slot, "Add the name we should show to the others."); input.focus(); return; }
      try {
        await setDisplayName(auth.supabase, hctx.household.household_id, v);
        sh.close(); toast("Saved."); await renderName();
      } catch (err) { const t = explain(err, { where: "name" }); if (t) showAlert(slot, t); }
    });
    sh.open(input);
  }

  async function render() {
    try {
      const email = await currentEmail(auth);
      $("#account-email").textContent = email;
    } catch { view("error"); return; }
    renderDevice();
    view("content");
    renderName().then(mountNotify);
    enterScreen("Account");
    // "Version" comes from the shell cache name the service worker made (hl-shell-<version>); left out when there is none.
    try {
      const name = (await caches.keys()).find((k) => k.startsWith("hl-shell-"));
      if (name) $("#version").textContent = `Version ${name.slice("hl-shell-".length)}`;
    } catch { /* no cache API */ }
  }

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-action='retry']")) { view("loading"); render(); }
    else if (t.closest("[data-action='edit-name']")) { if (hctx) editName(t.closest("button")); }
    else if (t.closest("[data-action='logout']")) logOut(auth);
    else if (t.closest("[data-action='open-install']")) { fillSheet(); sheet.showModal(); $("#install-sheet-title").focus(); }
    else if (t.closest("[data-action='close-sheet']")) sheet.close();
    else if (t === sheet) { // a tap on the backdrop (outside the sheet's own box) closes it
      const r = sheet.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) sheet.close();
    }
  });
  onInstallChange(() => { if (sheet.open && installKind() === "installed") sheet.close(); renderDevice(); });
  const flash = takeFlash();
  if (flash === "email_confirmed") toast("Email confirmed.");
  await render();
}
