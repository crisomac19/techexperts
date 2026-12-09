// Pure helpers for the job board: dates in the household's time zone, who may do what, grouping and sorting.
// No DOM, no network: Quinn can unit-test this file. Rules come from ADR 0005 sections 2, 3 and 10 and flow spec job-board.md 6 and 8.2.
export const ACTIVE = new Set(["open", "assigned", "in_progress", "reopened", "needs_pro"]);
const CAN_NEED_PRO = new Set(["open", "assigned", "in_progress", "reopened"]);

// ---- dates (the household's time zone decides "today", never the phone's)
export const safeZone = (tz) => { try { new Intl.DateTimeFormat("en-CA", { timeZone: tz }); return tz; } catch { return "UTC"; } };
export function todayIn(tz, now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: safeZone(tz), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}
const dayNum = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
export const daysBetween = (fromIso, toIso) => Math.round(dayNum(toIso) - dayNum(fromIso));
export const isOverdue = (job, tz, now) => ACTIVE.has(job.status) && !!job.due_on && job.due_on < todayIn(tz, now);
const fmtDay = (iso, opts) => new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ...opts }).format(new Date(`${iso}T00:00:00Z`));
export const shortDay = (iso) => fmtDay(iso, { month: "short", day: "numeric" });
export function dueText(job, tz, now) {
  if (!job.due_on) return null;
  const diff = daysBetween(todayIn(tz, now), job.due_on);
  if (ACTIVE.has(job.status) && diff < 0) return { overdue: true, text: `Overdue · ${shortDay(job.due_on)}` };
  if (diff === 0) return { overdue: false, text: "Due today" };
  if (diff === 1) return { overdue: false, text: "Due tomorrow" };
  return { overdue: false, text: `Due ${shortDay(job.due_on)}` };
}
export const stamp = (iso, tz) => new Intl.DateTimeFormat(undefined, { timeZone: safeZone(tz), month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const dayStamp = (iso, tz) => new Intl.DateTimeFormat(undefined, { timeZone: safeZone(tz), month: "short", day: "numeric" }).format(new Date(iso));

// ---- people
export function makeNames(members, me) {
  const byId = new Map(members.map((m) => [m.user_id, m.display_name]));
  return {
    ids: new Set(byId.keys()),
    // `you` true gives "You" for the viewer (history lines); first names otherwise.
    name(id, { you = false } = {}) {
      if (!id) return "Someone";
      if (you && id === me) return "You";
      if (byId.has(id)) return byId.get(id);
      return "A former member";
    },
    // After "by" in the middle of a sentence ("Done by you."): the viewer is lower-case "you" (M4).
    by(id) { const n = this.name(id, { you: true }); return n === "You" ? "you" : n; },
  };
}

/** The newest photo of a kind (the last one by created_at). After a reopen and a second Mark done there are two "after" rows; the checker must see the new one (H1). */
export function newestPhoto(photos, kind) {
  let best = null;
  for (const p of photos ?? []) if (p.kind === kind && (!best || String(p.created_at) >= String(best.created_at))) best = p;
  return best;
}
export const initials = (name) => (String(name ?? "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("") || "?").toUpperCase();

// ---- who may do what. `ids` is the set of current member ids (a creator who left means any member acts as creator).
export function checkable(job, me) {
  if (job.status !== "done") return false;
  return typeof job.can_check === "boolean" ? job.can_check : job.completed_by !== me; // the view decides; the fallback mirrors it
}
export function permissions(job, me, ids) {
  const active = ACTIVE.has(job.status);
  const mine = !!me && job.assignee_id === me;
  const creator = !!me && (job.created_by === me || !ids.has(job.created_by));
  return {
    active, mine, creator,
    claim: active && !job.assignee_id,
    markDone: active && (mine || !job.assignee_id),
    start: mine && (job.status === "assigned" || job.status === "reopened"),
    handBack: active && mine,
    assign: active && (creator || mine),
    check: checkable(job, me),
    waitingForOthers: job.status === "done" && !checkable(job, me),
    needsPro: CAN_NEED_PRO.has(job.status),
    edit: active && (creator || mine),
    remove: active && creator,
  };
}

// ---- board
const byBoard = (a, b) =>
  (a.urgency_rank ?? 2) - (b.urgency_rank ?? 2) ||
  (a.due_on ?? "9999-12-31").localeCompare(b.due_on ?? "9999-12-31") ||
  String(a.created_at).localeCompare(String(b.created_at));
export function activeGroups(jobs) {
  const act = jobs.filter((j) => ACTIVE.has(j.status)).sort(byBoard);
  return { urgent: act.filter((j) => j.urgency_band === "urgent"), soon: act.filter((j) => j.urgency_band === "soon"), rest: act.filter((j) => j.urgency_band !== "urgent" && j.urgency_band !== "soon") };
}
export function recentDone(jobs, now = new Date()) {
  const cutoff = now.getTime() - 30 * 86400000;
  return jobs.filter((j) => (j.status === "done" || j.status === "verified") && j.completed_at && new Date(j.completed_at).getTime() >= cutoff)
    .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)));
}
/** @returns {{ready: object[], urgent: object[], soon: object[], rest: object[], flat: object[]|null, count: number}} */
export function viewFor(filter, jobs, me, now) {
  if (filter === "done") { const flat = recentDone(jobs, now); return { ready: [], urgent: [], soon: [], rest: [], flat, count: flat.length }; }
  let pool = jobs;
  if (filter === "mine") pool = jobs.filter((j) => j.assignee_id === me);
  else if (filter === "unassigned") pool = jobs.filter((j) => !j.assignee_id);
  const g = activeGroups(pool);
  const ready = filter === "all" ? jobs.filter((j) => checkable(j, me)).sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at))) : [];
  return { ready, ...g, flat: null, count: ready.length + g.urgent.length + g.soon.length + g.rest.length };
}

// ---- invite codes: pull the code out of pasted text (a whole link, or just the code); data/invites.mjs validates and normalises it
export function codeFromText(text) {
  const t = String(text ?? "");
  const at = t.search(/code=/i);
  return at >= 0 ? t.slice(at + 5).split(/[&#\s]/)[0] : t;
}
