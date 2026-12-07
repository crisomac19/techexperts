# Hearthlist docs

Context for the people and the agent team building Hearthlist: a mobile-first, installable web app (PWA) on Netlify where households track home repairs, share the work, get reminders, see photo evidence of finished jobs, and get quotes from local pros when nobody at home can do the job.

Research date for files 01 to 06: **December 2026**. Each file lists its sources and a "Not yet verified" section. Treat anything listed there as open until checked.

## Start here

| Read | For |
|---|---|
| [hearthlist-product-document.md](hearthlist-product-document.md) | **Source of truth.** Audience ("Jessica"), brand voice, design system and tokens, landing-page PRD, content-integrity rules |
| [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md) | The owner's plan: APIs (from the [Vibe Coding API Directory](https://mcp-api.netlify.app/)), five agents, four phases, data model, rules for all agents |
| [deployment-netlify.md](deployment-netlify.md) | How this repo deploys to Netlify today (manual deploys, env vars, the chat function) |
| [decisions.md](decisions.md) | **Owner decisions** every agent follows (Supabase, Netlify Free plan, Approve straight to `main`, fine-grained token, no rip-current proxy, OneSignal; since 2026-12-07 Supabase Auth with email and Google, publishable key only, the locked `super_admin` role, the MFA-protected console on its own site, the auth ownership split: D10 to D14; ADR 0002 accepted, console layout in `console-site/` + `netlify/functions-console/`, no secret key in Edge Functions either, public but bounded `/api/chat`, a second Supabase project, the console account and recovery, Supabase Pro before real households: D15 to D21; the `CONSOLE_ADMIN_USER_IDS` allow-list, fail closed, and Approve auto-publishing both sites: D22, D23) and the questions still open |
| [expert-roster.md](expert-roster.md) and [../knowledge/README.md](../knowledge/README.md) | The agent team (13 agents, 34 skills), and each agent's knowledge folder (official-doc notes with sources, run-tested examples) |
| [agent-brains.md](agent-brains.md) | Each agent's first name, model (opus, sonnet or haiku) and why, personality, and knowledge folder |

## Research set

| # | File | Answers |
|---|---|---|
| 01 | [01-use-case-and-scoring.md](01-use-case-and-scoring.md) | The use case and its flows; a **task urgency score** and a **pro match score from Google Places fields**, with costs and policy limits. (Replaces the template's "beach day" score) |
| 02 | [02-pwa-installability.md](02-pwa-installability.md) | What makes the app installable on iPhone and Android, iOS push rules, the manifest, the service worker plan, and when to use Capacitor or a TWA instead |
| 03 | [03-architecture.md](03-architecture.md) | Static Netlify site + Netlify Functions + Supabase; function time limits; env vars; data model changes; key flows; phase gates |
| 04 | [04-agent-console.md](04-agent-console.md) | The Agent Console on its own Netlify site (pages in `console-site/`, functions in `netlify/functions-console/`, D16): listing `.claude/agents`, chatting via a function, propose → Approve → GitHub commit → Netlify redeploy; Supabase sign-in, `super_admin` only, required TOTP MFA with a fresh check on Approve, fine-grained token, path allow-list and deny-list, rate limits; long jobs with background functions + Blobs |
| 05 | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) | Test layers, Playwright for PWAs (service workers, offline, devices), axe scans, WCAG 2.2 AA checks, console security tests, real-device checklist |
| 06 | [06-existing-repo-review.md](06-existing-repo-review.md) | What to do with the files already in the repo (keep all; how they fit) |
| — | [expert-roster.md](expert-roster.md) | The agent team: 13 roles, one-line jobs, write areas, and a skills matrix showing who shares each skill. Built as `.claude/agents/` (13 subagents) and `.claude/skills/` (34 skills) |

## Decisions, reviews, specs and flows

