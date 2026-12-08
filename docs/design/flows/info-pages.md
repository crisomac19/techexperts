# Flow spec: Info pages (How it works, Resources, Guide), header and footer

Owner: Wren (UX). Status: draft for review, 2026-12-08, card W0-W of the v1 plan. Design only: nothing here is built or live.
Format: `ux-flows` skill. Scope: D24 in `docs/decisions.md` (`/how-it-works/`, `/resources/`, `/guide/`, linked from header or footer). Juno builds the static pages (D27: `site/how-it-works/`, `site/resources/`, `site/guide/`); Sable's visual spec supplies the CSS blocks.
Sources: `docs/deployment-netlify.md` §3, §9, §11; `docs/auth/README.md`; `docs/api/data-auth-settings.md`; `docs/api/data-profiles.md`; `docs/hearthlist-product-document.md` (voice); `docs/decisions.md` (D10, D13, D23, D24, D28, A13).

## 1. Rules for all three pages

- Plain HTML on the main site, no build step, no app code. They are outside the app's scope (`/app/`), so the service worker doesn't control them.
- **No link to the console host, ever** (A13). The pages may say the console exists, in words, without an address. If a step needs the console's address, it says "your console site's address" in plain text and never makes it a link.
- **Nothing claims something is live that isn't** (`content-integrity`). Hearthlist is pre-launch. No "sign up now", no prices, no counts, no testimonials, no "vetted".
- No secret value, key or token appears. Variable **names** may (they are in the public repo). Where the guide says "keep it secret" it says where it lives and never shows an example value.
- Brand voice: calm, warm, plain, next step first. No blame. "You" for the reader, "we" only for the project team and rarely.
- Static pages, so the usual state columns reduce to what matters. Each page's state table is below.
- The landing page's "Sign In" link stays a placeholder (`#signin`, D10). These pages add no Log in link either (2.3).
- Every page: one h1, a skip link as the first focusable element, `<main id="main">`, landmarks (`header`, `nav aria-label`, `main`, `footer`), `document.title` "{Page name} – Hearthlist", 44 px targets, visible 2 px Hearth Teal focus, works at 320 px and 200 % text, respects reduced motion and dark mode.
- Links to other sites are normal links in the same tab. After the link text, the host appears as small text ("docs.netlify.com") so she sees where it goes. No `target="_blank"`.

## 2. Names and labels (and one decision for the owner)

### 2.1 The label for `/how-it-works/` (owner to confirm)

The landing page already has a nav item **How It Works** that points to its own `#how-it-works` section. A second item with the same name going to a different place is confusing: "How It Works" would mean two things on one site.

Proposal: the page keeps the address `/how-it-works/` (the owner asked for it) and is named **Inside Hearthlist** everywhere it is labelled: header, footer, the link from the app, and the page's h1 and HTML title. The landing page's nav and anchor are untouched.

Why this name: the page explains the product in plain words and how it is put together (the app, the sign-in, who can change the site). "Inside" says that, and it can't be mistaken for the landing page's section.

Alternatives, in my order of preference: **How Hearthlist is built** (clearest for the technical reader, less warm for Jessica); **Behind the scenes** (warm, vaguer). Owner decides; the choice changes only the label text in the table in 2.2, nothing else.

### 2.2 Labels (exact)

| Where | Label | Goes to |
|---|---|---|
| Header, info pages | Inside Hearthlist | `/how-it-works/` |
| Header, info pages | Resources | `/resources/` |
| Header, info pages | Setup guide | `/guide/` |
| Footer, info pages and proposal for the landing page | Inside Hearthlist · Resources · Setup guide | same |
| The app's Home link and Account row | Inside Hearthlist (app-shell.md §5, §7) | `/how-it-works/` |
| Page h1 | Inside Hearthlist · Resources · Set up and deploy Hearthlist | |
| HTML title | Inside Hearthlist – Hearthlist · Resources – Hearthlist · Setup guide – Hearthlist | |

If the owner picks another label for `/how-it-works/`, the Home link and Account row in the app should match it. Those are the only other places.

### 2.3 Header (info pages)

```
390 px
+--------------------------------------+
| Hearthlist (logo, link to /)         |
| Inside Hearthlist  Resources  Setup  |  three links, wrap if needed
| guide                                |
+--------------------------------------+
```

- Logo and wordmark link to `/` (the landing page). Name "Hearthlist, home".
- Three text links, no hamburger menu (three items fit; a menu hides them). They wrap under the logo at 390 px, each at least 44 px high and spaced 8 px.
- The current page's link has `aria-current="page"`, bold text and a 2 px underline, never colour alone.
- **No Log in, Sign In, Start free trial or other button.** The landing page's own "Sign In" remains a placeholder (D10). Adding a working log-in link here would announce a launch the owner hasn't made.
- The header is not sticky on the phone (it would eat space and cover focus).

### 2.4 Footer (info pages)

```
+--------------------------------------+
| Learn                                |
| Inside Hearthlist                    |
| Resources                            |
| Setup guide                          |
|                                      |
| Hearthlist is pre-launch. It isn't   |
| open to the public yet.              |
|                                      |
| Need help? Email [HELP EMAIL]        |
| [TERMS LINK] · [PRIVACY LINK]        |
| (c) [YEAR] [LEGAL ENTITY NAME]       |
+--------------------------------------+
```

- The three links as a vertical list under the heading "Learn" (`<nav aria-label="Footer">`).
- The pre-launch line is true now and the owner removes it only when she launches (it sits in one place so it is easy to find; a comment in the HTML says so).
- Placeholders stay bracketed and visible (content-integrity rule 3): `[HELP EMAIL]`, `[TERMS LINK]`, `[PRIVACY LINK]`, `[YEAR]`, `[LEGAL ENTITY NAME]`. They are plain text, not links, until real.
- The help line is in the same place on every page and matches the app's auth screens (WCAG 3.2.6).

