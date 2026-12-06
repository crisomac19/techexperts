# 05 · Testing and accessibility

Research date: December 2026. Applies to the PWA (`/app/`), the Agent Console (`/console/`) and the existing landing page. The accessibility bar is the one in `CLAUDE.md` and the product document: **WCAG 2.2 AA**, visible focus rings, full keyboard support, `prefers-reduced-motion` respected.

## 1. Test layers

| Layer | Tool | What it covers | When |
|---|---|---|---|
| Unit | `node --test` (built into Node 20+) | Scoring functions ([01](01-use-case-and-scoring.md)), path allow-list, session HMAC, frontmatter parsing, reminder batching | Every change |
| Function | `node --test` with a mocked SDK/HTTP server | Each Netlify Function: validation (400), wrong method (405), missing env var (500), auth (401), happy path. The landing-page chat function was tested this way, against a mock streaming server | Every change |
| Database | SQL tests against a Supabase **test** project, or the local Supabase CLI | RLS: user B cannot read, update or delete household A's chores, photos, quotes; a pro sees only jobs sent to them; Storage policies match | Every migration (build-plan rule 3) |
| End-to-end | **Playwright** | Real flows in Chromium, WebKit and Firefox with phone emulation | Before each deploy |
| Accessibility | **@axe-core/playwright** inside the e2e suite + manual checks | WCAG 2.x A/AA rules that can be automated | Before each deploy |
| Performance | Lighthouse (CLI or `lhci autorun`) | Performance and accessibility scores on `/` and `/app/` | Before release |
| Real devices | Owner's phones | Install, push, camera on iPhone and Android | Each phase gate |

## 2. Playwright specifics for a PWA

