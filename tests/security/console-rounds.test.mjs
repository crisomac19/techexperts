// P6-1 and P6-2 (Rafa), no network. P6-1: the propose_change schema uses anyOf string|null for content (the array form of type is
// not listed for strict tools); the first run against the real API is owed (see the last test). P6-2: a chat round is never
// started once 20 s have passed since the turn began, and the turn hands off instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../../netlify/lib/console/tools.mjs";
import { handleChat, CHAT_HANDOFF_MS } from "../../netlify/lib/console/handlers.mjs";
import { memoryStores, githubStub, makeDeps, req, readNdjson, fakeClaude, ADMIN } from "../console/helpers.mjs";

const propose = TOOLS.find((t) => t.name === "propose_change");

test("P6-1: propose_change content is anyOf [string, null]; no type array, no format, strict with additionalProperties false", () => {
  const item = propose.input_schema.properties.files.items;
  assert.deepEqual(item.properties.content.anyOf, [{ type: "string" }, { type: "null" }]);
  assert.equal(Array.isArray(item.properties.content.type), false);
  assert.deepEqual(item.required, ["path", "action", "content"]);
  assert.equal(item.additionalProperties, false);
  assert.equal(propose.strict, true);
  assert.equal(propose.input_schema.additionalProperties, false);
  assert.deepEqual(item.properties.action.enum, ["create", "update", "delete"]);
  for (const bad of ["minLength", "maxLength", "minItems", "maxItems", "pattern", "format", "default"]) {
    assert.ok(!JSON.stringify(propose.input_schema).includes(`"${bad}"`), `strict schemas do not take ${bad}`);
  }
});

test("P6-1 owed: the real API accepting this schema is untested until the first real run (skipped, not passed)", { skip: process.env.QA_REAL_ANTHROPIC ? false : "OWED: needs a real key on the dev site; check the first run's first reply is not a 400 about the schema" }, () => {});

const readRound = { tool_use: [{ name: "read_file", input: { path: "docs/plan.md" } }] };
function arrange(onRound) {
  const gh = githubStub({ files: { "docs/plan.md": "the plan\n" } });
  const deps = makeDeps({ stores: memoryStores(), gh });
  const fake = fakeClaude([readRound, { text: "second round" }], { onRound: (i, phase) => onRound(deps, i, phase) });
  deps.makeClaude = () => fake.client;
  const chat = () => handleChat(req("/api/console/chat", { method: "POST", body: { agent: "ux-designer-apple-hig", messages: [{ role: "user", content: "read it" }] } }), { user: ADMIN }, deps);
  return { fake, chat, deps };
}

test("P6-2: after 20 s the next round is not started; a handoff is sent and the model is called once", async () => {
  const { fake, chat } = arrange((deps, i, phase) => { if (i === 0 && phase === "final") deps.advance(CHAT_HANDOFF_MS + 1_000); });
  const ev = await readNdjson(await chat());
  assert.equal(fake.calls.length, 1, "no second model call");
  assert.equal(ev.at(-1).type, "handoff");
  assert.ok(ev.at(-1).resumeFrom);
  assert.ok(!ev.some((e) => e.type === "text" && /second round/.test(e.text)));
});

test("P6-2: just under 20 s the second round still runs and the turn finishes", async () => {
  const { fake, chat } = arrange((deps, i, phase) => { if (i === 0 && phase === "final") deps.advance(CHAT_HANDOFF_MS - 1_000); });
  const ev = await readNdjson(await chat());
  assert.equal(fake.calls.length, 2);
  assert.equal(ev.at(-1).type, "done");
});

test("P6-2: the handoff leaves nothing committed and no proposal behind", async () => {
  const { chat, deps } = arrange((d, i, phase) => { if (i === 0 && phase === "final") d.advance(CHAT_HANDOFF_MS + 5_000); });
  await readNdjson(await chat());
  assert.equal(deps.stores.proposals.writes.length, 0);
});