### 2.5 Proposal for the landing page (Juno owns the file; the owner approves)

Add to the existing footer "Resources" group: **Inside Hearthlist** (`/how-it-works/`), **Resources** (`/resources/`), **Setup guide** (`/guide/`). Do not rename or re-point the header's **How It Works** or the `#how-it-works` anchor. Leave **Sign In** as it is. The landing page's current Resources group items (`#blog`, `#checklists`, and so on) are placeholders; they stay, but "Blog" and "Seasonal Checklists" shouldn't link to pages that don't exist. That is a separate fix.

## 3. `/how-it-works/` (named Inside Hearthlist)

Goal: someone curious, or the owner's partner, can understand what Hearthlist is, what exists today, and who can change it, in two minutes on a phone.

### 3.1 Outline

| # | Section (h2) | Content, in plain words |
|---|---|---|
| 0 | h1 **Inside Hearthlist** + one-line intro | "Hearthlist helps couples and households keep up with home maintenance and share the work fairly. Here is what it is, what works today and how it's put together." |
| 1 | **What Hearthlist is for** | The problem, named kindly: one person ends up remembering everything. The idea: one shared list, reminders to whoever claimed the job, a photo to show it's done, and help from local pros when nobody at home can do it. This describes the plan. It says "Hearthlist is being built to" and never "Hearthlist lets you" |
| 2 | **What works today** (status) | A short list the owner confirms on publish day. Bracket placeholder where unknown: `[CONFIRM BEFORE PUBLISHING: which of these are live]`. Candidate rows: the landing page; the Ask Hearthlist helper on it; the app's log in and Account screen. Never "book a pro", "pricing", "reminders" or "household jobs" |
| 3 | **What isn't here yet** | "The shared job list, reminders, photos of finished jobs and local pros are still being built. None of them work yet." |
| 4 | **How it's put together** | Four short items in plain words: a website and an installable app (one codebase on Netlify, which also serves the pages); your account and data are kept in Supabase; the Ask Hearthlist helper uses Claude; Google can be used to log in. One sentence each. No keys, hosts or numbers |
| 5 | **Who can change the site** | "Hearthlist is built with a small team of AI assistants. They can only suggest changes. The owner reads every change line by line and approves it before anything goes live. The tool for that is private to the owner. It isn't open to anyone else, and it isn't linked from this site." Mentions that the console exists in words; no link, no address. Says "is private", not "is live" |
| 6 | **Your home, your data** | Only what is true and decided today: sign-in is by email and password, or Google; a photo or address is not collected yet because nothing here asks for one. Anything beyond that (storage, deletion, sharing) is a placeholder `[PRIVACY POLICY LINK, when it exists]`. No promises that aren't backed by the Privacy Policy |
| 7 | **Next** | Three plain links: **Resources**, **Setup guide**, and (if she wants to read the code) **Hearthlist on GitHub**. A line: "Questions? Email [HELP EMAIL]." |

Content-integrity checks for this page: no counts, no "trusted by", no "vetted", no price, no promise of a launch date. Any statistic would link to its source and carry its year; none is planned here.

### 3.2 States

| State | What she sees |
|---|---|
| Empty | n/a: static content |
| Loading | n/a: static HTML. No skeleton. Fonts swap without layout shift |
| Error | The site's own 404 for a bad address. No client errors exist on this page |
| Offline | The browser's own offline page, unless it was already loaded (not controlled by the app's service worker, which only covers `/app/`) |
| Permission denied | n/a: public page |
| Success | The page |

### 3.3 Layout and focus

Single column at 390 px, 16 px side padding, line length at most 70 characters on wide screens, body 16 px on 1.6 line height. Sections are `<section aria-labelledby>`. Status rows (section 2 above) use a list with text and an icon; "live" and "not live" are written words, never colour alone. Focus order is the DOM order: skip link, header links, then the page's links in reading order, then the footer.

## 4. `/resources/`

Goal: one page that holds every outside link the project relies on, grouped, so the owner and any helper can find the official source for a decision.

### 4.1 Page structure

```
390 px
Resources                       (h1)
The official guides, standards and
tools Hearthlist is built from. Links
go to other sites.

On this page                    (h2)
 Hearthlist and its files       (jump links, one per group)
 Design, accessibility, the web
 Netlify
 Supabase
 Claude and AI agents
 GitHub
 Google
 Payments, email, text, analytics
 Security
 Testing
 Research behind our numbers

Hearthlist and its files        (h2)
 - Hearthlist on GitHub
   github.com
 ...
Links last checked: [DATE, set when the owner or Quinn checks them]
```

- One `<h2>` per group with an id, one `<ul>` per group. Each list item is one link: the visible label, then the host in small text on its own line (so the link text is not repeated). Link text is the label only.
- A "Back to top" link at the end of each group is not needed on a phone; **On this page** jump links return focus to each h2.
- The list is static HTML written by hand; there is no search box, no filter, no sorting.
- The line "Links last checked: [DATE …]" is a visible placeholder until someone actually runs the check (Quinn, before publishing). Nothing here says all links work until that date is filled in.
- Two of the links are written by other people and may move. The page doesn't describe them beyond their titles.

### 4.2 The exact list

