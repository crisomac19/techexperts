# Hearthlist docs

Context for the people and the agent team building Hearthlist: a mobile-first, installable web app (PWA) on Netlify where households track home repairs, share the work, get reminders, see photo evidence of finished jobs, and get quotes from local pros when nobody at home can do the job.

Research date for files 01 to 06: **December 2026**. Each file lists its sources and a "Not yet verified" section. Treat anything listed there as open until checked.

## Start here

| Read | For |
|---|---|
| [hearthlist-product-document.md](hearthlist-product-document.md) | **Source of truth.** Audience ("Jessica"), brand voice, design system and tokens, landing-page PRD, content-integrity rules |
| [chore-app-agent-build-plan.md](chore-app-agent-build-plan.md) | The owner's plan: APIs (from the [Vibe Coding API Directory](https://mcp-api.netlify.app/)), five agents, four phases, data model, rules for all agents |
| [deployment-netlify.md](deployment-netlify.md) | How this repo deploys to Netlify today (manual deploys, env vars, the chat function) |

## Research set

| # | File | Answers |
|---|---|---|
| 01 | [01-use-case-and-scoring.md](01-use-case-and-scoring.md) | The use case and its flows; a **task urgency score** and a **pro match score from Google Places fields**, with costs and policy limits. (Replaces the template's "beach day" score) |
| 02 | [02-pwa-installability.md](02-pwa-installability.md) | What makes the app installable on iPhone and Android, iOS push rules, the manifest, the service worker plan, and when to use Capacitor or a TWA instead |
| 03 | [03-architecture.md](03-architecture.md) | Static Netlify site + Netlify Functions + Supabase; function time limits; env vars; data model changes; key flows; phase gates |
| 04 | [04-agent-console.md](04-agent-console.md) | The in-app Agent Console: listing `.claude/agents`, chatting via a function, propose → Approve → GitHub commit → Netlify redeploy; password gate, fine-grained token, path allow-list, rate limits; long jobs with background functions + Blobs |
| 05 | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) | Test layers, Playwright for PWAs (service workers, offline, devices), axe scans, WCAG 2.2 AA checks, console security tests, real-device checklist |
| — | [expert-roster.md](expert-roster.md) | The agent team: 12 roles (orchestrator, agent-builder, architect, API, PWA, security, console, Sable, Wren, QA, Netlify, data & auth), one-line jobs, write areas, and a skills matrix showing who shares each skill |
| 06 | [06-existing-repo-review.md](06-existing-repo-review.md) | What to do with the files already in the repo (keep all; how they fit) |

Other: [design/hearthlist-landing-page-design.html](design/hearthlist-landing-page-design.html), the original landing-page design export (reference only).

## Decisions these docs recommend

1. Ship a **PWA first** at `/app/` on the same Netlify site as the landing page; consider Capacitor only if iOS install/push numbers are poor or an App Store listing is needed ([02](02-pwa-installability.md)).
2. **Netlify Functions** hold every secret and every third-party call; **Supabase** provides Auth, Postgres with RLS, and private photo storage ([03](03-architecture.md)).
3. **Google Places finds candidate pros; it does not vet them.** Nothing is labelled "vetted" until Hearthlist's own checks exist ([01](01-use-case-and-scoring.md)).
4. The **Agent Console** commits only on the owner's Approve, through a single-repo, contents-only token, with a server-enforced path allow-list ([04](04-agent-console.md)).
5. **Keep all existing files**; nothing needs deleting ([06](06-existing-repo-review.md)).

## Open questions for the owner

- Pay pros through Hearthlist (Stripe Connect) or let households pay pros directly? If through Hearthlist, what fee? (Product document pricing FAQ; build plan.)
- How are pros vetted: phone code only, or license and ID checks too?
- Photo AI: Claude (already used here) or Gemini (in the build plan), or neither at first?
- Supabase Pro ($25/month, never pauses) from the first real household, or stay on Free while testing?
- Commit approved changes straight to `main`, or to a branch with a deploy preview first ([04](04-agent-console.md) section 6)?

## How the research was done

Official docs were read through a web-scraping tool, because this build environment couldn't reach most documentation sites directly. Quoted limits and prices are as published in December 2026. Check them again before relying on them for money or launch decisions.
