// S6 Set a new password (flow spec auth.md section 8). The link's token is checked once and stripped from the address bar by the auth module.
import { boot } from "../core/boot.mjs";
import { enterScreen, isOnline } from "../core/dom.mjs";
import { watchConnection } from "../core/connection.mjs";
import { setFlash } from "../core/flash.mjs";
import { validate, setBusy, isBusy, wirePasswordToggles, showAlert, clearAlert, clearFieldError, armForms, MIN_PASSWORD } from "../core/form.mjs";

const $ = (s) => document.querySelector(s);
const show = (id) => { for (const v of ["loading", "form", "expired"]) $(`#view-${v}`).hidden = v !== id; };
const auth = await boot();
if (auth) {
  wirePasswordToggles();
  watchConnection({ offlineText: "You're offline. Connect and try again." });
  const r = await auth.startRecovery(); // verifies the recovery token once and removes it from the URL
  if (r.status !== "recovery_ready") { show("expired"); enterScreen("That link has expired"); }
  else {
    show("form"); enterScreen("Set a new password");
    const password = $("#password"), form = $("#reset-form"), submit = form.querySelector("button[type=submit]");
    password.addEventListener("input", () => clearFieldError(password));

    // Recovery signs her in before the new password is set. The Back to log in link ends it now; any other way out is swept on the next page load (boot).
    $("#leave-link").addEventListener("click", async (e) => { e.preventDefault(); await auth.abandonRecovery(); location.assign("/app/login/"); });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isBusy(submit)) return;
      clearAlert();
      if (!validate([{ input: password, test: (v) => v.length >= MIN_PASSWORD, message: (v) => (v === "" ? "Enter a new password." : "Use at least 12 characters.") }])) return;
      if (!isOnline()) { showAlert("You're offline. Connect and try again."); return; }
      setBusy(submit, true, "Saving…");
      const res = await auth.submitNewPassword({ recoveryReady: true, password: password.value, signOutOthers: true });
      if (res.status === "updated") { setFlash("password_updated"); location.replace("/app/"); return; }
      setBusy(submit, false);
      if (res.status === "link_expired") { show("expired"); enterScreen("That link has expired"); return; }
      showAlert("Couldn't save your password. Try again in a moment.");
    });
    armForms();
  }
}
