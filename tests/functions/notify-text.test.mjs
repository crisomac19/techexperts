// The alert text (ADR 0007 section 2, Wren section 9): pure functions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAlertText, cleanText, cutAtWord, displayName, TITLE_MAX, NAME_MAX, FALLBACK_NAME } from "../../netlify/lib/notify-text.mjs";

const cp = (s) => Array.from(s).length;

test("Wren's two texts, exactly", () => {
  assert.deepEqual(buildAlertText("assigned", { title: "Clean the gutters", actorName: "Ana" }), { heading: "Ana gave you a job", content: "Clean the gutters" });
  assert.deepEqual(buildAlertText("done", { title: "Clean the gutters", actorName: "Ana" }), { heading: "Ana finished a job", content: "Clean the gutters. Review it." });
});

test("an unknown event gives null; an empty title becomes A job (NT-SEC-5 b)", () => {
  assert.equal(buildAlertText("claimed", { title: "x", actorName: "A" }), null);
  for (const t of ["", "   ", "{}", "{{}}", "\u200b\u202e", undefined, null, 5]) assert.equal(buildAlertText("assigned", { title: t, actorName: "A" }).content, "A job", String(t));
  assert.equal(buildAlertText("done", { title: "", actorName: "A" }).content, "A job. Review it.");
});

test("bidi controls, zero-width characters, C1 controls and line separators are removed; a name of only those becomes Someone", () => {
  const nasty = "pay\u202Ed\u202Cnow\u200Bx\u200Dy\u2060z\uFEFFw\u200Ev\u2066u\u2069\u0085t\u2028s\u2029r\u0007q";
  assert.equal(cleanText(nasty), "paydnowxyzwvu t s r q");
  assert.ok(!/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u0080-\u009F\u2028\u2029]/.test(cleanText(nasty)));
  assert.equal(buildAlertText("assigned", { title: "T", actorName: "\u202E\u200B" }).heading, "Someone gave you a job");
});

test("name: Someone when missing, blank, or only braces; braces and whitespace cleaned; capped at 40 code points", () => {
  for (const n of [undefined, null, "", "  ", "{}", "{{ }}", 7]) assert.equal(buildAlertText("assigned", { title: "T", actorName: n }).heading, `${FALLBACK_NAME} gave you a job`, String(n));
  assert.equal(displayName("  Ana \n Maria  "), "Ana Maria");
  assert.equal(displayName("{{ x }}Ana"), "x Ana");
  const long = displayName("N".repeat(80));
  assert.ok(cp(long) <= NAME_MAX);
  assert.ok(cp(buildAlertText("done", { title: "T", actorName: "N".repeat(80) }).heading) <= 60, "Wren: the title line stays under 60");
});

test("braces are removed from the title and the name (OneSignal renders Liquid)", () => {
  const t = buildAlertText("assigned", { title: "{{ user.tags.secret }} and {% assign x = 1 %}", actorName: "{{ name }}" });
  assert.ok(!/[{}]/.test(t.heading + t.content));
  assert.equal(t.heading, "name gave you a job");
});

test("whitespace runs collapse; control characters and line breaks become one space; the text is NFC", () => {
  assert.equal(cleanText("  a \t b\n\n c\u0000d  "), "a b c d");
  assert.equal(cleanText("é"), "é");
  assert.equal(cleanText(5), "");
});

test("a title up to 100 code points is untouched; over 100 is cut at a word boundary and ends with an ellipsis, total at most 100", () => {
  const exact = "a".repeat(100);
  assert.equal(cutAtWord(exact, TITLE_MAX), exact);
  const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" "); // long, many spaces
  const cut = cutAtWord(words, TITLE_MAX);
  assert.ok(cut.endsWith("…") && cp(cut) <= TITLE_MAX);
  assert.ok(words.startsWith(cut.slice(0, -1)), "a prefix of the original");
  assert.ok(/^\S+( \S+)*…$/.test(cut) && !cut.slice(0, -1).endsWith(" "), "no trailing space before the ellipsis");
  const lastWord = cut.slice(0, -1).split(" ").pop();
  assert.ok(words.split(" ").includes(lastWord), "never inside a word");
});

test("no spaces at all: a hard cut at the limit, still 100 in total", () => {
  const cut = cutAtWord("x".repeat(300), TITLE_MAX);
  assert.equal(cp(cut), TITLE_MAX);
  assert.ok(cut.endsWith("…"));
});

test("the cut falls exactly on a space: the whole preceding word is kept", () => {
  const s = `${"a".repeat(98)} bbbb`; // index 98 is a space, 99 is the first b
  assert.equal(cutAtWord(s, TITLE_MAX), `${"a".repeat(98)}…`);
  const s2 = `${"a".repeat(99)} bbbb`; // the space is right after the 99-code-point window
  assert.equal(cutAtWord(s2, TITLE_MAX), `${"a".repeat(99)}…`);
});

test("code points, not UTF-16 units or bytes: emoji and astral characters are never split", () => {
  const emoji = "🏠".repeat(150);
  const cut = cutAtWord(emoji, TITLE_MAX);
  assert.equal(cp(cut), TITLE_MAX);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(cut), "no lone surrogate");
  assert.equal(cutAtWord("🏠".repeat(100), TITLE_MAX), "🏠".repeat(100), "100 emoji fit (they are 200 UTF-16 units)");
});

test("the longest title gives a body of at most 113 code points (Wren: under 120) and a heading under 60", () => {
  const t = buildAlertText("done", { title: "word ".repeat(60), actorName: "N".repeat(40) });
  assert.ok(cp(t.content) <= TITLE_MAX + ". Review it.".length);
  assert.ok(cp(t.content) < 120);
  assert.ok(cp(t.heading) < 60);
});
