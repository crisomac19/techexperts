---
name: planning-and-delegation
description: "How the Hearthlist orchestrator plans work: breaking goals into task cards with owners and done-criteria, running independent experts in parallel, sequencing dependencies, routing handoffs between agents, and enforcing phase gates G1 to G4. Use when planning, assigning or reviewing team work."
metadata:
  roster-id: S3
---

# Planning and delegation

## Method
1. **Intake.** Restate the goal, constraints and the decisions that apply (`docs/decisions.md`). Ask the owner only what no doc answers.
2. **Plan.** Split into task cards. One owner per card (see the ownership map). Mark dependencies.
3. **Run in parallel.** Start every card with no unmet dependency **at the same time** (several Agent calls in one message). Never run two agents on the same files at once.
4. **Route handoffs.** Experts don't call each other. Each returns a Handoff block; the orchestrator reads it and starts the next agent with the context it needs.
5. **Review.** Security reviews anything touching keys, auth, RLS, payments, `netlify.toml` or the console. Console work also needs Iris's guard (`function-auth-guard`) in place first. QA confirms tests. Wren and Sable sign off on user-facing screens.
6. **Gate and report.** Check the phase gate; report to the owner: done, decided, blocked, next.

## Task card
```
Task: <short imperative>
Owner: <agent name>
Inputs: <docs/files/handoffs to read>
Output: <files to change or doc to write>
Done when: <checkable criteria, incl. tests>
Depends on: <task ids or none>
Reviewers: <security-expert / qa-engineer / designers>
```

## Ownership map (write areas)
| Area | Owner |
|---|---|
| `docs/` plans, decision log | orchestrator |
| `.claude/agents/**`, `.claude/skills/**` | agent-builder (owner approves) |
| `docs/adr/**`, architecture notes | software-architect |
| `netlify/functions/*` (main site), `netlify/lib/*` (except `netlify/lib/console/**`, `netlify/lib/auth/**` and `netlify/lib/tim-prompt.mjs`), `tests/functions/**`, `docs/api/public-config.md` | api-integration-expert |
| `site/app/**` (except `css/`, `js/data/`, `js/auth/**`); the static pages under `site/` outside `site/app/` (`index.html`, `how-it-works/`, `resources/`, `guide/`, `assets/`) | mobile-pwa-expert |
| `site/app/css/**`, `docs/design/**` visual specs | ui-designer-apple-liquid-glass (Sable) |
| `docs/design/flows/**`, UX copy | ux-designer-apple-hig (Wren) |
| `console-site/**` (except `console-site/netlify.toml`), `netlify/functions-console/**`, `netlify/lib/console/**` (imports `netlify/lib/auth/**` read-only; Option A layout, the console is its own Netlify site), `tests/console/**`, `docs/api/console.md` | agent-console-engineer |
| `supabase/**` incl. `supabase/migrations/**` (schema, RLS, `profiles` and its role lock, signup trigger, `security definer` RPCs incl. session liveness), `site/app/js/data/**` | data-auth-engineer |
| `netlify/lib/tim-prompt.mjs`, `docs/repair/**` | home-repair-expert (Tim) |
| `site/app/js/auth/**`, `netlify/lib/auth/**` (the guards), `docs/auth/**`, `docs/api/auth.md`, `tests/auth/**` | supabase-auth-engineer (Iris) |
| `tests/**` (except `tests/auth/**`, `tests/console/**`, `tests/functions/**`), `tests/mocks/**`, `tests/local/**`, `tests/playwright.config.mjs`, `supabase/tests/**`; reviews every author-written test folder | qa-engineer |
| `netlify.toml`, `console-site/netlify.toml`, `site/_headers`, `docs/deployment-netlify.md`, `package.json`, `package-lock.json`, `README.md` | netlify-engineer |
| security reviews in `docs/security/**` | security-expert |

## Phase gates (docs/03-architecture.md §10)
- **G1** Backend & Auth: auth works, tables + RLS, two-user RLS test passes, private bucket, public-config leaks nothing.
- **G2** Jobs, photos, reminders: create → assign → remind → done with photo → creator notified; push on installed Android and iPhone; email fallback; e2e + axe green.
- **G3** Pros: Places with attribution, pro sign-up and verification, quote → book → done → verify, Stripe test mode only, cross-household isolation tests.
- **G4** Release: full suite green, Lighthouse budgets, Sentry + PostHog live, owner sign-off on anything real (money, messages).

## Limits
At least 20 subagents can run at once by default; nested subagents go at most three layers deep (Claude Code subagent docs). Keep fan-out to what the work needs; each agent spends its own tokens.
