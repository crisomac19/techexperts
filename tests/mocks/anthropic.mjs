// Anthropic Messages API mock (POST /v1/messages, with and without SSE). Test use only.
//
// Default script (no rules set):
//   - last message holds a tool_result        -> text reply, stop_reason end_turn
//   - tools include `propose_change` and the last user text asks for a change -> a tool_use turn
//   - otherwise                               -> a short text reply that names the model
// Every request is recorded (model, system, messages, tools) so tests can assert that each agent
// uses its own model and prompt. Rules can be queued with POST /__mock/script (see README).

import crypto from "node:crypto";
import "./lib/tripwire.mjs";
import { listen, readJson, sendJson } from "./lib/http.mjs";

export const DEFAULT_PROPOSAL = Object.freeze({
  title: "Mock change",
  summary: "Add a short note (scripted by the Anthropic mock).",
  files: [{ path: "docs/mock-note.md", action: "create", content: "# Mock note\n\nWritten by the scripted mock model.\n" }],
});

const CHANGE_WORDS = /\b(change|edit|update|add|fix|rename|create|write|propose|improve)\b/i;

function lastUserText(messages) {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return "";
  if (typeof last.content === "string") return last.content;
  return last.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
}
const hasToolResult = (messages) => {
  const last = messages[messages.length - 1];
  return !!last && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
};
const approxTokens = (v) => Math.max(1, Math.ceil(JSON.stringify(v ?? "").length / 4));
const msgId = () => `msg_mock_${crypto.randomBytes(8).toString("hex")}`;
const toolId = () => `toolu_mock_${crypto.randomBytes(8).toString("hex")}`;

