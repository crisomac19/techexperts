import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkPlan } from "./check-plan.mjs";
import { ownerOf } from "./ownership.mjs";

const plan = JSON.parse(readFileSync(new URL("./plan.json", import.meta.url), "utf8"));
const clone = () => structuredClone(plan);

test("the example plan is valid and yields 4 waves", () => {
  const { problems, waves } = checkPlan(plan);
  assert.deepEqual(problems, []);
  assert.deepEqual(waves, [["T1", "T2"], ["T3", "T5", "T7"], ["T4", "T6"], ["T8"]]);
});

test("longest prefix wins in the ownership map", () => {
  assert.equal(ownerOf("supabase/tests/x.sql"), "qa-engineer");
  assert.equal(ownerOf("supabase/migrations/x.sql"), "data-auth-engineer");
  assert.equal(ownerOf("netlify/functions-console/run.mjs"), "agent-console-engineer");
  assert.equal(ownerOf("netlify/functions/notify.mjs"), "api-integration-expert");
  assert.equal(ownerOf("README.md"), null);
});

test("catches writing outside your area, missing security review, missing done-when", () => {
  const p = clone();
  p.tasks[4].writes.push("supabase/migrations/0002_hack.sql"); // PWA expert editing schema
  p.tasks[5].reviewers = []; p.tasks[5].writes = ["supabase/seed.sql"]; // security area, no security review
  p.tasks[1].doneWhen = [];
  const { problems } = checkPlan(p);
  assert.ok(problems.some((x) => x.includes("T5: mobile-pwa-expert can't write supabase/migrations")));
  assert.ok(problems.some((x) => x.includes("T6: touches a security area")));
  assert.ok(problems.some((x) => x.includes("T2: needs checkable done-when")));
});

test("catches two agents on the same files in one wave, and dependency cycles", () => {
  const p = clone();
  p.tasks.push({ id: "T9", owner: "netlify-engineer", task: "rate limit", writes: ["netlify.toml"],
    doneWhen: ["x"], dependsOn: ["T1"], reviewers: ["security-expert"] });
  assert.ok(checkPlan(p).problems.some((x) => x.includes("T7 and T9 write netlify.toml in the same wave")));
  const c = clone();
  c.tasks[0].dependsOn = ["T8"];
  assert.ok(checkPlan(c).problems.some((x) => x.startsWith("dependency cycle")));
});
