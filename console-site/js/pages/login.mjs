// C1 Log in (auth.md 11.3): password only. No Google, no Create account (Q10). Success goes to `next` on this host, or /.
import { startAuth, ss, EMAIL_KEY, hasDraft, safeConsoleNext, showS9 } from "../console/session.mjs";
import { COPY, EMAIL_RE, setFieldError, alertIn, busy, isBusy, wirePasswordToggle, wireOffline } from "../console/forms.mjs";
import { h } from "../console/dom.mjs";

const REASONS = {
  out: "You're logged out.",
  ended: "You were logged out. Log in to carry on.",
  limit: "Your session ended. For safety, the console logs you out after 12 hours. Log in to carry on.",
  idle: "You were logged out after 30 minutes with no activity. Log in to carry on.",
  approve: "Your session ended. Log in to carry on.",
  reset: "Password updated. Every other device was logged out. Log in with your new password.",
};
const ENDED = new Set(["ended", "limit", "idle", "approve"]);

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const reason = params.get("reason");
const next = safeConsoleNext(params.get("next") ?? "/");
// Drop the query from the address so a reload doesn't repeat the message; next is kept in memory.
if (location.search) history.replaceState(null, "", "/login/");

const email = $("email"), password = $("password"), form = $("login-form"), submit = $("submit"), alert = $("form-alert");
wirePasswordToggle($("toggle-password"), password);
wireOffline($("offline"));

if (REASONS[reason]) {
  const lines = [h("p", REASONS[reason])];
  if (reason === "approve") lines.push(h("p", "Your session ended before the approval went through. Nothing was approved."));
  if (ENDED.has(reason) && hasDraft()) lines.push(h("p", "Your draft is saved in this tab."));
  $("reason").append(h(`div.banner.banner--${reason === "reset" ? "success" : "info"}`, h("div.banner__body", lines)));
}
if (ENDED.has(reason)) {
  const known = ss.get(EMAIL_KEY);
  if (known) email.value = known;
  (known ? password : email).focus();
} else if (reason !== "out" && reason !== "reset") {
  ss.del(EMAIL_KEY);
}

let auth;
const ready = startAuth().then((a) => { auth = a; }).catch((e) => {
  if (e?.message === "config_unavailable") showS9();
  else alertIn(alert, COPY.serverLogin);
});

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (isBusy(submit)) return;
  alertIn(alert, "");
  const e = email.value.trim();
  const emailMsg = e === "" ? COPY.emailEmpty : EMAIL_RE.test(e) ? "" : COPY.emailFormat;
  const pwMsg = password.value === "" ? COPY.passwordEmpty : "";
  setFieldError($("email-field"), email, $("email-error"), emailMsg);
  setFieldError($("password-field"), password, $("password-error"), pwMsg);
  if (emailMsg) return email.focus();
  if (pwMsg) return password.focus();
  if (!navigator.onLine) return alertIn(alert, COPY.offline);
  busy(submit, true, "Logging in…");
  $("form-status").textContent = "Logging in…";
  try {
    await ready;
    if (!auth) return;
    const r = await auth.signIn({ email: e, password: password.value });
    if (r.status === "signed_in") {
      ss.set(EMAIL_KEY, e);
      location.assign(next); // keep C1 in history, so Back after a later log out lands on C1, not on a blank page
      return;
    }
    alertIn(alert, r.status === "rate_limited" ? COPY.tooMany : COPY.wrongCreds);
    password.focus();
    password.select();
  } catch {
    alertIn(alert, COPY.serverLogin);
  } finally {
    busy(submit, false);
    $("form-status").textContent = "";
  }
});
submit.disabled = false; // enabled only now: before this, a native submit could put the password in the address bar
