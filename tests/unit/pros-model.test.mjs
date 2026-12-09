// Find pros nearby, browser side (card P7): the trade map, phone splitting, ZIP and details checks, rating and wait text, error-to-copy mapping.
// The trade table is pinned against the function's own (netlify/lib/places.mjs), so the two copies cannot drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../../site/app/js/lib/pros-model.mjs";
import { TRADES, STATE } from "../../site/app/js/lib/pros-copy.mjs";
import { CATEGORIES } from "../../site/app/js/lib/copy.mjs";
import * as P from "../../netlify/lib/places.mjs";

test("the browser's trade keys are exactly the function's, in the same order", () => {
  assert.deepEqual(M.TRADE_KEYS, [...P.TRADE_KEYS]);
});
test("every job category starts as the trade the function would pick (except where the function has none)", () => {
  for (const [, items] of CATEGORIES) for (const [key] of items) {
    assert.equal(M.tradeForCategory(key), P.tradeForCategory(key) ?? "handyman", key);
  }
});
test("every trade has a label, and Wren's picks hold", () => {
  assert.equal(TRADES.length, 15);
  assert.equal(M.tradeLabel("hvac"), "Heating and cooling");
  assert.equal(M.tradeForCategory("gas"), "plumber");
  assert.equal(M.tradeForCategory("smoke_co_detector"), "handyman");
  assert.equal(M.tradeForCategory("broken_lock"), "locksmith");
  assert.equal(M.tradeForCategory("nonsense"), "handyman");
});
test("Other and unknown categories are a starting point only", () => {
  assert.equal(M.isStartingPointOnly("other"), true);
  assert.equal(M.isStartingPointOnly("nonsense"), true);
  assert.equal(M.isStartingPointOnly("plumbing"), false);
});
test("auto-search: only on arrival, with a ZIP, a real trade and a connection", () => {
  const ok = { navType: "navigate", zip: "94110", category: "plumbing", online: true };
  assert.equal(M.shouldAutoSearch(ok), true);
  for (const bad of [{ navType: "reload" }, { navType: "back_forward" }, { zip: null }, { zip: "" }, { category: "other" }, { online: false }]) assert.equal(M.shouldAutoSearch({ ...ok, ...bad }), false, JSON.stringify(bad));
});

test("ZIP: five digits, trimmed, ZIP+4 cut to five, everything else refused", () => {
  assert.deepEqual(M.normalizeZip(" 94110 "), { ok: true, zip: "94110" });
  assert.deepEqual(M.normalizeZip("01234"), { ok: true, zip: "01234" });
  assert.deepEqual(M.normalizeZip("12345-6789"), { ok: true, zip: "12345" });
  assert.deepEqual(M.normalizeZip(""), { ok: false, error: "empty" });
  assert.deepEqual(M.normalizeZip("   "), { ok: false, error: "empty" });
  for (const bad of ["9411", "941101", "abcde", "9411a", "12345-678", "123456789", "12 345", "١٢٣٤٥", "12345-"]) assert.equal(M.normalizeZip(bad).ok, false, bad);
});

test("details: NFC, trimmed, spaces collapsed; letters, digits and ' - & , . only; 60 at most", () => {
  assert.deepEqual(M.checkDetails("  water   heater "), { ok: true, value: "water heater" });
  assert.deepEqual(M.checkDetails(""), { ok: true, value: "" });
  assert.deepEqual(M.checkDetails("Bob's A-1 & Sons, Inc."), { ok: true, value: "Bob's A-1 & Sons, Inc." });
  assert.equal(M.checkDetails("é").value, "é");
  for (const bad of ["<script>", "a;b", "a\u0000b", "http://x.test", "50% off", "a".repeat(61)]) assert.equal(M.checkDetails(bad).ok, false, JSON.stringify(bad));
  assert.equal(M.checkDetails("a".repeat(60)).ok, true);
});

