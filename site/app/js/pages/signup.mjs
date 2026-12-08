// S1 Create account and S2 Check your email (flow spec auth.md sections 5 and 6). Same screen for a new and an existing address.
import { boot } from "../core/boot.mjs";
import { enterScreen, announce, isOnline } from "../core/dom.mjs";
import { watchConnection } from "../core/connection.mjs";
import { takeCarriedEmail } from "../core/flash.mjs";
import { nextFromQuery } from "../core/session.mjs";
import { validate, emailCheck, setBusy, isBusy, wirePasswordToggles, showAlert, clearAlert, clearFieldError, cooldown, armForms, MIN_PASSWORD } from "../core/form.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth) {
  wirePasswordToggles();
  watchConnection({ offlineText: "You're offline. Connect and try again." });
  const next = nextFromQuery();
  if (await auth.isSignedIn()) location.replace(next); else start(next);
}

function start(next) {
  const email = $("#email"), password = $("#password"), form = $("#signup-form"), submit = form.querySelector("button[type=submit]");
  const google = $("[data-action='google']"), googleLabel = google.querySelector(".btn-google__label");
  let sentTo = ""; // only the email is kept (for "Resend email"); the password is cleared the moment the form is sent

  email.value = takeCarriedEmail();
  [email, password].forEach((i) => i.addEventListener("input", () => clearFieldError(i)));
  enterScreen("Create account");

  const resetGoogle = () => { google.removeAttribute("aria-busy"); google.removeAttribute("aria-disabled"); googleLabel.textContent = "Continue with Google"; };
  window.addEventListener("pageshow", (e) => { if (e.persisted) resetGoogle(); });
  google.addEventListener("click", async () => {
    if (isBusy(google)) return;
    if (!isOnline()) { announce("You're offline. Connect and try again."); return; }
    google.setAttribute("aria-busy", "true"); google.setAttribute("aria-disabled", "true");
    googleLabel.textContent = "Opening Google…";
    announce("Opening Google…");
    const r = await auth.startGoogle({ next });
    if (r.status !== "redirecting") { resetGoogle(); showAlert("Couldn't finish signing in with Google. Try again, or use your email and password."); }
  });

  const showSent = () => {
    $("#view-form").hidden = true; $("#view-sent").hidden = false;
    $("#sent-email").textContent = sentTo;
    enterScreen("Check your email");
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(submit)) return;
    clearAlert();
    if (!validate([emailCheck(email), { input: password, test: (v) => v.length >= MIN_PASSWORD, message: () => "Use at least 12 characters." }])) return;
    if (!isOnline()) { showAlert("You're offline. Connect and try again."); return; }
    setBusy(submit, true, "Creating account…");
    auth.rememberNext(next);
    const r = await auth.signUp({ email: email.value.trim(), password: password.value });
    setBusy(submit, false);
    if (r.status === "check_your_email") { sentTo = email.value.trim(); password.value = ""; showSent(); return; }
    showAlert("Couldn't create your account. Try again in a moment.");
  });

  const resend = $("#resend");
  resend.addEventListener("click", async () => {
    if (resend.getAttribute("aria-disabled") === "true" || !sentTo) return;
    if (!isOnline()) { $("#sent-status").textContent = "You're offline. Connect to send it again."; return; }
    const r = await auth.resendConfirmation({ email: sentTo });
    $("#sent-status").textContent = r.status === "sent" ? "Sent again." : "Couldn't send. Try again in a moment.";
    if (r.status === "sent") cooldown(resend, "Resend email");
  });
  $("#different-email").addEventListener("click", () => {
    email.value = sentTo;
    sentTo = "";
    $("#view-sent").hidden = true; $("#view-form").hidden = false;
    enterScreen("Create account");
  });
  armForms();
}
