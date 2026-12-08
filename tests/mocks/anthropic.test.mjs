// Self-tests: the Anthropic mock driven by the REAL @anthropic-ai/sdk with an explicit baseURL.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { startAnthropicMock, DEFAULT_PROPOSAL } from "./anthropic.mjs";

let mock, client;
const dummyKey = `mock-anthropic-${Math.random().toString(36).slice(2)}`;
const PROPOSE = { name: "propose_change", description: "Propose a change", input_schema: { type: "object", properties: { title: { type: "string" }, summary: { type: "string" }, files: { type: "array" } }, required: ["title", "summary", "files"] } };

before(async () => { mock = await startAnthropicMock(); client = new Anthropic({ apiKey: dummyKey, baseURL: mock.url, maxRetries: 0 }); });
after(async () => { await mock.close(); });
beforeEach(() => mock.reset());

test("a plain chat turn returns a text message that names the model", async () => {
  const m = await client.messages.create({ model: "claude-sonnet-5-5", max_tokens: 64, messages: [{ role: "user", content: "hello" }] });
  assert.equal(m.stop_reason, "end_turn");
  assert.equal(m.content[0].type, "text");
  assert.match(m.content[0].text, /claude-sonnet-5-5/);
  assert.equal(m.model, "claude-sonnet-5-5");
});

test("asking for a change makes the model call propose_change with a small file edit", async () => {
  const m = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 256, tools: [PROPOSE], messages: [{ role: "user", content: "Please add a note to the docs" }] });
  assert.equal(m.stop_reason, "tool_use");
  const tu = m.content.find((b) => b.type === "tool_use");
  assert.equal(tu.name, "propose_change");
  assert.deepEqual(tu.input, DEFAULT_PROPOSAL);
  assert.equal(tu.input.files.length, 1);
});

test("the tool-use loop ends after a tool_result", async () => {
  const first = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 256, tools: [PROPOSE], messages: [{ role: "user", content: "add a note" }] });
  const tu = first.content.find((b) => b.type === "tool_use");
  const second = await client.messages.create({
    model: "claude-opus-5-5", max_tokens: 256, tools: [PROPOSE],
    messages: [{ role: "user", content: "add a note" }, { role: "assistant", content: first.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: tu.id, content: "proposal p1 stored" }] }],
  });
  assert.equal(second.stop_reason, "end_turn");
  assert.equal(second.content.some((b) => b.type === "tool_use"), false);
});

test("a question without a change request gets no tool call even when tools are offered", async () => {
  const m = await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 64, tools: [PROPOSE], messages: [{ role: "user", content: "What is your job?" }] });
  assert.equal(m.stop_reason, "end_turn");
});

test("streaming: text deltas add up to the same text and finalMessage matches", async () => {
  const s = client.messages.stream({ model: "claude-sonnet-5-5", max_tokens: 64, messages: [{ role: "user", content: "hi there" }] });
  const deltas = [];
  s.on("text", (t) => deltas.push(t));
  const final = await s.finalMessage();
  assert.ok(deltas.length > 1, "more than one delta");
  assert.equal(deltas.join(""), final.content[0].text);
  assert.equal(final.stop_reason, "end_turn");
});

test("streaming: a tool_use turn streams its JSON input and the SDK reassembles it", async () => {
  const s = client.messages.stream({ model: "claude-opus-5-5", max_tokens: 256, tools: [PROPOSE], messages: [{ role: "user", content: "update the docs" }] });
  const final = await s.finalMessage();
  assert.equal(final.stop_reason, "tool_use");
  assert.deepEqual(final.content.find((b) => b.type === "tool_use").input, DEFAULT_PROPOSAL);
});

test("requests are recorded with model, system and tools, so tests can assert each agent's own model and prompt", async () => {
  await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 16, system: "You are Nico.", messages: [{ role: "user", content: "x" }] });
  await client.messages.create({ model: "claude-fable-5-2", max_tokens: 16, system: [{ type: "text", text: "You are Ines." }], messages: [{ role: "user", content: "y" }], tools: [PROPOSE] });
  const r = mock.requests();
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].model, r[1].model], ["claude-haiku-5-5", "claude-fable-5-2"]);
  assert.equal(r[0].system, "You are Nico.");
  assert.equal(r[1].system[0].text, "You are Ines.");
  assert.deepEqual(r[1].tools.map((t) => t.name), ["propose_change"]);
  assert.equal(r[0].headers.hasApiKey, true);
  assert.equal(JSON.stringify(r).includes(dummyKey), false, "the key value is never recorded");
});

test("a request with no x-api-key and no bearer key is a 401 authentication_error", async () => {
  const r = await fetch(`${mock.url}/v1/messages`, { method: "POST", body: JSON.stringify({ model: "m", max_tokens: 1, messages: [{ role: "user", content: "x" }] }), headers: { "content-type": "application/json" } });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error.type, "authentication_error");
});

test("malformed requests are 400 invalid_request_error (so a bad call from our code is caught)", async () => {
  await assert.rejects(client.messages.create({ model: "claude-opus-5-5", max_tokens: 16, messages: [] }), (e) => e.status === 400 && e instanceof Anthropic.BadRequestError);
});

test("scripted rules: provider errors map to SDK error classes, and a rule can match on model", async () => {
  mock.setRules([
    { match: { model: "claude-haiku-5-5" }, respond: { error: { status: 429, type: "rate_limit_error", message: "slow down" } } },
    { match: { userIncludes: "boom" }, respond: { error: { status: 500, type: "api_error", message: "boom" } }, times: 1 },
  ]);
  await assert.rejects(client.messages.create({ model: "claude-haiku-5-5", max_tokens: 8, messages: [{ role: "user", content: "x" }] }), Anthropic.RateLimitError);
  await assert.rejects(client.messages.create({ model: "claude-opus-5-5", max_tokens: 8, messages: [{ role: "user", content: "boom" }] }), Anthropic.InternalServerError);
  const ok = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 8, messages: [{ role: "user", content: "boom" }] });
  assert.equal(ok.stop_reason, "end_turn", "times: 1 used up");
});

test("scripted proposal override and a mid-stream error", async () => {
  mock.setProposal({ title: "T", summary: "S", files: [{ path: "../netlify.toml", action: "update", content: "x" }] });
  const m = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 64, tools: [PROPOSE], messages: [{ role: "user", content: "change it" }] });
  assert.equal(m.content.find((b) => b.type === "tool_use").input.files[0].path, "../netlify.toml");
  mock.setRules([{ match: {}, respond: { text: "partial", stream_error: true } }]);
  await assert.rejects(client.messages.stream({ model: "claude-opus-5-5", max_tokens: 8, messages: [{ role: "user", content: "x" }] }).finalMessage());
});