test("phone: split at the first space so it never wraps at the hyphen", () => {
  assert.deepEqual(M.splitPhone("(415) 555-0100"), ["(415)", "555-0100"]);
  assert.deepEqual(M.splitPhone("415-555-0100"), ["415-555-0100"]);
  assert.deepEqual(M.splitPhone("+1 415 555 0100"), ["+1", "415 555 0100"]);
  assert.deepEqual(M.splitPhone(""), []);
  assert.deepEqual(M.splitPhone(undefined), []);
});
test("tel and sms links only from a clean +digits value, and sms never has a body", () => {
  assert.equal(M.telHref("+14155550100"), "tel:+14155550100");
  assert.equal(M.smsHref("+14155550100"), "sms:+14155550100");
  for (const bad of ["14155550100", "+1 415", "+1415;rm", "javascript:alert(1)", "", null, undefined, "+12"]) { assert.equal(M.telHref(bad), null, String(bad)); assert.equal(M.smsHref(bad), null, String(bad)); }
});
test("links: only http(s) websites and https Google Maps pages become links", () => {
  assert.equal(M.safeHttpUrl("https://example.test/p1"), "https://example.test/p1");
  assert.equal(M.safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(M.safeHttpUrl("data:text/html,x"), null);
  assert.equal(M.safeHttpUrl("https://x.test/" + "a".repeat(2100)), null);
  assert.equal(M.safeMapsUrl("https://maps.google.com/?cid=1"), "https://maps.google.com/?cid=1");
  assert.equal(M.safeMapsUrl("https://google.com/maps?cid=1") !== null, true);
  for (const bad of ["http://maps.google.com/?cid=1", "https://evil.test/google.com", "https://notgoogle.com/", "https://google.com.evil.test/"]) assert.equal(M.safeMapsUrl(bad), null, bad);
});

test("rating line: Google's, one decimal, grouped count, one review, none", () => {
  assert.deepEqual(M.ratingText({ rating: 4.7, rating_count: 213 }, "en-US"), { visible: "4.7 on Google · 213 reviews", spoken: "Rated 4.7 out of 5 on Google, 213 reviews.", none: false });
  assert.equal(M.ratingText({ rating: 5, rating_count: 1 }, "en-US").visible, "5.0 on Google · 1 review");
  assert.equal(M.ratingText({ rating: 5, rating_count: 1 }, "en-US").spoken, "Rated 5.0 out of 5 on Google, 1 review.");
  assert.equal(M.ratingText({ rating: 4.2, rating_count: 1204 }, "en-US").visible, "4.2 on Google · 1,204 reviews");
  for (const none of [{}, { rating: 4.5 }, { rating_count: 9 }, { rating: 4.5, rating_count: 0 }]) assert.deepEqual(M.ratingText(none), { visible: "No Google rating yet.", spoken: "No Google rating yet.", none: true });
});

test("wait text: a minute under 90 seconds, minutes under 90 minutes, then hours rounded up", () => {
  assert.equal(M.retryText(1), "a minute");
  assert.equal(M.retryText(89), "a minute");
  assert.equal(M.retryText(90), "2 minutes");
  assert.equal(M.retryText(600), "10 minutes");
  assert.equal(M.retryText(5399), "90 minutes");
  assert.equal(M.retryText(5400), "2 hours");
  assert.equal(M.retryText(1834 * 4), "3 hours");
  assert.equal(M.retryText(undefined), "a minute");
  assert.equal(M.retryText(-5), "a minute");
});

const e = (code, extra = {}) => ({ code, ...extra });
test("search errors map to one meaning each, with Wren's words", () => {
  const f = (c, x) => M.failureFor(e(c, x), "search");
  assert.deepEqual(f("rate_limited", { retryAfter: 1834 }), { kind: "rate", title: "That's a lot of searches for now.", text: "Try again in about 31 minutes.", action: "retry" });
  assert.equal(f("rate_limited", { retryAfter: 20 }).text, "Try again in about a minute.");
  assert.equal(f("rate_limited", { retryAfter: 7300 }).text, "Try again in about 3 hours.");
  assert.deepEqual(f("unavailable"), { kind: "paused", title: "Finding pros is paused.", text: "Try again tomorrow.", action: "back" });
  assert.equal(f("server_error", { reason: "not_configured" }).title, "Pro search isn't set up yet.");
  assert.equal(f("server_error", { reason: "not_configured" }).action, "back");
  assert.equal(f("server_error").kind, "server");
  assert.equal(f("server_error").text, "Try again in a little while.");
  for (const c of ["upstream_error", "upstream_timeout", "network", "timeout"]) assert.deepEqual([f(c).kind, f(c).title, f(c).action], ["generic", "Couldn't search.", "retry"], c);
  for (const [c, kind] of [["unauthorized", "session"], ["forbidden", "session"], ["not_found", "removed"], ["bad_state", "changed"], ["zip_missing", "zip"]]) assert.equal(f(c).kind, kind, c);
  assert.equal(f("bad_input").kind, "bad_input");
  assert.equal(f("method_not_allowed").kind, "bad_input");
  assert.equal(M.failureFor(undefined).kind, "bad_input");
});
test("saved-pro errors: place_gone offers Remove, paused has no button, lookups not searches", () => {
  const f = (c, x) => M.failureFor(e(c, x), "saved");
  assert.deepEqual(f("place_gone"), { kind: "gone", title: "This business isn't on Google Maps any more.", text: "You can remove it from this job and find another.", action: "remove" });
  assert.deepEqual(f("unavailable"), { kind: "paused", title: "Finding pros is paused.", text: "Try again tomorrow.", action: null });
  assert.equal(f("rate_limited", { retryAfter: 300 }).title, "That's a lot of lookups for now.");
  assert.equal(f("rate_limited", { retryAfter: 300 }).text, "Try again in about 5 minutes.");
  assert.equal(f("upstream_timeout").title, "Couldn't load their details.");
  assert.equal(f("network").action, "retry");
});
test("no screen string calls a business vetted, verified, licensed, trusted, or says Pro Match", () => {
  const all = JSON.stringify([STATE, TRADES]);
  assert.doesNotMatch(all, /vetted|verified|background|trusted|certified|recommended|top-rated|guarantee|Pro Match/i);
  assert.doesNotMatch(all, /\bAPI\b|\bkey\b|quota/i);
});
