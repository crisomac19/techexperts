# Claude Code skills: format and frontmatter

Source (fetched 2026-12-07): https://code.claude.com/docs/en/skills

## What the docs say

- A skill is a folder with `SKILL.md`: YAML frontmatter between `---` markers, then Markdown instructions. Project skills live in `.claude/skills/<skill-name>/SKILL.md`. "The folder name becomes the command" unless `name` is set.
- Frontmatter is read only when `---` is the file's first line. If the YAML doesn't parse, the skill still loads with **no fields set**. An unrecognised field name is **ignored without an error**, so typos fail silently.
- Fields:
  - `description` (recommended): "What the skill does and when to use it." Put the key use case first; `description` + `when_to_use` are truncated at 1,536 characters in the listing.
  - `disable-model-invocation: true` makes a skill manual-only (and it can't be preloaded into subagents).
  - `user-invocable: false` hides it from the `/` menu.
  - `allowed-tools` / `disallowed-tools`.
  - `context: fork` + `agent` runs the skill in a subagent.
  - `paths` activates it for matching files.
  - `metadata` is a free-form map for your own tooling.
- Skills follow the Agent Skills open standard (agentskills.io); Claude Code adds invocation control, subagent execution and more.
- Supporting files (references, scripts) sit next to `SKILL.md`. Claude reads them when `SKILL.md` points to them.

## What this means for Hearthlist

- Our 34 skills are reference content preloaded by agents via `skills:`. None may set `disable-model-invocation: true`, or preloading breaks.
- We use `metadata.roster-id` (S1–S34) to tie skills to `docs/expert-roster.md`. That is safe: Claude Code doesn't act on `metadata`.
- Because unknown fields are silently ignored, the team lint checks field names against the documented list.
