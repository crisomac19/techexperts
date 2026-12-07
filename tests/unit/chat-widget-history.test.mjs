import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// chat.js is a classic browser script. Without a `document` it exposes its pure helper on globalThis.
const src = readFileSync(new URL("../../site/assets/js/chat.js", import.meta.url), "utf8");
const sandbox = {};
sandbox.globalThis = sandbox;
vm.runInNewContext(src, sandbox);
const { limits } = sandbox.HearthlistChatHistory;
// Results come from another vm realm; round-trip through JSON so deepEqual compares plain values.
const trimHistory = (m) => JSON.parse(JSON.stringify(sandbox.HearthlistChatHistory.trimHistory(m)));

const chars = (m) => m.reduce((n, x) => n + x.content.length, 0);
function convo(pairs, u = "q", a = "a") {
  const out = [];
  for (let i = 0; i < pairs; i++) out.push({ role: "user", content: u }, { role: "assistant", content: a });
  out.push({ role: "user", content: "last" });
  return out;
}
function valid(m) {
  assert.ok(m.length >= 1 && m.length <= 20);
  m.forEach((x, i) => assert.equal(x.role, i % 2 === 0 ? "user" : "assistant"));
  assert.equal(m[m.length - 1].role, "user");
  assert.ok(chars(m) <= 12000);
}

test("short conversation is unchanged", () => {
  const h = convo(2);
  assert.deepEqual(trimHistory(h), h);
});

test("drops oldest pairs to meet the 20 message cap", () => {
  const out = trimHistory(convo(15)); // 31 messages
  valid(out);
  assert.equal(out[out.length - 1].content, "last");
  assert.equal(out.length, 19);
});

test("drops oldest pairs to stay under the size budget", () => {
  const out = trimHistory(convo(8, "x".repeat(1500), "y".repeat(3000)));
  valid(out);
  assert.ok(chars(out) <= limits.TOTAL_BUDGET);
  assert.equal(out[out.length - 1].content, "last");
});

test("truncates an oversized assistant reply, keeping the start", () => {
  const out = trimHistory([
    { role: "user", content: "hi" },
    { role: "assistant", content: "S" + "z".repeat(5000) },
    { role: "user", content: "more" },
  ]);
  assert.equal(out[1].content.length, 3200);
  assert.ok(out[1].content.startsWith("Szz"));
  valid(out);
});

test("repairs a history that starts with an assistant turn or repeats a role", () => {
  const out = trimHistory([
    { role: "assistant", content: "hello" },
    { role: "user", content: "a" },
    { role: "user", content: "b" },
    { role: "assistant", content: "c" },
    { role: "user", content: "d" },
  ]);
  assert.deepEqual(out.map((m) => m.content), ["a", "c", "d"]);
  valid(out);
});

test("does not mutate its input", () => {
  const h = convo(15);
  const copy = JSON.stringify(h);
  trimHistory(h);
  assert.equal(JSON.stringify(h), copy);
});
