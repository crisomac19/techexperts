# Building effective agents (Anthropic)

Source (fetched 2026-12-07): https://www.anthropic.com/engineering/building-effective-agents

## What the source says

- "Finding the simplest solution possible, and only increasing complexity when needed." Agentic systems "trade latency and cost for better task performance".
- **Workflows** follow predefined code paths. **Agents** "dynamically direct their own processes and tool usage".
- **Parallelization:**
  - *Sectioning* breaks a task into independent subtasks run in parallel; *voting* runs the same task several times.
  - "LLMs generally perform better when each consideration is handled by a separate LLM call, allowing focused attention on each specific aspect."
  - Guardrails work better when one instance does the task and another screens it.
- **Orchestrator-workers:** "a central LLM dynamically breaks down tasks, delegates them to worker LLMs, and synthesizes their results". It suits tasks "where you can't predict the subtasks needed", e.g. coding changes across many files. Unlike parallelization, subtasks "aren't pre-defined, but determined by the orchestrator".
- **Evaluator-optimizer:** one call generates, another evaluates and gives feedback in a loop. It fits when there are "clear evaluation criteria" and refinement gives measurable value.
- **Agents** need "ground truth" from the environment at each step (tool results, code execution) and may pause for human judgement. Autonomy brings "higher costs, and the potential for compounding errors": test in sandboxes, add guardrails, set stopping conditions.
- Three principles:
  - "Maintain simplicity in your agent's design."
  - "Prioritize transparency by explicitly showing the agent's planning steps."
  - Craft the agent-computer interface through thorough tool "documentation and testing".

## What this means for the Hearthlist orchestrator

- The team is orchestrator-workers. The orchestrator decides the task cards per goal, and each expert is a worker with one write area.
- Independent cards run as **sectioning**: one Agent call per expert in the same message. Don't use voting for code changes (two agents writing the same files).
- Reviews are **evaluator-optimizer**: security, QA and the designers evaluate against written criteria (done-when lines, gate checklists). The author fixes; the reviewer re-checks. Stop after two rounds and escalate to the owner.
- **Ground truth beats claims.** A Handoff's `Verified:` line must name commands and results. Re-run the key ones before passing a gate.
- **Transparency:** show the owner the plan (cards, lanes, dependencies) before starting a multi-area goal, and the gate verdict after.
- Simplicity: one expert for a one-area task. Don't fan out because a task "has several parts".
