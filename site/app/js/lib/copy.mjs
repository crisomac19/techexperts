// Every user-facing string for the job board that more than one screen uses, in one place (flow spec job-board.md section 12).
// Wren owns the words: change them here. Screen-only strings stay next to their screen.
export const OFFLINE_LINE = "You're offline. You can look, but changes need a connection.";
export const UPDATING_BANNER = "This part is being updated. Try again in a little while.";
export const UPDATING_REASON = "Not ready yet. Try again in a little while.";
export const CANT_SAVE = "Couldn't save. Check your connection and try again.";
export const CANT_LOAD = "Couldn't load this. Check your connection and try again.";

// 11.1a: the reason line under a dimmed write control, by the control's data-write key.
export const WRITE_REASONS = {
  add: "Back online to add jobs.",
  save: "Back online to save.",
  claim: "Back online to claim this.",
  done: "Back online to mark this done.",
  who: "Back online to change who has this.",
  check: "Back online to check this off.",
  reopen: "Back online to reopen this.",
  job: "Back online to change this job.",
  edit: "Back online to edit this.",
  photo: "Back online to add a photo.",
  remove: "Back online to remove this.",
  invite: "Back online to make an invite.",
  "cancel-invite": "Back online to cancel this invite.",
  leave: "Back online to leave.",
  setup: "Back online to set this up.",
  name: "Back online to change your name.",
  // Find pros nearby (flow spec 12.9)
  search: "Back online to search.",
  "save-pro": "Back online to save this pro.",
  "change-pro": "Back online to change the pro.",
  "remove-pro": "Back online to remove the pro.",
  zip: "Back online to change the ZIP code.",
};

export const STATUS_LABEL = {
  open: "Open", assigned: "Open", in_progress: "In progress", done: "Done", verified: "Checked",
  reopened: "Reopened", needs_pro: "Needs a pro", cancelled: "Removed",
};
export const BAND_LABEL = { urgent: "Urgent", soon: "Soon" };

export const CATEGORIES = [
  ["Safety first", [["gas", "Gas smell or leak"], ["electrical_hazard", "Electrical hazard"], ["water_leak_active", "Water leaking now"], ["smoke_co_detector", "Smoke or CO alarm"], ["broken_lock", "Lock that won't secure"]]],
  ["Can spread damage", [["leak", "Slow leak or drip"], ["roof", "Roof"], ["gutter", "Gutters"], ["mold", "Mold"]]],
  ["Everyday", [["plumbing", "Plumbing"], ["electrical", "Electrical"], ["appliance", "Appliance"], ["heating_cooling", "Heating and cooling"], ["walls_paint", "Walls and paint"], ["floors", "Floors"], ["doors_windows", "Doors and windows"], ["yard_garden", "Yard and garden"], ["cleaning", "Cleaning"], ["pests", "Pests"], ["other", "Other"]]],
];
export const SAFETY_KEYS = new Set(CATEGORIES[0][1].map(([k]) => k));
export const categoryLabel = (key) => CATEGORIES.flatMap(([, items]) => items).find(([k]) => k === key)?.[1] ?? "Other";

// 7.4: label, repeat_unit, repeat_every (ADR 0005 section 10: day 1-365, week 1-52, month 1-12).
export const REPEATS = [
  ["", "Doesn't repeat", null, null],
  ["day1", "Every day", "day", 1], ["week1", "Every week", "week", 1], ["week2", "Every 2 weeks", "week", 2],
  ["month1", "Every month", "month", 1], ["month3", "Every 3 months", "month", 3], ["month6", "Every 6 months", "month", 6], ["month12", "Every year", "month", 12],
];
export function repeatLabel(unit, every) {
  const hit = REPEATS.find((r) => r[2] === unit && r[3] === every);
  if (hit) return hit[1];
  if (!unit) return "Doesn't repeat";
  return `Every ${every} ${unit}${every === 1 ? "" : "s"}`;
}
export const SEVERITY = [["low", "Minor"], ["normal", "Normal"], ["high", "Serious"]];
export const severityLabel = (k) => SEVERITY.find(([key]) => key === k)?.[1] ?? "Normal";

// Who may check a Done job: any member except the person who finished it (ADR 0005 section 10 Q1). All the strings that depend on that rule are here.
export const CHECK_COPY = {
  waiting: "Someone else in the household can check this off.",
  notAllowed: "Someone else in the household checks the jobs you finish.",
};

// 12.11: a server error code to words. `where` picks the variant for not_allowed and limit_reached.
export function errorText(code, { where = "" } = {}) {
  switch (code) {
    case "not_found": return where === "job" ? "This job was removed." : "We can't find that. It may have been removed.";
    case "not_allowed":
      if (where === "check") return CHECK_COPY.notAllowed;
      if (where === "creator") return "You can't do that on this job. Only the person who added it, or the person who has it, can."; // ADR 0005 section 11: creator or current assignee, so no names
      return "You can't do that on this job.";
    case "bad_state": return "This job changed while you were looking. Here's the latest.";
    case "bad_input": return "Something didn't look right. Check what you entered and try again.";
    case "photo_missing": return "The photo didn't arrive. Try again, and we'll send it once more.";
    case "limit_reached":
      if (where === "photo") return "This job has the most photos it can hold.";
      if (where === "invite") return "You've made a lot of invites today. Try again tomorrow.";
      return "This household has the most open jobs it can hold. Finish or remove some, then add more.";
    case "household_full": return "This household is full, so it can't take anyone else yet.";
    default: return where === "load" ? CANT_LOAD : CANT_SAVE;
  }
}
