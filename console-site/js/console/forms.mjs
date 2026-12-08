// Form pieces shared by C1, C1b, C1c, C3, C4 and C5: field errors, the password toggle, busy buttons, banners and the
// one 6-digit code field (auth.md 11.4). Copy is Wren's, word for word.
import { h, clear, icon } from "./dom.mjs";

export const COPY = Object.freeze({
  emailEmpty: "Enter your email.",
  emailFormat: "Enter an email like name@example.com.",
  passwordEmpty: "Enter your password.",
  tooShort: "Use at least 12 characters.",
  wrongCreds: "That email and password don't match. Check them and try again, or reset your password.",
  tooMany: "Too many tries. Wait a few minutes, then try again.",
  offline: "You're offline. Connect and try again.",
  offlineBanner: "You're offline. Connect to carry on.",
  serverLogin: "Couldn't log in. Try again in a moment.",
  storage: "Hearthlist couldn't save your login on this device. Try again outside private browsing.",
  codeEmpty: "Enter the 6-digit code.",
  codeShape: "The code has 6 digits. Check your app and try again.",
  codeWrong: "That code didn't work. Codes change every 30 seconds, so wait for the next one and try again.",
  codeClock: "Still not working? Check that your phone's date and time are set automatically.",
  codeServer: "Couldn't check the code. Try again in a moment.",
  codeHint: "6 digits from your authenticator app. Spaces are fine.",
  cantGetCode: "Open your authenticator app and look for Hearthlist. No longer have it? Use your second authenticator app, or add the account to a new app with the setup key you kept offline. Still stuck? See the owner runbook. [OWNER RUNBOOK LINK]",
});

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function setFieldError(field, input, errorEl, message) {
  clear(errorEl);
  if (message) {
    errorEl.append(icon("errorCircle", "icon icon--sm"), h("span", message));
    field.classList.add("field--invalid");
    input.setAttribute("aria-invalid", "true");
  } else {
    field.classList.remove("field--invalid");
    input.removeAttribute("aria-invalid");
  }
}

export function alertIn(el, message) {
  clear(el);
  if (message) el.append(h("div.banner.banner--error", icon("errorCircle"), h("div.banner__body", h("span", message))));
}

export function bannerIn(el, kind, message, extra) {
  clear(el);
  if (message) el.append(h(`div.banner.banner--${kind}`, icon(kind === "offline" ? "wifi" : kind === "warning" ? "warning" : kind === "success" ? "checkCircle" : "info"), h("div.banner__body", h("span", message), extra)));
}

/** The primary button stays enabled while busy (aria-disabled), so focus is not lost; repeat taps are ignored by the caller. */
export function busy(btn, on, label) {
  if (on) { btn.dataset.label ??= btn.textContent; btn.setAttribute("aria-disabled", "true"); btn.setAttribute("aria-busy", "true"); if (label) btn.textContent = label; }
  else { btn.removeAttribute("aria-disabled"); btn.removeAttribute("aria-busy"); if (btn.dataset.label) { btn.textContent = btn.dataset.label; delete btn.dataset.label; } }
}
export const isBusy = (btn) => btn.getAttribute("aria-busy") === "true";

export function wirePasswordToggle(btn, input) {
  btn.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    btn.textContent = show ? "Hide" : "Show";
  });
}

export function wireOffline(el) {
  const update = () => bannerIn(el, "offline", navigator.onLine ? "" : COPY.offlineBanner);
  window.addEventListener("offline", update);
  window.addEventListener("online", update);
  update();
}

/** Normalise what was typed or pasted: spaces and hyphens removed. Returns { code } or { error }. */
export function readCode(value) {
  const c = String(value ?? "").replace(/[\s-]+/g, "");
  if (c === "") return { error: COPY.codeEmpty };
  if (!/^\d{6}$/.test(c)) return { error: COPY.codeShape };
  return { code: c };
}

/** The code field (one field, never six boxes). Returns the field parts and a misses counter for the clock hint. */
export function codeField(id) {
  const input = h("input.field__input.field__input--code", {
    id, name: "code", type: "text", inputmode: "numeric", autocomplete: "one-time-code", autocapitalize: "off", autocorrect: "off",
    spellcheck: "false", enterkeyhint: "go", "aria-describedby": `${id}-hint ${id}-error`,
  });
  const error = h("p.field__error", { id: `${id}-error` });
  const field = h("div.field",
    h("label.field__label", { for: id }, "6-digit code"),
    h("div.field__control", input),
    h("p.field__hint", { id: `${id}-hint` }, COPY.codeHint),
    error);
  let misses = 0;
  return {
    field, input, error,
    clearError() { setFieldError(field, input, error, ""); },
    show(message) { setFieldError(field, input, error, message); input.focus(); input.select(); },
    wrong() { misses++; this.show(misses >= 2 ? `${COPY.codeWrong} ${COPY.codeClock}` : COPY.codeWrong); },
    reset() { misses = 0; input.value = ""; this.clearError(); },
  };
}
