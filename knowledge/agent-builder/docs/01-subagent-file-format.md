# Claude Code subagent files

Source (fetched 2026-12-07): https://code.claude.com/docs/en/sub-agents

## What the docs say

- A subagent is a Markdown file with YAML frontmatter; the body is its system prompt. Project subagents live in `.claude/agents/`. Every `.claude/agents/` between the working directory and the repo root is scanned; the closest definition of a `name` wins.
- Frontmatter fields:

| Field | Notes |
|---|---|
| `name` (required) | Unique, at most 256 characters, no `:`. "The filename doesn't have to match." |
| `description` (required) | "When Claude should delegate to this subagent" |
| `tools` | Allow-list; inherits all subagent tools if omitted. If nothing in the list resolves, the subagent usually fails to launch |
| `disallowedTools` | Removed from the inherited or listed set. `Bash(git push *)` still removes the **whole** tool |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, a full ID such as `claude-opus-5-5`, or `inherit` |
| `permissionMode` | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan` |
| `skills` | Preloaded: "The full skill content is injected, not only the description", up to the first 32 names. Skills with `disable-model-invocation: true` can't be preloaded |
| `maxTurns`, `effort`, `memory`, `hooks`, `mcpServers`, `background`, `isolation: worktree`, `color`, `initialPrompt` | Optional controls (`color`: red, blue, green, yellow, purple, orange, pink, cyan) |

- Descriptions of all subagents are always in context. Over 15,000 tokens combined gives a startup warning: "Trim the `description` fields ... and move detail into each subagent's system prompt, which only loads when that subagent runs."
- Subagents can spawn nested subagents up to three layers deep unless the `Agent` tool is removed.

## What this means for Hearthlist

- Our conventions (the `agent-design` skill): file name = `name`; description says what it owns and when to use it, in one or two sentences; every expert has `disallowedTools: Agent`; only the orchestrator delegates.
- Tools are least-privilege: grant what the role needs. A review-only agent could get a read-only `tools:` list (for example `Read, Grep, Glob, Bash`). Today every expert inherits the default set minus `Agent`; the orchestrator lists `Agent(...)` with the allowed experts.
- Every agent body has a "Before you answer" section pointing at `knowledge/<name>/`.
- Validate after every change: `claude plugin validate .claude/agents` (it validates "the skills, agents, and commands in a directory"), plus the team lint in `examples/01-team-lint/`.
