import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAdr } from "./check-adr.mjs";

const good = readFileSync(new URL("./0001-web-push-provider.md", import.meta.url), "utf8");

test("the example ADR passes", () => {
  assert.deepEqual(checkAdr(good, "0001-web-push-provider.md"), []);
});

test("catches the usual mistakes", () => {
  const bad = good
    .replace("Status: proposed", "Status: maybe")
    .replace("We will send", "Let's send")
    .replace(/## Alternatives[\s\S]*?## Sources/, "## Sources")
    .replace("- Negative:", "- Also:").replace("Negative", "");
  const problems = checkAdr(bad, "7-Push.md");
  assert.ok(problems.some((p) => p.startsWith("file name")));
  assert.ok(problems.some((p) => p.startsWith("Status")));
  assert.ok(problems.some((p) => p.includes("We will")));
  assert.ok(problems.some((p) => p.includes("Alternatives")));
});

test("title number must match the file number", () => {
  assert.ok(checkAdr(good, "0002-web-push-provider.md").some((p) => p.includes("doesn't match")));
});
