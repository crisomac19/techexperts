# Claude Code subagents: what the orchestrator relies on

Source (fetched 2026-12-07): https://code.claude.com/docs/en/sub-agents

## What the docs say

- "Each subagent runs in its own context window with a custom system prompt, specific tool access, and your permission rules." It does its work there "and returns only the summary". Subagent requests count toward the same usage limits.
- **Foreground** subagents block until done. **Background** subagents run concurrently; their permission prompts surface in the main session, naming the subagent. Custom subagents spawned from the main conversation start in the background by default. A background subagent's report arrives in a completion notification.
- **Concurrency:** "By default, at least 20 subagents can run at once in a session." At the limit, spawning fails with `Concurrent subagent limit reached` and must not be retried. Adjust with `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`.
- **Nesting:** by default a subagent can spawn its own subagents, up to three layers below the main conversation (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`). A subagent without the `Agent` tool can't.
- Frontmatter the team uses:
  - `name`, `description` (required);
  - `tools` / `disallowedTools`;
  - `model`;
  - `skills`: "The full skill content is injected, not only the description." Up to the first 32 names.
  - `isolation: worktree`: a temporary git worktree, giving the subagent an isolated copy of the repository.
- Subagent descriptions are always in context. Over 15,000 tokens combined triggers a startup warning, so keep descriptions short and put detail in the body.
- Each subagent starts in the main conversation's working directory; `cd` doesn't persist between its Bash calls.

## What this means for the Hearthlist orchestrator

- Experts have `disallowedTools: Agent`, so **only the orchestrator delegates** (CLAUDE.md). Every handoff comes back to the orchestrator as a Handoff block.
- Start all ready cards in **one message** (several Agent calls); they run in parallel. 12 experts is well under the 20 limit, but keep fan-out to what the goal needs.
- Background is the default: don't wait on one expert while others could run. Read each completion notification's Handoff before starting dependants.
- The prompt you give an expert is all it knows of the conversation: include the task card, the files to read, prior Handoff lines it depends on, and its done-when.
- Two experts that must touch overlapping files run **in sequence**, or one runs with `isolation: worktree` and the orchestrator merges. The default is sequence.
