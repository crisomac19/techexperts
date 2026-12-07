# Example 1: a team lint for agents, skills and knowledge

`claude plugin validate` checks the official format. `lint-team.mjs` adds what it doesn't know about. Point it at the repo root:

- **Silent failures in Claude Code:**
  - frontmatter that doesn't start on line 1;
  - unknown field names (`allowed_tools`, `colour`): "Claude Code ignores a field it doesn't recognize without reporting an error";
  - preloading a skill that has `disable-model-invocation: true`.
- **Documented limits:**
  - skill name ≤ 64 characters of `a-z 0-9 -`;
  - skill description non-empty, ≤ 1,024 characters, no XML tags, says when to use it;
  - skill body ≤ 500 lines;
  - ≤ 32 preloaded skills;
  - total agent descriptions under the 15,000-token warning.
- **Team conventions:**
  - file name = agent name;
  - experts have `disallowedTools: Agent`; the orchestrator has `Agent(...)`;
  - every listed skill exists;
  - every agent has a `## Before you answer` section pointing at its own `knowledge/<name>/`;
  - that folder's `docs/` and `examples/` aren't empty.
- **Portability warning:** skill names containing `claude` or `anthropic` are reserved by the Agent Skills API but fine in Claude Code, so they are warned about, not failed.

Run:

```bash
node --test knowledge/agent-builder/examples/01-team-lint/*.test.mjs
```

```bash
node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass (on throwaway repos built in a temp folder).

Against this repo:
- **Before** the "Before you answer" sections were added: 12 problems (one per agent) and 1 warning (the skill then named `claude-api-functions`).
- **After** adding the sections and renaming that skill to `messages-api-functions`: `team lint: OK` with no warnings.
