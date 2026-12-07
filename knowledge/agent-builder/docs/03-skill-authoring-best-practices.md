# Skill authoring best practices (Anthropic)

Source (fetched 2026-12-07): https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices

## What the docs say

- **Concise is key.** "The context window is a public good." At startup only each skill's name and description are loaded; `SKILL.md` loads when relevant; other files only as needed. Assume Claude already knows general things; add only what it doesn't.
- **Degrees of freedom:** match specificity to fragility. High freedom (prose heuristics) when many approaches are valid; low freedom (exact scripts, exact commands) when operations are fragile.
- **Naming** (Agent Skills spec): `name` max 64 characters, lowercase letters, numbers and hyphens, no XML tags, no reserved words `anthropic` or `claude`. Gerund form is suggested ("processing-pdfs"). Claude Code itself only reserves `synced` and `anthropic-skills` (https://code.claude.com/docs/en/skills), so a name containing `claude` would still load there. We renamed ours anyway (`claude-api-functions` became `messages-api-functions`, 2026-12-07) so the skills stay portable.
- **Description:** non-empty, max 1,024 characters, no XML tags. "Always write in third person." Include both what it does and when to use it. Claude picks among "potentially 100+" skills from this field alone.
- **Progressive disclosure:**
  - keep the `SKILL.md` body "under 500 lines";
  - keep references "one level deep from SKILL.md";
  - give reference files over 100 lines a table of contents.
- **Workflows and feedback loops:** checklists for multi-step tasks; validate, fix, repeat.
- **Build evaluations first:** write a few test scenarios, measure a baseline without the skill, then iterate (one Claude writes the skill, another uses it, and you watch for what it misses).
- Test with every model you plan to use.

## What this means for Hearthlist

- Hearthlist skills hold **team facts and rules** (tokens, ownership, decisions), not general knowledge Claude already has. Long reference material goes in `knowledge/<agent>/docs/`, not in skills.
- Descriptions start with what the skill covers, end with "Use when ...", and stay well under 1,024 characters (the lint checks this).
- A change to a skill comes with a small evaluation: 2–3 prompts an agent got wrong before, and the same prompts after (`examples/03-change-proposal.md`).
