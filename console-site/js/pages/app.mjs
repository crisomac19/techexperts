// The console page at the root of <console-host> (auth.md 11.2). An empty shell until GET /api/console/agents answers 200 (A12, A14):
// before that it shows only the loading card, C3 (set up two-step verification), C4 (enter your code) or S9.
import { startAuth, showS9, showStartFailed, isUnavailable, START_FAILED, START_OFFLINE, goLogin, currentRoute, primaryMethod, ss, EMAIL_KEY, clearDrafts } from "../console/session.mjs";
import { COPY, alertIn, busy, isBusy, wireOffline, codeField, readCode } from "../console/forms.mjs";
import { h, clear, focusTitle } from "../console/dom.mjs";
import { createApi, DENIED } from "../console/api.mjs";
import { startConsole } from "../console/shell.mjs";

const $ = (id) => document.getElementById(id);
const VIEWS = ["view-loading", "view-setup1", "view-setup2", "view-setup3", "view-code"];
function show(id, title) {
  for (const v of VIEWS) $(v).hidden = v !== id;
  // One code field on the page at a time (a hidden second field would still answer to the same label).
  if (id === "view-code") $("code-slot").append(code.field);
  else if (id === "view-setup2") $("setup-code-slot").append(code.field);
  else code.field.remove();
  code.reset();
  if (title) { document.title = `${title} – Hearthlist`; focusTitle(null, $(id)); }
}

wireOffline($("offline"));
const code = codeField("code");
const setupCode = code; // C3 step 2 and C4 share the one field

let auth;
try {
  auth = await startAuth();
} catch (e) {
  if (isUnavailable(e)) showS9(); // the config route answered 404: the console is off or this is not its host
  else showStartFailed(); // offline, 5xx or a bad answer: retryable (Iris P5b-1)
  throw e;
}

const signOutTo = async (reason, { keepDrafts = true } = {}) => {
  if (!keepDrafts) { clearDrafts(); ss.del(EMAIL_KEY); }
  try { await auth.signOut(); } catch { /* local state is cleared regardless */ }
  goLogin(reason, currentRoute());
};

async function handleDenied(d) {
  if (d === DENIED.ENDED) return signOutTo("ended");
  if (d === DENIED.TOO_OLD) return signOutTo("limit");
  if (d === DENIED.MFA) { window.location.reload(); return undefined; } // back through C4; the hash route is kept
  return showS9();
}

const api = createApi({ getToken: () => auth.getAccessToken(), onDenied: handleDenied });

async function route() {
  const token = await auth.getAccessToken();
  if (!token) return goLogin(null, currentRoute());
  if (primaryMethod(token).oauth) { await auth.signOut(); return showS9(); } // Google is off on the console (Q10); the guard refuses it too
  const step = await auth.mfa.nextStep();
  if (step.status === "enrol") return show("view-setup1", "Set up two-step verification");
  if (step.status === "challenge") return show("view-code", "Enter your code");
  if (step.status !== "ready") return signOutTo("ended");
  return enter();
}

async function enter() {
  show("view-loading");
  const r = await api.agents();
  if (r.ok) return startConsole({ auth, api, agentsPayload: r.json, signOutTo, onDenied: handleDenied });
  if (r.denied) return undefined; // handled by onDenied
  if (r.status === 404) return showS9();
  // A server error or no network before the console exists: a plain card, nothing about agents.
  const card = document.querySelector(".auth__card");
  clear(card);
  card.append(
    h("div.auth__header", h("h1.auth__title", { tabindex: "-1" }, "Hearthlist can't start right now")),
    // A 5xx comes from the handler, so the guard already let a super_admin through: Wren's A1 error copy is safe here.
    // No answer at all (offline, network) says nothing about agents.
    h("p", { role: "alert" }, r.offline ? START_OFFLINE : r.network ? START_FAILED : r.status >= 500 ? "Couldn't load the agents. Try again in a moment." : "Something isn't ready yet. Try again in a moment."),
    h("button.btn.btn--primary", { type: "button", onclick: () => window.location.reload() }, "Try again"),
  );
  document.title = "Couldn't start – Hearthlist";
  focusTitle(null, card);
  return undefined;
}

