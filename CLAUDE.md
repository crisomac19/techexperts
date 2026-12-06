# Hearthlist (techexperts repo)

Hearthlist is a pre-launch app that helps couples and households track home maintenance, share jobs fairly and book vetted local pros. This repo holds its product docs and its marketing landing page.

## Where things are

- `docs/hearthlist-product-document.md`: the source of truth for audience (the "Jessica" avatar), brand voice, design system (colors, type, tokens) and the landing page PRD. Read it before writing copy or UI.
- `docs/design/hearthlist-landing-page-design.html`: the original design export (a bundled design-tool file). Reference only; it is not what ships.
- `docs/deployment-netlify.md`: how the site is deployed and configured.
- `docs/README.md`: index of the app research (01 use case and scoring, 02 PWA installability, 03 architecture, 04 Agent Console, 05 testing and accessibility, 06 existing-repo review) and `docs/chore-app-agent-build-plan.md`. Read the relevant file before building the PWA (`site/app/`) or the Agent Console (`site/console/`).
- `site/`: the static landing page that ships (plain HTML/CSS/JS, no build step).
- `netlify/functions/chat.mjs` + `netlify/lib/system-prompt.mjs`: the Claude-powered chat helper at `/api/chat`.

## Rules

- Folder names are lowercase (`docs/`, not `Docs/`).
- Hosting is **Netlify, deployed manually by the owner**. Keep `netlify.toml` working with no build command; publish dir is `site`, functions dir is `netlify/functions`. Drag-and-drop deploys don't run functions, so the docs point to Git import or the Netlify CLI.
- The Claude API key is the Netlify environment variable `ANTHROPIC_API_KEY`. Never commit a key, never put it in front-end code, never call the Claude API from the browser.
- Use the official `@anthropic-ai/sdk` in functions. Current chat model: `claude-opus-5-5`.
- When product facts change (pricing, features, what's live), update the product document, the page, and `netlify/lib/system-prompt.mjs` together.
- Content integrity: no invented testimonials, user counts, ratings, press logos or stats. Anything not yet real stays marked as a placeholder; every statistic links to its source.
- Accessibility per the design system: WCAG 2.2 AA contrast, visible focus rings, keyboard support, respect `prefers-reduced-motion`.