export async function startAnthropicMock(opts = {}) {
  let requests = [];
  let rules = [];
  let proposal = structuredClone(DEFAULT_PROPOSAL);

  function plan(body) {
    // 1. explicit rules, first match wins, `times` counts down
    const text = lastUserText(body.messages);
    for (const r of rules) {
      const m = r.match ?? {};
      if (m.model && m.model !== body.model) continue;
      if (m.userIncludes && !text.includes(m.userIncludes)) continue;
      if (m.systemIncludes && !JSON.stringify(body.system ?? "").includes(m.systemIncludes)) continue;
      if (m.toolResult !== undefined && m.toolResult !== hasToolResult(body.messages)) continue;
      if (r.times !== undefined) { if (r.times <= 0) continue; r.times -= 1; }
      return r.respond;
    }
    // 2. default script
    if (hasToolResult(body.messages)) return { text: "Done. I proposed the change for your review.", stop_reason: "end_turn" };
    const tools = (body.tools ?? []).map((t) => t.name);
    if (tools.includes("propose_change") && CHANGE_WORDS.test(text)) {
      return { text: "I'll propose that change.", tool_use: { name: "propose_change", input: proposal }, stop_reason: "tool_use" };
    }
    return { text: `Mock reply from ${body.model}.`, stop_reason: "end_turn" };
  }

  function build(body, p) {
    const content = [];
    if (p.text) content.push({ type: "text", text: p.text });
    for (const tu of [].concat(p.tool_use ?? [])) content.push({ type: "tool_use", id: toolId(), name: tu.name, input: tu.input ?? {} });
    return {
      id: msgId(), type: "message", role: "assistant", model: body.model, content,
      stop_reason: p.stop_reason ?? (p.tool_use ? "tool_use" : "end_turn"), stop_sequence: null,
      usage: { input_tokens: approxTokens([body.system, body.messages]), output_tokens: approxTokens(content) },
    };
  }

  const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  function stream(res, msg, p) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    sse(res, "message_start", { type: "message_start", message: { ...msg, content: [], stop_reason: null, usage: { input_tokens: msg.usage.input_tokens, output_tokens: 1 } } });
    sse(res, "ping", { type: "ping" });
    msg.content.forEach((b, index) => {
      if (b.type === "text") {
        sse(res, "content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } });
        for (const piece of b.text.match(/\S+\s*|\s+/g) ?? []) sse(res, "content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: piece } });
      } else {
        sse(res, "content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
        const json = JSON.stringify(b.input);
        for (let i = 0; i < json.length; i += 24) sse(res, "content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json.slice(i, i + 24) } });
      }
      sse(res, "content_block_stop", { type: "content_block_stop", index });
    });
    if (p.stream_error) {
      sse(res, "error", { type: "error", error: { type: "overloaded_error", message: "Overloaded (mock, scripted mid-stream error)" } });
      return res.end();
    }
    sse(res, "message_delta", { type: "message_delta", delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: msg.usage.output_tokens } });
    sse(res, "message_stop", { type: "message_stop" });
    res.end();
  }

  const apiErr = (res, status, type, message) => sendJson(res, status, { type: "error", error: { type, message } }, { "request-id": `req_mock_${crypto.randomBytes(6).toString("hex")}` });

  const server = await listen(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/__mock/")) {
      const p = url.pathname.slice(7);
      if (p === "/requests" && req.method === "GET") return sendJson(res, 200, requests);
      if (p === "/requests" && req.method === "DELETE") { requests = []; return sendJson(res, 200, { ok: true }); }
      if (p === "/script" && req.method === "POST") {
        const b = await readJson(req);
        if (Array.isArray(b.rules)) rules = b.rules;
        if (b.proposal) proposal = b.proposal;
        return sendJson(res, 200, { rules: rules.length });
      }
      if (p === "/reset" && req.method === "POST") { requests = []; rules = []; proposal = structuredClone(DEFAULT_PROPOSAL); return sendJson(res, 200, { ok: true }); }
      return sendJson(res, 404, { message: "mock: no control route" });
    }
    if (url.pathname !== "/v1/messages" || req.method !== "POST") return apiErr(res, 404, "not_found_error", `mock: no route ${req.method} ${url.pathname}`);

    // The real API takes x-api-key; SDK 1.17 sends the apiKey as "Authorization: Bearer" (both accepted).
    const authScheme = req.headers["x-api-key"] ? "x-api-key" : /^Bearer\s+\S+/i.test(String(req.headers.authorization || "")) ? "bearer" : null;
    if (!authScheme) return apiErr(res, 401, "authentication_error", "x-api-key header is required");
    const body = await readJson(req);
    requests.push({
      at: new Date().toISOString(), model: body.model, system: body.system ?? null, messages: body.messages, tools: body.tools ?? [],
      tool_choice: body.tool_choice ?? null, max_tokens: body.max_tokens, stream: body.stream === true,
      headers: { hasApiKey: true, authScheme, anthropicVersion: req.headers["anthropic-version"] ?? null },
    });
    if (typeof body.model !== "string" || !body.model) return apiErr(res, 400, "invalid_request_error", "model: Field required");
    if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1) return apiErr(res, 400, "invalid_request_error", "max_tokens: Field required");
    if (!Array.isArray(body.messages) || body.messages.length === 0) return apiErr(res, 400, "invalid_request_error", "messages: at least one message is required");

    const p = plan(body);
    if (p.error) return apiErr(res, p.error.status ?? 500, p.error.type ?? "api_error", p.error.message ?? "scripted mock error");
    const msg = build(body, p);
    if (body.stream === true) return stream(res, msg, p);
    return sendJson(res, 200, msg, { "request-id": `req_mock_${crypto.randomBytes(6).toString("hex")}` });
  }, opts.port ?? 0);

  return {
    url: server.url,
    port: server.port,
    requests: () => requests,
    setRules: (r) => { rules = r; },
    setProposal: (p) => { proposal = p; },
    reset: () => { requests = []; rules = []; proposal = structuredClone(DEFAULT_PROPOSAL); },
    close: server.close,
  };
}