- **Device emulation:** run projects for an iPhone and an Android phone (Playwright's built-in device descriptors) plus desktop. WebKit emulation is not real iOS Safari. Install and push still need a real iPhone (section 6).
- **Service workers are supported only in Chromium-based browsers** in Playwright. Wait for activation with `context.waitForEvent('serviceworker')`. Requests the service worker makes show up on the `BrowserContext`. Use `serviceWorkers: 'block'` in tests that must hit the network directly ([Playwright: Service workers](https://playwright.dev/docs/service-workers)).
- **Offline:** `await context.setOffline(true)` (or `use: { offline: true }`). It affects navigations, `fetch`, XHR and WebSockets ([BrowserContext.setOffline](https://playwright.dev/docs/api/class-browsercontext), [use options](https://playwright.dev/docs/test-use-options)). Test that the app shell loads offline, the offline banner shows, a job created offline sits in the outbox, and it syncs when back online.
- **Manifest check:** fetch `/app/manifest.webmanifest` in a test and assert `name`, `start_url`, `scope`, `display`, and 192 and 512 icons that return 200. These are the installability fields from MDN ([02](02-pwa-installability.md)).
- **Camera:** use `setInputFiles` on the `<input type="file" capture>` element with a fixture JPEG.
- **Push:** in e2e, stub the push provider. Verify that the **permission request happens only after a click** and the subscription is saved. Real delivery is a device test.
- **External services:** never call Stripe, Twilio, OneSignal, Resend or Google from e2e. Use `page.route` to stub `/api/*` responses, or point functions at test/sandbox keys (build-plan rule 4).
- In CI, pass `--trace off` unless debugging; turn traces on to investigate a failure.

### Core e2e scenarios

1. Sign up → create household → invite member (second browser context) → member joins.
2. Create job with photo → assign → assignee sees it → mark done with after-photo → creator sees "done" with the photo → verify.
3. Reopen a done job with a reason.
4. Mark "needs a pro" → pro search shows results **with Google attribution** (stubbed Places response) → request quotes.
5. Pro context: sees only the requested job and its photos → sends quote → household accepts → pro marks done with photos → household verifies.
6. Isolation: a third user can't open job URLs from scenarios 2 to 5 (expect 404 or empty, never data).
7. Offline flow (Chromium).
8. Console: login wrong password ×N → 429/lockout; login right → agents listed; propose change → diff shown → approve against a **mock GitHub API** → commit request body matches.

## 3. Accessibility

### 3.1 Automated

```js
import AxeBuilder from '@axe-core/playwright';
const results = await new AxeBuilder({ page })
  .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
  .analyze();
expect(results.violations).toEqual([]);
```

Run it on every screen, in each state (empty board, full board, dialog open, error shown). Use `.include()` to scan an open dialog on its own ([Playwright: Accessibility testing](https://playwright.dev/docs/accessibility-testing)). Playwright's own docs warn that automated checks find only some problems; combine them with manual checks and testing with real users.

### 3.2 WCAG 2.2 additions that matter for this app

New in 2.2 ([What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), [WCAG 2.2](https://www.w3.org/TR/WCAG22/)):

| Criterion | Level | What it means here |
|---|---|---|
| 2.4.11 Focus Not Obscured (Minimum) | AA | A sticky bottom tab bar or the "Install" banner must not cover the focused item. Add `scroll-padding-bottom` equal to the bar height |
| 2.5.7 Dragging Movements | AA | If jobs can be reordered or moved between columns by dragging, offer buttons or a menu ("Move to Done") too |
| 2.5.8 Target Size (Minimum) | AA | Targets at least 24×24 CSS px or spaced. The design system already uses 44 px controls (the 2.5.5 AAA size); keep that |
| 3.2.6 Consistent Help | A | Help/contact sits in the same place on every screen |
| 3.3.7 Redundant Entry | A | Don't ask again for the address or trade already given in the same flow (e.g. pro request pre-fills from the job) |
| 3.3.8 Accessible Authentication (Minimum) | AA | No cognitive test to log in. Allow paste and password managers; magic links or passkeys are fine; no CAPTCHA puzzles without an alternative |

### 3.3 App-specific checks (manual)

- **Photos as evidence:** every photo gets a text alternative. Default to "After photo for: Fix running toilet, by Sam, 3 Dec". The uploader can add a caption, used as the description.
- **Status is not colour-only:** status chips carry text ("Overdue", "Done"); urgency bands use text plus icon.
- **Live updates:** announce new chat lines, upload progress and "Job marked done" through a polite `aria-live` region. Don't announce every streamed token in the console; announce when a reply finishes.
- **Dialogs:** focus moves in, is trapped, Escape closes, focus returns to the trigger.
- **Forms:** labels on every field, errors linked with `aria-describedby`, error text in the functional error colour plus an icon.
- **Contrast:** use the token pairs from the product document, verified at 4.5:1 for text (3:1 for large text and UI parts). Re-check any new pair.
- **Reduced motion:** turn off non-essential animation under `prefers-reduced-motion: reduce`, as the landing page already does.
- **Zoom and text size:** works at 200% zoom and 320 px width with no horizontal scrolling. iOS text-size settings shouldn't break the layout.
- **Screen readers:** VoiceOver on iPhone (installed PWA) and TalkBack on Android for scenarios 1 to 2.
- **Keyboard:** everything reachable and operable on desktop, with visible focus rings (2 px Hearth Teal outline, as on the landing page).

## 4. Security tests for the Agent Console

From [04-agent-console.md](04-agent-console.md):

- Every `/api/console/*` endpoint except login returns 401 without a valid cookie, with an expired cookie, and with a cookie whose HMAC has been changed.
- POSTs with a foreign `Origin` header are rejected.
- Path allow-list fuzz: `../netlify.toml`, `/etc/passwd`, `site/../netlify/functions/console-chat.mjs`, `.claude/agents/x.md`, `SITE/APP/x.js` (case), `site/app/%2e%2e/x`, Unicode look-alike slashes. Every one is refused at `propose_change` **and** again at Approve, even when the stored proposal was changed directly in Blobs.
- Secret-pattern content is refused.
- A non-fast-forward situation (main moved, same file changed) marks the proposal `stale` and never force-pushes.
- Rate limits return 429 once exceeded.
- `CONSOLE_ENABLED` unset → every console route 404s.
- The console page's JS bundle and every API response contain no token or key (grep the responses in the test).

## 5. Lighthouse

Lighthouse's **PWA category is deprecated**; Chrome's Lighthouse PWA audit pages carry a deprecation notice pointing to the updated installability criteria ([installable-manifest audit](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest)). Use Lighthouse for **performance, accessibility, best practices and SEO** only. Suggested budgets for `/app/` on mobile: performance ≥ 90 and accessibility = 100 (axe stays the gate). The landing page's budgets come from the product document's "Technical Requirements".

## 6. Real-device checklist (every phase gate from Phase 2 on)

| Step | iPhone (iOS 16.4+, latest too) | Android (Chrome) |
|---|---|---|
| Install | Share → Add to Home Screen (Safari **and** Chrome) | Install prompt / menu → Install |
| Opens standalone | No browser UI | No browser UI |
| Enable reminders | Button → system prompt appears | Button → system prompt appears |
| Receive push | Locked and unlocked | Locked and unlocked |
| Tap notification | Opens the right job | Opens the right job |
| Badge | Count updates | (launcher-dependent) |
| Camera | Rear camera opens from "Add photo" | Same |
| Offline | Shell opens in airplane mode | Same |

## Sources

- Playwright: [Accessibility testing](https://playwright.dev/docs/accessibility-testing), [Service workers](https://playwright.dev/docs/service-workers), [BrowserContext](https://playwright.dev/docs/api/class-browsercontext), [Test use options](https://playwright.dev/docs/test-use-options)
- W3C: [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), [Understanding WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/)
- Chrome: [Lighthouse installable-manifest audit](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest)

## Not yet verified

- Which axe tag name covers WCAG 2.2 rules in the axe-core version installed when the suite is written (`wcag22aa` is the expected tag; confirm in axe-core's docs).
- Current Lighthouse CI setup steps (`lhci autorun` is the known entry point; check its docs when adding it).
