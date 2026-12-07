# Example 2: a new agent and its skill, validated

A complete, small proposal for a new team member: `agents/copy-reviewer.md` and its skill `skills/reviewing-ux-copy/SKILL.md`. It is an example only; it is not installed (it isn't under `.claude/`), and adding it would need the owner's approval.

What makes it good:
- **Description:** what it does, its limits ("Read-only: returns findings, never edits"), and when to use it, in two sentences.
- **Least privilege:** `tools: Read, Grep, Glob`. A reviewer gets no `Edit`, `Write`, `Bash` or `Agent`.
- **Skills:** the new checklist skill plus existing team skills. All exist; none is manual-only.
- **Body:** persona, "Before you answer" pointing to its own knowledge folder, mission, what it owns (nothing), how it works, the Handoff ending and a "Never" list.
- **Skill:**
  - third-person description ending in "Use when ...";
  - a short checklist (Claude already knows what good writing is, so only the team rules are listed);
  - one exact output format with an example;
  - well under 500 lines.

Run the official validator on the folder:

```bash
claude plugin validate knowledge/agent-builder/examples/02-new-agent-and-skill
```

Verified 2026-12-07 with Claude Code's `claude plugin validate`: "Validation passed", exit code 0. The notes printed about a missing `plugin.json`, licence, icon and README are plugin-directory submission checks, which don't apply to an in-repo agent.

Also checked: deleting the agent's `description` makes the validator report "No description in frontmatter" but still pass with warnings. That's why the team lint (example 01) treats a missing description as an error.