Rule used to build it: every `https` link to documentation, a standard, a tool, or a source that appears in `docs/`, `knowledge/`, `.claude/skills/` or `CLAUDE.md` (gathered with a recursive search, 204 unique addresses, 2026-12-08), plus the four links the owner named. Same page with and without a section anchor is one entry. Left out on purpose: raw API addresses (`api.anthropic.com`, `api.github.com`, `api.resend.com`, `places.googleapis.com`, `verify.twilio.com`, `api.supabase.com`, `cdn.onesignal.com`) which are endpoints, not pages; three developer-forum or issue-tracker threads cited as unverified reports in `auth.md` §13; and three competitor and market blog posts (`myhomemap.app`, `residelyapp.com`, `trycasa.com`) used for background research, not relied on. If the owner wants any of those added, they go under a new group "Background reading".

**Group 1: Hearthlist and its files** (id `project`)

| Label | Address |
|---|---|
| Hearthlist on GitHub | https://github.com/crisomac19/techexperts |
| Setup guide | `/guide/` (this site) |
| Vibe Coding API Directory | https://mcp-api.netlify.app/ |
| Inside Hearthlist | `/how-it-works/` (this site) |

(Neutral label for the directory: its page title and nothing more. No description.)

**Group 2: Design, accessibility and the web** (id `design-web`)

| Label | Address |
|---|---|
| Apple Human Interface Guidelines | https://developer.apple.com/design/human-interface-guidelines/ |
| Apple HIG: Accessibility | https://developer.apple.com/design/human-interface-guidelines/accessibility |
| Apple HIG: Alerts | https://developer.apple.com/design/human-interface-guidelines/alerts |
| Apple HIG: Buttons | https://developer.apple.com/design/human-interface-guidelines/buttons |
| Apple HIG: Color | https://developer.apple.com/design/human-interface-guidelines/color |
| Apple HIG: Dark Mode | https://developer.apple.com/design/human-interface-guidelines/dark-mode |
| Apple HIG: Launching | https://developer.apple.com/design/human-interface-guidelines/launching |
| Apple HIG: Layout | https://developer.apple.com/design/human-interface-guidelines/layout |
| Apple HIG: Managing notifications | https://developer.apple.com/design/human-interface-guidelines/managing-notifications |
| Apple HIG: Materials | https://developer.apple.com/design/human-interface-guidelines/materials |
| Apple HIG: Motion | https://developer.apple.com/design/human-interface-guidelines/motion |
| Apple HIG: Notifications | https://developer.apple.com/design/human-interface-guidelines/notifications |
| Apple HIG: Onboarding | https://developer.apple.com/design/human-interface-guidelines/onboarding |
| Apple HIG: Privacy | https://developer.apple.com/design/human-interface-guidelines/privacy |
| Apple HIG: Sheets | https://developer.apple.com/design/human-interface-guidelines/sheets |
| Apple HIG: Tab bars | https://developer.apple.com/design/human-interface-guidelines/tab-bars |
| Apple HIG: Toolbars | https://developer.apple.com/design/human-interface-guidelines/toolbars |
| Apple HIG: Typography | https://developer.apple.com/design/human-interface-guidelines/typography |
| Apple HIG: Writing | https://developer.apple.com/design/human-interface-guidelines/writing |
| App Store Review Guidelines (minimum functionality) | https://developer.apple.com/app-store/review/guidelines/#minimum-functionality |
| Apple Support: Add a website icon to your Home Screen | https://support.apple.com/guide/iphone/bookmark-favorite-webpages-iph42ab2f3a7/ios |
| WCAG 2.2 | https://www.w3.org/TR/WCAG22/ |
| WCAG 2.2: What's new | https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ |
| WCAG 2.2: Understanding the criteria | https://www.w3.org/WAI/WCAG22/Understanding/ |
| MDN: Service Worker API | https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API |
| MDN: Using Service Workers | https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers |
| MDN: The capture attribute | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture |
| MDN: Caching (PWAs) | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching |
| MDN: Making PWAs installable | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable |
| MDN: Offline and background operation | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation |
| MDN: Trigger the install prompt | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt |
| MDN: Web app manifest | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest |
| web.dev: Installation criteria | https://web.dev/articles/install-criteria |
| web.dev: Installation prompt | https://web.dev/learn/pwa/installation-prompt |
| Chrome: Lighthouse installable manifest | https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest |
| WebKit: Web Push for Web Apps on iOS and iPadOS | https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ |
| WebKit: Features in Safari 16.4 | https://webkit.org/blog/13966/webkit-features-in-safari-16-4/ |
| WebKit: Meet Declarative Web Push | https://webkit.org/blog/16535/meet-declarative-web-push/ |
| Android: Trusted Web Activities | https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities |
| Capacitor | https://capacitorjs.com/ |
| Capacitor: Push Notifications | https://capacitorjs.com/docs/apis/push-notifications |
| OneSignal docs | https://documentation.onesignal.com/ |
| OneSignal: Service worker | https://documentation.onesignal.com/docs/en/onesignal-service-worker |
| OneSignal: Web push for iOS | https://documentation.onesignal.com/docs/en/web-push-for-ios |
| OneSignal: Web push setup | https://documentation.onesignal.com/docs/en/web-push-setup |

**Group 3: Netlify** (id `netlify`)

