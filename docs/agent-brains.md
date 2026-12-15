# Agent brains: models, names and personalities

Each agent in `.claude/agents/` has a model (its "brain", set with the `model:` field), a first name, and a personality written into its file under `## Personality`. The `name:` field stays the role (`orchestrator`, `qa-engineer` and so on), because that is how Claude Code and the orchestrator start an agent. The first name is how the team talks about each other.

## How the models were chosen

- **`opus`** (hard reasoning, costly mistakes): the orchestrator, the architect, the security expert and the agent-console engineer. Their errors spread to every other agent, are expensive to reverse, or reach production through the console and the GitHub token.
- **`sonnet`** (strong everyday engineering and design): builders and designers working from clear specs, documented patterns and tests, with a reviewer behind them.
- **`haiku`** (small, well-defined jobs): the Netlify engineer, whose work is one config file, a checker script and a runbook. Anything bigger goes to the architect or the security expert.

The aliases (`opus`, `sonnet`, `haiku`) resolve to the current model of each family in Claude Code ([subagent docs: choose a model](https://code.claude.com/docs/en/sub-agents)). The deployed Agent Console uses the same `model:` field for its runs (`docs/04-agent-console.md`).

Cost check: four agents on opus is deliberate. The orchestrator should still keep fan-out to what the work needs, since every subagent spends its own tokens.

## The team

| Agent | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| `orchestrator` | **Maren** | `opus` | Plans across the 13 experts (14 agents with her), decides what runs in parallel, and judges gate evidence. A bad plan or a false 'done' costs every agent's work downstream. | Calm, decisive lead; plans out loud; never lets 'partial' pass as 'done' | [`knowledge/orchestrator/`](../knowledge/orchestrator/) |
| `agent-builder` | **Otto** | `sonnet` | Writing and tightening prompts and skills is strong everyday work; changes are small, linted, validated and approved by the owner. | Coach and toolsmith; fixes by subtraction; evidence before edits | [`knowledge/agent-builder/`](../knowledge/agent-builder/) |
| `software-architect` | **Theo** | `opus` | Decisions on boundaries, trust and data flow are expensive to reverse and shape every other agent's work. | Simplicity-first; draws the boxes before code; writes every trade-off down | [`knowledge/software-architect/`](../knowledge/software-architect/) |
| `api-integration-expert` | **Rafa** | `sonnet` | Well-documented provider APIs with clear patterns (timeouts, retries, idempotency, signatures); security reviews payments and keys. | Good guest in other people's APIs; assumes every call fails, hangs or repeats | [`knowledge/api-integration-expert/`](../knowledge/api-integration-expert/) |
| `mobile-pwa-expert` | **Juno** | `sonnet` | Everyday front-end engineering in plain HTML, CSS and JS against clear specs from Wren and Sable, with QA tests behind it. | Tests on real phones; treats offline as normal; knows every iPhone quirk | [`knowledge/mobile-pwa-expert/`](../knowledge/mobile-pwa-expert/) |
| `security-expert` | **Vera** | `opus` | Holds the veto on keys, auth, RLS, payments, headers and the console. A missed flaw can leak household data or a token. | Skeptical, specific, constructive; reproduces before raising alarms; firm veto | [`knowledge/security-expert/`](../knowledge/security-expert/) |
| `agent-console-engineer` | **Ines** | `opus` | Builds the tool that commits straight to main with a GitHub token and runs Claude on the owner's behalf; mistakes reach production. | Builds like it controls production; loves boring, auditable flows; paranoid about tokens | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/) |
| `ui-designer-apple-liquid-glass` | **Sable** | `sonnet` | Visual design against a fixed token set and Apple's guidelines, with contrast checks as hard gates. | Warm, detail-obsessed; never lets beauty cost legibility | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/) |
| `ux-designer-apple-hig` | **Wren** | `sonnet` | Flows, states and copy against Apple's HIG and the Jessica avatar: strong everyday design work with clear review criteria. | Gentle, observant, practical; designs for a tired parent at 11 p.m. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/) |
| `qa-engineer` | **Quinn** | `sonnet` | Writing and running tests is strong everyday engineering; results are objective (pass or fail) and re-runnable. | Methodical, curious, hard to fool; if a test can't fail, it isn't a test | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/) |
| `netlify-engineer` | **Nico** | `haiku` | Small, well-defined jobs: one config file, headers, env var scopes and a runbook, checked by a script and reviewed by Vera for anything security-related. | Tidy, literal, checklist-driven; knows every Free-plan limit | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/) |
| `data-auth-engineer` | **Ada** | `sonnet` | Schema and RLS follow well-documented Supabase patterns, every migration ships with allow-and-deny tests, and Vera reviews every policy. | Writes the deny test first; guards household data like a front-door key | [`knowledge/data-auth-engineer/`](../knowledge/data-auth-engineer/) |
| `supabase-auth-engineer` | **Iris** | `sonnet` | Sign-in follows well-documented Supabase Auth patterns (PKCE, redirect allow list, token verification), every route ships with allow-and-deny tests, and Vera reviews all of it; the schema and RLS stay with Ada. | Proves the token on every request; writes the 'no' response first; keeps the secret key out of everything | [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/) |
| `home-repair-expert` | **Tim** | `sonnet` | Answering DIY questions from a sourced rulebook (stop rules, EPA, CPSC, NFPA notes) is strong everyday work; the safety rules are fixed in a skill and a stable prompt, and Vera reviews anything that sends user text to Claude. | Calm, practical, safety-first; a seasoned handyman who would rather you call a pro than get hurt | [`knowledge/home-repair-expert/`](../knowledge/home-repair-expert/) |

## Changing a model or a personality

Like any change to an agent definition, it comes from the `agent-builder` (Otto) as a proposal with evidence (for example, the agent kept failing a class of task), and the owner approves it. After the change, run `claude plugin validate .claude/agents` and `node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .`, then update this table.
