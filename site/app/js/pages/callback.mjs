// S3 and S7: the one page that takes Google's return (?code=) and the email confirmation (?token_hash=&type=email).
// The auth module strips the URL before it does anything else. We only read the kind of return first, never show or keep a value.
import { boot } from "../core/boot.mjs";
import { enterScreen } from "../core/dom.mjs";
import { setFlash } from "../core/flash.mjs";

const q = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.replace(/^#/, ""));
const isEmailLink = q.has("token_hash");
const cancelled = (q.get("error") ?? hash.get("error")) === "access_denied";
const heading = document.querySelector("h1");
const status = document.getElementById("callback-status");
if (isEmailLink) { heading.textContent = "Confirming your email"; status.textContent = "Confirming your email…"; }
enterScreen(isEmailLink ? "Confirming your email" : "Logging you in");

const auth = await boot();
if (auth) {
  const r = await auth.handleCallback();
  if (r.status === "signed_in") { if (isEmailLink) setFlash("email_confirmed"); location.replace(r.next); }
  else if (r.status === "nothing_to_do") location.replace("/app/login/");
  else if (!isEmailLink) { setFlash(cancelled ? "google_cancelled" : "google_failed"); location.replace("/app/login/"); }
  else {
    document.getElementById("view-loading").hidden = true;
    document.getElementById("view-error").hidden = false;
    enterScreen("That link has expired");
  }
}
