// The browser's call to POST /api/notify after a job change (ADR 0007 section 2). The page sends only the job id and the event name
// ("assigned" or "done"); the server decides who is told and what the text says. Nothing on screen reports it (D33 (7) Q8: no banner).
//   - fetch with keepalive, so closing the app right after tapping Done still sends it.
//   - Before the call a pending entry { chore_id, event, at, tries } goes into localStorage "hl.data.notify.pending.v1" (at most 10; the "hl.data."
//     prefix means the sign-out cleanup clears it). It is removed on any HTTP answer except 502 and 504, or a network failure.
//   - On the next app load, or when the phone comes back online, an entry younger than 10 minutes is re-sent ONCE, then dropped.
//     The server is idempotent (one OneSignal key per event), so a re-send for an event it already claimed sends nothing twice.
//   - No retry loop, no backoff: the window is 10 minutes and the server answers no_event after that.
export const PENDING_KEY = "hl.data.notify.pending.v1";
export const WINDOW_MS = 10 * 60 * 1000;
export const MAX_ENTRIES = 10;
const EVENTS = new Set(["assigned", "done"]);
const KEEP = new Set([502, 504]); // upstream_error and upstream_timeout: worth the one retry
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createNotifyApi({
  getToken = async () => null,            // () => Promise<string|null>: the signed-in user's access token
  isLive = () => false,                   // the feature is live (app ID configured)
  fetchImpl = (...a) => globalThis.fetch(...a),
  storage = globalThis.localStorage,
  now = () => Date.now(),
  isOnline = () => globalThis.navigator?.onLine !== false,
} = {}) {
  const readAll = () => {
    try {
      const v = JSON.parse(storage.getItem(PENDING_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((e) => e && UUID.test(e.chore_id) && EVENTS.has(e.event) && Number.isFinite(e.at)) : [];
    } catch { return []; }
  };
  const writeAll = (list) => {
    try { if (list.length) storage.setItem(PENDING_KEY, JSON.stringify(list.slice(-MAX_ENTRIES))); else storage.removeItem(PENDING_KEY); } catch { /* blocked: no retry, nothing worse */ }
  };
  const same = (a, b) => a.chore_id === b.chore_id && a.event === b.event;
  const add = (entry) => writeAll([...readAll().filter((e) => !same(e, entry)), entry]);
  const remove = (entry) => writeAll(readAll().filter((e) => !(same(e, entry) && e.at === entry.at)));

  // One HTTP attempt. Returns "answered" (entry removed) or "kept" (502, 504, network failure or no token: stays for the one retry).
  async function post(entry) {
    let token;
    try { token = await getToken(); } catch { token = null; }
    if (!token) return "kept";
    let res;
    try {
      res = await fetchImpl("/api/notify", {
        method: "POST", keepalive: true, cache: "no-store", credentials: "omit",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({ chore_id: entry.chore_id, event: entry.event }), // nothing else, ever: no title, no recipients
      });
    } catch { return "kept"; }
    if (KEEP.has(res.status)) return "kept";
    remove(entry);
    return "answered";
  }

  return {
    /** Call right after the RPC succeeded. Never throws, never blocks the screen. `event` is "assigned" or "done". */
    async notifyAfter({ choreId, event }) {
      if (!isLive() || !UUID.test(choreId) || !EVENTS.has(event)) return "skipped";
      const entry = { chore_id: choreId, event, at: now(), tries: 1 };
      add(entry); // synchronous, before anything is awaited: closing the app now still leaves the entry for the next load
      try { return await post(entry); } catch { return "kept"; }
    },

    /** App load and the online event. Entries older than 10 minutes are dropped; the rest are re-sent once. Offline: nothing happens (not counted). */
    async resendPending() {
      if (!isLive()) return 0;
      const t = now();
      const all = readAll();
      const fresh = all.filter((e) => t - e.at < WINDOW_MS && t - e.at >= 0);
      if (fresh.length !== all.length) writeAll(fresh);
      if (!isOnline()) return 0;
      const due = fresh.filter((e) => (e.tries ?? 1) < 2);
      for (const e of due) writeAll(readAll().map((x) => (same(x, e) && x.at === e.at ? { ...x, tries: 2 } : x))); // marked before sending: a crash mid-send never means a third try
      let sent = 0;
      for (const e of due) { await post(e); remove(e); sent += 1; } // the retry is the last: answered or not, the entry goes
      return sent;
    },

    pending: readAll,
  };
}

// ---- the page's one instance, set up by core/boot.mjs.
let instance = createNotifyApi({});
export function configureNotifyApi({ auth, isLive }) {
  instance = createNotifyApi({ getToken: () => auth.getAccessToken(), isLive });
  return instance;
}
/** After a successful assign, create-with-assignee or Mark done. Skip when the household has one member: nobody else could be told. */
export function notifyAfter({ choreId, event, members }) {
  if (Array.isArray(members) && members.length < 2) return Promise.resolve("skipped");
  return instance.notifyAfter({ choreId, event });
}
export const resendPending = () => instance.resendPending();
