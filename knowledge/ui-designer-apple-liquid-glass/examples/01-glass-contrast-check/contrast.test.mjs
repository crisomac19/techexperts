import { test } from "node:test";
import assert from "node:assert/strict";
import { TOKENS as T, ratio, worstGlassRatio } from "./contrast.mjs";

const r2 = (x) => Math.round(x * 100) / 100;

test("formula sanity: black on white is 21:1, same color is 1:1", () => {
  assert.equal(r2(ratio(T.black, T.white)), 21);
  assert.equal(ratio(T.honey, T.honey), 1);
});

test("text pairs from the design system meet 4.5:1 (body text)", () => {
  const body = [
    ["darkBlue", "lightGray"], ["darkBlue", "white"], ["mediumGray", "white"], ["mediumGray", "lightGray"],
    ["white", "hearthTeal"], ["white", "deepNavy"], ["lightGray", "darkBlue"], ["lightGray", "deepNavy"],
    ["white", "success"], ["white", "error"], ["white", "info"], ["warning", "white"],
  ];
  for (const [fg, bg] of body) assert.ok(ratio(T[fg], T[bg]) >= 4.5, `${fg} on ${bg}: ${r2(ratio(T[fg], T[bg]))}`);
});

test("terracotta on white is large/bold-only (3:1 but not 4.5:1)", () => {
  const r = ratio(T.terracotta, T.white);
  assert.ok(r >= 3 && r < 4.5, String(r2(r)));
});

test("glass tab bar: 72% light surface keeps darkBlue labels >= 4.5:1 over any content", () => {
  const backdrops = Object.values(T); // anything in the palette can scroll under the bar
  assert.ok(worstGlassRatio(T.darkBlue, T.lightGray, 0.72, backdrops) >= 4.5);
  // A 40% surface fails over Deep Navy content: that is why the regular variant is used for text-bearing bars.
  assert.ok(worstGlassRatio(T.darkBlue, T.lightGray, 0.4, backdrops) < 4.5);
});

test("dark glass: 78% Deep Navy surface keeps lightGray labels >= 4.5:1 over any content", () => {
  assert.ok(worstGlassRatio(T.lightGray, T.deepNavy, 0.78, Object.values(T)) >= 4.5);
});
