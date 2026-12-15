# Agent knowledge

Each agent in `.claude/agents/` has a folder here, named after the agent. Every agent's definition has a "Before you answer" section: read every file in your own folder first, and prefer it over memory.

- `docs/`: reference notes taken from the official documentation. Each note lists its source links and fetch date, says what the docs say, then what that means for Hearthlist.
- `examples/`: two or three small worked examples that show what good looks like. Each runnable example has a README with the command to run it, what was verified (and when), and what wasn't.

## Rules

- **Sources first.** A fact in a note comes from the cited page. Where something couldn't be fetched or checked, the note says so.
- **Examples must run.** Code examples were run on 2026-12-07 (Node 22; Playwright 1.63 with Chromium; Python 3). Re-run an example after changing it and update its "Verified" line.
- **Who edits.** Knowledge is part of each agent's definition, so changes go through `agent-builder`, with the owner's approval. Agents don't edit their own folder. In the Agent Console, `knowledge/` is on the path deny-list, so console agents can't change it.
- **No secrets.** Keys in examples are dummies built at runtime. Real keys live only in Netlify environment variables.

## Running the examples

Most examples need only Node 22 (netlify-engineer 01 is Python 3, `python3 -m unittest`). Some import packages; install them in a scratch folder outside the repo, then run the tests from there, so `node_modules` never lands in the repo:

| Package | Used by |
|---|---|
| `@anthropic-ai/sdk` | agent-console-engineer 01 |
| `@netlify/blobs` | netlify-engineer 03 |
| `@electric-sql/pglite` | data-auth-engineer 01 |
| `stripe` | api-integration-expert 01 |
| `@playwright/test`, `@axe-core/playwright`, `http-server` | qa-engineer 01–02 (run with `npx playwright test -c playwright.config.mjs --trace off`) |
| `playwright` (Chromium) | mobile-pwa-expert 02–03, ui-designer-apple-liquid-glass 02 |

With Node 22, pass test files rather than a folder: `node --test knowledge/<agent>/examples/<example>/*.test.mjs`.

## Index

### agent-builder

Docs: [Claude Code subagent files](agent-builder/docs/01-subagent-file-format.md); [Claude Code skills: format and frontmatter](agent-builder/docs/02-skill-format.md); [Skill authoring best practices (Anthropic)](agent-builder/docs/03-skill-authoring-best-practices.md)

Examples: [Example 1: a team lint for agents, skills and knowledge](agent-builder/examples/01-team-lint/); [Example 2: a new agent and its skill, validated](agent-builder/examples/02-new-agent-and-skill/); [Example 3: proposing a change to an agent, for the owner to approve](agent-builder/examples/03-change-proposal.md)

### agent-console-engineer

Docs: [Claude Messages API](agent-console-engineer/docs/01-claude-messages-api.md); [Claude models (current as of the fetch)](agent-console-engineer/docs/02-claude-models.md); [Streaming Messages](agent-console-engineer/docs/03-claude-streaming.md); [Tool use (client tools and the agent loop)](agent-console-engineer/docs/04-claude-tool-use.md); [GitHub REST: repository contents (single files)](agent-console-engineer/docs/05-github-contents-api.md); [GitHub REST: multi-file commits with the Git database API](agent-console-engineer/docs/06-github-git-database-commits.md)

Examples: [Example 1: the Agent Console tool loop](agent-console-engineer/examples/01-claude-tool-loop/); [Example 2: commit an approved proposal to main (fast-forward only)](agent-console-engineer/examples/02-github-commit-flow/)

### api-integration-expert

Docs: [Stripe webhooks](api-integration-expert/docs/01-stripe-webhooks.md); [Stripe idempotent requests and errors](api-integration-expert/docs/02-stripe-idempotency-and-errors.md); [Google Places API (New): Nearby Search and field masks](api-integration-expert/docs/03-google-places-nearby-search.md); [Resend: send an email](api-integration-expert/docs/04-resend-email.md); [Twilio Verify: phone verification](api-integration-expert/docs/05-twilio-verify.md); [OneSignal web push](api-integration-expert/docs/06-onesignal-web-push.md)

