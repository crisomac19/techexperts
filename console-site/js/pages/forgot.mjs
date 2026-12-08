// C1b Forgot password on the console (auth.md 11.3 and section 8). The link goes to /reset/ on this host (A47).
// The same success text for every address (A40). No bot check on this page (A15).
import { startAuth, showS9, RESET_PATH } from "../console/session.mjs";
import { COPY, EMAIL_RE, setFieldError, alertIn, busy, isBusy, wireOffline } from "../console/forms.mjs";
import { h, focusTitle } from "../console/dom.mjs";

const $ = (id) => document.getElementById(id);
const email = $("email"), submit = $("submit"), alert = $("form-alert");
wireOffline($("offline"));
if (new URLSearchParams(location.search).get("reason") === "unfinished") {
  $("reason").append(h("div.banner.banner--info", h("div.banner__body", h("p", "Your reset didn't finish. Send a new link to start again."))));
  history.replaceState(null, "", "/forgot/");
}

let auth;
const ready = startAuth().then((a) => { auth = a; }).catch((e) => { if (e?.message === "config_unavailable") showS9(); else alertIn(alert, "Couldn't send the link. Try again in a moment."); });

let lastSent = 0;
async function send(address) {
  await ready;
  if (!auth) return false;
  const r = await auth.requestPasswordReset({ email: address, resetPath: RESET_PATH });
  if (r.status === "invalid_email") return "invalid";
  lastSent = Date.now();
  return true; // "sent" and "failed" look the same (A40)
}

$("forgot-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (isBusy(submit)) return;
  alertIn(alert, "");
  const e = email.value.trim();
  const msg = e === "" ? COPY.emailEmpty : EMAIL_RE.test(e) ? "" : COPY.emailFormat;
  setFieldError($("email-field"), email, $("email-error"), msg);
  if (msg) return email.focus();
  if (!navigator.onLine) return alertIn(alert, COPY.offline);
  busy(submit, true, "Sending…");
  try {
    const ok = await send(e);
    if (ok === "invalid") { setFieldError($("email-field"), email, $("email-error"), COPY.emailFormat); return email.focus(); }
    if (!ok) return;
    $("sent-email").textContent = e;
    $("view-form").hidden = true;
    $("view-sent").hidden = false;
    document.title = "Check your email – Hearthlist";
    focusTitle(null, $("view-sent"));
  } catch { alertIn(alert, "Couldn't send the link. Try again in a moment."); }
  finally { busy(submit, false); }
});

submit.disabled = false; // enabled once the handler is bound

$("resend").addEventListener("click", async () => {
  const wait = Math.ceil((60_000 - (Date.now() - lastSent)) / 1000);
  if (wait > 0) { $("sent-status").textContent = `You can send another link in ${wait} seconds.`; return; }
  if (!navigator.onLine) { $("sent-status").textContent = COPY.offline; return; }
  await send($("sent-email").textContent);
  $("sent-status").textContent = "Sent again.";
});
