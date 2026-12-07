---
name: agent-design
description: "How to write and improve Claude Code subagents and skills for the Hearthlist team: file formats and frontmatter fields from the official docs, skill preloading, tool limits, description writing, and the team's conventions. Use when creating, reviewing or changing anything in .claude/agents or .claude/skills."
metadata:
  roster-id: S5
---

# Agent and skill design

Official docs: https://code.claude.com/docs/en/sub-agents and https://code.claude.com/docs/en/skills (read again before big changes; they move fast).

## Subagent files (`.claude/agents/<name>.md`)
- YAML frontmatter between `---` lines; the opening `---` must be line 1. The body is the system prompt.
- Required: `name` (no `:`, not starting with `-`) and `description` (when Claude should delegate). Missing either → the file is skipped.
- Useful optional fields: `tools`, `disallowedTools`, `model` (`sonnet`, `opus`, `haiku`, `fable`, a full ID, `inherit`), `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `effort`, `isolation: worktree`, `color` (red, blue, green, yellow, purple, orange, pink, cyan), `initialPrompt`.
- Multi-word fields are camelCase and must match exactly; unknown fields are ignored silently.
- `skills:` **injects the full content** of each listed skill at startup (first 32 distinct names). Skills with `disable-model-invocation: true` can't be preloaded.
- Omitting `Agent` from tools (or listing it in `disallowedTools`) stops a subagent from spawning others.
- Combined agent descriptions over 15,000 tokens trigger a warning: keep descriptions short; "use proactively" encourages delegation.
- Subagents get their own system prompt plus CLAUDE.md (unless `omitClaudeMd: true`), not the main conversation history.

## Skill files (`.claude/skills/<name>/SKILL.md`)
- Frontmatter fields are lowercase-hyphenated: `name`, `description` (recommended), `when_to_use`, `allowed-tools`, `disable-model-invocation`, `user-invocable`, `context: fork`, `agent`, `paths`, `model`, `effort`, `hooks`, `metadata`.
- `description` + `when_to_use` are cut at 1,536 characters in the listing: put the main use case first.
- Supporting files can sit next to `SKILL.md` and be linked from it.

## Hearthlist conventions
- Every expert: `disallowedTools: Agent` (handoffs go through the orchestrator), a `skills:` list matching `docs/expert-roster.md` §3, a body with Mission, Owns, Doesn't own, How you work, and the Handoff block.
- Skills hold reusable knowledge; agent bodies hold role, boundaries and judgement. Don't copy a skill's content into an agent body.
- Keep skills under ~150 lines; link to `docs/` for depth.
- Agents never edit their own file. The agent-builder proposes changes; the owner approves them.

## Improving the team
After each phase gate: collect rejected proposals, failed tests, rule violations and repeated questions; find the agent or skill that should have prevented each; propose the smallest prompt or skill change; note it in `docs/agent-changelog.md`.
