# Example 1: the server-side path allow-list

Every path the agent wants to read or change goes through `checkPath()` in the Netlify Function, before any GitHub call. The model's text is untrusted input (OWASP LLM prompt-injection cheat sheet, "Agent-specific defenses").

What makes it good:
- **Strict refusal.** It rejects anything that would need normalizing (`./`, `//`), any `..`, absolute paths, backslashes, control characters and very long paths, instead of trying to clean them up.
- **The deny list wins over the allow list**, and is matched against the lower-cased path. Agents can't touch:
  - their own prompts and knowledge (`.claude/`, `knowledge/`);
  - the functions and config that enforce the guards (`netlify/`, which includes `netlify/lib/auth/`, `netlify.toml`, `site/_headers`);
  - CI (`.github/`), env files, secrets-looking names or dependency manifests;
  - since the Supabase Auth design (review N5, V6): `docs/decisions.md`, `docs/security/**`, the browser auth module `site/app/js/auth/**` (it holds the Supabase client config) and the callback pages `site/app/auth/**` and `site/app/reset/**` (our extension: the reset page also consumes a token);
  - inside `site/console/`, everything except the CSS files directly in it (`site/console/*.css`).
- **Migrations are allowed but screened.** A `supabase/migrations/` proposal whose content mentions profiles, roles, grants, policies, triggers, `security definer`, `search_path` or `auth.` is refused: those are security changes, made in a Claude Code session with security-expert review. The check is deliberately blunt (`role` also matches harmless household-role changes), because a false refusal costs a Claude Code session and a false accept can grant `super_admin`.
- **Stricter path syntax:** any non-ASCII character (look-alike slashes, bidi marks) and any percent-encoded byte is refused, along with the earlier checks.
- **Proposal limits:** at most 20 files, 200 KB per file, text only, no duplicate paths.

Run:

```bash
node --test knowledge/security-expert/examples/01-path-allow-list/*.test.mjs
```

Verified 2026-12-07 on Node 22: 9 of 9 tests pass. Mutation check: four deliberate breaks (compare without lower-casing, allow `site/console/*.js`, drop the migration screen, drop the non-ASCII refusal) were each caught.

Limit: the migration screen is a regex over text, not a SQL parser, so it is a tripwire for review, not a proof. The same check must run again at Approve (agent-security skill).
