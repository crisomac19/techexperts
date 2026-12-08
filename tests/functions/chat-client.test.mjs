// chat.mjs builds its Anthropic client with an explicit apiKey and baseURL (ADR 0003 section 3). SDK mocked; no network.
// T-CHAT-1: foreign Origin -> 403 and no client is built; the rate-limit rule is present (the 429 itself is checked after deploy, T-CHAT-2).
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const KEY = ["sk", "ant", "test", "DUMMY"].join("-");
const ctor = [];
const streamed = [];
class FakeAnthropic {
  static RateLimitError = class extends Error {};
  static AuthenticationError = class extends Error {};
  static APIError = class extends Error {};
  constructor(opts) {
    ctor.push(opts);
    this.beta = { messages: { stream: (p) => { streamed.push(p); return {
      async *[Symbol.asyncIterator]() { yield { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } }; },
      finalMessage: async () => ({ stop_reason: "end_turn" }),
    }; } } };
  }
}
mock.module("@anthropic-ai/sdk", { defaultExport: FakeAnthropic });
const { default: handler, config } = await import("../../netlify/functions/chat.mjs");

const SITE = "https://hearthlist.example";
const post = (headers = {}) => new Request(`${SITE}/api/chat`, {
  method: "POST", headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
});
const run = async (headers) => { const res = await handler(post(headers)); await res.text(); return res; };

beforeEach(() => {
  ctor.length = 0; streamed.length = 0;
  process.env.ANTHROPIC_API_KEY = KEY;
  process.env.URL = SITE;
  for (const k of ["CONTEXT", "DEV_ANTHROPIC_BASE_URL", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "CHAT_ENABLED", "DEPLOY_PRIME_URL"]) delete process.env[k];
});

test("T-CHAT-1: foreign Origin -> 403, no client built; rate-limit rule present", async () => {
  const res = await handler(post({ Origin: "https://evil.example" }));
  assert.equal(res.status, 403);
  assert.equal(ctor.length, 0);
  assert.equal(config.rateLimit.windowLimit, 20);
  assert.equal(config.rateLimit.windowSize, 60);
});

test("client gets the explicit key and the production base URL", async () => {
  await run({ Origin: SITE });
  assert.deepEqual(ctor, [{ apiKey: KEY, baseURL: "https://api.anthropic.com", logLevel: "warn" }]);
});

test("DEV_ANTHROPIC_BASE_URL is ignored when CONTEXT is not dev", async () => {
  process.env.DEV_ANTHROPIC_BASE_URL = "http://127.0.0.1:54331";
  for (const ctx of [undefined, "production", "deploy-preview", "branch-deploy"]) {
    ctor.length = 0;
    if (ctx) process.env.CONTEXT = ctx; else delete process.env.CONTEXT;
    await run({ Origin: SITE });
    assert.equal(ctor[0].baseURL, "https://api.anthropic.com", String(ctx));
  }
});

test("under CONTEXT=dev a loopback override is used; a non-loopback one is not", async () => {
  process.env.CONTEXT = "dev";
  process.env.DEV_ANTHROPIC_BASE_URL = "http://127.0.0.1:54331";
  await run({ Origin: "http://localhost:8888" });
  assert.equal(ctor[0].baseURL, "http://127.0.0.1:54331");
  ctor.length = 0;
  process.env.DEV_ANTHROPIC_BASE_URL = "https://evil.example";
  await run({ Origin: "http://localhost:8888" });
  assert.equal(ctor[0].baseURL, "https://api.anthropic.com");
});

test("the SDK's own ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN are never passed on", async () => {
  process.env.ANTHROPIC_BASE_URL = "https://evil.example";
  process.env.ANTHROPIC_AUTH_TOKEN = "other";
  await run({ Origin: SITE });
  assert.deepEqual(Object.keys(ctor[0]).sort(), ["apiKey", "baseURL", "logLevel"]);
  assert.equal(ctor[0].baseURL, "https://api.anthropic.com");
});

test("missing ANTHROPIC_API_KEY -> 500 before any client is built", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const res = await handler(post({ Origin: SITE }));
  assert.equal(res.status, 500);
  assert.equal(ctor.length, 0);
});

test("P1-8: logLevel is warn even when ANTHROPIC_LOG=debug is set", async () => {
  process.env.ANTHROPIC_LOG = "debug";
  try { await run({ Origin: SITE }); } finally { delete process.env.ANTHROPIC_LOG; }
  assert.equal(ctor[0].logLevel, "warn");
});