Examples: [Example 1: verify a Stripe webhook, then process each event once](api-integration-expert/examples/01-stripe-webhook-verify/); [Example 2: Places Nearby Search with a field mask, and the pro match score](api-integration-expert/examples/02-places-pro-finder/); [Example 3: send email through Resend with retries that can't double-send](api-integration-expert/examples/03-resend-retry-idempotent/)

### data-auth-engineer

Docs: [Supabase Row Level Security (RLS)](data-auth-engineer/docs/01-supabase-row-level-security.md); [Supabase Storage access control and signed URLs](data-auth-engineer/docs/02-supabase-storage-access-control.md); [Supabase API keys and JWTs](data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md)

Examples: [Example 1: household RLS and chore-photo storage policies, tested](data-auth-engineer/examples/01-household-rls-pglite/); [Example 2: a pro gets a photo through a short-lived signed URL](data-auth-engineer/examples/02-pro-signed-photo-url/)

### home-repair-expert

Docs: [Smoke alarms and carbon monoxide alarms (USFA, CPSC)](home-repair-expert/docs/01-smoke-and-co-alarms.md); [Mold: when you can clean it, when to stop (EPA)](home-repair-expert/docs/02-epa-mold.md); [Lead paint in older homes (EPA)](home-repair-expert/docs/03-epa-lead-paint.md); [GFCI outlets and breakers (NFPA)](home-repair-expert/docs/04-nfpa-gfci.md); [Household water leaks: toilets and faucets (EPA WaterSense)](home-repair-expert/docs/05-epa-watersense-leaks.md); [Gas leaks and gas appliance faults (PHMSA)](home-repair-expert/docs/06-gas-leaks-and-gas-appliances.md); [Electrical work and permits (CPSC)](home-repair-expert/docs/07-electrical-work-and-permits.md); [Water heaters: scald temperature and the relief valve (CPSC, DOE)](home-repair-expert/docs/08-water-heaters.md); [Asbestos in older homes (EPA)](home-repair-expert/docs/09-epa-asbestos.md); [Structural warning signs (HUD, EPA)](home-repair-expert/docs/10-structural-warning-signs.md); [Flood water and sewage cleanup (CDC, EPA)](home-repair-expert/docs/11-flood-and-sewage-cleanup.md)

Examples: [Example 1: a dripping tap](home-repair-expert/examples/01-dripping-tap.md); [Example 2: a running toilet](home-repair-expert/examples/02-running-toilet.md); [Example 3: a tripped GFCI outlet](home-repair-expert/examples/03-tripped-gfci.md)

### mobile-pwa-expert

Docs: [Web app manifest](mobile-pwa-expert/docs/01-web-app-manifest.md); [Service worker lifecycle and caching](mobile-pwa-expert/docs/02-service-worker-and-caching.md); [Install prompts on Android and iOS](mobile-pwa-expert/docs/03-install-prompts-ios-android.md)

Examples: [Example 1: a manifest that meets the install criteria, and a checker](mobile-pwa-expert/examples/01-manifest-check/); [Example 2: an offline app shell, with a test that proves it](mobile-pwa-expert/examples/02-offline-shell/); [Example 3: an in-app install button (Android and desktop Chromium)](mobile-pwa-expert/examples/03-install-button/)

### netlify-engineer

Docs: [Netlify Functions: handler, config and limits](netlify-engineer/docs/01-functions-api-and-limits.md); [Environment variables in functions](netlify-engineer/docs/02-environment-variables.md); [Netlify Blobs](netlify-engineer/docs/03-netlify-blobs.md); [Custom headers](netlify-engineer/docs/04-custom-headers.md); [Background and scheduled functions](netlify-engineer/docs/05-background-and-scheduled-functions.md); [Rate limiting](netlify-engineer/docs/06-rate-limiting.md)

Examples: [Example 1: the target `netlify.toml`, with a checker](netlify-engineer/examples/01-headers-config-check/); [Example 2: a function in the documented shape, tested without the Netlify CLI](netlify-engineer/examples/02-function-handler-test/); [Example 3: a background job that reports progress through Netlify Blobs](netlify-engineer/examples/03-background-job-progress/)

### orchestrator

Docs: [Building effective agents (Anthropic)](orchestrator/docs/01-building-effective-agents.md); [Claude Code subagents: what the orchestrator relies on](orchestrator/docs/02-claude-code-subagents.md); [Agent teams vs subagents](orchestrator/docs/03-agent-teams-vs-subagents.md)

Examples: [Example 1: a task plan with parallel waves, checked by code](orchestrator/examples/01-task-plan-parallel-lanes/); [Example 2: routing Handoff blocks to the next expert](orchestrator/examples/02-handoff-routing.md); [Example 3: a phase-gate verdict for the owner](orchestrator/examples/03-gate-verdict-g1.md)

### qa-engineer

Docs: [Playwright: writing tests, locators, best practices](qa-engineer/docs/01-writing-tests-locators-best-practices.md); [Playwright: configuration, projects, device emulation](qa-engineer/docs/02-config-projects-emulation.md); [Playwright: network mocking and service workers](qa-engineer/docs/03-network-mocking-and-service-workers.md); [Playwright: accessibility testing with axe](qa-engineer/docs/04-accessibility-testing-axe.md)

Examples: [Example 1: phone e2e with mocked Supabase and an axe scan](qa-engineer/examples/01-e2e-phone-axe/); [Example 2: WCAG 2.2 checks that axe can't make on its own](qa-engineer/examples/02-wcag22-beyond-axe/)

### security-expert

Docs: [OWASP: session management (Agent Console login)](security-expert/docs/01-owasp-session-management.md); [OWASP: CSRF prevention](security-expert/docs/02-owasp-csrf.md); [OWASP: secrets management](security-expert/docs/03-owasp-secrets-management.md); [OWASP: LLM prompt injection prevention](security-expert/docs/04-owasp-llm-prompt-injection.md); [OWASP: HTTP security headers and password storage](security-expert/docs/05-owasp-headers-and-password-storage.md); [GitHub fine-grained personal access tokens](security-expert/docs/06-github-fine-grained-pat.md)

Examples: [Example 1: the server-side path allow-list](security-expert/examples/01-path-allow-list/); [Example 2: console password, session cookie and CSRF checks (superseded; only the Origin check is current)](security-expert/examples/02-session-and-origin/); [Example 3: secret scan on every proposal](security-expert/examples/03-secret-scan/)

### software-architect

Docs: [Architecture decision records (ADRs)](software-architect/docs/01-architecture-decision-records.md); [Supabase architecture](software-architect/docs/02-supabase-architecture.md); [Netlify building blocks and their limits](software-architect/docs/03-netlify-building-blocks.md)

Examples: [Example 1: an ADR, and a checker that keeps ADRs honest](software-architect/examples/01-adr-push-provider/); [Example 2: an API note another agent can build on](software-architect/examples/02-api-note-pro-photo-url.md); [Example 3: a data-flow spec that places every step](software-architect/examples/03-data-flow-complete-chore-with-photo.md)

### supabase-auth-engineer

Docs: [Supabase Auth: overview and sessions](supabase-auth-engineer/docs/01-supabase-auth-overview-and-sessions.md); [Supabase password auth, email confirmation and password reset](supabase-auth-engineer/docs/02-supabase-password-auth-and-reset.md); [Supabase: Login with Google](supabase-auth-engineer/docs/03-supabase-login-with-google.md); [Supabase: PKCE flow and redirect URLs](supabase-auth-engineer/docs/04-supabase-pkce-and-redirect-urls.md); [supabase-js auth methods](supabase-auth-engineer/docs/05-supabase-js-auth-methods.md); [Supabase JWTs, signing keys and JWKS](supabase-auth-engineer/docs/06-supabase-jwt-signing-keys-and-jwks.md); [Supabase API keys: publishable, secret and legacy](supabase-auth-engineer/docs/07-supabase-api-keys-publishable-vs-secret.md); [Supabase RLS for profiles: auth.uid(), per-command policies, column privileges](supabase-auth-engineer/docs/08-supabase-rls-policies-and-column-privileges.md); [Supabase: a profiles table linked to auth.users, filled by a trigger](supabase-auth-engineer/docs/09-supabase-profiles-table-and-signup-trigger.md)

Examples: [Example 1: Continue with Google and the PKCE callback](supabase-auth-engineer/examples/01-pkce-callback/); [Example 2: forgot password, update password, log out](supabase-auth-engineer/examples/02-reset-password-flow/); [Example 3: the guard every Netlify Function uses](supabase-auth-engineer/examples/03-function-auth-guard/)

### ui-designer-apple-liquid-glass

Docs: [HIG: materials and Liquid Glass](ui-designer-apple-liquid-glass/docs/01-hig-materials-liquid-glass.md); [HIG: color and Dark Mode](ui-designer-apple-liquid-glass/docs/02-hig-color-and-dark-mode.md); [HIG: typography and Dynamic Type](ui-designer-apple-liquid-glass/docs/03-hig-typography.md); [HIG: layout, buttons, tab bars, toolbars, motion](ui-designer-apple-liquid-glass/docs/04-hig-layout-buttons-bars-motion.md)

Examples: [Example 1: contrast checks for tokens and for text on glass](ui-designer-apple-liquid-glass/examples/01-glass-contrast-check/); [Example 2: the floating glass tab bar, with its accessibility fallbacks](ui-designer-apple-liquid-glass/examples/02-glass-tab-bar/)

### ux-designer-apple-hig

Docs: [HIG: tab bars, sheets and alerts (navigation and interruption)](ux-designer-apple-hig/docs/01-hig-navigation-sheets-alerts.md); [HIG: onboarding, launching and writing](ux-designer-apple-hig/docs/02-hig-onboarding-launching-writing.md); [HIG: privacy and permission requests](ux-designer-apple-hig/docs/03-hig-privacy-permissions.md); [HIG: notifications and managing notifications](ux-designer-apple-hig/docs/04-hig-notifications.md)

Examples: [Example 1: flow spec, "Complete a job with photo evidence"](ux-designer-apple-hig/examples/01-flow-spec-complete-job-with-photo.md); [Example 2: journey, "Get reminders on iPhone" (install, then push permission)](ux-designer-apple-hig/examples/02-ios-install-and-push-journey.md); [Example 3: UX copy review against the HIG Writing guidance](ux-designer-apple-hig/examples/03-ux-copy-review.md)
