// Provider error mapping for netlify/functions/chat.mjs. The Anthropic SDK is mocked; no network.
// Run: node --experimental-test-module-mocks --test tests/functions/chat-provider-errors.test.mjs
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const FAKE_KEY = ["sk", "ant", "test", "FAKE_KEY", "KEY", "VALUE"].join("-"); // built at run time: no key-shaped literal in the repo
let behaviour; // { chunks, stop_reason } or { throwOn: Error }

class FakeAnthropic {
  // Same inheritance as the real SDK: RateLimitError and AuthenticationError are APIErrors, so branch order matters.
  static APIError = class APIError extends Error { constructor(m, status) { super(m); this.status = status; } };
  static RateLimitError = class RateLimitError extends FakeAnthropic.APIError {};
  static AuthenticationError = class AuthenticationError extends FakeAnthropic.APIError {};
  constructor() {
    this.beta = {
      messages: {
        stream: () => ({
          async *[Symbol.asyncIterator]() {
            for (const t of behaviour.chunks ?? []) yield { type: "content_block_delta", delta: { type: "text_delta", text: t } };
            if (behaviour.throwOn) throw behaviour.throwOn;
          },
          finalMessage: async () => ({ stop_reason: behaviour.stop_reason ?? "end_turn" }),
        }),
      },
    };
  }
}
mock.module("@anthropic-ai/sdk", { defaultExport: FakeAnthropic });
const { default: handler } = await import("../../netlify/functions/chat.mjs");

const SITE = "https://hearthlist.example";
const ask = () =>
  handler(new Request(`${SITE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }));

let logged;
beforeEach(() => {
  behaviour = { chunks: ["ok"] };
  process.env.ANTHROPIC_API_KEY = FAKE_KEY;
  process.env.URL = SITE;
  delete process.env.CHAT_ENABLED;
  logged = [];
  mock.method(console, "error", (...a) => logged.push(a.join(" ")));
});

const BUSY = "The helper is busy right now. Please try again in a minute.";

test("provider 429 (RateLimitError) -> friendly busy text, HTTP 200, not the generic message", async () => {
  behaviour = { throwOn: new FakeAnthropic.RateLimitError("slow down", 429) };
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal(await res.text(), BUSY);
});

test("provider 401 (AuthenticationError) -> 'not configured correctly', and the key is not echoed", async () => {
  behaviour = { throwOn: new FakeAnthropic.AuthenticationError(`bad key ${FAKE_KEY}`, 401) };
  const res = await ask();
  const body = await res.text();
  assert.match(body, /isn't configured correctly/);
  assert.ok(!body.includes(FAKE_KEY));
  assert.ok(!logged.join("\n").includes(FAKE_KEY), "the key must not be logged either");
});

test("other provider API error (500) -> generic apology, status code logged", async () => {
  behaviour = { throwOn: new FakeAnthropic.APIError("upstream exploded", 500) };
  const res = await ask();
  assert.equal(await res.text(), "Sorry, something went wrong on our side. Please try again.");
  assert.ok(logged.some((l) => l.includes("500")));
});

test("errors log class, status and request id only, never the message text", async () => {
  for (const err of [
    Object.assign(new FakeAnthropic.APIError("SECRET-MSG echoed user words", 500), { requestID: "req_abc123" }),
    new FakeAnthropic.RateLimitError("SECRET-MSG slow down", 429),
    new TypeError("SECRET-MSG boom"),
  ]) {
    logged.length = 0;
    behaviour = { throwOn: err };
    await (await ask()).text();
    const out = logged.join("\n");
    assert.ok(!out.includes("SECRET-MSG"), "error.message must not be logged");
    assert.ok(out.includes(err.constructor.name));
    if (err.requestID) assert.ok(out.includes("req_abc123"));
  }
});

test("non-API error -> generic apology, request body never logged", async () => {
  behaviour = { throwOn: new TypeError("boom") };
  const res = await ask();
  assert.equal(await res.text(), "Sorry, something went wrong on our side. Please try again.");
  assert.ok(!logged.join("\n").includes('"messages"'));
});

test("error after partial text: the text already streamed is kept, then the apology follows", async () => {
  behaviour = { chunks: ["Partial "], throwOn: new FakeAnthropic.APIError("mid-stream", 500) };
  const res = await ask();
  assert.equal(await res.text(), "Partial Sorry, something went wrong on our side. Please try again.");
});

test("stop_reason refusal -> polite decline appended (separated by a blank line when text was sent)", async () => {
  behaviour = { chunks: ["Some text"], stop_reason: "refusal" };
  assert.match(await (await ask()).text(), /^Some text\n\nSorry, I can't help with that one\./);
  behaviour = { chunks: [], stop_reason: "refusal" };
  assert.match(await (await ask()).text(), /^Sorry, I can't help with that one\./);
});

test("stop_reason max_tokens -> reply ends with an ellipsis", async () => {
  behaviour = { chunks: ["A long answer"], stop_reason: "max_tokens" };
  assert.equal(await (await ask()).text(), "A long answer…");
});
