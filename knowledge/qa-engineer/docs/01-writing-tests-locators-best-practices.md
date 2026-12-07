# Playwright: writing tests, locators, best practices

Sources (fetched 2026-12-07 from the Playwright docs source, microsoft/playwright `docs/src`):
- Writing tests: https://playwright.dev/docs/writing-tests
- Locators: https://playwright.dev/docs/locators
- Best practices: https://playwright.dev/docs/best-practices

## What the docs say

- Tests use `test(name, async ({ page }) => ...)` from `@playwright/test` with `expect` assertions. Each test gets a **fresh browser context**: its own storage, cookies and session.
- **Recommended locators**, in order:
  1. `getByRole`: explicit and implicit accessibility attributes;
  2. `getByText`;
  3. `getByLabel`: form controls by their label;
  4. `getByPlaceholder`, `getByAltText`, `getByTitle`;
  5. `getByTestId`: `data-testid`, as a last resort.

  Avoid CSS and XPath chains tied to the DOM structure.
- **Web-first assertions** (`await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`) retry until the condition holds. Don't assert on `await locator.isVisible()`; that checks once and doesn't wait.
- **Test isolation**: every test runs on its own. Use `beforeEach` or fixtures for setup, not test order.
- Test what the user sees, not implementation details. Don't test third-party sites; mock them instead.
- On CI, debug failures with the **trace viewer**, configured as `trace: 'on-first-retry'`. Don't record traces for every test.
- Use soft assertions (`expect.soft`) to collect several failures in one run. `test.step` groups actions in reports.

## What this means for Hearthlist

- Locate by role and accessible name: `getByRole('button', { name: 'Mark done' })`. A missing accessible name then becomes a test failure, which keeps tests and accessibility aligned.
- Put `data-testid` only on things with no stable accessible name, such as chart canvases.
- Pass `--trace off` locally (this environment's guidance) and keep `on-first-retry` in CI.
- Each test signs in a seeded test household through Supabase test mode. Tests never share a database row (see `test-automation` skill).
