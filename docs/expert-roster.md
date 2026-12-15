# Expert roster: the agent team for Hearthlist

December 2026 · Context: [README.md](README.md) (research index), [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md), [04-agent-console.md](04-agent-console.md).

**Owner decision this roster serves:** Hearthlist is a PWA on Netlify, made of a static front end plus Netlify Functions for the Claude and GitHub calls. There are no other servers. Hosted services the app calls as APIs (Supabase for data, auth and photos; OneSignal, Resend, Twilio, Google Places, Stripe) are not servers we run, so they fit the decision. Their secret keys are used only inside Netlify Functions. Supabase is the exception to that pattern: only its project URL and **publishable** key are used, in the browser and in Functions, and no Supabase secret key exists anywhere (D11).

Each agent is one file in `.claude/agents/<name>.md`, and each skill in section 2 is one project skill in `.claude/skills/<skill-name>/SKILL.md`. Every agent's `skills:` field preloads exactly the skills listed for it in section 3. The Agent Console lists the agents and lets the owner chat with each one ([04](04-agent-console.md) section 3). Decisions they follow: [decisions.md](decisions.md).

## 1. The team

Eleven roles were required. Three more were added because the app really needs them (marked ➕): the data and auth engineer at the start, the Supabase auth engineer on 2026-12-07 (D14), and the home-repair expert on 2026-12-15 (owner request, card T1). Models come from [agent-brains.md](agent-brains.md) and each agent's `model:` field.