| Folder or file | Owner | What's there |
|---|---|---|
| [adr/](adr/) | software-architect | Architecture decision records, numbered. [0002 Supabase Auth, publishable key only, super_admin role, console on its own origin](adr/0002-supabase-auth-and-roles.md) (accepted by the owner 2026-12-07, D15; §9 row c held). ADR 0001 (push provider) is a worked example in `knowledge/software-architect/examples/01-adr-push-provider/` |
| [security/](security/) | security-expert | Security reviews. [Auth and console review](security/auth-and-console-review.md): rules A1 to A40, vetoes V1 to V6, the tests in §15, env vars per site in §16 |
| [api/](api/) | each building agent | API notes another agent builds from. [data-profiles.md](api/data-profiles.md) (data-auth-engineer: `profiles`, the role lock, the signup trigger, promotion SQL, RLS tests); [data-auth-settings.md](api/data-auth-settings.md) (data-auth-engineer: the single checklist of Supabase Auth dashboard settings); [auth.md](api/auth.md) (supabase-auth-engineer: the function guards, the public exceptions and the canonical auth URL list for both hosts) |
| [design/flows/auth.md](design/flows/auth.md) | ux-designer-apple-hig | Flow spec for sign up, log in, log out, forgot password, Continue with Google and the non-admin Agents page: screens, states, copy, accessibility, iPhone device tests |
| `auth/` | supabase-auth-engineer | Owner runbooks: the Google OAuth client (main site only), callback URLs per origin, the console account, TOTP enrolment and recovery (second authenticator, setup key offline: D20), the first `super_admin` sequence. Supabase dashboard settings themselves are in `api/data-auth-settings.md` |

Other: [design/hearthlist-landing-page-design.html](design/hearthlist-landing-page-design.html), the original landing-page design export (reference only).

## Decisions these docs recommend

1. Ship a **PWA first** at `/app/` on the same Netlify site as the landing page; consider Capacitor only if iOS install/push numbers are poor or an App Store listing is needed ([02](02-pwa-installability.md)).
2. **Netlify Functions** hold every secret and every third-party call; **Supabase** provides Auth, Postgres with RLS, and private photo storage ([03](03-architecture.md)).
3. **Google Places finds candidate pros; it does not vet them.** Nothing is labelled "vetted" until Hearthlist's own checks exist ([01](01-use-case-and-scoring.md)).
4. The **Agent Console** runs on its own Netlify site (`console-site/` + `netlify/functions-console/`, at the root of its own host), opens only for `super_admin` with TOTP MFA whose user id is also in `CONSOLE_ADMIN_USER_IDS` (fail closed), and commits only on the owner's Approve (after a fresh TOTP), through a single-repo, contents-only token, with a server-enforced path allow-list; Approve publishes both sites ([04](04-agent-console.md), D13, D16, D22, D23).
5. **Sign-in is Supabase Auth** (email and password, Continue with Google), and only the project URL and publishable key are used, never the secret key, Supabase Edge Functions included ([ADR 0002](adr/0002-supabase-auth-and-roles.md), D10, D11, D17).
6. **Keep all existing files**; nothing needs deleting ([06](06-existing-repo-review.md)).

## Open questions for the owner

Decided questions moved to [decisions.md](decisions.md) (the 2026-12-07 answers are D15 to D23: round 1 is D15 to D21, round 2 is D22 `CONSOLE_ADMIN_USER_IDS`, fail closed, and D23 Approve auto-publishes both sites). Still open: the console host name (picked when the console site is created), the exact Supabase region value, the auth email sender and help address (placeholders `[AUTH SENDER]` and `[HELP EMAIL]` until the owner supplies real ones), the flow-spec details Q1 and Q5; held for Vera: pro photo access (ADR 0002 §9 row c); CAPTCHA is Turnstile non-interactive (Vera's recommendation, decided unless the owner objects); product: paying pros through Hearthlist and the fee, how pros are vetted, photo AI.

## How the research was done

Official docs were read through a web-scraping tool, because this build environment couldn't reach most documentation sites directly. Quoted limits and prices are as published in December 2026. Check them again before relying on them for money or launch decisions.
