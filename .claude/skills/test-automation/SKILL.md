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

## Local mocks (ADR 0003 §4-6; Quinn: `tests/mocks/**`, `tests/local/**`)
Supabase `http://127.0.0.1:54321` (ES256 tokens, `iss = <url>/auth/v1`), Anthropic `:54331`, GitHub `:54332`, all bound to `127.0.0.1` (54322 and 54323 clash with the Supabase CLI). Dummy keys only. One site at a time on `localhost:8888`, from a scratch copy whose config swaps the `<project-ref>` and host placeholders; never commit `localhost` into config. A test fails if a client is built with `new Anthropic()` or if anything under `site/`, `console-site/` or `netlify/` imports from `tests/`.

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
