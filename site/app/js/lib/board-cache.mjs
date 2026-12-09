// The offline read cache (ADR 0005 section 7): one localStorage value, no photos, with the user's id inside.
// Key starts "hl.data." so the sign-out cleanup in core/session.mjs removes it. A value for another user is ignored.
const KEY = "hl.data.board.v1";

export function readCache(uid) {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && uid && v.uid === uid ? v : null;
  } catch { return null; }
}

/** Merge `patch` (household, members, jobs, fair, invite) into this user's cache and stamp the time. Never throws. */
export function saveCache(uid, patch) {
  if (!uid) return;
  try {
    const old = readCache(uid) ?? { uid };
    localStorage.setItem(KEY, JSON.stringify({ ...old, ...patch, uid, savedAt: Date.now() }));
  } catch { /* storage full or blocked: the board just won't open offline */ }
}

export function dropHousehold(uid) { try { const v = readCache(uid); if (v) localStorage.setItem(KEY, JSON.stringify({ uid, savedAt: v.savedAt })); } catch { /* skip */ } }

export const timeText = (ms) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(ms));
