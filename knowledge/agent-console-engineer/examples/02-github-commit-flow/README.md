# Example 2: commit an approved proposal to main (fast-forward only)

`commit-proposal.mjs` is the Approve step from decision D6. It follows the Git database sequence in `docs/06-github-git-database-commits.md`:

1. `GET git/ref/heads/main`
2. `GET git/commits/{head}`
3. `POST git/trees` with `base_tree`, putting `content` inline or `sha: null` to delete
4. `POST git/commits` with `parents: [head]`
5. `PATCH git/refs/heads/main` with `force: false`

What makes it good:
- **One commit per proposal.**
- **Never `force: true`.**
- **Refuses if main moved** since the diff the owner approved (`expectedHead`), before writing anything.
- **Treats a rejected PATCH** (422/409) as a `ConflictError` for the UI ("main changed, re-check the diff"), not something to retry blindly.
- **Sends the documented headers.**
- **Takes the token as a parameter.** The function reads it from `process.env.GITHUB_TOKEN` (D28; the earlier name was `CONSOLE_GITHUB_TOKEN`); it never reaches the browser.

The test injects a fake `fetch` that implements just enough of the API to check the call order, the bodies, the auth header and both conflict paths.

Run:

```bash
node --test knowledge/agent-console-engineer/examples/02-github-commit-flow/*.test.mjs
```

Verified 2026-12-07 on Node 22: 3 of 3 tests pass.

Not verified here: calls against real api.github.com. The mock follows the request and response shapes in GitHub's OpenAPI description. Do a live dry run against a scratch branch before the first real Approve.
