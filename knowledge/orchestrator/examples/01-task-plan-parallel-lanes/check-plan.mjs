// Validates a task plan and computes the parallel waves the orchestrator should launch.
// Usage: node check-plan.mjs plan.json   (prints waves; exit 1 on problems)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ownerOf, SECURITY_REVIEW } from "./ownership.mjs";

const AGENTS = new Set(["orchestrator", "agent-builder", "software-architect", "api-integration-expert",
  "mobile-pwa-expert", "security-expert", "agent-console-engineer", "ui-designer-apple-liquid-glass",
  "ux-designer-apple-hig", "qa-engineer", "netlify-engineer", "data-auth-engineer"]);

export function checkPlan(plan) {
  const problems = [];
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  for (const t of plan.tasks) {
    if (!AGENTS.has(t.owner)) problems.push(`${t.id}: unknown owner ${t.owner}`);
    if (t.owner === "orchestrator" && t.writes.some((p) => !p.startsWith("docs/")))
      problems.push(`${t.id}: the orchestrator plans; it doesn't write code`);
    if (!t.doneWhen?.length) problems.push(`${t.id}: needs checkable done-when criteria`);
    for (const p of t.writes) {
      const o = ownerOf(p);
      if (o !== "*" && o !== t.owner) problems.push(`${t.id}: ${t.owner} can't write ${p} (owner: ${o ?? "nobody"})`);
    }
    if (t.writes.some((p) => SECURITY_REVIEW.some((re) => re.test(p))) && !t.reviewers?.includes("security-expert"))
      problems.push(`${t.id}: touches a security area, add security-expert as reviewer`);
    for (const d of t.dependsOn ?? []) if (!byId.has(d)) problems.push(`${t.id}: depends on missing ${d}`);
  }
  // Waves: a task runs as soon as all its dependencies are done (Kahn's algorithm).
  const waves = [], done = new Set();
  let left = plan.tasks.filter((t) => (t.dependsOn ?? []).every((d) => byId.has(d)));
  while (left.length) {
    const ready = left.filter((t) => (t.dependsOn ?? []).every((d) => done.has(d)));
    if (!ready.length) { problems.push(`dependency cycle among: ${left.map((t) => t.id).join(", ")}`); break; }
    // Never two agents on the same files at once.
    for (let i = 0; i < ready.length; i++) for (let j = i + 1; j < ready.length; j++) {
      const clash = ready[i].writes.find((a) => ready[j].writes.some((b) => a.startsWith(b) || b.startsWith(a)));
      if (clash) problems.push(`${ready[i].id} and ${ready[j].id} write ${clash} in the same wave: sequence them`);
    }
    waves.push(ready.map((t) => t.id));
    ready.forEach((t) => done.add(t.id));
    left = left.filter((t) => !done.has(t.id));
  }
  return { problems, waves };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { problems, waves } = checkPlan(plan);
  waves.forEach((w, i) => console.log(`Wave ${i + 1} (start together): ${w.join(", ")}`));
  for (const p of problems) console.error(`PROBLEM ${p}`);
  process.exit(problems.length ? 1 : 0);
}