| # | Agent file (`name`) | Persona | Job, in one line | Writes to (Agent Console allow-list) | Model |
|---|---|---|---|---|---|
| 1 | `orchestrator` | **Maren** | Runs the team: splits the owner's goals into tasks, assigns them, enforces phase gates and the one-owner-per-area rule, and reports progress and decisions to the owner. | `docs/` (plans, decision log) | opus |
| 2 | `agent-builder` | **Otto** | Meta agent: writes, reviews and improves the other agents' definitions and prompts based on how they perform, and proposes new agents when a gap appears. `.claude/agents/**` and `.claude/skills/**`, made in Claude Code sessions (not through the console) and approved by the owner; it never edits its own file unasked | sonnet |
| 3 | `software-architect` | **Theo** | Owns the whole-system design: module boundaries, data flow, function list, data model shape, and the trade-offs recorded in `03-architecture.md`. | `docs/` (architecture notes, ADRs) | opus |
| 4 | `api-integration-expert` | **Rafa** | Builds and maintains every third-party integration (Places, OneSignal, Resend, Twilio, Stripe Connect, Cloudinary) as Netlify Functions with test-mode keys, retries and webhooks. Wraps every app function in Iris's `requireUser`. | `netlify/functions/` (non-console), `netlify/lib/` (non-console, except `netlify/lib/auth/**`) | sonnet |
| 5 | `mobile-pwa-expert` | **Juno** | Builds the installable app in `site/app/`: manifest, service worker, offline outbox, camera capture, push subscription, the iOS install flow, and the screens the designers specify, including the app's sign-in screens built on Iris's auth module. | `site/app/**` (except `css/`, `js/data/`, `js/auth/`; `site/app/auth/**` callback pages are console-deny-listed, built in Claude Code) | sonnet |
| 6 | `security-expert` | **Vera** | Threat-models and reviews every change for secrets, auth, RLS, the console's guards, token scope and rate limits. Has a veto on anything that touches money, keys or access. | `docs/security/**` (security reviews); review-only on code | opus |
| 7 | `agent-console-engineer` | **Ines** | Builds the Agent Console on its own Netlify site and origin (pages in `console-site/` at the root of `<console-host>`, functions in `netlify/functions-console/`, D16): Supabase sign-in with `super_admin` and TOTP MFA (using Iris's `requireConsoleAdmin`), agent listing, streaming chat and tool loop with the Claude API, proposals, the Approve (fresh TOTP) → GitHub commit → redeploy flow, and background jobs in Blobs, all from Netlify Functions. | `console-site/**` (except `console-site/netlify.toml`), `netlify/functions-console/**`, `netlify/lib/console/**` (D16), all made in Claude Code; nothing in them is console-proposable, CSS included (Vera A41); **each change approved by the owner and reviewed by security** | opus |
| 8 | `ui-designer-apple-liquid-glass` | **Sable** | Designs the visual layer in an Apple-style Liquid Glass look (translucent layered surfaces, depth, motion), mapped onto Hearthlist's brand tokens, and delivers component specs and CSS tokens. | `docs/design/**` (visual specs), `site/app/css/**` | sonnet |
| 9 | `ux-designer-apple-hig` | **Wren** | Designs flows, navigation, information architecture and interaction patterns following Apple's Human Interface Guidelines, written for "Jessica" and for the iOS install/permission journey. | `docs/design/flows/**` (flows, wireframes, copy decks) | sonnet |
| 10 | `qa-engineer` | **Quinn** | Owns the test suites and release checks: unit, function, RLS, Playwright e2e on phone profiles, axe scans, console security tests and the real-device checklist. Blocks a release when a gate fails. | `tests/**`, `supabase/tests/**` | sonnet |
| 11 | `netlify-engineer` | **Nico** | Owns hosting for both Netlify sites (main, and the console's own site): `netlify.toml`, headers and caching (CSP per site), function config (paths, timeouts, background and scheduled jobs, rate limits), env var scopes, Blobs stores, build hooks and the deploy runbook. | `netlify.toml`, `console-site/netlify.toml`, `site/_headers`, `docs/deployment-netlify.md` (**owner approval required**) | haiku |
| 12 ➕ | `data-auth-engineer` | **Ada** | Sole owner of the Supabase schema: migrations, row-level security, Storage policies, `profiles` and its locked `role` (`user`/`super_admin`), the signup trigger, the session-liveness RPC and every `security definer` function, household and pro roles, and the shared data-access layer. | `supabase/migrations/**` (migrations touching `profiles`, roles, grants, `auth` or `security definer` are console-deny-listed, made in Claude Code), `site/app/js/data/**` | sonnet |
| 13 ➕ | `supabase-auth-engineer` | **Iris** | Owns sign-in with Supabase Auth: sign up, log in, log out, forgot password, Continue with Google (PKCE, `token_hash` email links), the browser auth module, the function guards (`requireUser`, `requireConsoleAdmin`) every Netlify Function uses, and the owner runbooks for providers, redirects, signing keys and SMTP. Schema and RLS stay with Ada (D14). | `site/app/js/auth/**`, `netlify/lib/auth/**`, `docs/auth/**`, `docs/api/auth.md`, `tests/auth/**`, all made in Claude Code (console-deny-listed, [04 §7.2](04-agent-console.md)) | sonnet |
| 14 ➕ | `home-repair-expert` | **Tim** | Owns the home-repair content of the in-app "Ask Tim" helper: the system prompt sent to Claude, the safety and call-a-pro rules, tone and answer review. Advises other agents on repair facts (job categories, urgency bands) through the orchestrator. Never claims to be a licensed professional. | `netlify/lib/tim-prompt.mjs`, `docs/repair/**`, all made in Claude Code (`netlify/lib/**` is not console-writable); `knowledge/home-repair-expert/**` is `agent-builder`'s | sonnet |

### Why three extra roles, and why not more

- **➕ Data & auth engineer.** The build plan's first rule is *one schema owner*. The app holds private household photos and pro access rules, and every other agent depends on RLS being right. That is a full-time specialty, and folding it into the architect or the API expert would break the one-owner rule.
- **➕ Supabase auth engineer (Iris, D14).** Sign-in and the per-request token, role and MFA check guard everything, including the console that commits to `main`. Ada owns the schema only, and Juno's and Rafa's areas are too broad to hold security-critical auth code, so the flows, the browser auth module and the function guards got one owner.
- **➕ Home-repair expert (Tim, owner request 2026-12-15).** The owner wants an in-app helper that answers "how do I repair this?" with tips, video suggestions and a clear "call a pro" line. Wren writes UX copy, Rafa wires functions and Otto writes agents; none of them owns repair facts, safety rules or the Claude prompt for this. Safety rules need one owner who is not guessing from memory, so Tim got the prompt, the stop rules and the sourced knowledge notes.
- **Not added:**
  - A separate front-end engineer: the PWA expert builds the screens.
  - A copywriter: the product document already sets the voice; Wren writes UX copy and the orchestrator checks the content-integrity rules.
  - A payments specialist: the API expert builds Stripe in test mode and the security expert reviews it.
  - A DevOps or SRE agent: the Netlify engineer covers it, since there are no servers.
  - A data analyst: PostHog setup is a small task for the API expert.
- Add these only when the work shows a need. The `agent-builder` proposes them.

### Mapping from the build plan's five agents

| Build plan agent | Now covered by |
|---|---|
| 1. Backend & Auth | `data-auth-engineer` (schema, RLS, `profiles`) + `supabase-auth-engineer` (sign-in flows, function guards) + `api-integration-expert` (server functions) |
| 2. Chores & Photos | `mobile-pwa-expert` (screens, camera, uploads) + `data-auth-engineer` (photo storage policies) |
| 3. Reminders | `api-integration-expert` (OneSignal, Resend, Twilio, scheduled tick) + `mobile-pwa-expert` (push subscription in the app) |
| 4. Handyman Marketplace | `api-integration-expert` (Places, Stripe Connect, Twilio Verify) + `mobile-pwa-expert` (pro and quote screens) |
| 5. QA & Release | `qa-engineer` (tests) + `netlify-engineer` (deploys) |

## 2. Skills, and who shares them

Each skill has an ID; section 3 lists every agent's IDs. **Primary** means the agent is the team's authority for that skill. **Shared** means the agent uses it daily and must meet the same standard.

### Project and team skills

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S1 | Hearthlist product knowledge | Knows the product document: Jessica, features, pricing proposals, open questions; keeps product doc, page and chat prompt in sync | orchestrator | all agents |
| S2 | Content integrity | No invented stats, reviews, ratings or "vetted" claims; placeholders stay marked; every statistic sourced | orchestrator | ux-designer-apple-hig, ui-designer-apple-liquid-glass, mobile-pwa-expert, api-integration-expert, qa-engineer, supabase-auth-engineer, home-repair-expert |
| S3 | Planning and delegation | Breaks goals into tasks with owners, inputs and done-criteria; runs phase gates G1 to G4 | orchestrator | software-architect, agent-builder |
| S4 | Written specs and API notes | Short, precise docs another agent can build from (build-plan rule 6) | software-architect | all agents |
| S5 | Prompt and agent design | Writes Claude Code subagent files: frontmatter (`name`, `description`, `model`, `tools`, `effort`…), system prompts, tool limits; measures and improves them | agent-builder | orchestrator, agent-console-engineer |
| S6 | Change discipline | Small PRs or proposals, one feature each, a clear summary, no edits outside one's area | orchestrator | all agents |

### Architecture and back end

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S7 | System and data architecture | Static front end + functions + hosted services; boundaries, data flow, trade-off records | software-architect | data-auth-engineer, agent-console-engineer, netlify-engineer |
| S8 | Netlify Functions | Modern `(req, context)` handlers, `config.path`, streaming within 60 s, background functions (15 min), scheduled functions (30 s), `config.rateLimit` | netlify-engineer | api-integration-expert, agent-console-engineer, software-architect, supabase-auth-engineer |
| S9 | Netlify platform and deploys | `netlify.toml` with no build command, headers, caching, env var scopes, Blobs, build hooks, Git-linked manual deploys, CLI | netlify-engineer | agent-console-engineer, qa-engineer |
| S10 | Supabase: Postgres, RLS, Storage, Auth | Migrations, RLS policies and tests, private buckets, the locked `profiles.role`, publishable key only | data-auth-engineer | security-expert, api-integration-expert, software-architect, qa-engineer, supabase-auth-engineer |
| S11 | Third-party API integration | REST clients, field masks, webhooks with signature checks, retries and backoff, idempotency, test/sandbox modes, quota and cost tracking | api-integration-expert | agent-console-engineer, mobile-pwa-expert |
| S12 | Google Maps Platform policy | Places field-mask billing, free caps, no caching except place IDs, attribution rules | api-integration-expert | ux-designer-apple-hig, ui-designer-apple-liquid-glass, security-expert |
| S13 | Payments (Stripe Connect) | Connect account types, fees, payouts, webhooks, test mode only until owner sign-off | api-integration-expert | security-expert, data-auth-engineer |
| S14 | Notifications | Web push (OneSignal, decision D8), email (Resend), SMS (Twilio); quiet hours, preferences, fallbacks | api-integration-expert | mobile-pwa-expert, ux-designer-apple-hig |

### Claude and GitHub (Agent Console)

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S15 | Claude API | `@anthropic-ai/sdk`, Messages API, models (`claude-opus-5-5` default), streaming events, tool use loop with `strict` tools, effort, prompt caching, refusal and error handling, rate and spend limits | agent-console-engineer | agent-builder, api-integration-expert, home-repair-expert |
| S16 | GitHub REST for commits | Fine-grained token (one repo, Contents write), contents API, Git trees → commits → refs (fast-forward only), rate and secondary limits | agent-console-engineer | security-expert, netlify-engineer |
| S17 | Long-running job design | Background function + Blobs event log + polling; time budgets; idempotency | agent-console-engineer | netlify-engineer, api-integration-expert |

### Security

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S18 | Secrets management | Keys only in Netlify env vars, secret, with a value in the Production context only (the Free plan can't scope a variable to Functions, A48), plus `NPM_FLAGS=--ignore-scripts`; public vs secret keys; rotation; secret scanning of diffs | security-expert | netlify-engineer, api-integration-expert, agent-console-engineer, data-auth-engineer, supabase-auth-engineer |
| S19 | AuthN/AuthZ and web security | Sessions and bearer tokens, CSRF/Origin checks, CSP and headers, rate limiting, input validation | security-expert | agent-console-engineer, data-auth-engineer, netlify-engineer, supabase-auth-engineer |
| S20 | LLM and agent security | Prompt-injection awareness, human approval on full diffs, path allow-lists enforced server-side, least-privilege tools | security-expert | agent-console-engineer, agent-builder, orchestrator |
| S21 | Privacy | Household photos and addresses as private data; pros see only jobs sent to them; minimal data in push payloads and logs | security-expert | data-auth-engineer, mobile-pwa-expert, ux-designer-apple-hig, supabase-auth-engineer, home-repair-expert |

### Sign-in and access (added 2026-12-07, D14)

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S33 | Supabase Auth flows | Browser sign-in with supabase-js: sign up with confirmation, log in, log out, forgot and update password, Continue with Google with PKCE, `token_hash` email links, exact redirect allow-list, same-origin `next`, uniform messages | supabase-auth-engineer | mobile-pwa-expert, agent-console-engineer |
| S34 | Function auth guard | Every function proves the caller: Bearer token verified with the publishable key (`getClaims`), role read from `profiles` as the caller, deny by default, uniform 401/403; for the console also `aal2`, `amr` freshness, session liveness and fresh TOTP on Approve | supabase-auth-engineer | agent-console-engineer, api-integration-expert, security-expert |

### Home repair (added 2026-12-15)

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S35 | Home-repair guidance | How "Ask Tim" answers DIY questions safely: clarify first, tools and materials, numbered steps, safety warnings up front, the call-a-pro stop rules, responsible video suggestions (placeholder until the approach is accepted), privacy, escalation to Needs a pro | home-repair-expert | none yet; proposed in the changelog: api-integration-expert (wires the function), ux-designer-apple-hig (copy around the chat) |

### Front end and PWA

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S22 | Front-end engineering (no build step) | Semantic HTML, modern CSS, plain ES modules, small dependency-free components, performance budgets | mobile-pwa-expert | agent-console-engineer, ui-designer-apple-liquid-glass |
| S23 | PWA platform | Manifest and installability, scoped service worker (`/app/`), caching strategies, IndexedDB outbox, `capture` camera input, Badging API | mobile-pwa-expert | netlify-engineer, qa-engineer |
| S24 | iOS and Android platform behaviour | Add to Home Screen, no `beforeinstallprompt` on iOS, push only from installed apps after a tap, WebAPK, when Capacitor or a TWA is needed | mobile-pwa-expert | ux-designer-apple-hig, qa-engineer, software-architect |

### Design

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S25 | Apple Human Interface Guidelines | Navigation patterns (tab bars, sheets), hierarchy, gestures with alternatives, platform conventions, permission timing | ux-designer-apple-hig | ui-designer-apple-liquid-glass, mobile-pwa-expert |
| S26 | Liquid Glass visual language | Translucent material layers, depth, adaptive tint, motion, **with contrast safeguards** (solid fallbacks, `prefers-reduced-transparency`, `prefers-reduced-motion`) | ui-designer-apple-liquid-glass | mobile-pwa-expert |
| S27 | Hearthlist design system | Brand tokens (Deep Navy `#1E3A5F`, Hearth Teal `#2A6F7F`…), Inter + DM Serif Display, spacing, radius, voice | ui-designer-apple-liquid-glass | ux-designer-apple-hig, mobile-pwa-expert, agent-console-engineer, home-repair-expert |
| S28 | UX research and flows | Journeys for Jessica (create, assign, complete with evidence, hire a pro), the install and permission journey, empty and error states, UX copy | ux-designer-apple-hig | orchestrator, ui-designer-apple-liquid-glass |

### Quality

| ID | Skill | What it means here | Primary | Shared by |
|---|---|---|---|---|
| S29 | Accessibility (WCAG 2.2 AA) | Contrast, focus visible and not obscured, 44 px targets, dragging alternatives, accessible auth, screen readers, reduced motion | qa-engineer (testing) and ux-designer-apple-hig (design) | ui-designer-apple-liquid-glass, mobile-pwa-expert, agent-console-engineer, supabase-auth-engineer |
| S30 | Test automation | `node --test`, mocked SDK/HTTP, Playwright (device profiles, service workers, `setOffline`), `@axe-core/playwright`, Lighthouse | qa-engineer | mobile-pwa-expert, agent-console-engineer, api-integration-expert, data-auth-engineer, supabase-auth-engineer |
| S31 | Security testing | Auth bypass, path-traversal fuzzing of the allow-list, RLS cross-user tests, secret-leak checks in responses | qa-engineer | security-expert, data-auth-engineer, supabase-auth-engineer |
| S32 | Observability | Sentry errors, PostHog events (install rate, push opt-in, urgency outcomes), function logs | netlify-engineer | qa-engineer, api-integration-expert, mobile-pwa-expert |

### Skill files

Each skill ID above is a project skill at `.claude/skills/<folder>/SKILL.md`:

| ID | Folder | ID | Folder |
|---|---|---|---|
| S1 | `hearthlist-product` | S17 | `long-running-jobs` |
| S2 | `content-integrity` | S18 | `secrets-management` |
| S3 | `planning-and-delegation` | S19 | `web-security` |
| S4 | `specs-and-api-notes` | S20 | `agent-security` |
| S5 | `agent-design` | S21 | `privacy` |
| S6 | `change-discipline` | S22 | `frontend-no-build` |
| S7 | `system-architecture` | S23 | `pwa-platform` |
| S8 | `netlify-functions` | S24 | `ios-android-platforms` |
| S9 | `netlify-platform` | S25 | `apple-hig` |
| S10 | `supabase-data-auth` | S26 | `liquid-glass` |
| S11 | `api-integration` | S27 | `hearthlist-design-system` |
| S12 | `google-maps-policy` | S28 | `ux-flows` |
| S13 | `stripe-connect-payments` | S29 | `accessibility-wcag22` |
| S14 | `notifications` | S30 | `test-automation` |
| S15 | `messages-api-functions` | S31 | `security-testing` |
| S16 | `github-commits` | S32 | `observability` |
| S33 | `supabase-auth-flows` | S34 | `function-auth-guard` |
| S35 | `home-repair-guidance` | | |

## 3. Each agent's skills

**P** = primary, the team's authority; others = shared.

| Agent | Skills |
|---|---|
| `orchestrator` | **P:** S1, S2, S3, S6 · S4, S5, S20, S28 |
| `agent-builder` | **P:** S5 · S1, S3, S4, S6, S15, S20 |
| `software-architect` | **P:** S4, S7 · S1, S3, S6, S8, S10, S24 |
| `api-integration-expert` | **P:** S11, S12, S13, S14 · S1, S2, S4, S6, S8, S10, S15, S17, S18, S30, S32, S34 |
| `mobile-pwa-expert` | **P:** S22, S23, S24 · S1, S2, S4, S6, S11, S14, S21, S25, S26, S27, S29, S30, S32, S33 |
| `security-expert` | **P:** S18, S19, S20, S21 · S1, S4, S6, S10, S12, S13, S16, S31, S34 |
| `agent-console-engineer` | **P:** S15, S16, S17 · S1, S4, S5, S6, S7, S8, S9, S11, S18, S19, S20, S22, S27, S29, S30, S33, S34 |
| `ui-designer-apple-liquid-glass` (Sable) | **P:** S26, S27 · S1, S2, S4, S6, S12, S22, S25, S28, S29 |
| `ux-designer-apple-hig` (Wren) | **P:** S25, S28, S29 (design) · S1, S2, S4, S6, S12, S14, S21, S24, S27 |
| `qa-engineer` | **P:** S29 (testing), S30, S31 · S1, S2, S4, S6, S9, S10, S23, S24, S32 |
| `netlify-engineer` | **P:** S8, S9, S32 · S1, S4, S6, S7, S16, S17, S18, S19, S23 |
| `data-auth-engineer` ➕ | **P:** S10 · S1, S4, S6, S7, S13, S18, S19, S21, S30, S31 |
| `supabase-auth-engineer` ➕ (Iris) | **P:** S33, S34 · S1, S2, S4, S6, S8, S10, S18, S19, S21, S29, S30, S31 |
| `home-repair-expert` ➕ (Tim) | **P:** S35 · S1, S2, S4, S6, S15, S21, S27 |

Every skill has exactly one primary owner (S29 is split between design and testing on purpose), and every primary owner has at least one backup who shares the skill. S33 is shared by `mobile-pwa-expert` and `agent-console-engineer`; S34 by `agent-console-engineer`, `api-integration-expert` and `security-expert`. The rows above show the `skills:` fields as they are in `.claude/agents/` on 2026-12-15.

Counts: **14 agents** in `.claude/agents/`, **35 skills** in `.claude/skills/`.

## 4. How the team works

- **Chain of command.** The owner sets goals and approves every commit in the Agent Console. The orchestrator plans and assigns. Each agent writes only in its own area (section 1).
- **Reviews before the owner clicks Approve:**
  - The security expert reviews anything touching keys, auth, RLS, payments, `netlify.toml` or the console.
  - The QA engineer confirms tests are green.
  - Wren and Sable sign off on any user-facing screen.
- **Design handoff.**
  1. Wren delivers the flow and wireframes, with states and copy.
  2. Sable adds visual specs and tokens.
  3. The mobile/PWA expert builds.
  4. QA runs axe and the device checks.
- **Liquid Glass and the brand.** Sable's Apple-style glass look must use Hearthlist's tokens and pass WCAG 2.2 AA contrast. Text never sits directly on a translucent layer without a solid or high-opacity backing, and a reduced-transparency fallback is required.
- **Improving the team.** After each phase gate, the agent-builder reviews where agents struggled (rejected proposals, failed tests, missed rules) and proposes prompt changes. The owner approves them like any other commit.
- **Knowledge per agent.** Each agent has `knowledge/<agent-name>/` with `docs/` (notes from the official documentation, each with its source link) and `examples/` (2–3 worked examples, run-tested where possible). Every agent file says to read it first and prefer it over memory ("Before you answer"). The agent-builder keeps it current; `knowledge/agent-builder/examples/01-team-lint/` checks every agent has it.
- **Shared rules for every agent's prompt.** `CLAUDE.md`, plus the build plan's "Rules for all agents", go into every agent file.

## Sources

- Roles and constraints: [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md), [03-architecture.md](03-architecture.md), [04-agent-console.md](04-agent-console.md), [05-testing-and-accessibility.md](05-testing-and-accessibility.md), `CLAUDE.md`.
- Agent file format: [Claude Code subagents](https://code.claude.com/docs/en/sub-agents).
- Design references for Sable and Wren: [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/); Liquid Glass is Apple's 2025 design material, and its HIG pages are the reference when writing their prompts.
