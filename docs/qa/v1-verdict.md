# V1 QA verdict (Quinn)

Date: 2026-12-08. Scope: main site (`site/`, `/app/`, `/api/*`) and Agent Console (`console-site/`, `netlify/functions-console/`), run locally against mocks. Nothing here was run against production, real Supabase, the real Anthropic API or real GitHub.

## Verdict

**Local V1: pass** (automated, mocked). **Deploy gate: not yet given.** The items under "Not run" must be done first. "Not run" is not "passed".

## What ran, with results

| Run | Command | Result |
|---|---|---|
| Console e2e + axe, desktop and phone | `SITE=console npx playwright test -c tests/playwright.config.mjs` (via `tests/local/run.mjs console` copy) | 365 expected (pass), 1 skipped, 0 failed, 0 flaky. desktop-chromium 182 pass + 1 skipped; phone-chromium 183 pass |
| Main e2e + axe, desktop and phone | `SITE=main` same config | 242 pass, 2 skipped, 0 failed, 0 flaky. desktop-chromium 120 pass + 2 skipped; phone-chromium 122 pass |
| `npm test` (node --test) | `npm test` | 366 tests: 361 pass, 5 skipped, 0 fail |
| Mock self-tests | `node --test tests/mocks/` | 76 of 76 pass |

Covered in the Playwright runs: sign up, log in, reset, Google (mock), resend, flashes, no credentials in the URL (B2), main-site kill/404 for console, info pages, console guard order (token, MFA aal2, roles, CSRF, session time-box), real-guard routes, Approve flow against the GitHub mock (one fast-forward PATCH, `force:false`), Approve rate limit (11th is 429 with Retry-After), Approve gated by `aria-disabled` until every fold is open (P2-13), hidden characters keep Approve off (P2-14, Wren's final string), `--decision-h` and `--composer-h`, start-failure copy, path allow-list fuzz (P2-1, P2-3, P2-5, P2-6), the "refused proposal never echoes the secret back" test, and axe (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) on screens and states.

Static and unit: T-LEAK-1 and D13/D16 (with negative tests), P2-11, CSP host shape, contrast (90 pairs pass), Ines's client unit tests (14 of 14), P6-1 and P6-2 round tests.

Review of `git diff 067e50e HEAD -- console-site`: six files (css, chat, dom, proposals, session, app). Matches the specs: `trackHeight` for the two variables, the hidden-character gate and string, the start-failure copy and offline copy. No mismatch found.

## Not run (not passed)

- Real-device checklist on the owner's iPhone and Android: not run. Required at G2 onwards.
- Owed dev-Supabase tests (T-SESS-1, T-MFA-2, T-TOK-4, `amr` shape): skipped until the `QA_DEV_*` variables exist.
- First real-Anthropic-API schema check for P6-1: skipped, needs a key.
- `tests/security/post-deploy-headers.mjs`: usage-checked only; needs the deployed hosts.
- Supabase RLS SQL tests need a database; not run here.
- Screen reader passes (VoiceOver, TalkBack) and Lighthouse budgets: not run.
- Link check: 127 of 181 Resources links, plus 1, could not be checked because the egress proxy blocks the hosts. None found dead.

## Findings and status

- B1 and B2 (credentials in URL before hydration): fixed by Juno (sw 1.0.3), regression test in `no-credentials-in-url.spec.mjs`.
- Reflow finding: fixed by Juno.
- `/api/console/run` answers 202 to everyone before the guard runs (Netlify background function behaviour). A 202 proves nothing; Ines covers it in `tests/console/run-background-guard.test.mjs`. Open for Vera's view.
- Doc drift (Wren): `info-pages.md` section 4.2 says `social-login`, canonical is `social-sign-in`. Spec uses an alias.
- Other agents' tests under `tests/` contain `sb_secret_`, `sk-ant-` and `github_pat_dummy_for_tests` literals. Reported; my own files build them at run time.

## Changes to other agents' files (for the record)

- Moved Ines's client unit test to `tests/console/client.test.mjs` (Ines owns it; repo-relative paths).
- Edited Ines's `tests/console/review-fixes.test.mjs` with the coordinator's OK: P6-2 abort test deadline 40 ms to 1500 ms, plus a call-count assertion. 6 of 6 repeat runs pass.
- Moved Ines's W4-IC specs into `tests/e2e/console/p2-gate-and-hidden-chars.spec.mjs` and `start-failures.spec.mjs`.

## Blocking items before a deploy gate

1. Real-device iPhone and Android pass.
2. Owed dev-Supabase tests run against the dev project.
3. Vera's decision on the `/run` 202 behaviour.
4. Post-deploy header check on the real hosts.
