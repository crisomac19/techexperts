# Example 2: WCAG 2.2 checks that axe can't make on its own

The Playwright accessibility docs warn that automated scans catch only some problems. These tests add explicit checks for three WCAG 2.2 criteria:
- **2.5.8 Target Size (Minimum):** every button and link is at least 44×44 CSS px. That's the Hearthlist and Apple HIG bar; WCAG's minimum is 24×24.
- **2.4.11 Focus Not Obscured (Minimum):** tab through a long list and check that the focused element is never under the fixed bottom tab bar. The fixture uses `scroll-margin-bottom` to make that true.
- **2.4.7 Focus Visible:** the focused control has an outline.

It reuses the fixture and the config from example 1, whose `testDir` covers both folders. Run from that folder:

```bash
cd knowledge/qa-engineer/examples/01-e2e-phone-axe
npx playwright test -c playwright.config.mjs --trace off wcag22
```

Verified 2026-12-07 with Playwright 1.63.0 on Chromium: 9 of 9 tests pass (3 tests × 3 projects). Also checked that the test can fail: with the fixture's `scroll-margin-bottom` rule removed, the 2.4.11 test fails as it should.

Still manual: a VoiceOver pass on a real iPhone, and 3.3.8 Accessible Authentication on the sign-in flow.
