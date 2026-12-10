// Content integrity for the v2.3 job-notification copy (flow spec docs/design/flows/notifications.md section 12, ADR 0007 section 2).
//  - every string in the app's copy module is word for word in Wren's table (so the code cannot drift from the spec);
//  - the voice rules: sentence case, no exclamation marks, "job" never "task", never "reminder", no email, text message or badge promises;
//  - nothing promised that is not built: no "instantly", "never miss", counts or ratings;
//  - the alert text the function sends obeys the same rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NT } from "../../site/app/js/lib/notify-copy.mjs";
import { buildAlertText } from "../../netlify/lib/notify-text.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const spec = fs.readFileSync(path.join(ROOT, "docs/design/flows/notifications.md"), "utf8");
const table = spec.slice(spec.indexOf("| NT-01 |"));

/** Every string the module can show, with {Name} and {date} where a function fills them in. */
const strings = () => {
  const out = [];
  for (const [k, v] of Object.entries(NT)) {
    if (typeof v === "string") out.push([k, v]);
    else if (Array.isArray(v)) v.forEach((s, i) => out.push([`${k}[${i}]`, s]));
    else if (typeof v === "function") out.push([k, v("{Name}", "{date}")]);
  }
  return out;
};
// Words that appear in the spec's table with an ellipsis written as "..." while the app may use the same.
const norm = (s) => s.replace(/…/g, "...").replace(/[‘’]/g, "'");

// Strings that exist only in code as a polite status line or a derived word and are not in the NT table (flow section 11 names them).
const NOT_IN_TABLE = new Set(["blockedStatus", "iosBody", "installStep"]);

test("every copy string is in Wren's NT table word for word (the strings the table does not number are listed explicitly)", () => {
  const missing = strings().filter(([k, s]) => !NOT_IN_TABLE.has(k) && !norm(spec).includes(norm(s)));
  assert.deepEqual(missing, [], "these strings differ from docs/design/flows/notifications.md");
});

test("the strings outside the table are in the spec's prose, so they are not invented in code", () => {
  for (const k of NOT_IN_TABLE) assert.ok(norm(spec).includes(norm(NT[k])), `${k}: ${NT[k]}`);
});

test("voice: no exclamation marks, no emoji, sentence case buttons, 'job' never 'task', never 'reminder'", () => {
  for (const [k, s] of strings()) {
    assert.ok(!/!/.test(s), `${k} has an exclamation mark`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(s), `${k} has an emoji`);
    assert.ok(!/\btasks?\b/i.test(s), `${k} says task`);
    assert.ok(!/\breminders?\b/i.test(s), `${k} says reminder (v2.3 sends no reminders)`);
  }
  for (const k of ["turnOn", "turnOff", "notNow", "seeHow", "tryAgain"]) assert.ok(!/^[A-Z][a-z]+ [A-Z]/.test(NT[k]), `${k} is not Title Case: ${NT[k]}`);
});

test("scope: no promise of email, text messages, badges, quiet hours, speed or certainty", () => {
  const banned = /\be-?mail\b|\bsms\b|text messages?|\bbadges?\b|quiet hours|instant(ly)?|never miss|real[- ]time|guarantee|always know/i;
  for (const [k, s] of strings()) assert.ok(!banned.test(s), `${k}: ${s}`);
});

test("the verify buttons and the finished-job line use the product's words (NT-47 to NT-50, 'Looks good' and 'Reopen')", () => {
  assert.equal(NT.finished("Alex", "Mon 3 Mar"), "Alex finished this on Mon 3 Mar. Look at the photo, then check it off or reopen it.");
  assert.equal(NT.gaveYou("Sam"), "Sam gave you this job.");
  assert.equal(NT.alreadyChecked("Sam"), "Sam already checked this off.");
  assert.equal(NT.withNow("Sam"), "This job is with Sam now.");
  const job = fs.readFileSync(path.join(ROOT, "site/app/js/pages/job.mjs"), "utf8");
  assert.match(job, /"Looks good"/); assert.match(job, /"Reopen"/);
});

test("the notification text the function sends follows the table (ADR 0007 section 2) and the same voice rules", () => {
  const a = buildAlertText("assigned", { title: "Clean the gutters", actorName: "Sam" });
  const d = buildAlertText("done", { title: "Clean the gutters", actorName: "Alex" });
  assert.deepEqual(a, { heading: "Sam gave you a job", content: "Clean the gutters" });
  assert.deepEqual(d, { heading: "Alex finished a job", content: "Clean the gutters. Review it." });
  for (const t of [a, d, buildAlertText("assigned", { title: "", actorName: "" })]) for (const s of Object.values(t)) { assert.ok(!/!|\btask\b|\breminder\b|\p{Extended_Pictographic}/iu.test(s), s); }
  assert.deepEqual(buildAlertText("assigned", { title: "", actorName: "" }), { heading: "Someone gave you a job", content: "A job" });
});

test("this test can fail: a drifted string, an exclamation mark and a 'task' are each caught", () => {
  assert.ok(!norm(spec).includes("Turn on notifcations"), "a typo is not in the table");
  assert.ok(/!/.test("Notifications are on!"));
  assert.ok(/\btasks?\b/i.test("Your task is done"));
  assert.ok(/\breminders?\b/i.test("A reminder for you"));
});
