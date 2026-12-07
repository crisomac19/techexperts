// Raw request-body cap of netlify/functions/chat.mjs (60,000 characters, checked before JSON parsing).
// Closes the gap Vera found (review section 18, C1): removing the cap was not caught because the 12,000-character
// conversation total also answers 400. Here the body is oversize but the messages are small, so only the body cap can refuse it.
// Run: node --experimental-test-module-mocks --test tests/functions/chat-body-cap.test.mjs
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const calls = [];
class FakeAnthropic {
  static APIError = class APIError extends Error {};
  static RateLimitError = class RateLimitError extends FakeAnthropic.APIError {};
  static AuthenticationError = class AuthenticationError extends FakeAnthropic.APIError {};
  constructor() {
    this.beta = { messages: { stream: (p) => { calls.push(p); return { async *[Symbol.asyncIterator]() {}, finalMessage: async () => ({ stop_reason: "end_turn" }) }; } } };
  }
}
mock.module("@anthropic-ai/sdk", { defaultExport: FakeAnthropic });
const { default: handler } = await import("../../netlify/functions/chat.mjs");

const SITE = "https://hearthlist.example";
const send = (raw) => handler(new Request(`${SITE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: raw }));

beforeEach(() => {
  calls.length = 0;
  process.env.ANTHROPIC_API_KEY = "test-key-not-real";
  process.env.URL = SITE;
  delete process.env.CHAT_ENABLED;
});

test("a valid 1-message conversation padded past 60,000 characters of raw body is refused by the body cap, not by the conversation rules", async () => {
  const raw = JSON.stringify({ messages: [{ role: "user", content: "hi" }], padding: "x".repeat(60001) });
  assert.ok(raw.length > 60000);
  const res = await send(raw);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "That request is too large." });
  assert.equal(calls.length, 0);
});

test("the same conversation just under the cap is accepted", async () => {
  const raw = JSON.stringify({ messages: [{ role: "user", content: "hi" }], padding: "x".repeat(59000) });
  assert.ok(raw.length <= 60000);
  const res = await send(raw);
  assert.equal(res.status, 200);
  await res.text();
  assert.equal(calls.length, 1);
});
