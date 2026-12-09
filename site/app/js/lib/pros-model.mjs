// Pure helpers for "Find pros nearby": no DOM, no network, so tests/unit can run them. Rules: docs/api/pros.md, flow spec find-a-pro.md.
import { TRADES, STATE } from "./pros-copy.mjs";

// ---- the trade map (flow spec 6.2). The keys are the server's (netlify/lib/places.mjs TRADES); kept in step by hand, and a test pins both.
export const TRADE_KEYS = TRADES.map(([k]) => k);
export const tradeLabel = (key) => TRADES.find(([k]) => k === key)?.[1] ?? "Handyman";
export const CATEGORY_TRADE = {
  gas: "plumber", electrical_hazard: "electrician", water_leak_active: "plumber", smoke_co_detector: "handyman", broken_lock: "locksmith",
  leak: "plumber", roof: "roofer", gutter: "gutter", mold: "mold", plumbing: "plumber", electrical: "electrician", appliance: "appliance_repair",
  heating_cooling: "hvac", walls_paint: "painter", floors: "flooring", doors_windows: "windows_doors", yard_garden: "landscaper", cleaning: "house_cleaning",
  pests: "pest_control", other: "handyman",
};
/** The trade a job's category starts as. Unknown categories start as Handyman. */
export const tradeForCategory = (category) => CATEGORY_TRADE[category] ?? "handyman";
/** "Other" starts as Handyman only as a starting point: the search does not run by itself (flow spec 6.2). */
export const isStartingPointOnly = (category) => category === "other" || !(category in CATEGORY_TRADE);

/** The search runs by itself only on arrival from a link, with a ZIP and a real trade, online (flow spec 6.4). Never on reload, Back, error or return from a call. */
export function shouldAutoSearch({ navType, zip, category, online }) {
  return navType === "navigate" && !!zip && !isStartingPointOnly(category) && online !== false;
}

// ---- ZIP (flow spec 5.2; the database takes exactly five ASCII digits)
const ZIP_PLUS4 = /^([0-9]{5})-[0-9]{4}$/;
/** @returns {{ok: true, zip: string} | {ok: false, error: "empty" | "bad"}} A pasted ZIP+4 is trimmed to its first five digits; spaces around it are ignored. */
export function normalizeZip(input) {
  const t = String(input ?? "").trim();
  if (!t) return { ok: false, error: "empty" };
  if (/^[0-9]{5}$/.test(t)) return { ok: true, zip: t };
  const m = ZIP_PLUS4.exec(t);
  if (m) return { ok: true, zip: m[1] };
  return { ok: false, error: "bad" };
}

// ---- "What's the job?" (flow spec 6.3; the server's rule in netlify/lib/pros-common.mjs: NFC, trimmed, spaces collapsed, at most 60, letters digits space ' - & , .)
const DETAILS_RE = /^[\p{L}\p{N} '\-&,.]*$/u;
export const MAX_DETAILS = 60;
/** @returns {{ok: true, value: string} | {ok: false}} value is what is sent (empty string means send nothing). */
export function checkDetails(input) {
  const v = String(input ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  if (v.length > MAX_DETAILS || !DETAILS_RE.test(v)) return { ok: false };
  return { ok: true, value: v };
}

// ---- phone (visual spec 5.3): split the display string at its first space so "(415) 555-0100" wraps there and never at the hyphen.
export function splitPhone(display) {
  const s = String(display ?? "").trim();
  if (!s) return [];
  const i = s.indexOf(" ");
  return i < 0 ? [s] : [s.slice(0, i), s.slice(i + 1).trim()];
}
const PHONE_HREF = /^\+[0-9]{6,15}$/;
export const telHref = (phoneHref) => (typeof phoneHref === "string" && PHONE_HREF.test(phoneHref) ? `tel:${phoneHref}` : null);
export const smsHref = (phoneHref) => (typeof phoneHref === "string" && PHONE_HREF.test(phoneHref) ? `sms:${phoneHref}` : null); // no body, ever

// ---- links: the function already checks them; the browser checks again before it makes a link out of them.
export function safeHttpUrl(url) {
  if (typeof url !== "string" || url.length > 2048) return null;
  try { const u = new URL(url); return u.protocol === "https:" || u.protocol === "http:" ? u.href : null; } catch { return null; }
}
export function safeMapsUrl(url) {
  const ok = safeHttpUrl(url);
  if (!ok) return null;
  const u = new URL(ok);
  return u.protocol === "https:" && (u.hostname === "google.com" || u.hostname.endsWith(".google.com")) ? u.href : null;
}

// ---- rating (flow spec 7.2). The rating and the count are Google's; no score, no colour.
export function ratingText(pro, locale) {
  const r = pro?.rating, n = pro?.rating_count;
  if (typeof r !== "number" || !Number.isFinite(r) || !Number.isInteger(n) || n < 1) return { visible: "No Google rating yet.", spoken: "No Google rating yet.", none: true };
  const count = new Intl.NumberFormat(locale).format(n);
  const reviews = n === 1 ? "1 review" : `${count} reviews`;
  return { visible: `${r.toFixed(1)} on Google · ${reviews}`, spoken: `Rated ${r.toFixed(1)} out of 5 on Google, ${reviews}.`, none: false };
}

/** The wait from retry_after_seconds in words: under 90 seconds "a minute", under 90 minutes "{n} minutes", else "{n} hours" (rounded up). */
export function retryText(seconds) {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
  if (s < 90) return "a minute";
  if (s < 90 * 60) return `${Math.ceil(s / 60)} minutes`;
  return `${Math.ceil(s / 3600)} hours`;
}

// ---- errors to words (flow spec 12.10). `err` is a ProsError ({ code, reason, retryAfter }); `where` is "search" or "saved".
/**
 * @returns {{ kind: "session"|"removed"|"changed"|"zip"|"gone"|"rate"|"paused"|"not_configured"|"server"|"generic"|"bad_input",
 *            title: string, text: string, action: "retry"|"back"|"remove"|null }}
 * `session`, `removed`, `changed` and `zip` change the page instead of showing a message; their title and text are empty or the line to toast.
 */
export function failureFor(err, where = "search") {
  const S = STATE[where === "saved" ? "saved" : "search"];
  const code = err?.code;
  const out = (kind, msg, action) => ({ kind, title: msg?.title ?? "", text: msg?.text ?? "", action });
  switch (code) {
    case "unauthorized": case "forbidden": return out("session", null, null);
    case "not_found": return out("removed", null, null);
    case "bad_state": return out("changed", null, null);
    case "zip_missing": return out("zip", null, null);
    case "place_gone": return out("gone", S.gone ?? S.generic, "remove");
    case "rate_limited": return out("rate", S.rate(retryText(err.retryAfter)), "retry");
    case "unavailable": return out("paused", S.paused, where === "saved" ? null : "back");
    case "server_error": return err.reason === "not_configured" ? out("not_configured", S.notConfigured, "back") : out("server", S.server, "retry");
    case "upstream_error": case "upstream_timeout": case "network": case "timeout": return out("generic", S.generic, "retry");
    default: return out("bad_input", S.badInput, "retry");
  }
}

/** "Saved by Sam, Dec 9" / "Saved by you, Dec 9". `who` is already "you" or a first name. */
export const savedByText = (who, day) => `Saved by ${who}, ${day}`;
