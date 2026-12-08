// S4 Log in (flow spec auth.md sections 5, 7, 9, 10, 13). Email and password, or Continue with Google.
import { boot } from "../core/boot.mjs";
import { enterScreen, announce, isOnline } from "../core/dom.mjs";
import { setBanner } from "../core/banner.mjs";
import { watchConnection } from "../core/connection.mjs";
import { takeFlash, takeCarriedEmail, carryEmail } from "../core/flash.mjs";
import { nextFromQuery } from "../core/session.mjs";
import { isStandalone } from "../core/install.mjs";
import { validate, emailCheck, setBusy, isBusy, wirePasswordToggles, showAlert, clearAlert, storageWorks, clearFieldError, armForms } from "../core/form.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth) {
  wirePasswordToggles();
  watchConnection({ offlineText: "You're offline. Connect and try again." });
  const next = nextFromQuery();
  if (await auth.isSignedIn()) { location.replace(next); } else start();
}

function start() {
  const email = $("#email"), password = $("#password"), form = $("#login-form"), submit = form.querySelector("button[type=submit]");
  const google = $("[data-action='google']"), googleLabel = google.querySelector(".btn-google__label");
  const next = nextFromQuery();

  const flash = takeFlash();
  const FLASH = {
    logged_out: ["info", "You're logged out."],
    expired: ["info", "You've been logged out. Log in to pick up where you left off."],
    google_cancelled: ["info", "Google sign-in was cancelled. Try again, or use your email."],
    google_failed: ["error", "Couldn't finish signing in with Google. Try again, or use your email and password."],
  };
  if (FLASH[flash]) setBanner("flash", ...FLASH[flash]);
  if (isStandalone()) setBanner("standalone", "info", "Log in once more to use Hearthlist on your Home Screen.");
  if (!storageWorks()) setBanner("storage", "error", "Hearthlist couldn't save your login on this device. Try again outside private browsing.");

  email.value = takeCarriedEmail();
  if (next !== "/app/") $("#signup-link").href = `/app/signup/?next=${encodeURIComponent(next)}`;
  $("#forgot-link").addEventListener("click", () => carryEmail(email.value.trim()));
  $("#signup-link").addEventListener("click", () => carryEmail(email.value.trim()));
  [email, password].forEach((i) => i.addEventListener("input", () => clearFieldError(i)));

  enterScreen("Log in", { focus: flash !== "expired" });
  if (flash === "expired") email.focus();

  const resetGoogle = () => { google.removeAttribute("aria-busy"); google.removeAttribute("aria-disabled"); googleLabel.textContent = "Continue with Google"; };
  window.addEventListener("pageshow", (e) => { if (e.persisted) resetGoogle(); }); // Back from Google must not leave "Opening Google…"

  // "Send it again": the answer is the same whether or not the address has an account.
  const resendBtn = $("#resend-confirm"), resendStatus = $("#resend-status");
  resendBtn.addEventListener("click", async () => {
    if (resendBtn.getAttribute("aria-disabled") === "true") return;
    resendStatus.textContent = "";
    if (!validate([emailCheck(email)])) return;
    if (!isOnline()) { resendStatus.textContent = "You're offline. Connect and try again."; return; }
    resendBtn.setAttribute("aria-disabled", "true");
    const r = await auth.resendConfirmation({ email: email.value.trim() });
    resendBtn.removeAttribute("aria-disabled");
    setTimeout(() => { resendStatus.textContent = r.status === "failed" ? "Couldn't send. Try again in a moment." : "If this address needs confirming, a new link is on its way."; }, 50);
  });

  google.addEventListener("click", async () => {
    if (isBusy(google)) return;
    if (!isOnline()) { announce("You're offline. Connect and try again."); return; } // the offline banner is already showing
    google.setAttribute("aria-busy", "true"); google.setAttribute("aria-disabled", "true");
    googleLabel.textContent = "Opening Google…";
    announce("Opening Google…");
    const r = await auth.startGoogle({ next });
    if (r.status !== "redirecting") { resetGoogle(); showAlert("Couldn't finish signing in with Google. Try again, or use your email and password."); }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(submit)) return;
    clearAlert();
    if (!validate([emailCheck(email), { input: password, test: (v) => v !== "", message: () => "Enter your password." }])) return;
    if (!isOnline()) { showAlert("You're offline. Connect and try again."); return; }
    setBusy(submit, true, "Logging in…");
    const slow = setTimeout(() => announce("This is taking longer than usual."), 10000);
    const r = await auth.signIn({ email: email.value.trim(), password: password.value });
    clearTimeout(slow);
    if (r.status === "signed_in") { location.assign(next); return; }
    setBusy(submit, false);
    if (r.status === "rate_limited") showAlert(r.message);
    else showAlert("That email and password don't match. Check them and try again, or reset your password.", { href: "/app/forgot/", text: "Reset password" });
    password.focus();
  });
  armForms();
}
