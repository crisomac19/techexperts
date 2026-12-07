# Playwright: accessibility testing with axe

Source (fetched 2026-12-07): Accessibility testing: https://playwright.dev/docs/accessibility-testing

## What the docs say

- Use `@axe-core/playwright`: `const results = await new AxeBuilder({ page }).analyze(); expect(results.violations).toEqual([])`.
- Scope a scan with `.include(selector)`, for example a dialog after it opens. Narrow it to WCAG rules with `.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])`.
- For known issues:
  - `.exclude(selector)` removes that element **and all its descendants**, for **all** rules. Use it sparingly.
  - `.disableRules([...ruleIds])` turns off specific rules; the IDs come from `violations[].id`.
  - For finer control, snapshot a **fingerprint** of the known violations (rule ID plus targets). Never snapshot the whole `violations` array: it contains rendered HTML and is fragile.
- Attach scan results to the report with `testInfo.attach('accessibility-scan-results', { body, contentType: 'application/json' })`.
- Share common axe config through a test fixture.
- The docs' disclaimer: automated tests "can detect some common accessibility problems such as missing or invalid properties. But many accessibility problems can only be discovered through manual testing." Use automated scans, manual checks and assistive-technology checks together.

## What this means for Hearthlist

- Tags: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`. WCAG 2.2 AA is the project's bar (CLAUDE.md).
- Scan every screen in light **and** dark mode, and every sheet or dialog in its open state.
- No `exclude()` without an issue link and an owner in the test comment.
- Axe can't check: focus not obscured by sticky bars (2.4.11), dragging alternatives (2.5.7), whether target size is met through spacing (2.5.8, partly), or accessible authentication (3.3.8). Cover those with explicit Playwright assertions and a manual VoiceOver pass.
