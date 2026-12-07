// Team lint for .claude/agents, .claude/skills and knowledge/: the conventions the official
// validator doesn't know about, plus documented limits it may not enforce.
// Usage: node lint-team.mjs <repo-root>   (exit 1 on problems)
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { pathToFileURL } from "node:url";

// Field names from the official docs (sub-agents and skills frontmatter references).
const AGENT_FIELDS = new Set(["name", "description", "tools", "disallowedTools", "model", "permissionMode", "mcpServers",
  "hooks", "maxTurns", "autoCompactWindow", "skills", "initialPrompt", "memory", "effort", "background", "omitClaudeMd", "isolation", "color"]);
const SKILL_FIELDS = new Set(["name", "description", "when_to_use", "argument-hint", "arguments", "disable-model-invocation",
  "user-invocable", "allowed-tools", "disallowed-tools", "model", "effort", "context", "agent", "background", "hooks",
  "paths", "shell", "metadata", "license", "compatibility"]);
const COLORS = new Set(["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"]);

// Minimal frontmatter reader for the flat YAML our files use: scalars, quoted strings, "- item" lists, nested maps skipped.
export function frontmatter(text) {
  const lines = text.split("\n");
  if (lines[0].trim() !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  const data = {}; let listKey = null;
  for (const line of lines.slice(1, end)) {
    if (/^\s+- /.test(line) && listKey) { data[listKey].push(line.replace(/^\s+- /, "").trim()); continue; }
    if (/^\s/.test(line) || !line.trim()) continue; // nested map content (e.g. metadata)
    const m = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (!m) return null;
    let v = m[2].trim();
    if (v === "") { data[m[1]] = []; listKey = m[1]; continue; }
    listKey = null;
    if (/^".*"$/.test(v)) v = JSON.parse(v);
    data[m[1]] = v;
  }
  return { data, body: lines.slice(end + 1).join("\n") };
}

export function lintTeam(root) {
  const problems = [], warnings = [], add = (f, p) => problems.push(`${f}: ${p}`), warn = (f, p) => warnings.push(`${f}: ${p}`);
  const skillsDir = join(root, ".claude/skills"), agentsDir = join(root, ".claude/agents");
  const skills = new Map();
  for (const dir of readdirSync(skillsDir)) {
    const f = join(skillsDir, dir, "SKILL.md");
    if (!existsSync(f)) { add(dir, "skill folder without SKILL.md"); continue; }
    const fm = frontmatter(readFileSync(f, "utf8"));
    const rel = `.claude/skills/${dir}/SKILL.md`;
    if (!fm) { add(rel, "frontmatter missing or not parseable (Claude Code would load it with no fields)"); continue; }
    skills.set(dir, fm.data);
    for (const k of Object.keys(fm.data)) if (!SKILL_FIELDS.has(k)) add(rel, `unknown field '${k}' (silently ignored by Claude Code)`);
    const name = fm.data.name ?? dir;
    if (name !== dir) add(rel, `name '${name}' doesn't match folder '${dir}'`);
    if (!/^[a-z0-9-]{1,64}$/.test(name)) add(rel, "name: max 64 characters of a-z 0-9 -");
    if (/^(synced|anthropic-skills)(:|$)/i.test(name)) add(rel, "name is reserved by Claude Code and won't load");
    // Agent Skills API rule (platform uploads), not a Claude Code rule: warn only.
    if (/anthropic|claude/.test(name)) warn(rel, "name contains a reserved word for the Agent Skills API ('anthropic'/'claude'); fine in Claude Code, rename before uploading elsewhere");
    const d = fm.data.description ?? "";
    if (!d) add(rel, "description is empty");
    if (d.length > 1024) add(rel, `description is ${d.length} chars (max 1,024)`);
    if (/<[a-z][^>]*>/i.test(d)) add(rel, "description contains an XML/HTML tag");
    if (!/\bUse (when|for|before|whenever)\b/.test(d)) add(rel, "description should say when to use it ('Use when ...')");
    if (fm.body.split("\n").length > 500) add(rel, "body over 500 lines: move detail to reference files");
  }

  let descChars = 0;
  for (const file of readdirSync(agentsDir).filter((f) => f.endsWith(".md"))) {
    const rel = `.claude/agents/${file}`;
    const fm = frontmatter(readFileSync(join(agentsDir, file), "utf8"));
    if (!fm) { add(rel, "frontmatter missing or not parseable"); continue; }
    const { data, body } = fm;
    for (const k of Object.keys(data)) if (!AGENT_FIELDS.has(k)) add(rel, `unknown field '${k}'`);
    if (!data.name || !data.description) add(rel, "name and description are required");
    if (data.name !== basename(file, ".md")) add(rel, `name '${data.name}' should match the file name`);
    descChars += (data.description ?? "").length;
    if (data.color && !COLORS.has(data.color)) add(rel, `color '${data.color}' isn't one of ${[...COLORS].join(", ")}`);
    if (data.name === "orchestrator") {
      if (!/^Agent\(/.test(data.tools ?? "")) add(rel, "the orchestrator needs Agent(...) in tools");
    } else if (!/\bAgent\b/.test(data.disallowedTools ?? "")) add(rel, "experts need disallowedTools: Agent (handoffs go through the orchestrator)");
    const list = Array.isArray(data.skills) ? data.skills : [];
    if (list.length > 32) add(rel, "more than 32 skills: only the first 32 are preloaded");
    for (const s of list) {
      if (!skills.has(s)) add(rel, `skill '${s}' doesn't exist`);
      else if (String(skills.get(s)["disable-model-invocation"]) === "true") add(rel, `skill '${s}' can't be preloaded (disable-model-invocation)`);
    }
    const before = /^## Before you answer\n([\s\S]*?)(?=^## |\Z)/m.exec(body);
    if (!before) add(rel, "missing '## Before you answer' section");
    else if (!before[1].includes(`knowledge/${data.name}/`)) add(rel, `'Before you answer' must point to knowledge/${data.name}/`);
    for (const sub of ["docs", "examples"]) {
      const d = join(root, "knowledge", data.name ?? "", sub);
      if (!existsSync(d) || !statSync(d).isDirectory() || readdirSync(d).length === 0) add(rel, `knowledge/${data.name}/${sub}/ is missing or empty`);
    }
  }
  // Rough token estimate (about 4 characters per token) against the 15,000-token warning.
  if (descChars / 4 > 15000) problems.push(`agent descriptions total about ${Math.round(descChars / 4)} tokens (warning at 15,000)`);
  return { problems, warnings, stats: { agents: readdirSync(agentsDir).filter((f) => f.endsWith(".md")).length, skills: skills.size, descTokensApprox: Math.round(descChars / 4) } };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { problems, warnings, stats } = lintTeam(process.argv[2] ?? ".");
  for (const w of warnings) console.warn(`WARNING ${w}`);
  console.log(`${stats.agents} agents, ${stats.skills} skills, agent descriptions ~${stats.descTokensApprox} tokens`);
  for (const p of problems) console.error(`PROBLEM ${p}`);
  console.log(problems.length ? `${problems.length} problem(s)` : "team lint: OK");
  process.exit(problems.length ? 1 : 0);
}
