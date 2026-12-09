// Pure rules for job notifications (flow spec notifications.md sections 4 and 5, ADR 0007 section 5). No DOM, no network, no storage calls
// except through the small store objects at the bottom, which take a Storage-like object so tests can pass a fake.

export const DAY_MS = 24 * 3600 * 1000;
export const DISMISS_DAYS = 90;

// ---- device state (section 5.1): the first match wins.
// "hidden" | "ios" | "unsupported" | "unsupported-ios" | "blocked" | "on" | "off"
export function deviceState({ live, hasHousehold, ios, standalone, supported, permission, linked }) {
  if (!live) return "hidden";                         // feature not live: show nothing, promise nothing
  if (!hasHousehold) return "hidden";
  if (ios && !standalone) return "ios";               // iPhone or iPad in a browser tab: Add to Home Screen first
  if (!supported) return ios ? "unsupported-ios" : "unsupported"; // an installed iPhone without PushManager needs iOS 16.4
  if (permission === "denied") return "blocked";
  if (permission === "granted" && linked) return "on";
  return "off";                                       // default, or granted but not linked to this account
}

/** Which blocked-steps line to show (NT-31 to NT-33). */
export function platformOf({ ios, android }) { return ios ? "ios" : android ? "android" : "computer"; }

/** The status word is "On, no alerts selected" when both switches are off. */
export const onVariant = (prefs) => (prefs && !prefs.pushAssigned && !prefs.pushDone ? "on-none" : "on");

// ---- dismissal memory (section 4.3): { count, last, never } per account per device.
export function isDismissed(rec, now = Date.now()) {
  if (!rec || typeof rec !== "object") return false;
  if (rec.never === true || rec.count >= 2) return true;                   // a system "Don't allow", turning on, or a second Not now
  return rec.count >= 1 && now - Number(rec.last) < DISMISS_DAYS * DAY_MS;  // the first Not now: 90 days
}
export const afterNotNow = (rec, now = Date.now()) => ({ count: Math.min(2, (Number(rec?.count) || 0) + 1), last: now });
export const afterFinal = (now = Date.now()) => ({ count: 2, last: now, never: true });

const DISMISS_PREFIX = "hl.push.dismiss.v1."; // not "hl.data.": it is about the device and the person, and survives log out, as the spec says
export function createDismissStore(storage = globalThis.localStorage) {
  const key = (userId) => `${DISMISS_PREFIX}${userId}`;
  return {
    get(userId) {
      try { const raw = storage.getItem(key(userId)); const v = raw ? JSON.parse(raw) : null; return v && typeof v === "object" ? v : null; } catch { return null; }
    },
    set(userId, rec) { try { storage.setItem(key(userId), JSON.stringify(rec)); } catch { /* blocked: the card may show again, which is fine */ } },
    notNow(userId, now = Date.now()) { this.set(userId, afterNotNow(this.get(userId), now)); },
    never(userId, now = Date.now()) { this.set(userId, afterFinal(now)); },
  };
}

// ---- who gave me this job (NT-48) and who held it before (NT-50), from the job's events (oldest first or newest first: both work).
const ASSIGNING = new Set(["created", "claimed", "assigned", "unassigned"]);
const sortNewest = (events) => [...(events ?? [])].sort((a, b) => (String(b.created_at) > String(a.created_at) ? 1 : String(b.created_at) < String(a.created_at) ? -1 : (b.id ?? 0) - (a.id ?? 0)));

/** The current assignment, if another member made it to me: { by } or null. Only the newest assignment event counts. */
export function assignedToMeBy(events, me, assigneeId) {
  if (!me || assigneeId !== me) return null;
  const e = sortNewest(events).find((x) => ASSIGNING.has(x.event) && !(x.event === "created" && !x.assignee_id));
  if (!e || e.assignee_id !== me || !e.actor_id || e.actor_id === me) return null;
  if (e.event !== "assigned" && e.event !== "created") return null;
  return { by: e.actor_id };
}

/** True when I held this job earlier (claimed, assigned or created for me) and someone else holds it now. */
export function movedAwayFromMe(events, me, assigneeId) {
  if (!me || !assigneeId || assigneeId === me) return false;
  return (events ?? []).some((x) => x.assignee_id === me && (x.event === "assigned" || x.event === "claimed" || x.event === "created"));
}

// ---- which offer card, if any (section 4.1 and 4.2).
const OPEN_LIKE = new Set(["open", "assigned", "reopened"]);
const ACTIVE = new Set(["open", "assigned", "in_progress", "reopened", "needs_pro"]);

/**
 * @param {{ job, me, events, justAssignedTo }} a  justAssignedTo: the member id the creator just picked in the Assign sheet, or null
 * @returns {{ variant: "assign", name: string } | { variant: "assigned" } | null}
 */
export function offerVariant({ job, me, events, justAssignedTo = null, nameOf = () => "" }) {
  if (!job || !me) return null;
  if (justAssignedTo && job.created_by === me && job.assignee_id === justAssignedTo && justAssignedTo !== me && ACTIVE.has(job.status)) {
    return { variant: "assign", name: nameOf(justAssignedTo) };
  }
  if (job.assignee_id === me && OPEN_LIKE.has(job.status) && assignedToMeBy(events, me, job.assignee_id)) return { variant: "assigned" };
  return null;
}

/** All of section 4.2 that is not about the variant itself. `state` comes from deviceState(). */
export function cardAllowed({ state, online, dismissed }) {
  if (!online || dismissed) return false;
  return state === "off" || state === "ios"; // on, blocked, unsupported and hidden never get a card
}

// ---- eligibility to even load the SDK: only where something can ask for permission, or on a device that is already on.
export const shouldLoadSdk = ({ state, optedIn }) => state === "off" || state === "on" || optedIn === true;

// ---- the two switches follow the account. No row means both on (ADR 0007 section 4).
export function normalizePrefs(row) {
  if (!row || typeof row !== "object") return { pushAssigned: true, pushDone: true };
  const pick = (a, b) => (typeof row[a] === "boolean" ? row[a] : typeof row[b] === "boolean" ? row[b] : true);
  return { pushAssigned: pick("pushAssigned", "push_assigned"), pushDone: pick("pushDone", "push_done") };
}
