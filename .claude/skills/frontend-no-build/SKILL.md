---
name: frontend-no-build
description: "Building Hearthlist front ends without a build step: semantic HTML, modern CSS with design-token custom properties, plain ES modules, vendored pinned libraries, small components, progressive enhancement and performance budgets. Use when writing or reviewing code in site/app, site/console or the landing page."
metadata:
  roster-id: S22
---

# Front end without a build step

Decided: static front end, no build command (`CLAUDE.md`, `docs/decisions.md`). The product document's Implementation Guidelines mention Tailwind, DaisyUI, React and Framer Motion; those assume a build step and **don't apply** unless an ADR changes the decision. Use the same tokens as CSS custom properties instead.

## Structure (`site/app/`)
`index.html` (shell), `css/tokens.css`, `css/app.css`, `js/main.js` (router), `js/views/*.js`, `js/components/*.js`, `js/data/*.js` (Supabase access, owned by data-auth-engineer), `js/lib/{camera,push,offline}.js`, `vendor/` (pinned libraries, e.g. `supabase-js` ESM build, with version in the filename).

## Rules
- `<script type="module">`; no globals; small modules with clear exports.
- Semantic HTML first (`button`, `nav`, `main`, `dialog`, `form`, `label`); ARIA only to fill gaps.
- Event delegation with `data-action` attributes (as the landing page does).
- Render user data with `textContent` / `createElement`, never `innerHTML` with data.
- Vendored libraries are pinned and self-hosted: no runtime CDN, so CSP stays `'self'`.
- Icons: Heroicons SVG (MIT), inline with `currentColor`; custom home-system icons on the same 24 px grid.
- Progressive enhancement: the app shell works before data loads; skeletons, not spinners.

## Budgets (mobile)
Initial JS ≤ 100 KB compressed (excluding vendored Supabase), LCP ≤ 2.5 s on a mid-range phone, no layout shift from images (set width/height). Fonts: reuse the landing page's self-hosted Inter and DM Serif Display files.
