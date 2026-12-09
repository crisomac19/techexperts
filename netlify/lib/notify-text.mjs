// The text of the two job alerts (ADR 0007 section 2, Wren's docs/design/flows/notifications.md section 9). Pure functions, no I/O.
// The browser never sends text: the title and the actor's display name come from the notify_begin RPC, and this file shapes them.
//   assigned: "{Name} gave you a job"     / "{Job title}"
//   done:     "{Name} finished a job"     / "{Job title}. Review it."
// NT-SEC-5 (b): NFC; braces, C0/C1 controls, bidi controls, zero-width characters and line/paragraph separators removed; whitespace collapsed;
// an empty name becomes "Someone", an empty title "A job".
// Rules: braces are removed (OneSignal renders push headings, contents and the launch URL as Liquid; a title like "{{ x }}" must not become a template),
// control characters go, whitespace runs collapse, and the title is cut so that the title INCLUDING its closing "…" is at most 100 Unicode
// code points, at a word boundary where one exists (Wren: "cut it at 100 characters ... Then the longest body is 100 + 12 = 112").
export const TITLE_MAX = 100;
export const NAME_MAX = 40;
export const FALLBACK_NAME = "Someone";
export const FALLBACK_TITLE = "A job";
const ELLIPSIS = "…";

export function cleanText(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFC")
    .replace(/[{}]/g, "")
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\u200B-\u200D\u2060\uFEFF]/g, "") // bidi controls and zero-width characters: removed, not spaced
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ") // C0/C1 controls (tabs, newlines too), line and paragraph separators and unusual spaces become one space
    .trim();
}

// Cut `text` to at most `max` code points, never inside a code point. Over the limit: end with "…" (counted in `max`), at a word boundary if one exists.
export function cutAtWord(text, max) {
  const cps = Array.from(text);
  if (cps.length <= max) return text;
  const window = cps.slice(0, max - 1); // room for the ellipsis
  const atBoundary = /\s/u.test(cps[max - 1]); // the cut already falls between words
  let end = window.length;
  if (!atBoundary) {
    for (let i = window.length - 1; i > 0; i--) {
      if (/\s/u.test(window[i])) { end = i; break; }
    }
  }
  const head = window.slice(0, end).join("").trimEnd();
  return `${head}${ELLIPSIS}`;
}

export const displayName = (name) => {
  const n = cutAtWord(cleanText(name), NAME_MAX);
  return n === "" ? FALLBACK_NAME : n;
};

// Returns { heading, content }, or null for an unknown event.
export function buildAlertText(event, { title, actorName }) {
  const cleaned = cutAtWord(cleanText(title), TITLE_MAX);
  const t = cleaned === "" ? FALLBACK_TITLE : cleaned;
  const name = displayName(actorName);
  if (event === "assigned") return { heading: `${name} gave you a job`, content: t };
  if (event === "done") return { heading: `${name} finished a job`, content: `${t}. Review it.` };
  return null;
}