// ---------- C4: enter your code ----------
$("code-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("code-submit");
  if (isBusy(btn)) return;
  const c = readCode(code.input.value);
  if (c.error) return code.show(c.error);
  if (!navigator.onLine) return code.show(COPY.offline);
  busy(btn, true, "Checking…");
  $("code-status").textContent = "Checking…";
  try {
    const f = await auth.mfa.verifiedFactor();
    if (f.status !== "ok") return code.show(COPY.codeServer);
    const v = await auth.mfa.challengeAndVerify({ factorId: f.factorId, code: c.code });
    if (v.status !== "verified") return code.wrong();
    code.reset();
    await enter();
  } catch { code.show(COPY.codeServer); }
  finally { busy(btn, false); $("code-status").textContent = ""; }
});
$("code-submit").disabled = false;
$("cant-get").addEventListener("click", (ev) => {
  const note = $("cant-note"), open = note.hidden;
  note.textContent = COPY.cantGetCode;
  note.hidden = !open;
  ev.currentTarget.setAttribute("aria-expanded", String(open));
});
$("other-account").addEventListener("click", () => signOutTo(null, { keepDrafts: false }));
$("setup-logout").addEventListener("click", () => signOutTo("out", { keepDrafts: false }));

// ---------- C3: set up two-step verification ----------
let pendingFactor = null;
function forgetSetup() {
  $("setup-key").textContent = "";
  clear($("qr"));
  $("otpauth").setAttribute("href", "/");
  setupCode.reset();
}
$("setup-continue").addEventListener("click", async (ev) => {
  const btn = ev.currentTarget;
  if (isBusy(btn)) return;
  alertIn($("setup1-alert"), "");
  if (!navigator.onLine) return alertIn($("setup1-alert"), COPY.offline);
  busy(btn, true, "Getting your setup code…");
  try {
    const e = await auth.mfa.enrol({ friendlyName: "Hearthlist" });
    if (e.status !== "ok") return alertIn($("setup1-alert"), "Couldn't start setup. Try again in a moment.");
    pendingFactor = e.factorId;
    const img = h("img", { alt: "QR code for your authenticator app. The same setup is available as the key below.", width: "176", height: "176" });
    if (/^data:image\/(svg\+xml|png)[;,]/.test(e.qrCode ?? "")) img.src = e.qrCode; // the library hands back a data URI; nothing else is loaded
    clear($("qr")).append(img);
    const secret = String(e.secret ?? "");
    $("setup-key").textContent = secret.match(/.{1,4}/g)?.join(" ") ?? "";
    const label = encodeURIComponent(`Hearthlist:${ss.get(EMAIL_KEY) ?? "console"}`);
    $("otpauth").setAttribute("href", `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=Hearthlist`);
    show("view-setup2", "Add Hearthlist to your app");
  } catch { alertIn($("setup1-alert"), "Couldn't start setup. Try again in a moment."); }
  finally { busy(btn, false); }
});
$("copy-key").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("setup-key").textContent.replace(/\s/g, "")); $("copy-status").textContent = "Setup key copied."; }
  catch { $("copy-status").textContent = "Couldn't copy. Select the key and copy it."; }
});
$("setup-back").addEventListener("click", async () => {
  if (pendingFactor) { try { await auth.supabase.auth.mfa.unenroll({ factorId: pendingFactor }); } catch { /* the next enrolment removes it */ } }
  pendingFactor = null;
  forgetSetup();
  show("view-setup1", "Set up two-step verification");
});
$("setup-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("setup-verify");
  if (isBusy(btn)) return;
  alertIn($("setup2-alert"), "");
  const c = readCode(setupCode.input.value);
  if (c.error) return setupCode.show(c.error);
  if (!navigator.onLine) return setupCode.show(COPY.offline);
  busy(btn, true, "Checking…");
  try {
    const v = await auth.mfa.challengeAndVerify({ factorId: pendingFactor, code: c.code });
    if (v.status !== "verified") return setupCode.wrong();
    pendingFactor = null;
    forgetSetup();
    show("view-setup3", "Two-step verification is on");
  } catch { setupCode.show(COPY.codeServer); }
  finally { busy(btn, false); }
});
$("setup-verify").disabled = false;
$("setup-done").addEventListener("click", () => enter());

await route();
