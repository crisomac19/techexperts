// C1c Reset on the console (auth.md 11.3, Q12). Fixed order: the recovery link, then the 6-digit code (when the account has an
// authenticator), then the new password, then every other session is signed out, then this one, then C1.
// The token leaves the address bar at once (startRecovery calls history.replaceState); the page sends no referrer (header and meta).
import { startAuth, showS9, showStartFailed, isUnavailable, goLogin, clearDrafts } from "../console/session.mjs";
import { COPY, setFieldError, alertIn, busy, isBusy, wirePasswordToggle, wireOffline, codeField, readCode } from "../console/forms.mjs";
import { focusTitle } from "../console/dom.mjs";
import { MIN_PASSWORD_LENGTH } from "../auth/index.js";

const $ = (id) => document.getElementById(id);
wireOffline($("offline"));
const code = codeField("code");
$("code-slot").append(code.field);

// The new-password form is not in the document until a good code (or, with no authenticator, a good link): T-MFA-5.
function mountForm() {
  if ($("view-form")) return;
  $("view-expired").before($("tpl-form").content.cloneNode(true));
  wirePasswordToggle($("toggle-password"), $("password"));
    $("reset-form").addEventListener("submit", savePassword);
  $("submit").disabled = false;
}
function show(id, title) {
  if (id === "view-form") mountForm();
  for (const s of ["view-loading", "view-code", "view-form", "view-expired"]) if ($(s)) $(s).hidden = s !== id;
  document.title = `${title} – Hearthlist`;
  focusTitle(null, $(id));
}

let auth, factorId = null, recoveryReady = false;
async function leave(to = "/login/") {
  try { await auth?.abandonRecovery(); } catch { /* local state is cleared anyway */ }
  location.replace(to);
}

try {
  auth = await startAuth();
  const r = await auth.startRecovery();
  if (r.status !== "recovery_ready") show("view-expired", "That link has expired");
  else {
    recoveryReady = true;
    const f = await auth.mfa.verifiedFactor();
    if (f.status === "ok") { factorId = f.factorId; show("view-code", "Enter your code"); }
    else if (f.status === "none") show("view-form", "Set a new password"); // the first-time test reset, before C3 (11.2 step 2)
    else show("view-expired", "That link has expired");
  }
} catch (e) {
  if (isUnavailable(e)) showS9();
  else if (!auth) showStartFailed(); // the config didn't load: nothing was sent, so the link is still good for a retry
  else show("view-expired", "That link has expired");
}

$("new-link").addEventListener("click", () => leave("/forgot/"));
$("code-back").addEventListener("click", () => leave());
$("cant-get").addEventListener("click", (ev) => {
  const note = $("cant-note"), open = note.hidden;
  note.textContent = COPY.cantGetCode;
  note.hidden = !open;
  ev.currentTarget.setAttribute("aria-expanded", String(open));
});

$("code-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("code-submit");
  if (isBusy(btn)) return;
  alertIn($("code-alert"), "");
  const c = readCode(code.input.value);
  if (c.error) return code.show(c.error);
  if (!navigator.onLine) return code.show(COPY.offline);
  busy(btn, true, "Checking…");
  try {
    const v = await auth.mfa.challengeAndVerify({ factorId, code: c.code });
    if (v.status !== "verified") return code.wrong();
    code.reset();
    show("view-form", "Set a new password");
  } catch { code.show(COPY.codeServer); }
  finally { busy(btn, false); }
});
$("code-submit").disabled = false;

async function savePassword(ev) {
  ev.preventDefault();
  const btn = $("submit"), pw = $("password");
  if (isBusy(btn)) return;
  alertIn($("form-alert"), "");
  const msg = pw.value.length < MIN_PASSWORD_LENGTH ? COPY.tooShort : "";
  setFieldError($("password-field"), pw, $("password-error"), msg);
  if (msg) return pw.focus();
  if (!navigator.onLine) return alertIn($("form-alert"), COPY.offline);
  busy(btn, true, "Saving…");
  try {
    const r = await auth.submitNewPassword({ recoveryReady, password: pw.value, signOutOthers: true });
    if (r.status === "too_short") { setFieldError($("password-field"), pw, $("password-error"), COPY.tooShort); return pw.focus(); }
    if (r.status === "link_expired") return show("view-expired", "That link has expired");
    if (r.status !== "updated") return alertIn($("form-alert"), "Couldn't save the password. Try again in a moment.");
    pw.value = "";
    clearDrafts();
    await auth.signOut(); // this tab too (Q12)
    goLogin("reset");
  } catch { alertIn($("form-alert"), "Couldn't save the password. Try again in a moment."); }
  finally { busy(btn, false); }
}
