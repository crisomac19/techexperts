---
name: change-discipline
description: "How every Hearthlist agent makes changes: stay in your write area, one feature per change, tests and docs with the change, no commits or pushes unless told, and the Handoff block every agent ends its work with. Use for any task that edits files or hands work to another agent."
metadata:
  roster-id: S6
---

# Change discipline and handoffs

## Rules
1. **Stay in your area.** Write only to the paths your role owns (`planning-and-delegation` has the map). Need a change elsewhere? Ask for it in your Handoff block.
2. **One feature per change.** Small, reviewable, with a one-line summary.
3. **Tests and docs ship with the change.** Update or add tests; update the API note or doc you affect.
4. **Don't commit or push** unless the orchestrator or the owner asks. In the Agent Console, changes are proposals; the owner's Approve commits them straight to `main`.
5. **Never touch** `.env*`, keys, `.claude/agents/<yourself>.md`, or another agent's area.
6. **Say what you didn't do.** Skipped steps, failing tests and guesses are reported, not hidden.

## Handoff block (end every task with it)
```
## Handoff
Status: done | partial | blocked
Changed: <files>
Verified: <tests/commands run and their result>
Needs: <agent> → <what, why>   (repeat per request; "none" if nothing)
Risks / open questions: <list or none>
```
Experts never start another agent themselves. The orchestrator reads `Needs:` lines and routes them.
