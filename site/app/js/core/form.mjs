// Shared form behaviour for the auth screens (flow spec auth.md section 5 and 12): errors under the field with icon and text,
// aria-invalid and aria-describedby, focus to the first problem, one shake per failed submit, buttons that stay focusable while busy.
import { h, icon } from "./dom.mjs";

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MIN_PASSWORD = 12;

export function fieldOf(input) { return input.closest(".field"); }

export function setFieldError(input, message) {
  const field = fieldOf(input);
  const err = field.querySelector(".field__error");
  err.replaceChildren(icon("exclamation-circle"), h("span", { text: message }));
  field.classList.add("field--invalid");
  input.setAttribute("aria-invalid", "true");
  const ids = new Set((input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
  ids.add(err.id);
  input.setAttribute("aria-describedby", [...ids].join(" "));
}

export function clearFieldError(input) {
  const field = fieldOf(input);
  field.classList.remove("field--invalid");
  input.removeAttribute("aria-invalid");
  const err = field.querySelector(".field__error");
  err.replaceChildren();
  const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== err.id);
  if (ids.length) input.setAttribute("aria-describedby", ids.join(" ")); else input.removeAttribute("aria-describedby");
}

// One shake per failed submit; the class comes off when the animation ends (or after a beat when motion is reduced and there is none).
export function shake(input) {
  const field = fieldOf(input);
  field.classList.remove("field--shake");
  void field.offsetWidth; // restart
  field.classList.add("field--shake");
  const done = () => field.classList.remove("field--shake");
  field.addEventListener("animationend", done, { once: true });
  setTimeout(done, 600);
}

export function say(text) {
  const el = document.querySelector(".form-status");
  if (!el) return;
  el.textContent = "";
  setTimeout(() => { el.textContent = text; }, 50);
}

// Returns true when every check passes. Otherwise marks the fields, shakes the first, focuses it and says how many need fixing.
export function validate(checks) {
  const bad = [];
  for (const { input, test, message } of checks) {
    clearFieldError(input);
    const msg = test(input.value);
    if (msg === true) continue;
    setFieldError(input, message(input.value));
    bad.push(input);
  }
  if (!bad.length) return true;
  bad[0].focus();
  shake(bad[0]);
  say(bad.length === 1 ? "1 thing needs fixing" : `${bad.length} things need fixing`);
  return false;
}

export const emailCheck = (input) => ({
  input,
  test: (v) => EMAIL_RE.test(v.trim()),
  message: (v) => (v.trim() === "" ? "Enter your email." : "Enter an email like name@example.com."),
});

export function setBusy(button, on, busyText) {
  if (on) {
    button.dataset.label = button.textContent;
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-disabled", "true");
    button.textContent = busyText;
  } else {
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-disabled");
    if (button.dataset.label) button.textContent = button.dataset.label;
  }
}
export const isBusy = (button) => button.getAttribute("aria-busy") === "true";

// Show password: the name stays "Show password" and aria-pressed carries the state (a changing name plus a pressed state would be read twice).
export function wirePasswordToggles() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action='toggle-password']");
    if (!btn) return;
    const input = btn.closest(".field__control").querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
  });
}

// "Resend" cooldown: 60 s, stated in text and updated every 10 s at most (WCAG 2.2.1, flow spec section 6).
export function cooldown(button, label, seconds = 60) {
  let left = seconds;
  button.setAttribute("aria-disabled", "true");
  const note = () => { button.textContent = `${label} (wait ${left} s)`; };
  note();
  const tick = setInterval(() => {
    left -= 10;
    if (left <= 0) { clearInterval(tick); button.removeAttribute("aria-disabled"); button.textContent = label; } else note();
  }, 10000);
}

// Forms ship with method="post" and a disabled submit button, so a tap that lands before this module has bound its handler
// can never send the password in the address bar (native GET) or submit anything at all. Each page calls this once its handlers are bound.
export function armForms() {
  document.querySelectorAll("form button[type='submit'][disabled]").forEach((b) => { b.disabled = false; });
}

export function storageWorks() {
  try { const k = "hl.probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return true; } catch { return false; }
}

// Form-level error above the primary button, inside the static role="alert" region (announced once).
import { bannerEl } from "./banner.mjs";
export function showAlert(text, link) {
  const slot = document.getElementById("form-alert");
  if (!slot) return;
  const b = bannerEl("error", text);
  b.removeAttribute("role"); // the slot is the live region
  if (link) b.querySelector(".banner__body").append(h("div", { class: "banner__action" }, h("a", { class: "link link--block", href: link.href, text: link.text })));
  slot.replaceChildren(b);
}
export function clearAlert() { document.getElementById("form-alert")?.replaceChildren(); }
