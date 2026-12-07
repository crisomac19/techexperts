# Agent teams vs subagents

Source (fetched 2026-12-07): https://code.claude.com/docs/en/agent-teams

## What the docs say

- "Agent teams are experimental and disabled by default" (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`). One session is the lead; teammates have their own context windows, a shared task list (pending, in progress, completed, with dependencies), and message each other directly.
- "Subagents report results back to the main agent. In agent teams, teammates share a task list, claim work, and communicate directly with each other."
- Best uses: research and review, new modules each owned by one teammate, debugging with competing hypotheses, cross-layer changes.
- "Agent teams add coordination overhead and use significantly more tokens than a single session." For "sequential tasks, same-file edits, or work with many dependencies", use a single session or subagents.
- **Avoid file conflicts:** "Two teammates editing the same file leads to overwrites. Break the work so each teammate owns a different set of files."
- Task size: too small and coordination costs more than it saves; too large and teammates go too long without check-ins. "Having 5-6 tasks per teammate keeps everyone productive."

## What this means for the Hearthlist orchestrator

- Hearthlist uses **subagents through the orchestrator**, not agent teams: the experts are not allowed to message or start each other, so every handoff is visible to one coordinator and the owner. Agent teams stay off unless the owner decides otherwise (that would need an ADR and changes by `agent-builder`).
- The file-conflict rule applies to us too: the ownership map in `planning-and-delegation` is how we "break the work so each [agent] owns a different set of files".
- Size cards like the docs suggest: one card = one reviewable change in one write area, with a test.
