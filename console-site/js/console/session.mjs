// Console sign-in plumbing shared by every console page: the sessionStorage Supabase client built with Iris's auth module,
// the recovery sweep, the C1 "session ended" hand-off and the S9 screen. Nothing here decides access; the server does.
import { createAuth, createAuthClient, loadPublicConfig, safeNext } from "../auth/index.js";
import { createClient } from "../vendor/supabase-js-2.120.0.esm.min.js";
import { h, clear, logo, focusTitle } from "./dom.mjs";

export const RESET_PATH = "/reset/";
export const CONFIG_PATH = "/api/console/config";
export const STORAGE_KEY = "hl-console-auth-token";      // sessionStorage only (A12a), so a new tab starts logged out
export const EMAIL_KEY = "hl.console.email";              // to fill Email on C1 after a session ends (auth.md 11.8)
export const DRAFT_PREFIX = "hl.console.draft.";          // unsent text per agent (Q16)
export const JOB_PREFIX = "hl.console.job.";              // a background run being watched, per agent

const store = () => { try { return window.sessionStorage; } catch { return null; } };
export const ss = {
  get: (k) => { try { return store()?.getItem(k) ?? null; } catch { return null; } },
  set: (k, v) => { try { store()?.setItem(k, v); } catch { /* storage blocked */ } },
  del: (k) => { try { store()?.removeItem(k); } catch { /* storage blocked */ } },
  keys: () => { try { return Object.keys(store() ?? {}); } catch { return []; } },
};

export const hasDraft = () => ss.keys().some((k) => k.startsWith(DRAFT_PREFIX) && (ss.get(k) ?? "").trim() !== "");
export const clearDrafts = () => { for (const k of ss.keys()) if (k.startsWith(DRAFT_PREFIX) || k.startsWith(JOB_PREFIX)) ss.del(k); };

/** Build the console's own auth object. Throws "config_unavailable" (the config route answered 404: console off or
 * wrong host), "config_failed" (offline, unreachable or 5xx: worth a retry) or "config_invalid". */
export async function startAuth() {
  const config = await loadPublicConfig({ path: CONFIG_PATH });
  const supabase = await createAuthClient({ config, createClient, storage: window.sessionStorage, storageKey: STORAGE_KEY });
  const auth = createAuth({ supabase, storage: window.sessionStorage });
  await auth.sweepAbandonedRecovery({ resetPath: RESET_PATH });
  return auth;
}

/** The newest primary sign-in method in the access token's amr (UI only; the guard refuses oauth on the server). */
export function primaryMethod(accessToken) {
  try {
    const p = JSON.parse(atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const prim = (p.amr ?? []).filter((a) => a && a.method !== "totp" && a.method !== "mfa/totp").sort((x, y) => (y.timestamp ?? 0) - (x.timestamp ?? 0));
    return { method: prim[0]?.method ?? null, at: prim[0]?.timestamp ?? null, oauth: (p.amr ?? []).some((a) => a?.method === "oauth") };
  } catch { return { method: null, at: null, oauth: false }; }
}

/** Where to go after log in: a path on this host only (A36). The hash route is kept. */
export const safeConsoleNext = (v) => safeNext(typeof v === "string" ? v : "/", "/");

/** Leave for C1. reason: out | ended | limit | idle | approve | reset. */
export function goLogin(reason, next) {
  const q = new URLSearchParams();
  if (reason) q.set("reason", reason);
  if (next && next !== "/" && next !== "/#/agents") q.set("next", safeConsoleNext(next));
  const s = q.toString();
  window.location.replace(`/login/${s ? `?${s}` : ""}`);
}

export const currentRoute = () => `/${window.location.hash || ""}`;

/** Iris P5b-1: "isn't available" only for a 404 from the config route; any other start failure can be retried. */
export const START_FAILED = "Couldn't start. Check your connection and try again.";
export const START_OFFLINE = "You're offline. Connect and try again.";
export const isUnavailable = (e) => e?.message === "config_unavailable";

/** For pages with a form (C1, C1b): start now, and start again on the next submit if this attempt failed.
 * get() resolves to the auth object, or null after showing S9 (404) or calling onFailed (anything else). */
export function authStarter({ onFailed }) {
  let auth = null, pending = null;
  const get = () => {
    if (auth) return Promise.resolve(auth);
    pending ??= startAuth().then((a) => { auth = a; return a; }).catch((e) => {
      pending = null;
      if (isUnavailable(e)) showS9(); else onFailed(e);
      return null;
    });
    return pending;
  };
  get();
  return get;
}

/** A start failure on a page with no form to retry from (the console shell, /reset/): a card with Try again.
 * Try again reloads: nothing has been sent yet (the config is the first request), so the link is still unused. */
export function showStartFailed() {
  document.querySelectorAll("[data-console-chrome]").forEach((el) => el.remove());
  const main = document.getElementById("main");
  clear(main);
  main.className = "auth";
  main.append(
    h("div.auth__card",
      h("div.auth__header",
        h("div.brand", logo(), h("span.brand__name", "Hearthlist")),
        h("h1.auth__title", { tabindex: "-1" }, "Hearthlist can't start right now"),
        // Flow 8.x: nothing about the console, an address or a cause (A12). Offline gets its own body.
        h("p.auth__lede", { role: "alert" }, globalThis.navigator?.onLine === false ? START_OFFLINE : START_FAILED)),
      h("button.btn.btn--primary", { type: "button", onclick: () => window.location.reload() }, "Try again")),
  );
  document.title = "Couldn't start – Hearthlist";
  focusTitle(null, main);
}

/** S9, word for word as console-site/404.html (auth.md 11.9). Replaces the page's main content and drops any console chrome. */
export function showS9() {
  document.querySelectorAll("[data-console-chrome]").forEach((el) => el.remove());
  const main = document.getElementById("main");
  clear(main);
  main.className = "auth";
  const home = document.querySelector('meta[name="hl-main-origin"]')?.content || "/";
  main.append(
    h("div.auth__card",
      h("div.auth__header",
        h("div.brand", logo(), h("span.brand__name", "Hearthlist")),
        h("h1.auth__title", { tabindex: "-1" }, "This page isn't available"),
        h("p.auth__lede", "Check the link, or head back to Hearthlist.")),
      h("a.btn.btn--primary", { href: home }, "Go to Hearthlist")),
  );
  document.title = "Page not available";
  focusTitle(null, main);
}
