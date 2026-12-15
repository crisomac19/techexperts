import test from "node:test";
import assert from "node:assert/strict";
import { startTimStub, nd } from "./tim-stub.mjs";

const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
test("tim stub: streams NDJSON lines in order and records the request", async () => {
  const s = await startTimStub();
  s.script({ lines: nd({ type: "level", level: "pro" }, { type: "done", truncated: false }) });
  const r = await post(s.url, { messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.headers.get("content-type"), "application/x-ndjson; charset=utf-8");
  assert.deepEqual((await r.text()).trim().split("\n").map((l) => JSON.parse(l).type), ["level", "done"]);
  assert.equal(s.requests.length, 1);
  await s.close();
});
test("tim stub: applies the server's body rules (601 characters, a missing user turn, an 11th question)", async () => {
  const s = await startTimStub();
  const q = (c) => ({ role: "user", content: c });
  assert.equal((await post(s.url, { messages: [q("x".repeat(601))] })).status, 400);
  assert.equal((await post(s.url, { messages: [q("x".repeat(600))] })).status, 200);
  assert.equal((await post(s.url, { messages: [] })).status, 400);
  const eleven = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "a" }));
  const r = await post(s.url, { messages: eleven });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, "thread_full");
  await s.close();
});
test("tim stub: scripted JSON errors carry their status, headers and body", async () => {
  const s = await startTimStub();
  s.script({ status: 429, json: { error: "rate_limited", retry_after_seconds: 90 }, headers: { "retry-after": "90" } });
  const r = await post(s.url, { messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.status, 429); assert.equal(r.headers.get("retry-after"), "90");
  await s.close();
});
