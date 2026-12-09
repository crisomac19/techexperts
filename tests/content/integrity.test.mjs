// Content integrity for the two places that talk to the public about pros: the chat helper's system prompt and the landing page.
// Until Hearthlist really vets anyone (and has a pro network), neither may call a business vetted, verified, background-checked, licensed
// or insured, offer "Pro Match" or quotes as if they existed, or show an invented rating or review count.
// Source of truth for the wording: docs/design/copy/v2.2-vetted-rewording.md (sections 1, 2, 5) and the content-integrity skill.
// The allow-list below holds the only lines that may contain a banned word: rules that FORBID the word, and one safety sentence.
// Every allow-list entry must still match a line (a stale entry fails), so the list can only shrink or be argued for.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const BANNED = [
  ["vetted", /\bvetted\b/i],
  ["background-checked", /background[- ]?check/i],
  ["verified", /\bverified\b/i],
  ["license-checked", /licen[cs]e[- ]checked/i],
  ["licensed", /\blicensed\b/i],
  ["insured / insurance on file", /\binsured\b|insurance on file/i],
  ["Pro Match", /\bpro match(ing)?\b/i],
  ["a quote or booking that does not exist", /request quote|pro booked|\bbook(ed|ing)? a pro\b/i],
  ["an estimate price", /\best\.\s*\$/i],
  ["the invented pro 'Luis R.'", /\bLuis R\b/],
  ["a star rating", /★\s*\d|\d(\.\d)?\s*stars?\b/i],
  ["a review count", /\b\d[\d,]*\s+(google\s+)?reviews?\b/i],
  ["trusted/recommended/certified/top-rated business", /\b(trusted|recommended|certified|top-rated|approved)\s+(pros?|contractors?|handymen|handyman|businesses|experts?|plumbers?|electricians?)\b/i],
];

// file -> allowed lines (regex on the line) with the reason each is allowed.
export const ALLOW = {
  "netlify/lib/system-prompt.mjs": [
    [/^- Never call any business vetted, background-checked/, "the rule that forbids the words (v2.2-vetted-rewording.md section 2, row 7); it also says Pro Match is an old name"],
    [/Never say or imply that someone can book a pro/, "a rule that forbids the claim: the app, finding pros and booking are not live (section 2, row 1)"],
    [/contact a licensed professional or the utility's emergency line/, "safety advice to the person, not a claim about Hearthlist's pros (section 2, kept lines)"],
  ],
  "site/index.html": [],
};

/** Returns [{ line, rule, text }] for every banned hit on a line that is not allow-listed. Also returns which allow-list entries were used. */
export function scan(text, allow = []) {
  const hits = []; const used = new Set();
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’");
    const allowedIdx = allow.findIndex(([re]) => re.test(line));
    for (const [rule, re] of BANNED) {
      if (!re.test(line)) continue;
      if (allowedIdx >= 0) { used.add(allowedIdx); continue; }
      hits.push({ line: i + 1, rule, text: raw.trim().replace(/\s+/g, " ").slice(0, 140) });
    }
  });
  return { hits, used };
}

for (const [file, allow] of Object.entries(ALLOW)) {
  test(`${file} holds no vetted, verified, background-checked, licensed or insured claim, no Pro Match, and no invented rating or review count`, () => {
    const { hits } = scan(fs.readFileSync(path.join(ROOT, file), "utf8"), allow);
    assert.deepEqual(hits.map((h) => `${file}:${h.line} [${h.rule}] ${h.text}`), []);
  });
  test(`${file}: every allow-list entry still matches a line (no stale exceptions)`, () => {
    const { used } = scan(fs.readFileSync(path.join(ROOT, file), "utf8"), allow);
    const stale = allow.map(([re, why], i) => (used.has(i) ? null : `${re} (${why})`)).filter(Boolean);
    assert.deepEqual(stale, []);
  });
}

test("the scanner can fail: each banned claim is caught, and the allow-list lets only its own line through", () => {
  const bad = [
    "Connects you to vetted local handymen", "Background-checked and Licensed", "✓ Identity verified", "license-checked where required", "an insured contractor",
    "PRO MATCH", "Pro Match is available now", "Request quote · Sat 9am", "Pro booked", "Luis R. · ★4.9", "Rated 4.9 stars", "140 reviews", "Est. $120–$150",
    "a recommended plumber", "Vetted pros. Private home data.",
  ];
  for (const b of bad) assert.ok(scan(b).hits.length >= 1, `should be caught: ${b}`);
  const good = ["Find pros nearby: Google listings, labelled as Google's.", "Ratings come from Google. Hearthlist hasn't checked these businesses.", "We never sell your contact info to contractors.", "Honest about pros. Private home data.", "Illustration. Not a real business.", "Rating and reviews shown from Google"];
  for (const g of good) assert.deepEqual(scan(g).hits, [], `should pass: ${g}`);
  const rule = "- Never call any business vetted, background-checked, licensed, insured, verified, trusted or recommended";
  assert.equal(scan(rule, ALLOW["netlify/lib/system-prompt.mjs"]).hits.length, 0);
  assert.ok(scan(rule).hits.length > 0, "without the allow-list the rule line itself would be flagged");
  assert.ok(scan("Our pros are vetted.", ALLOW["netlify/lib/system-prompt.mjs"]).hits.length > 0, "the allow-list does not cover other lines");
});
