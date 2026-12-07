# techexperts: Hearthlist

Product docs and landing page for **Hearthlist**, a pre-launch app that helps couples share home maintenance and book vetted local pros.

- `docs/hearthlist-product-document.md`: research, brand and design system, landing page PRD
- `docs/README.md`: index of the app research (PWA, architecture, Agent Console, testing) and the agent build plan
- `docs/design/`: original landing page design export
- `.claude/agents/`, `.claude/skills/`: the expert agent team (see `docs/expert-roster.md`) and the skills each agent preloads
- `docs/decisions.md`: owner decisions
- `site/`: the static landing page
- `netlify/`: the Claude-powered chat helper (Netlify Function)

Deploying: see [docs/deployment-netlify.md](docs/deployment-netlify.md). The site needs one Netlify environment variable, `ANTHROPIC_API_KEY`.
