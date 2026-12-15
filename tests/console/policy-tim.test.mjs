// Card T9: home-repair-expert (Tim, D38) in the console policy. Separate file so it doesn't collide with parallel edits elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkWritePath, AGENT_AREAS } from "../../netlify/lib/console/policy.mjs";

const writableBy = (p) => Object.keys(AGENT_AREAS).filter((a) => checkWritePath(p, a).ok);

test("T9: home-repair-expert is a known agent with no console write area", () => {
  assert.ok(Object.hasOwn(AGENT_AREAS, "home-repair-expert"));
  assert.deepEqual(AGENT_AREAS["home-repair-expert"], []);
  for (const p of ["docs/repair/stop-rules.md", "docs/x.md", "site/app/js/views/tim.js"]) {
    assert.equal(checkWritePath(p, "home-repair-expert").ok, false, p);
  }
});

test("T9: netlify/lib/tim-prompt.mjs is writable by no agent, in any letter case", () => {
  for (const p of ["netlify/lib/tim-prompt.mjs", "NETLIFY/LIB/TIM-PROMPT.MJS", "netlify/lib/Tim-Prompt.mjs"]) {
    assert.deepEqual(writableBy(p), [], p);
    assert.match(checkWritePath(p, "home-repair-expert").reason, /outside the folders|lowercase/);
  }
});

test("T9: docs/repair/** belongs to Tim, so the orchestrator's docs/** area stops there; other docs stay the orchestrator's", () => {
  for (const p of ["docs/repair/stop-rules.md", "docs/repair/reviews/2026-12.md", "docs/Repair/a.md"]) assert.deepEqual(writableBy(p), [], p);
  assert.match(checkWritePath("docs/repair/a.md", "orchestrator").reason, /belongs to another agent/);
  assert.deepEqual(writableBy("docs/repairs-plan.md"), ["orchestrator"]); // prefix match is per segment, not per string
  assert.deepEqual(writableBy("docs/agent-changelog.md"), ["orchestrator"]);
});
