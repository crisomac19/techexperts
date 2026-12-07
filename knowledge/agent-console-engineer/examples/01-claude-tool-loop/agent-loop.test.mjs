// Runs the loop with the real @anthropic-ai/sdk against a local mock of POST /v1/messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { runAgent } from "./agent-loop.mjs";

function mockClaude(script) {
  const requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ path: req.url, headers: req.headers, body: JSON.parse(body) });
      const reply = script[requests.length - 1];
      res.writeHead(200, { "content-type": "application/json", "request-id": `req_${requests.length}` });
      res.end(JSON.stringify({ id: `msg_${requests.length}`, type: "message", role: "assistant", model: "claude-opus-5-5",
        stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 }, ...reply }));
    });
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, requests })));
}

const allowed = (p) => /^site\/app\/[\w./-]+$/.test(p) && !p.includes("..");

test("read -> blocked path -> propose -> end_turn", async () => {
  const { server, requests } = await mockClaude([
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "read_file", input: { path: "site/app/index.html" } }] },
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_2", name: "read_file", input: { path: ".env" } }] },
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_3", name: "propose_change",
      input: { message: "Fix heading", files: [{ path: "site/app/index.html", content: "<h1>Your jobs</h1>" }] } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Proposed one change." }] },
  ]);
  try {
    const client = new Anthropic({ apiKey: "sk-ant-test-not-real", baseURL: `http://127.0.0.1:${server.address().port}`, maxRetries: 0 });
    const out = await runAgent({ client, task: "Fix the heading", isAllowed: allowed, readFile: async () => "<h1>Jobs</h1>" });

    assert.equal(out.stopReason, "end_turn");
    assert.equal(out.turns, 4);
    assert.deepEqual(out.proposal.files.map((f) => f.path), ["site/app/index.html"]);

    assert.equal(requests[0].path, "/v1/messages");
    assert.equal(requests[0].body.model, "claude-opus-5-5");
    assert.ok(requests[0].headers["anthropic-version"], "SDK sends anthropic-version");
    // SDK 1.17 sends the key as "Authorization: Bearer"; the curl examples in the docs use "x-api-key".
    const h = requests[0].headers;
    assert.ok(h.authorization === "Bearer sk-ant-test-not-real" || h["x-api-key"] === "sk-ant-test-not-real");

    const second = requests[1].body.messages.at(-1).content[0];
    assert.deepEqual(second, { type: "tool_result", tool_use_id: "tu_1", content: "<h1>Jobs</h1>" });
    const blocked = requests[2].body.messages.at(-1).content[0];
    assert.equal(blocked.is_error, true);
    assert.match(blocked.content, /Path not allowed: \.env/);
  } finally {
    server.close();
  }
});

test("stops at maxTurns if the model keeps calling tools", async () => {
  const loop = { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu", name: "read_file", input: { path: "site/app/a.js" } }] };
  const { server } = await mockClaude(Array(5).fill(loop));
  try {
    const client = new Anthropic({ apiKey: "x", baseURL: `http://127.0.0.1:${server.address().port}`, maxRetries: 0 });
    const out = await runAgent({ client, task: "t", isAllowed: allowed, readFile: async () => "", maxTurns: 3 });
    assert.equal(out.stopReason, "max_turns");
    assert.equal(out.proposal, null);
  } finally {
    server.close();
  }
});
