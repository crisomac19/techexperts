import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintTeam, frontmatter } from "./lint-team.mjs";

function repo({ agents, skills, knowledge = [] }) {
  const root = mkdtempSync(join(tmpdir(), "lint-"));
  mkdirSync(join(root, ".claude/agents"), { recursive: true });
  for (const [name, text] of Object.entries(agents)) writeFileSync(join(root, ".claude/agents", `${name}.md`), text);
  for (const [name, text] of Object.entries(skills)) {
    mkdirSync(join(root, ".claude/skills", name), { recursive: true });
    writeFileSync(join(root, ".claude/skills", name, "SKILL.md"), text);
  }
  for (const k of knowledge) for (const sub of ["docs", "examples"]) {
    mkdirSync(join(root, "knowledge", k, sub), { recursive: true });
    writeFileSync(join(root, "knowledge", k, sub, "01.md"), "x");
  }
  return root;
}
const skill = (name, extra = "") => `---\nname: ${name}\ndescription: "Rules for things. Use when doing things."${extra}\nmetadata:\n  roster-id: S1\n---\n\n# ${name}\n`;
const agent = (name, { fm = "disallowedTools: Agent\n", before = true, skills = ["writing-copy"] } = {}) =>
  `---\nname: ${name}\ndescription: "Owns copy. Use for copy."\nmodel: sonnet\ncolor: blue\n${fm}skills:\n${skills.map((s) => `  - ${s}`).join("\n")}\n---\n\nYou are the copy expert.\n\n` +
  (before ? `## Before you answer\nRead every file in \`knowledge/${name}/\` (docs/ and examples/) first and prefer it over memory.\n\n` : "") + `## Mission\nWrite copy.\n`;

test("a clean team passes", () => {
  const root = repo({ agents: { "copy-expert": agent("copy-expert") }, skills: { "writing-copy": skill("writing-copy") }, knowledge: ["copy-expert"] });
  const { problems, warnings } = lintTeam(root);
  assert.deepEqual(problems, []);
  assert.deepEqual(warnings, []);
});

test("catches the mistakes Claude Code would silently accept or skip", () => {
  const root = repo({
    agents: {
      "copy-expert": agent("copy-expert", { before: false, fm: "", skills: ["writing-copy", "missing-skill", "manual-only"] }),
      "mislabelled": agent("other-name", { fm: "disallowedTools: Agent\ncolour: blue\n" }),
    },
    skills: {
      "writing-copy": skill("writing-copy", "\nallowed_tools: Read"),
      "manual-only": skill("manual-only", "\ndisable-model-invocation: true"),
    },
    knowledge: [],
  });
  const p = lintTeam(root).problems.join("\n");
  assert.match(p, /copy-expert\.md: missing '## Before you answer'/);
  assert.match(p, /copy-expert\.md: experts need disallowedTools: Agent/);
  assert.match(p, /skill 'missing-skill' doesn't exist/);
  assert.match(p, /skill 'manual-only' can't be preloaded/);
  assert.match(p, /unknown field 'allowed_tools'/);
  assert.match(p, /unknown field 'colour'/);
  assert.match(p, /name 'other-name' should match the file name/);
  assert.match(p, /knowledge\/copy-expert\/docs\/ is missing or empty/);
});

test("Before you answer must point at the agent's own folder", () => {
  const text = agent("copy-expert").replace("knowledge/copy-expert/", "knowledge/someone-else/");
  const root = repo({ agents: { "copy-expert": text }, skills: { "writing-copy": skill("writing-copy") }, knowledge: ["copy-expert"] });
  assert.match(lintTeam(root).problems.join("\n"), /must point to knowledge\/copy-expert\//);
});

test("frontmatter must start on line 1; reserved words are a warning, not an error", () => {
  assert.equal(frontmatter("\n---\nname: x\n---\n"), null);
  const root = repo({ agents: { "copy-expert": agent("copy-expert", { skills: ["claude-helpers"] }) },
    skills: { "claude-helpers": skill("claude-helpers") }, knowledge: ["copy-expert"] });
  const { problems, warnings } = lintTeam(root);
  assert.deepEqual(problems, []);
  assert.equal(warnings.length, 1);
});
