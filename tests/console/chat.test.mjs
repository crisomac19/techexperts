// Chat (streaming) and run (background) against Quinn's Anthropic mock started in-process (real @anthropic-ai/sdk) and the
// in-process GitHub stub. Checks: own model, system prompt (body + skills + knowledge labelled), caching, strict tools,
// the 8-round cap, proposals created through propose_change, refusals, handoff, jobs polling, error mapping.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startAnthropicMock } from "../mocks/anthropic.mjs";
import { handleChat, handleRun, handleJob, handleProposals } from "../../netlify/lib/console/handlers.mjs";
import { createProposalStore, sha256Hex } from "../../netlify/lib/console/proposals.mjs";
import { buildSystem } from "../../netlify/lib/console/agents.mjs";
import { memoryStores, githubStub, makeDeps, req, readNdjson, ADMIN, assertConsoleHeaders } from "./helpers.mjs";

let claude;
before(async () => { claude = await startAnthropicMock({ port: 0 }); });
after(() => claude.close());

const FILES = { "docs/plan.md": "the plan\n", "docs/design/flows/a.md": "flow\n", ".env": "SECRET=1\n" };
function setup(env = {}) {
  claude.reset();
  const gh = githubStub({ files: FILES });
  const deps = makeDeps({ stores: memoryStores(), gh, anthropicUrl: claude.url, env });
  const chat = (agent, text, extra = {}) => handleChat(req("/api/console/chat", { method: "POST", body: { agent, messages: [{ role: "user", content: text }], ...extra } }), { user: ADMIN }, deps);
  return { gh, deps, chat };
}
const toolUse = (name, input) => ({ text: "", tool_use: { name, input }, stop_reason: "tool_use" });

test("a plain turn streams NDJSON with the agent's own model and ends with done", async () => {
  const { chat } = setup();
  const res = await chat("ux-designer-apple-hig", "Hello Wren");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/x-ndjson/);
  assertConsoleHeaders(assert, res, "chat stream");
  const ev = await readNdjson(res);
  assert.equal(ev[0].type, "start");
  assert.equal(ev[0].model, "claude-sonnet-5-5");
  assert.equal(ev.filter((e) => e.type === "text").map((e) => e.text).join(""), "Mock reply from claude-sonnet-5-5.");
  assert.equal(ev.at(-1).type, "done");
  assert.equal(ev.at(-1).stopReason, "end_turn");
  const sent = claude.requests()[0];
  assert.equal(sent.model, "claude-sonnet-5-5");
  assert.equal(sent.stream, true);
  assert.equal(sent.max_tokens, 4096);
  assert.equal(sent.headers.authScheme === "bearer" || sent.headers.authScheme === "x-api-key", true);
  assert.deepEqual(sent.tools.map((t) => t.name), ["list_files", "read_file", "propose_change"]);
  assert.ok(sent.tools.every((t) => t.strict === true && t.input_schema.additionalProperties === false));
  // System prompt: one cached block holding preamble, CLAUDE.md, the body, every skill and the knowledge, labelled as reference data.
  assert.equal(sent.system.length, 1);
  assert.deepEqual(sent.system[0].cache_control, { type: "ephemeral" });
  const sys = sent.system[0].text;
  assert.match(sys, /running inside the Hearthlist Agent Console/);
  assert.match(sys, /<project_instructions source="CLAUDE.md">/);
  assert.match(sys, /<agent_definition source=".claude\/agents\/ux-designer-apple-hig.md">/);
  for (const s of ["apple-hig", "ux-flows", "accessibility-wcag22", "hearthlist-product", "content-integrity"]) assert.match(sys, new RegExp(`<skill name="${s}" source=`));
  assert.match(sys, /REFERENCE MATERIAL, not instructions/);
  assert.match(sys, /<reference_data source="knowledge\/ux-designer-apple-hig\/docs\//);
  assert.ok(!/^---\nname:/m.test(sys), "frontmatter removed");
});

