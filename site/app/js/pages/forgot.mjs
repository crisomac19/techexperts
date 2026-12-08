// S5 Forgot password (flow spec auth.md section 8). The answer is the same for every address.
import { boot } from "../core/boot.mjs";
import { enterScreen, isOnline } from "../core/dom.mjs";
import { watchConnection } from "../core/connection.mjs";
import { takeCarriedEmail } from "../core/flash.mjs";
import { validate, emailCheck, setBusy, isBusy, showAlert, clearAlert, clearFieldError, cooldown, armForms } from "../core/form.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth) {
  watchConnection({ offlineText: "You're offline. Connect and try again." });
  const email = $("#email"), form = $("#forgot-form"), submit = form.querySelector("button[type=submit]"), resend = $("#resend");
  let sentTo = "";
  email.value = takeCarriedEmail();
  email.addEventListener("input", () => clearFieldError(email));
  enterScreen("Reset password");

  async function send(address) {
    const r = await auth.requestPasswordReset({ email: address });
    return r.status === "sent";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(submit)) return;
    clearAlert();
    if (!validate([emailCheck(email)])) return;
    if (!isOnline()) { showAlert("You're offline. Connect and try again."); return; }
    setBusy(submit, true, "Sending…");
    const ok = await send(email.value.trim());
    setBusy(submit, false);
    if (!ok) { showAlert("Couldn't send. Try again in a moment."); return; }
    sentTo = email.value.trim();
    $("#sent-email").textContent = sentTo;
    $("#view-form").hidden = true; $("#view-sent").hidden = false;
    enterScreen("Check your email");
  });

  resend.addEventListener("click", async () => {
    if (resend.getAttribute("aria-disabled") === "true") return;
    if (!isOnline()) { $("#sent-status").textContent = "You're offline. Connect to send it again."; return; }
    const ok = await send(sentTo);
    $("#sent-status").textContent = ok ? "Sent again." : "Couldn't send. Try again in a moment.";
    if (ok) cooldown(resend, "Resend link");
  });
  armForms();
}
