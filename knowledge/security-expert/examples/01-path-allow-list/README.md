# Example 1: the server-side path allow-list

Every path the agent wants to read or change goes through `checkPath()` in the Netlify Function, before any GitHub call. The model's text is untrusted input (OWASP LLM prompt-injection cheat sheet, "Agent-specific defenses").

What makes it good:
- **Strict refusal.** It rejects anything that would need normalizing (`./`, `//`), any `..`, absolute paths, backslashes, control characters and very long paths, instead of trying to clean them up.
- **The deny list wins over the allow list.** Agents can't touch:
  - their own prompts and knowledge (`.claude/`, `knowledge/`);
  - the functions and config that enforce the guards (`netlify/`, `netlify.toml`, `site/_headers`);
  - CI (`.github/`), env files or dependency manifests.
- **Proposal limits:** at most 20 files, 200 KB per file, text only, no duplicate paths.

Run:

```bash
node --test knowledge/security-expert/examples/01-path-allow-list/*.test.mjs
```

Verified 2026-12-07 on Node 22: 5 of 5 tests pass.
