---
name: test-automation
description: "Hearthlist test automation: unit and function tests with node --test and mocks, Supabase RLS tests, Playwright e2e on phone profiles with service workers, offline and camera, axe scans, Lighthouse budgets, file locations and conventions. Use when writing, running or reviewing tests or CI checks."
metadata:
  roster-id: S30
---

# Test automation

Plan: `docs/05-testing-and-accessibility.md`.

## Layers and locations
| Layer | Tool | Where |
|---|---|---|
| Unit | `node --test` | `tests/unit/**/*.test.mjs` |
| Function | `node --test` + mocked SDK/HTTP server | `tests/functions/**` |
| RLS / database | SQL tests on a test project or local Supabase | `supabase/tests/**` |
| E2E | Playwright | `tests/e2e/**` |
| Accessibility | `@axe-core/playwright` inside e2e | `tests/e2e/**` |
| Performance | Lighthouse | release check |

## Playwright notes
- Projects: an iPhone and an Android device descriptor + desktop Chromium.
- Service workers: Chromium only; `context.waitForEvent('serviceworker')`; `serviceWorkers: 'block'` when a test must hit the network.
- Offline: `context.setOffline(true)`.
- Camera: `setInputFiles` with a fixture JPEG.
- Stub all third parties (`page.route('**/api/**', …)` or test keys). Never call real Stripe/Twilio/OneSignal/Resend/Google from tests.
- Run with `--trace off`; turn traces on only to debug a failure.

## Function tests must cover
405 wrong method, 400 bad input, 401 unauthenticated, 500 missing env var (name logged, not value), happy path, provider error mapping, rate-limit config present.

## Conventions
Arrange-act-assert; one behaviour per test; deterministic (fake timers, fixed UUIDs); no network; clean up created rows. A failing test is reported with its output, never skipped to get green.
