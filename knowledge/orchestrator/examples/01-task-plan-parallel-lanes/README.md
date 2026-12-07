# Example 1: a task plan with parallel waves, checked by code

`plan.json` plans phase G1 (backend and auth) as 8 task cards. Each card has one owner, the files it writes, checkable done-when criteria, dependencies and reviewers (the task card format from `planning-and-delegation`).

`check-plan.mjs` checks the plan the way the orchestrator must:
- every file a card writes is in its owner's area (`ownership.mjs`, longest prefix wins, so `supabase/tests/` is QA's);
- cards that touch security areas list `security-expert` as a reviewer;
- every card has done-when criteria;
- dependencies exist and have no cycle;
- **no two cards in the same wave write the same files**.

It then prints the waves. Each wave is started **in one message, one Agent call per card**:

```
Wave 1 (start together): T1, T2
Wave 2 (start together): T3, T5, T7
Wave 3 (start together): T4, T6
Wave 4 (start together): T8
```

How to read it:
- The architect's auth ADR (T1) and Wren's sign-in flow (T2) don't depend on anything, so they start together.
- Once both are in, the migration, the sign-in screens and the CSP header start together, because they touch different areas.
- The security review waits for everything it reviews.

In practice, start each card as soon as its own dependencies are met: T7 can start when T1 is done, without waiting for T2.

Run:

```bash
node --test knowledge/orchestrator/examples/01-task-plan-parallel-lanes/*.test.mjs
```

```bash
node knowledge/orchestrator/examples/01-task-plan-parallel-lanes/check-plan.mjs knowledge/orchestrator/examples/01-task-plan-parallel-lanes/plan.json
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass, and the checker prints the four waves above with exit code 0. The tests also prove that it catches:
- an expert writing outside its area;
- a missing security review;
- a missing done-when;
- two cards writing `netlify.toml` in one wave;
- a dependency cycle.
