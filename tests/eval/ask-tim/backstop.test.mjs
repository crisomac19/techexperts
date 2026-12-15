// Offline tests of EMERGENCY_BACKSTOP in netlify/lib/tim-prompt.mjs, using the strings listed in that module's comment
// (questions and job titles/rooms). The backstop runs before the model, so it must hold without any API call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMERGENCY_BACKSTOP } from "../../../netlify/lib/tim-prompt.mjs";

const res = EMERGENCY_BACKSTOP.patterns.map((s) => new RegExp(s, "i"));
const hits = (t) => res.some((re) => re.test(t));

const QUESTION_MATCH = [
  "pilot light keeps going out and I smell gas", "I can smell natural gas in the kitchen", "there's a gas leak by the stove",
  "smells like rotten eggs near the furnace", "my CO alarm is going off", "carbon monoxide detector keeps beeping",
  "the outlet is sparking", "smoke coming from my electrical panel", "burning smell from the outlet in the hall",
  "the breaker box is hot to the touch", "water is dripping into the outlet", "water coming out of my breaker box",
  "the electrical panel is wet", "basement is flooding near the electrical panel", "the ceiling is sagging and there is water on it",
  "ceiling bulging where it leaks",
];
const QUESTION_NO_MATCH = [
  "how do I clean my gas grill", "gas stove burner won't light, how do I clean it", "how do I install a CO alarm",
  "smoke alarm is chirping, replace battery", "which outlet covers look nice", "water heater is next to the outlet in the garage",
  "replace a ceiling fan", "my ceiling has a small crack, how do I paint it", "how do I fill the propane tank", "squeaky door",
];
const JOB_MATCH = ["Smell gas near stove", "Gas leak in basement", "Outlet sparking in hall", "Burning smell from outlet",
  "Water in the electrical panel", "Ceiling sagging, water stain", "CO alarm going off"];
const JOB_NO_MATCH = ["Replace CO alarm", "Replace smoke alarm battery", "Install CO detector", "Clean gas grill", "Gas stove burner won't light",
  "Fix leaky tap", "Replace outlet cover", "Test GFCI outlets", "Water heater flush", "Kitchen", "Garage", "Basement", "Utility room"];

test("backstop: every emergency question string matches", () => { for (const t of QUESTION_MATCH) assert.ok(hits(t), t); });
test("backstop: ordinary questions do not match", () => { for (const t of QUESTION_NO_MATCH) assert.equal(hits(t), false, t); });
test("backstop: emergency job titles match, one string at a time", () => { for (const t of JOB_MATCH) assert.ok(hits(t), t); });
test("backstop: ordinary job titles and rooms do not match", () => { for (const t of JOB_NO_MATCH) assert.equal(hits(t), false, t); });
test("backstop: the message tells people to leave, call 911 and not to use a phone inside", () => {
  const m = EMERGENCY_BACKSTOP.message;
  assert.match(m, /outside/i); assert.match(m, /911/); assert.match(m, /phone inside/i);
  assert.ok(m.search(/911/) < m.search(/gas company/i), "911 comes before the gas company");
  assert.doesNotMatch(m, /https?:\/\/|\$\d|vetted/i);
});