| Label | Address |
|---|---|
| Netlify: Get started with the CLI | https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/ |
| Netlify: Build hooks | https://docs.netlify.com/build/configure-builds/build-hooks/ |
| Netlify: File-based configuration | https://docs.netlify.com/build/configure-builds/file-based-configuration/ |
| Netlify: Monorepos | https://docs.netlify.com/build/configure-builds/monorepos/ |
| Netlify: Blobs | https://docs.netlify.com/build/data-and-storage/netlify-blobs/ |
| Netlify: Environment variables overview | https://docs.netlify.com/build/environment-variables/overview/ |
| Netlify: Secrets Controller | https://docs.netlify.com/build/environment-variables/secrets-controller/ |
| Netlify: Functions API | https://docs.netlify.com/build/functions/api/ |
| Netlify: Background functions | https://docs.netlify.com/build/functions/background-functions/ |
| Netlify: Functions configuration | https://docs.netlify.com/build/functions/configuration/ |
| Netlify: Functions environment variables | https://docs.netlify.com/build/functions/environment-variables/ |
| Netlify: Functions, get started | https://docs.netlify.com/build/functions/get-started/ |
| Netlify: Functions overview | https://docs.netlify.com/build/functions/overview/ |
| Netlify: Scheduled functions | https://docs.netlify.com/build/functions/scheduled-functions/ |
| Netlify: Create deploys | https://docs.netlify.com/deploy/create-deploys/ |
| Netlify: Headers | https://docs.netlify.com/manage/routing/headers/ |
| Netlify: Rate limiting | https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ |
| Netlify pricing | https://www.netlify.com/pricing/ |
| Netlify: Introducing the Free plan | https://www.netlify.com/blog/introducing-netlify-free-plan/ |

**Group 4: Supabase** (id `supabase`)

| Label | Address |
|---|---|
| Supabase docs | https://supabase.com/docs |
| Supabase pricing | https://supabase.com/pricing |
| Supabase Auth | https://supabase.com/docs/guides/auth |
| Auth: CAPTCHA | https://supabase.com/docs/guides/auth/auth-captcha |
| Auth: Email templates | https://supabase.com/docs/guides/auth/auth-email-templates |
| Auth: Custom access token hook | https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook |
| Auth: Identity linking | https://supabase.com/docs/guides/auth/auth-identity-linking |
| Auth: Multi-factor authentication | https://supabase.com/docs/guides/auth/auth-mfa |
| Auth: TOTP | https://supabase.com/docs/guides/auth/auth-mfa/totp |
| Auth: Custom SMTP | https://supabase.com/docs/guides/auth/auth-smtp |
| Auth: Error codes | https://supabase.com/docs/guides/auth/debugging/error-codes |
| Auth: Identities | https://supabase.com/docs/guides/auth/identities |
| Auth: JWT fields | https://supabase.com/docs/guides/auth/jwt-fields |
| Auth: JWTs | https://supabase.com/docs/guides/auth/jwts |
| Auth: Managing user data | https://supabase.com/docs/guides/auth/managing-user-data |
| Auth: Password security | https://supabase.com/docs/guides/auth/password-security |
| Auth: Passwords | https://supabase.com/docs/guides/auth/passwords |
| Auth: Rate limits | https://supabase.com/docs/guides/auth/rate-limits |
| Auth: Change rate limits | https://supabase.com/docs/guides/auth/rate-limits/change |
| Auth: Redirect URLs | https://supabase.com/docs/guides/auth/redirect-urls |
| Auth: Sessions | https://supabase.com/docs/guides/auth/sessions |
| Auth: PKCE flow | https://supabase.com/docs/guides/auth/sessions/pkce-flow |
| Auth: Signing keys | https://supabase.com/docs/guides/auth/signing-keys |
| Auth: Login with Google | https://supabase.com/docs/guides/auth/social-login/auth-google |
| Cron | https://supabase.com/docs/guides/cron |
| Database: pg_net | https://supabase.com/docs/guides/database/extensions/pg_net |
| Database: Functions | https://supabase.com/docs/guides/database/functions |
| Database: Column-level security | https://supabase.com/docs/guides/database/postgres/column-level-security |
| Database: Custom claims and RBAC | https://supabase.com/docs/guides/database/postgres/custom-claims-and-role-based-access-control-rbac |
| Database: Row-level security | https://supabase.com/docs/guides/database/postgres/row-level-security |
| Database: Webhooks | https://supabase.com/docs/guides/database/webhooks |
| Edge Functions: Auth headers | https://supabase.com/docs/guides/functions/auth-headers |
| API keys | https://supabase.com/docs/guides/getting-started/api-keys |
| Architecture | https://supabase.com/docs/guides/getting-started/architecture |
| Free project pausing | https://supabase.com/docs/guides/platform/free-project-pausing |
| Storage: Buckets | https://supabase.com/docs/guides/storage/buckets/fundamentals |
| Storage: Access control | https://supabase.com/docs/guides/storage/security/access-control |
| Storage: Serving downloads | https://supabase.com/docs/guides/storage/serving/downloads |
| JavaScript reference: getClaims | https://supabase.com/docs/reference/javascript/auth-getclaims |
| JavaScript reference: signInWithOAuth | https://supabase.com/docs/reference/javascript/auth-signinwithoauth |
| JavaScript reference: signUp | https://supabase.com/docs/reference/javascript/auth-signup |
| JavaScript reference: updateUser | https://supabase.com/docs/reference/javascript/auth-updateuser |
| Supabase help: Password reset link logs the user in | https://supabase.com/kb/troubleshooting/password-reset-link-logs-user-in-without-prompting-for-a-new-password-e51b22 |
| supabase-js: GoTrueClient source | https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/src/GoTrueClient.ts |
| PostgreSQL: Trigger functions | https://www.postgresql.org/docs/current/plpgsql-trigger.html |
| PostgreSQL: CREATE POLICY | https://www.postgresql.org/docs/current/sql-createpolicy.html |

**Group 5: Claude and AI agents** (id `claude`)

