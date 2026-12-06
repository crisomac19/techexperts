# Deploying the Hearthlist landing page to Netlify

The landing page is deployed to **Netlify by hand** (no CI pipeline). This file covers what gets deployed, the one secret it needs, and how to deploy.

## What gets deployed

| Path | What it is |
|---|---|
| `site/` | The static landing page Netlify publishes: `index.html`, `assets/css`, `assets/js`, `assets/fonts` (self-hosted Inter and DM Serif Display), `assets/favicon.svg`. No build step. |
| `netlify/functions/chat.mjs` | Netlify Function behind the chat widget, served at `/api/chat`. It calls the Claude API and streams the reply back as plain text. |
| `netlify/lib/system-prompt.mjs` | The chatbot's instructions and product facts. Update it whenever pricing or features in `docs/hearthlist-product-document.md` change. |
| `netlify.toml` | Tells Netlify to publish `site/`, find functions in `netlify/functions/`, and set security headers. |
| `package.json` | The function's only dependency, `@anthropic-ai/sdk`. Netlify installs it during deploy. |

The original design export is kept at `docs/design/hearthlist-landing-page-design.html` for reference. It is a design-tool bundle (desktop and mobile frames), not the page that ships. The shipped page in `site/` is a responsive conversion of the desktop frame, with the mobile hamburger menu and type scale taken from the mobile frame.

## The one secret: `ANTHROPIC_API_KEY`

The chat widget needs a Claude API key. The key lives only in Netlify's environment variables and is read by the function on the server. It is never in the repo and never sent to the browser.

1. Create a key in the Claude Console (console.anthropic.com) → **API Keys**. Set a monthly **spend limit** there too: the chat endpoint is public, so the limit is your cost ceiling if someone abuses it.
2. In Netlify: **Site configuration → Environment variables → Add a variable**.
   - Key: `ANTHROPIC_API_KEY`
   - Value: the key
   - Scopes: make sure **Functions** is included
3. **Redeploy** after adding or changing it. Functions only pick up environment variables at deploy time.

If the key is missing, the widget shows "The helper isn't configured yet" and the function logs say `ANTHROPIC_API_KEY is not set`.

## How to deploy

> **Important:** Netlify's drag-and-drop deploy (dropping a folder on the Deploys page) only uploads static files. It does **not** build Netlify Functions, so the page would load but the chatbot would return 404. Use one of the two options below.

### Option A: Connect the GitHub repo (simplest)

1. Netlify → **Add new site → Import an existing project → GitHub** → pick `crisomac19/techexperts`.
2. Branch: `main`. Leave **Build command** empty and **Publish directory** as `site` (both come from `netlify.toml`).
3. Add `ANTHROPIC_API_KEY` (above), then trigger a deploy.

Netlify redeploys on every push to `main`. If you want to keep deploys fully manual, turn on **Stop auto publishing** under Deploys and publish each deploy yourself.

### Option B: Netlify CLI from your computer

From the repository root:

```bash
npm install
```

```bash
npx netlify-cli login
```

```bash
npx netlify-cli deploy --prod
```

The first `deploy` asks you to link or create a site. Use `npx netlify-cli deploy` without `--prod` to get a preview URL first.

### After deploying, check

- The page loads at the site URL, fonts look right (serif headings), and the mobile menu opens below 1024px wide.
- The **Ask Hearthlist** button opens the chat and a question gets a streamed answer.
- If the chat fails: Netlify → **Logs → Functions → chat** shows the error (missing key, invalid key, rate limit).

## Running locally

```bash
npm install
```

```bash
ANTHROPIC_API_KEY=your-key npx netlify-cli dev
```

`netlify dev` serves `site/` and the function together at http://localhost:8888. Opening `site/index.html` directly works for the page but not the chat.

## Chatbot details

- Model: `claude-opus-5-5` at `effort: "low"`, which keeps chat replies quick. Change `MODEL` in `netlify/functions/chat.mjs` to switch models.
- Server-side fallback is on (`fallbacks: "default"`): if a safety classifier wrongly declines a normal question, the API retries it on Anthropic's recommended fallback model instead of failing.
- Limits enforced by the function: 20 messages per conversation and 2,000 characters per user message, 4,096 output tokens per reply. The widget keeps history in the page only; nothing is stored.
- No rate limiting beyond that. Before real traffic, consider Netlify's rate limiting rules on `/api/chat` and keep the Console spend limit in place.
- The bot is told the product is pre-launch: it must not claim people can book pros, sign in or use the app yet, and must not invent stats, reviews or dates.

## Still placeholders on the page

These are visible on purpose and must be replaced before a public launch (see the integrity rules in the product document):

- Waitlist, newsletter and "Email Me My Home Checklist" forms have no backend; they show a "coming soon" toast. Netlify Forms or an email platform can be wired in later.
- "See Hearthlist in action" video, Sign In, For Pros, Help, and footer links point to `#` anchors.
- `[SOURCED RANGE]` in the DIY guidance mockup and `[LEGAL ENTITY NAME]` in the footer.
- The three statistics in the Problem section must be re-verified against their sources.