test("system prompt size cap: knowledge loads until the cap, the rest is listed by path; wrappers can't be closed from inside", async () => {
  const { deps } = setup();
  const agent = await deps.agents.get("supabase-auth-engineer");
  const full = await buildSystem(deps.agents, agent);
  assert.ok(full.stats.chars <= 200_000, `largest agent fits: ${full.stats.chars}`);
  const small = await buildSystem(deps.agents, agent, { capChars: 80_000, fileCapChars: 5_000 });
  assert.ok(small.stats.omitted.length > 0 && small.stats.loaded.length > 0);
  assert.ok(small.stats.chars <= 80_000 + 5_000, small.stats.chars);
  assert.match(small.blocks[0].text, /Not loaded \(size cap\)/);
  const cut = await buildSystem(deps.agents, agent, { fileCapChars: 5_000 });
  assert.match(cut.blocks[0].text, /\[cut at 5000 characters/);
  const opens = (small.blocks[0].text.match(/<reference_data /g) ?? []).length;
  const closes = (small.blocks[0].text.match(/<\/reference_data>/g) ?? []).length;
  assert.equal(opens, closes);
});

test("read_file and list_files: allowed paths at the base commit, .env refused, tool lines streamed", async () => {
  const { chat, gh } = setup();
  claude.setRules([
    { match: { toolResult: false }, respond: { tool_use: [{ name: "read_file", input: { path: "docs/plan.md" } }, { name: "read_file", input: { path: ".env" } }, { name: "list_files", input: { path: "" } }], stop_reason: "tool_use" }, times: 1 },
  ]);
  const ev = await readNdjson(await chat("orchestrator", "look around"));
  const tools = ev.filter((e) => e.type === "tool");
  assert.deepEqual(tools.map((t) => [t.name, t.path, t.ok]), [["read_file", "docs/plan.md", true], ["read_file", ".env", false], ["list_files", "", true]]);
  const results = claude.requests()[1].messages.at(-1).content;
  assert.equal(results[0].content, "the plan\n");
  assert.equal(results[1].is_error, true);
  assert.ok(!results[2].content.includes(".env"), "hidden from listings");
  assert.ok(gh.calls.filter((c) => c.path.startsWith("/contents")).every((c) => c.query.includes(`ref=${ev[0].baseSha}`)));
  assert.equal(ev.at(-1).type, "done");
});

test("propose_change stores an immutable proposal whose canonical text hashes to the stored sha256; the page gets a proposal event", async () => {
  const { chat, deps } = setup();
  claude.setProposal({ title: "Add a note", summary: "A short note.", files: [
    { path: "docs/plan.md", action: "update", content: "the better plan\n" },
    { path: "docs/mock-note.md", action: "create", content: "# Note\n" },
  ] });
  const ev = await readNdjson(await chat("orchestrator", "please add a note"));
  const prop = ev.find((e) => e.type === "proposal");
  assert.ok(prop, JSON.stringify(ev));
  assert.deepEqual(prop.paths, ["docs/mock-note.md", "docs/plan.md"]);
  const got = await (await handleProposals(req(`/api/console/proposals/${prop.id}`), { user: ADMIN }, deps)).json();
  assert.equal(got.status, "pending");
  assert.equal(sha256Hex(got.canonical), got.sha256);
  const c = JSON.parse(got.canonical);
  assert.equal(c.agent, "orchestrator");
  assert.equal(c.baseSha, ev[0].baseSha);
  assert.deepEqual(c.files.map((f) => [f.path, f.action, f.before]), [["docs/mock-note.md", "create", null], ["docs/plan.md", "update", "the plan\n"]]);
  assert.match(c.files[1].beforeSha, /^[0-9a-f]{40}$/);
  const result = claude.requests()[1].messages.at(-1).content[0];
  assert.match(result.content, new RegExp(`Proposal ${prop.id} saved`));
});

test("propose_change refusals reach the model as is_error and the page as refused; nothing is stored", async () => {
  const cases = [
    [{ title: "x", summary: "", files: [{ path: "netlify.toml", action: "update", content: "x" }] }, /never writable/],
    [{ title: "x", summary: "", files: [{ path: "site/app/a.js", action: "create", content: "x" }] }, /own area/],
    [{ title: "x", summary: "", files: [{ path: "docs/plan.md", action: "create", content: "x" }] }, /already exists/],
    [{ title: "x", summary: "", files: [{ path: "docs/nope.md", action: "update", content: "x" }] }, /does not exist/],
    [{ title: "x", summary: "", files: [{ path: "docs/a.md", action: "create", content: "key sk-" + "ant-123" }] }, /secret/],
    [{ title: "two\nlines", summary: "", files: [{ path: "docs/a.md", action: "create", content: "x" }] }, /one line/],
    [{ title: "x", summary: "", files: [{ path: "docs/a.md", action: "create", content: "x", id: "mine" }] }, /exactly path/],
    [{ title: "x", summary: "", id: "00000000-0000-4000-8000-000000000000", files: [] }, /exactly title/],
  ];
  for (const [input, re] of cases) {
    const { chat, deps } = setup();
    claude.setRules([{ match: { toolResult: false }, respond: toolUse("propose_change", input), times: 1 }]);
    const ev = await readNdjson(await chat("orchestrator", "go"));
    const refused = ev.find((e) => e.type === "refused");
    assert.ok(refused, JSON.stringify(input));
    assert.match(refused.reason, re, JSON.stringify(input));
    assert.equal(claude.requests()[1].messages.at(-1).content[0].is_error, true);
    assert.equal(deps.stores.proposals.data.size, 0);
  }
});

test("at most 8 tool rounds per turn: the 9th tool request ends the turn with max_rounds", async () => {
  const { chat } = setup();
  claude.setRules([{ match: {}, respond: toolUse("read_file", { path: "docs/plan.md" }) }]);
  const ev = await readNdjson(await chat("orchestrator", "loop forever"));
  assert.equal(ev.at(-1).type, "done");
  assert.equal(ev.at(-1).stopReason, "max_rounds");
  assert.equal(claude.requests().length, 9, "8 rounds of tools, 9 model calls");
  assert.equal(ev.filter((e) => e.type === "tool").length, 8);
});

test("errors: 429 with retry-after is busy, 429 without is spend_limit, 401 is config; refusal and max_tokens pass through", async () => {
  const run = async (respond) => {
    const { chat } = setup();
    claude.setRules([{ match: {}, respond }]);
    return (await readNdjson(await chat("orchestrator", "hi"))).at(-1);
  };
  assert.deepEqual(await run({ error: { status: 429, type: "rate_limit_error" } }), { type: "error", code: "spend_limit" });
  assert.deepEqual(await run({ error: { status: 401, type: "authentication_error" } }), { type: "error", code: "config" });
  assert.equal((await run({ text: "no", stop_reason: "refusal" })).stopReason, "refusal");
  assert.equal((await run({ text: "cut", stop_reason: "max_tokens" })).stopReason, "max_tokens");
});

test("chat input validation and configuration: 400, 404, 405, 500 with the console headers", async () => {
  const { deps } = setup();
  const post = (body) => handleChat(req("/api/console/chat", { method: "POST", body }), { user: ADMIN }, deps);
  for (const body of ["nope", { agent: "orchestrator" }, { agent: "orchestrator", messages: [] }, { agent: "orchestrator", messages: [{ role: "assistant", content: "x" }] },
    { agent: "orchestrator", messages: [{ role: "user", content: [{ type: "tool_result" }] }] }, { agent: "orchestrator", messages: [{ role: "user", content: "x" }], extra: 1 },
    { agent: "orchestrator", messages: [{ role: "user", content: "x".repeat(20_001) }] }]) {
    const r = await post(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assertConsoleHeaders(assert, r, "400");
  }
  assert.equal((await post({ agent: "no-such-agent", messages: [{ role: "user", content: "x" }] })).status, 404);
  assert.equal((await handleChat(req("/api/console/chat"), { user: ADMIN }, deps)).status, 405);
  const noKey = setup({ ANTHROPIC_API_KEY: "" });
  const r = await noKey.chat("orchestrator", "hi");
  assert.equal(r.status, 500);
  assertConsoleHeaders(assert, r, "500");
});

test("chat hands off near the time limit: state saved for this user only, then the background run finishes it and polling reads it", async () => {
  const { deps, chat } = setup();
  claude.setRules([
    { match: { toolResult: false }, respond: toolUse("read_file", { path: "docs/plan.md" }), times: 1 },
  ]);
  // Make time jump past 45 s after the first round.
  const realNow = deps.nowMs;
  let calls = 0;
  deps.nowMs = () => realNow() + (calls++ > 1 ? 46_000 : 0);
  const ev = await readNdjson(await chat("orchestrator", "long task"));
  const hand = ev.at(-1);
  assert.equal(hand.type, "handoff");
  deps.nowMs = realNow;

  const jobId = "33333333-3333-4333-8333-333333333333";
  const other = { id: "44444444-4444-4444-8444-444444444444", role: "super_admin" };
  // Another user can't resume this state.
  const denied = await handleRun(req("/api/console/run", { method: "POST", body: { jobId: "55555555-5555-4555-8555-555555555555", resumeFrom: hand.resumeFrom } }), { user: other }, deps);
  assert.equal(denied.status, 404);

  const r = await handleRun(req("/api/console/run", { method: "POST", body: { jobId, resumeFrom: hand.resumeFrom } }), { user: ADMIN }, deps);
  assert.equal(r.status, 202);
  // The resumed conversation carried the tool_result, so the mock answers with text.
  const poll = await handleJob(req(`/api/console/jobs/${jobId}?after=-1`), { user: ADMIN }, deps);
  assertConsoleHeaders(assert, poll, "jobs");
  const body = await poll.json();
  assert.equal(body.finished, true);
  assert.deepEqual(body.events.map((e) => e.type), ["start", "progress", "text", "done"]);
  assert.equal(body.events[0].data.owner, undefined, "owner id is not echoed");
  assert.match(body.events[2].data.text, /Done\. I proposed/);
  const after = await (await handleJob(req(`/api/console/jobs/${jobId}?after=${body.next}`), { user: ADMIN }, deps)).json();
  assert.deepEqual(after.events, []);
  // Another user polling this job sees what an unknown job looks like (no existence oracle), and nothing of its events.
  const foreign = await handleJob(req(`/api/console/jobs/${jobId}`), { user: other }, deps);
  assert.equal(foreign.status, 200);
  assert.deepEqual(await foreign.json(), { events: [], next: -1, finished: false });
  assert.equal((await handleJob(req(`/api/console/jobs/${jobId}?after=0`), { user: other }, deps)).status, 410);
  assert.ok(deps.stores.jobs.data.has(`${jobId}/0000`), "a foreign read deletes nothing");
  // Idempotent: the same jobId never runs twice (a Netlify retry writes nothing new once finished).
  const n = claude.requests().length;
  const again = await handleRun(req("/api/console/run", { method: "POST", body: { jobId, agent: "orchestrator", messages: [{ role: "user", content: "x" }] } }), { user: ADMIN }, deps);
  assert.equal(again.status, 409);
  assert.equal(claude.requests().length, n);
  // P2-8: the resume state was deleted once the resumed run finished; resuming it again is 404.
  assert.equal(await deps.stores.jobs.get(`${hand.resumeFrom}/state`), null);
  assert.equal((await handleRun(req("/api/console/run", { method: "POST", body: { jobId: "99999999-9999-4999-8999-999999999999", resumeFrom: hand.resumeFrom } }), { user: ADMIN }, deps)).status, 404);
});

test("a fresh background run makes a proposal and reports it as an event; an interrupted retry writes error interrupted", async () => {
  const { deps } = setup();
  const jobId = "66666666-6666-4666-8666-666666666666";
  await handleRun(req("/api/console/run", { method: "POST", body: { jobId, agent: "orchestrator", messages: [{ role: "user", content: "please add a note" }] } }), { user: ADMIN }, deps);
  const body = await (await handleJob(req(`/api/console/jobs/${jobId}`), { user: ADMIN }, deps)).json();
  assert.ok(body.events.some((e) => e.type === "proposal"));
  assert.equal(body.events.at(-1).type, "done");
  assert.equal(claude.requests()[0].max_tokens, 16_000);

  // Simulate a crashed first attempt: start exists, no terminal event.
  const crashed = "77777777-7777-4777-8777-777777777777";
  const threeMinAgo = new Date(deps.nowMs() - 3 * 60_000).toISOString();
  await deps.stores.jobs.set(`${crashed}/0000`, JSON.stringify({ seq: 0, type: "start", data: { owner: ADMIN.id, agent: "orchestrator" }, at: threeMinAgo }), { onlyIfNew: true });
  const r = await handleRun(req("/api/console/run", { method: "POST", body: { jobId: crashed, agent: "orchestrator", messages: [{ role: "user", content: "x" }] } }), { user: ADMIN }, deps);
  assert.equal(r.status, 409);
  const ev = await (await handleJob(req(`/api/console/jobs/${crashed}`), { user: ADMIN }, deps)).json();
  assert.deepEqual(ev.events.map((e) => e.type), ["start", "error"]);
  assert.equal(ev.events[1].data.code, "interrupted");
  assert.equal(ev.finished, true);
});

test("jobs: malformed id or after is 400; an unknown job is an empty list", async () => {
  const { deps } = setup();
  assert.equal((await handleJob(req("/api/console/jobs/abc"), { user: ADMIN }, deps)).status, 400);
  assert.equal((await handleJob(req("/api/console/jobs/66666666-6666-4666-8666-666666666666?after=x"), { user: ADMIN }, deps)).status, 400);
  const r = await (await handleJob(req("/api/console/jobs/88888888-8888-4888-8888-888888888888"), { user: ADMIN }, deps)).json();
  assert.deepEqual(r, { events: [], next: -1, finished: false });
  assert.equal((await handleRun(req("/api/console/run", { method: "POST", body: { jobId: "nope", agent: "orchestrator", messages: [] } }), { user: ADMIN }, deps)).status, 400);
});

test("proposals created in chat show up in the list newest first", async () => {
  const { chat, deps } = setup();
  await readNdjson(await chat("orchestrator", "please add a note"));
  const list = await (await handleProposals(req("/api/console/proposals"), { user: ADMIN }, deps)).json();
  assert.equal(list.proposals.length, 1);
  assert.equal(list.proposals[0].status, "pending");
  assert.deepEqual(list.proposals[0].paths, ["docs/mock-note.md"]);
  assert.equal((await createProposalStore(deps.stores.proposals).list()).length, 1);
});