| Label | Address |
|---|---|
| Claude: Models overview | https://platform.claude.com/docs/en/about-claude/models/overview |
| Claude: Agent Skills best practices | https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices |
| Claude: Implement tool use | https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use |
| Claude: Tool use overview | https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview |
| Claude API: Errors | https://platform.claude.com/docs/en/api/errors |
| Claude API: Messages | https://platform.claude.com/docs/en/api/messages |
| Claude API: Rate limits | https://platform.claude.com/docs/en/api/rate-limits |
| Claude: Prompt caching | https://platform.claude.com/docs/en/build-with-claude/prompt-caching |
| Claude: Streaming | https://platform.claude.com/docs/en/build-with-claude/streaming |
| Claude: Working with messages | https://platform.claude.com/docs/en/build-with-claude/working-with-messages |
| Claude Code: Subagents | https://code.claude.com/docs/en/sub-agents |
| Claude Code: Skills | https://code.claude.com/docs/en/skills |
| Claude Code: Agent teams | https://code.claude.com/docs/en/agent-teams |
| Anthropic: Building effective agents | https://www.anthropic.com/engineering/building-effective-agents |
| Documenting architecture decisions | https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions |

**Group 6: GitHub** (id `github`)

| Label | Address |
|---|---|
| GitHub REST: Git blobs | https://docs.github.com/rest/git/blobs |
| GitHub REST: Git commits | https://docs.github.com/en/rest/git/commits |
| GitHub REST: Git refs | https://docs.github.com/en/rest/git/refs |
| GitHub REST: Git trees | https://docs.github.com/rest/git/trees |
| GitHub REST: Repository contents | https://docs.github.com/rest/repos/contents |
| GitHub REST: Best practices | https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api |
| GitHub REST: Rate limits | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api |

**Group 7: Google** (id `google`)

| Label | Address |
|---|---|
| Google Maps Platform docs | https://developers.google.com/maps/documentation |
| Maps: Billing and pricing overview | https://developers.google.com/maps/billing-and-pricing/overview |
| Maps: Pricing | https://developers.google.com/maps/billing-and-pricing/pricing |
| Maps: Places SKU details | https://developers.google.com/maps/billing-and-pricing/sku-details/places |
| Places: Data fields | https://developers.google.com/maps/documentation/places/web-service/data-fields |
| Places: Nearby search | https://developers.google.com/maps/documentation/places/web-service/nearby-search |
| Places: Place details | https://developers.google.com/maps/documentation/places/web-service/place-details |
| Places: Place types | https://developers.google.com/maps/documentation/places/web-service/place-types |
| Places: Policies | https://developers.google.com/maps/documentation/places/web-service/policies |
| Gemini API docs | https://ai.google.dev/gemini-api/docs |

**Group 8: Payments, email, text and analytics** (id `services`)

| Label | Address |
|---|---|
| Stripe docs | https://docs.stripe.com/ |
| Stripe: Errors | https://docs.stripe.com/api/errors |
| Stripe: Idempotent requests | https://docs.stripe.com/api/idempotent_requests |
| Stripe: Webhooks | https://docs.stripe.com/webhooks |
| Stripe pricing | https://stripe.com/pricing |
| Stripe Connect pricing | https://stripe.com/connect/pricing |
| Twilio docs | https://www.twilio.com/docs |
| Twilio Verify: Verification | https://www.twilio.com/docs/verify/api/verification |
| Twilio Verify: Verification check | https://www.twilio.com/docs/verify/api/verification-check |
| Resend docs | https://resend.com/docs |
| Resend: Send email | https://resend.com/docs/api-reference/emails/send-email |
| PostHog docs | https://posthog.com/docs |
| Sentry docs | https://docs.sentry.io/ |
| Cloudinary docs | https://cloudinary.com/documentation |
| Stream Chat docs | https://getstream.io/chat/docs/ |

**Group 9: Security** (id `security`)

| Label | Address |
|---|---|
| OWASP: Content Security Policy cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html |
| OWASP: CSRF prevention cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html |
| OWASP: HTTP headers cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html |
| OWASP: LLM prompt injection prevention | https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html |
| OWASP: Password storage cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html |
| OWASP: Secrets management cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html |
| OWASP: Session management cheat sheet | https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html |
| OWASP GenAI: LLM01 Prompt injection | https://genai.owasp.org/llmrisk/llm01-prompt-injection/ |

**Group 10: Testing** (id `testing`)

| Label | Address |
|---|---|
| Playwright: Accessibility testing | https://playwright.dev/docs/accessibility-testing |
| Playwright: BrowserContext | https://playwright.dev/docs/api/class-browsercontext |
| Playwright: Best practices | https://playwright.dev/docs/best-practices |
| Playwright: Emulation | https://playwright.dev/docs/emulation |
| Playwright: Locators | https://playwright.dev/docs/locators |
| Playwright: Mock APIs | https://playwright.dev/docs/mock |
| Playwright: Network | https://playwright.dev/docs/network |
| Playwright: Service workers | https://playwright.dev/docs/service-workers |
| Playwright: Test configuration | https://playwright.dev/docs/test-configuration |
| Playwright: Test use options | https://playwright.dev/docs/test-use-options |
| Playwright: Writing tests | https://playwright.dev/docs/writing-tests |

**Group 11: Research behind our numbers** (id `research`)

These are the three sources behind the statistics the landing page quotes, each cited in `docs/hearthlist-product-document.md`.

| Label | Address |
|---|---|
| USC Dornsife: Moms think more about household chores | https://dornsife.usc.edu/news/stories/moms-cognitive-burden-chores/ |
| ConsumerAffairs: Holding Off on Home Repairs, survey of 1,000 homeowners (2026) | https://www.consumeraffairs.com/homeowners/holding-off-on-home-repairs.html |
| Federal Reserve Bank of Philadelphia: Home Repair Costs 2025 (December 2025) | https://www.philadelphiafed.org/-/media/FRBP/Assets/Community-Development/Briefs/home-repair-costs-2025/home-repair-costs.pdf |

