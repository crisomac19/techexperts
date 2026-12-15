// tim.mjs builds its client through the shared factory and sends the pinned request parameters (ADR 0008 section 4). SDK mocked; no network.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startMockSupabase } from "../auth/helpers/mock-supabase.mjs";

const KEY = ["sk", "ant", "test", "DUMMY"].join("-");
const ctor = [];
const calls = [];
class FakeAnthropic {
  static RateLimitError = class extends Error {};
  static AuthenticationError = class extends Error {};
  static PermissionDeniedError = class extends Error {};
  static APIError = class extends Error {};
  constructor(opts) {
    ctor.push(opts);
    const stream = (params, options) => { calls.push({ params, options }); return {
      async *[Symbol.asyncIterator]() { yield { type: "content_block_delta", delta: { type: "text_delta", text: "LEVEL: diy\nok" } }; },
      finalMessage: async () => ({ stop_reason: "end_turn", content: [], usage: {} }),
    }; };
    this.messages = { stream };
    this.beta = { messages: { stream: () => { throw new Error("tim must not use the beta endpoint or the fallback beta"); } } };
  }
}
mock.module("@anthropic-ai/sdk", { defaultExport: FakeAnthropic });
const { default: tim } = await import("../../netlify/functions/tim.mjs");
const { createAnthropicClient } = await import("../../netlify/lib/anthropic-client.mjs");
const { TIM_SYSTEM_PROMPT, SUGGEST_VIDEO_SEARCH_TOOL } = await import("../../netlify/lib/tim-prompt.mjs");

const SITE = "https://hearthlist.example";
const UID = "11111111-1111-4111-8111-111111111111";
const sb = await startMockSupabase({ roles: { [UID]: "user" } });
after(() => sb.close());
let realFetch;
beforeEach(() => {
  ctor.length = 0; calls.length = 0;
  for (const k of ["CONTEXT", "DEV_ANTHROPIC_BASE_URL", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ASK_TIM_MODEL"]) delete process.env[k];
  Object.assign(process.env, { URL: SITE, CONTEXT: "dev", SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_testkey123", ANTHROPIC_API_KEY: KEY, ASK_TIM_ENABLED: "true" });
  realFetch ??= globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    if (url.origin === sb.url && url.pathname === "/rest/v1/rpc/ask_tim_begin") return new Response(JSON.stringify({ ok: true, job: null }), { status: 200, headers: { "content-type": "application/json" } });
    return realFetch(input, init);
  };
});
const run = async () => { const res = await tim(new Request(`${SITE}/api/tim`, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE, "Sec-Fetch-Site": "same-origin", Authorization: `Bearer ${sb.mint({ sub: UID, exp: Math.floor(Date.now() / 1000) + 3600 })}` }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) })); await res.text(); return res; };

test("the client gets the explicit key, the production base URL, logLevel warn and maxRetries 0 (and nothing else)", async () => {
  await run();
  assert.deepEqual(ctor, [{ apiKey: KEY, baseURL: "https://api.anthropic.com", logLevel: "warn", maxRetries: 0 }]);
  process.env.ANTHROPIC_BASE_URL = "https://evil.example"; process.env.ANTHROPIC_AUTH_TOKEN = "x"; process.env.ANTHROPIC_LOG = "debug";
  ctor.length = 0; await run();
  assert.deepEqual(Object.keys(ctor[0]).sort(), ["apiKey", "baseURL", "logLevel", "maxRetries"]);
  assert.equal(ctor[0].baseURL, "https://api.anthropic.com");
  assert.equal(ctor[0].logLevel, "warn");
  delete process.env.ANTHROPIC_LOG;
});

test("the dev override works only under CONTEXT=dev on loopback", async () => {
  process.env.DEV_ANTHROPIC_BASE_URL = "http://127.0.0.1:54331";
  await run(); assert.equal(ctor[0].baseURL, "http://127.0.0.1:54331");
  ctor.length = 0; process.env.DEV_ANTHROPIC_BASE_URL = "https://evil.example";
  await run(); assert.equal(ctor[0].baseURL, "https://api.anthropic.com");
});

test("the factory adds maxRetries only when asked, so chat keeps the SDK default", () => {
  assert.deepEqual(Object.keys(createAnthropicClient()).length >= 0, true);
  assert.deepEqual(ctor.at(-1), { apiKey: KEY, baseURL: "https://api.anthropic.com", logLevel: "warn" });
  createAnthropicClient({ maxRetries: 0 });
  assert.equal(ctor.at(-1).maxRetries, 0);
});

test("pinned request parameters: sonnet, cached system, max_tokens 1024, effort low, one strict tool, no fallbacks, no beta", async () => {
  await run();
  const { params, options } = calls[0];
  assert.deepEqual(Object.keys(params).sort(), ["cache_control", "max_tokens", "messages", "model", "output_config", "system", "tool_choice", "tools"]);
  assert.equal(params.model, "claude-sonnet-5-5");
  assert.equal(params.max_tokens, 1024);
  assert.deepEqual(params.output_config, { effort: "low" });
  assert.deepEqual(params.cache_control, { type: "ephemeral" });
  assert.equal(params.system, TIM_SYSTEM_PROMPT);
  assert.deepEqual(params.tools, [SUGGEST_VIDEO_SEARCH_TOOL]);
  assert.equal(params.tools[0].strict, true);
  assert.deepEqual(params.tool_choice, { type: "auto" });
  assert.ok(!("fallbacks" in params) && !("betas" in params));
  assert.ok(options.signal instanceof AbortSignal, "the deadline signal is passed");
});

test("the tool schema has no length keywords (strict schemas refuse them): the server checks the phrase", () => {
  const schema = JSON.stringify(SUGGEST_VIDEO_SEARCH_TOOL.input_schema);
  for (const kw of ["minLength", "maxLength", "minimum", "maximum", "pattern", "minItems", "maxItems"]) assert.ok(!schema.includes(`"${kw}"`), kw);
  assert.equal(SUGGEST_VIDEO_SEARCH_TOOL.input_schema.additionalProperties, false);
});

test("static: tim.mjs and chat.mjs build no client themselves; the factory is the only place", () => {
  for (const f of ["netlify/functions/tim.mjs", "netlify/functions/chat.mjs"]) assert.ok(!/new\s+Anthropic\s*\(/.test(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")), f);
  assert.ok(/createAnthropicClient/.test(readFileSync(new URL("../../netlify/functions/tim.mjs", import.meta.url), "utf8")));
  const src = readFileSync(new URL("../../netlify/functions/tim.mjs", import.meta.url), "utf8") + readFileSync(new URL("../../netlify/lib/tim-common.mjs", import.meta.url), "utf8");
  assert.ok(!/service_role|sb_secret_|SUPABASE_SECRET|ANTHROPIC_BASE_URL|ANTHROPIC_AUTH_TOKEN|localStorage/.test(src.replace(/\/\/.*$/gm, "")));
});
