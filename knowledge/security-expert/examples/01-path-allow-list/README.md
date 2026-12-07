# Example 1: the server-side path allow-list

Every path the agent wants to read or change goes through `checkPath()` in the Netlify Function, before any GitHub call. The model's text is untrusted input (OWASP LLM prompt-injection cheat sheet, "Agent-specific defenses").

What makes it good:
- **Strict refusal.** It rejects anything that would need normalizing (`./`, `//`), any `..`, absolute paths, backslashes, control characters and very long paths, instead of trying to clean them up.
- **Allowed folders are only** `site/app/`, `site/assets/` and `docs/`.
- **The deny list wins over the allow list**, and is matched against the lower-cased path. Agents can't touch (review §17, V6, A41 to A43):
  - their own prompts and knowledge (`.claude/`, `knowledge/`);
  - **any console code, CSS included** (A41: hidden diff lines would defeat the owner's review): `console-site/`, `netlify/functions-console/`, `netlify/lib/console/` and the legacy `site/console/`;
  - **anything under `supabase/`** (A42): there is no migration screen any more, because a regex cannot read SQL that runs as `postgres`;
  - the functions and config that enforce the guards (`netlify/`, which includes `netlify/lib/auth/`), `netlify.toml`, `_headers` and `_redirects` at any depth;
  - CI (`.github/`), env files, secrets-looking names or dependency manifests;
  - `docs/decisions.md`, `docs/security/**`, the browser auth module `site/app/js/auth/**` and the email-link pages `site/app/auth/**` and `site/app/reset/**`;
  - the documents the owner follows or agents read as orders (A43): `docs/api/**`, `docs/auth/**`, `docs/adr/**`, `docs/qa/**`, `docs/deployment-netlify.md`, `docs/04-agent-console.md`, `docs/03-architecture.md`, `docs/expert-roster.md`, `docs/chore-app-agent-build-plan.md` and `docs/design/flows/auth.md` (D4); and the tests that guard the guards, `tests/auth/**` and `tests/security/**`.
  - **service worker and vendored code (A52):** `site/app/sw.js` and any `vendor/` folder under `site/`. A proposed service worker or library could rewrite the denied auth pages from an allowed path.
  Those paths still have owners; their changes are made in a Claude Code session with security review and committed by the owner.
- **Stricter path syntax:** any non-ASCII character (look-alike slashes, bidi marks) and any percent-encoded byte is refused, along with the earlier checks.
- **Content check under `site/` (A52):** a file containing `serviceWorker.register` (spacing, case and `['register']` variants) or `importScripts(` is refused, so service worker registration can live only in a denied file. Docs are not scanned for it.
- **Proposal limits:** at most 20 files, 200 KB per file, text only, no duplicate paths.

Run:

```bash
node --test knowledge/security-expert/examples/01-path-allow-list/*.test.mjs
```

Verified 2026-12-07 on Node 22: 13 of 13 tests pass. Mutation checks: four breaks after the A41 to A43 rewrite (drop the `console-site/`, `supabase/`, `docs/qa/` and legacy `site/console/` denies) were each caught by one test; on the A52, D2 and D4 additions six more were each caught: drop the `sw.js` deny, the `vendor/` deny, the build-plan deny, the `flows/auth.md` deny, the content check, and the space-tolerant `importScripts` pattern. The earlier lower-casing and non-ASCII breaks are still covered by the same tests.

Limit: this is a list of paths, not a proof that a `docs/**` or `site/app/**` file is harmless. The same check must run again at Approve (agent-security skill).