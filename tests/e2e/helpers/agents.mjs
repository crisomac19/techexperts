// What the repo says the 13 agents are, read from the files the console lists (.claude/agents, docs/agent-brains.md, knowledge/).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MODEL_IDS = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2" };

export const modelId = (alias) => (!alias || alias === "inherit" ? "claude-opus-5-5" : MODEL_IDS[alias] ?? alias);

function walkCount(dir) {
  if (!fs.existsSync(dir)) return 0;
  // the console lists no dot-files or dot-folders (netlify/lib/console/agents.mjs listFiles), e.g. a stray .pytest_cache
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith(".")).reduce((n, d) => n + (d.isDirectory() ? walkCount(path.join(dir, d.name)) : 1), 0);
}

export function readAgents() {
  const brains = fs.readFileSync(path.join(REPO, "docs/agent-brains.md"), "utf8");
  const rows = new Map();
  for (const line of brains.split("\n")) {
    const m = /^\|\s*`([a-z-]+)`\s*\|\s*\*\*(\w+)\*\*\s*\|\s*`([^`]+)`\s*\|(.*)$/.exec(line);
    if (!m) continue;
    const cells = m[4].split("|").map((c) => c.trim());
    rows.set(m[1], { persona: m[2], personality: cells[1] });
  }
  const dir = path.join(REPO, ".claude/agents");
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
    const name = /^name:\s*(.+)$/m.exec(fm[1])[1].trim();
    const alias = /^model:\s*(.+)$/m.exec(fm[1])?.[1].trim();
    const body = fm[2];
    const row = rows.get(name) ?? {};
    return {
      name, alias, model: modelId(alias), persona: row.persona, personality: row.personality,
      knowledgeFiles: walkCount(path.join(REPO, "knowledge", name)),
      bodyStart: body.trim().split("\n")[0].slice(0, 60),
    };
  });
}