(The PDF's label ends with "(PDF)" in the page, so no one is surprised.) The Resources page doesn't restate any number from these sources. A statistic appears only where it is used, next to its link.

Count for the builder: 11 groups; 181 outside links plus 2 on this site. A script can check the HTML against this list (every address above present once, none other).

### 4.3 States

| State | What she sees |
|---|---|
| Empty | n/a: never empty |
| Loading | n/a: static HTML |
| Error | The site 404 for a bad address. A dead outside link is that site's page, not ours; the "Links last checked" date is the promise, and it's `[DATE]` until true |
| Offline | The browser's offline page unless already loaded. Outside links fail like any link |
| Permission denied | n/a |
| Success | The page |

### 4.4 Accessibility

- Jump links at the top go to each h2 (`id`), and focus moves to that h2 (`tabindex="-1"`). Without script they still scroll.
- Every link has text that makes sense alone ("Netlify: Functions overview"); the host is extra small text, not part of the link, so a screen reader's link list reads well. Do not use "click here" or "link".
- 181 links on one page is long on a phone. Each group is a `<section>` with its own h2, so a screen-reader user can jump between groups (heading navigation).
- No link opens a new tab, so Back works.

## 5. `/guide/`: Set up and deploy Hearthlist

Goal: the owner, or anyone helping her, can go from nothing to a working main site and a working (but not yet switched on) console, one step at a time, without reading the whole repo. It mirrors `docs/deployment-netlify.md` §9 and §11 and the Supabase setup, using the **same step numbers** as §9 so the two can be checked against each other.

Audience note: this is for the person setting the project up, not for Jessica. The page says so in its first line, so no one else needs to read it.

### 5.1 Page structure

```
390 px
Set up and deploy Hearthlist    (h1)
For the person setting this up.
27 steps in 10 parts. Each is small.

Before you start                (h2)
 You'll need: ...
 One rule: ...

Progress: 0 of 27 steps done    (status)
[ Clear my checks ]

Part 1. Before any deploy       (h2)
 Step 0. Set a spending limit   (h3, anchor #step-0)
   Where: Claude Console
   Do: 1. ... 2. ...
   You'll know it worked when: ...
   [ ] Done
 ...
```

- An `<ol>`-like sequence of `<h3>` steps inside `<section>` parts. Step numbers are the runbook's: 0, 1 to 3, 4, 5, 6 (with 6a and 6b from §11), 7 to 12, 13, 14, 15 to 17, 18 to 20, 21, 21a, 22, 23, 24 to 26. That is 27 numbered headings plus the two deploy options.
- A contents list ("Parts") at the top with jump links to each part.
- Each step has the same four lines in the same order: **Where** (which website), **Do** (numbered, short sentences, each starts with a verb), **You'll know it worked when**, and **Careful** (only when there is a real risk).
- Optional enhancement (cut first if time is short): each step has a **Done** checkbox, remembered in this browser only (`localStorage`, one key, no account), with a polite "3 of 27 steps done." counter and **Clear my checks**. Without script the page is a plain list.
- Commands (the CLI deploy, `curl` checks) sit in `<pre><code>` blocks with a **Copy** button (44 px). Press: polite "Copied." The text can be selected without the button.
- Decided facts (steps 1 to 3 in the runbook) appear as "Already decided" boxes, not as tasks, and carry no checkbox.
- Menu names change. A line at the top of each part says: "Dashboards change their wording. Trust what your screen shows, and look for the setting's name."
- `<console-host>` and `<main-host>` are written as plain text placeholders ("your main site's address", "your console site's address"). Neither is a link anywhere on the page.

### 5.2 Content (the steps, in runbook order)

Language rule: each step's wording follows the runbook, shortened. "Owner" in the runbook becomes "you". Where the runbook names another agent's task it is left out of the guide (those are not the reader's steps), and the numbering keeps the gap with a line "Handled for you" where a skipped number would confuse.

**Before you start**
- You'll need accounts at: GitHub, Netlify, Supabase, Anthropic (the Claude Console), Google Cloud (for Google sign-in), and an email sender (Resend) before any real person signs up.
- You'll need a password manager. Keys and tokens go there and in Netlify, nowhere else.
- One rule: **keys live only in Netlify's environment variables, and only for the Production context.** Never in the repo, in a chat, in a screenshot or in a file called `.env` that gets committed. `ANTHROPIC_API_KEY` and `GITHUB_TOKEN` are the two that must never leave Netlify.
- Supabase: only the project URL and the `sb_publishable_` key are used. There is no secret key in this project. Don't create one.

**Part 1. Before any deploy**
- **Step 0. Set a spending limit on the main site's Claude key.** Where: the Claude Console. Do: open the key used for the main site's chat helper; set a monthly spend limit. Worked when: the limit shows on the key. Careful: do this before the first Git-linked deploy, because every push to `main` starts one.

**Part 2. Already decided (steps 1 to 3)**
- Step 1: the console is its own site on its own address; the main site serves no console files.
- Step 2: Vera reviews the Netlify config and headers (handled for you).
- Step 3: Approve in the console publishes both sites with no second click. "Stop auto publishing" stays off on both sites. In plain words: after you approve a change, it goes live when Netlify finishes building it.

**Part 3. Supabase project (steps 4 and 5)**
- **Step 4. Check the production project's signing keys.** Where: Supabase dashboard. Do: confirm the project uses the newer asymmetric signing keys (ES256 or RS256), not the old shared secret; note the project URL and the publishable key. More: `docs/auth/signing-keys.md` on GitHub.
- **Step 4b. Create the tables.** Where: Supabase SQL editor. Do: run the three files in `supabase/migrations/` in order (`..._profiles.sql`, `..._session_liveness.sql`, `..._mfa_factor_list.sql`), first on the dev project. Worked when: a `profiles` table exists, and signing up makes a row with role `user`. Careful: the role is locked; you promote yourself in step 23 and only there. (This sub-step comes from the Supabase setup, and it is in the guide so a fresh project isn't missing the tables. The runbook's step numbers are unchanged.)
- **Step 5. Create the second Supabase project** for deploy previews and local work (test data only), in the same region as your Netlify Functions. Worked when: both projects show the same region. Write the region down.

**Part 4. The main site on Netlify (step 6, and the deploy runbook)**
- **Step 6. Set the main site's variables, then deploy.** Names: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ANTHROPIC_API_KEY` (this site's own key), `NPM_FLAGS` set to `--ignore-scripts`. Optional: `CHAT_ENABLED` (only the value `false` turns the helper off). Set each in Production; previews use the test project's values. Careful: after any variable change, redeploy (Deploys, Trigger deploy). Never put a value in `netlify.toml`.
- **Step 6a. Deploy from GitHub (the simple way).** Do: Netlify, Add new site, Import an existing project, GitHub, pick `crisomac19/techexperts`, branch `main`; leave the build command empty and the publish directory `site`; set the variables from step 6; deploy. Careful: drag-and-drop deploys don't run functions, so the chat helper would return 404.
- **Step 6b. Or deploy with the CLI.** Commands: `npm install`, `npx netlify-cli login`, `npx netlify-cli deploy --prod` (use `deploy` without `--prod` for a preview first). The first run asks you to link or create a site.
- Checks after the main deploy: the page loads and the headings show the serif font; the mobile menu opens below 1024 px; **Ask Hearthlist** opens and a question gets a streamed answer; in the deploy log the chat rate-limit rule was accepted. If the chat fails: Netlify, Logs, Functions, chat. If the site answers on a different address (a `www`, a branch address), the chat helper refuses it on purpose; check once and fix the allowed address.

**Part 5. The console site on Netlify (steps 7 to 12)**
- **Step 7.** Add a second site from the same repository (`crisomac19/techexperts`, branch `main`); set its package directory to `console-site`; write down its address.
- **Step 8.** Turn **off** Deploy Previews for this site.
- **Step 9.** Set its variables, Production only: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NPM_FLAGS`. Leave `CONSOLE_ENABLED` and `CONSOLE_ADMIN_USER_IDS` unset for now.
- **Step 10.** Create two Claude API keys, one for each site, each with its own monthly spend limit. Store both in your password manager. The console's key goes in its site's `ANTHROPIC_API_KEY`.
- **Step 11.** Create a GitHub **fine-grained personal access token**: owner of the repository, only `crisomac19/techexperts`, Contents read and write, expiry 90 days or less. Write the expiry date in your calendar. Set it as **`GITHUB_TOKEN`** on the console site only, in Production only, so an Approve can never run from a preview. Careful: this name replaces the older `CONSOLE_GITHUB_TOKEN` (decision D28). If a runbook still says the old name, use `GITHUB_TOKEN`.
- **Step 12.** Leave **Stop auto publishing** off on both sites (the decision in step 3).

**Part 6. Google sign-in (steps 13 and 14)**
- **Step 13.** In Google Cloud, create the production OAuth client: the JavaScript origin is your main site's address only. Copy the redirect address from Supabase's Google provider page into the client. Put the client ID and secret into the **production Supabase project only**. Google sign-in stays off on the console.
- **Step 14.** Create the dev OAuth client for the second project. More: `docs/auth/google-cloud-oauth.md` on GitHub.

**Part 7. Supabase settings (steps 15 to 17)**
- **Step 15.** Production project, URL configuration: set the Site URL to your main site's address followed by `/app/`, and add exactly these three redirect addresses and nothing else: main `/app/auth/callback/`, main `/app/reset/`, and the console site's `/reset/`. No wildcards. Careful: the match is exact, and the trailing slash counts.
- **Step 16.** Production project, auth settings: email sign-up on with email confirmation; **Confirm phone also on** (otherwise sign-up reveals which emails have accounts); minimum password length 12; paste allowed; custom email sending through Resend before any real person signs up (the built-in sender allows two emails an hour); a bot check before public launch; anonymous sign-ins off; email templates built from `{{ .RedirectTo }}`, not `{{ .SiteURL }}`. More: `docs/api/data-auth-settings.md` and `docs/auth/` on GitHub (signing keys, providers and redirects, sending email, in that order).
- **Step 17.** Second project: the same, with its own redirect list; the built-in sender is fine there.
- A note under the part: **Supabase Pro before any real household signs up.** The free plan can't switch on leaked-password protection or session limits. Free is for test accounts only.

**Part 8. Deploy and check (steps 18 to 20)**
- **Step 18.** Deploy the console site once its files are in the repo. Read the deploy log: which config file was used, which folder was published, and that both rate-limit rules were accepted. Check that the main site has no console page (a console path on the main site shows "This page isn't available").
- **Step 19.** Run the header checks on both sites (the `curl -sI` commands in the runbook, shown in code blocks with Copy): the main site's security headers, that the service worker isn't cached, each console header appears once, and the chat function answers (a 405 for a plain GET is expected).
- **Step 20.** Run the test suite against the dev project (`netlify dev`, `localhost:8888`), including the two-person data tests.

**Part 9. Switching the console on (steps 21 to 23)**
- A banner for this part: "Do this only after the checks pass and security has said go. The console stays off until you set `CONSOLE_ENABLED`."
- **Step 21.** In Supabase, create the console's own account (Authentication, Users, add user, email confirmed). It is dedicated, not your everyday account, and it never signs in on the main site. Then do one password reset from your console site's `/reset/` page to prove the email works and the link lands on the console's address.
- **Step 21a.** Copy that account's user ID into `CONSOLE_ADMIN_USER_IDS` on the console site (Production), comma-separated, then redeploy. If it is unset or empty the console refuses everyone, on purpose.
- **Step 22.** Set up two-step verification: enrol an authenticator app on that account, then a **second** authenticator on another device; keep its setup key offline, not in the password manager that holds the console password. Only then set `CONSOLE_ENABLED` to `true` on the console site (Production) and redeploy.
- **Step 23.** Give the account the owner role with the **guarded** block from `docs/api/data-profiles.md` section 4, run in the Supabase SQL editor on the dev project first, then production. Never with a bare update, a migration or the app. Careful: the block refuses unless the email is confirmed and a verified authenticator exists.
- A sentence for the reader: "After step 22, the console shows 'This page isn't available' until step 23 is done. That's expected." (auth.md §11.2).

**Part 10. Clean-up and keeping it safe (steps 24 to 26)**
- **Step 24.** Remove the retired variables from both sites (`CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_ANON_KEY`). Redeploy.
- **Step 25.** Turn off the old Supabase anon and service-role keys once nothing uses them. Create no secret keys.
- **Step 26.** Write down when each secret needs replacing: the GitHub token (90 days or less), both Claude keys (yearly, or if you suspect a leak), the Google client secret (if you suspect a leak).

**Closing box: "If something goes wrong"** (three lines, all from the runbook): stop the chat helper (disable the main site's Claude key first, then set `CHAT_ENABLED` to `false` and redeploy); stop the console (set the account's role back to the user role in Supabase, or unset `CONSOLE_ENABLED` and redeploy); roll back the site (Netlify, Deploys, publish the previous good deploy). Plus the line "Read the emergency page before you need it: `docs/auth/emergency.md` on GitHub."

### 5.3 What the Guide is not

It doesn't show or ask for any key. It doesn't link to the console. It doesn't describe anything as already done. It doesn't tell anyone the product is live or open for sign-up.

### 5.4 States

| State | What she sees |
|---|---|
| Empty | n/a: static |
| Loading | n/a: static HTML; the progress counter appears after script runs, and the page is complete without it |
| Error | The site 404 for a bad address. A step whose menu doesn't match carries the "dashboards change" note |
| Offline | The browser's own page unless already loaded. If the owner expects to work offline, she can save the page; the checkboxes still work from `localStorage` |
| Permission denied | n/a |
| Success | Every step ticked: the counter reads "All 27 steps done." (polite) and nothing else changes. No confetti |

### 5.5 Accessibility and focus

- Step headings are h3 with ids (`#step-0`, `#step-4`, `#step-4b`, `#step-21a` and so on), so a step can be shared. Part headings are h2.
- "Do" lists are real ordered lists, numbered from 1 inside each step. Step numbers belong to the heading, not to the list, so there is no nested confusion.
- The progress counter and **Copied.** are polite live regions. The checkbox's label is "Done: Step 6a" (visible text "Done", hidden text completes the name).
- Focus order is the DOM order; no focus traps; the Copy buttons are tab stops inside each code block, after the block.
- Code blocks scroll horizontally if a command is long (two-dimensional content is exempt from reflow), and are reachable with the keyboard (`tabindex="0"` with a label).
- Contrast and focus per the design system; Sable checks the code-block colours in dark mode.

## 6. Steps for each page (how someone gets there)

| From | Action | To |
|---|---|---|
| Landing footer (proposed in 2.5) | Taps Inside Hearthlist, Resources or Setup guide | The page |
| App, Account screen | Taps a "Learn more" row | The page, in the browser |
| A page's header | Taps another page's link | That page, focus on its h1 |
| Resources | Taps a group link | That group's h2 |
| Any info page | Taps the logo | The landing page |
| The app's N1 "can't start" screen | Taps "open the setup guide" | `/guide/` |

No info page links to `/app/login/`. The way into the app is, for now, whoever sends the person the address.

## 7. Open questions

| # | Question | Who decides |
|---|---|---|
| Q1 | The page label: **Inside Hearthlist** (recommended), How Hearthlist is built, or Behind the scenes. Section 2.1 | Owner |
| Q2 | Which "What works today" rows may be shown as live on publish day? They are placeholders until she confirms (section 3.1) | Owner |
| Q3 | Resources: should "Background reading" (competitor and market posts) be added? Currently left out (section 4.2) | Owner |
| Q4 | Resources has 181 outside links. Is one long page right, or should Supabase, Netlify and Claude get their own pages? I kept one page because the owner asked for one list | Owner |
| Q5 | `docs/deployment-netlify.md` §3.3 and §9 step 11 still say `CONSOLE_GITHUB_TOKEN`; this guide says `GITHUB_TOKEN` (D28). The runbook needs the edit so the two match | Nico |
| Q6 | The Guide's step 4b (create the tables) is not in §9 as a separate step; the runbook says only that the owner ran Parts 1 and 2 of the profiles SQL. Confirm what the owner still has to run, so the guide names the right files | Ada, Nico |
| Q7 | Links last checked: only the GitHub repository and Apple's HIG root answered from the build environment (the rest were blocked by the network proxy). Someone must run a link check before publishing and fill in the date | Quinn |
| Q8 | The Supabase Google page appears at two addresses in the docs (`social-login` and `social-sign-in`). I list `social-login`. Verify and keep one | Quinn |
| Q9 | The optional Done checkboxes (5.1) add code and tests. Keep or cut | Juno, owner |
