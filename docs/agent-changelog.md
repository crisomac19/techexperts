# Agent changelog

Every change to an agent, skill or knowledge folder: date, what, why, evidence. Newest first. Changes are proposals the owner approves (see `change-discipline`).

| Date | Agent / skill | Change | Why and evidence |
|---|---|---|---|
| 2026-12-07 | new agent `supabase-auth-engineer` (Iris, sonnet) | Added the agent, skills `supabase-auth-flows` (S33) and `function-auth-guard` (S34), and `knowledge/supabase-auth-engineer/` (9 notes, 3 run-tested examples). Added to `docs/agent-brains.md`, `knowledge/README.md` and `CLAUDE.md` (13 agents, 34 skills). | Owner goal: login with Supabase Auth (email and password, Google) and a super_admin-only Agents page, chat and Approve. Gap: no agent owns sign-in or the per-request token and role check. Ada owns schema only; Juno's and Rafa's areas are too broad to hold security-critical auth code. Evidence: examples pass 26 of 26 with `node --test`; team lint OK; `claude plugin validate .claude/agents` passes. |
