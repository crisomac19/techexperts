// A one-shot message that survives a page change (sessionStorage, this tab only). Holds a fixed key, never an email, token or error text.
const KEY = "hl.flash";
export const setFlash = (kind) => { try { sessionStorage.setItem(KEY, kind); } catch { /* storage blocked: the message is just skipped */ } };
export function takeFlash() {
  try { const v = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return v; } catch { return null; }
}

/** Like takeFlash, but leaves the message alone unless it is one of `kinds`, so a screen can't swallow a message meant for the board. */
export function takeFlashIf(kinds) {
  try { const v = sessionStorage.getItem(KEY); if (!kinds.includes(v)) return null; sessionStorage.removeItem(KEY); return v; } catch { return null; }
}

// Email carried between log in, create account and forgot (WCAG 3.3.7). Only written when she follows one of those links; read once, then removed.
const CARRY = "hl.carry.email";
export const carryEmail = (email) => { try { if (email) sessionStorage.setItem(CARRY, email); } catch { /* skip */ } };
export function takeCarriedEmail() {
  try { const v = sessionStorage.getItem(CARRY); sessionStorage.removeItem(CARRY); return v ?? ""; } catch { return ""; }
}
