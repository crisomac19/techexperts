# Example 2: a function in the documented shape, tested without the Netlify CLI

`console-run.mjs` follows the Functions API docs:
- a default export taking `(Request, Context)` and returning `Response`;
- `config` with `path` and `method`.

What makes it good:
- **Fails closed** when an env var is missing, logging only the variable's *name*.
- **Is wrapped by the console guard in the canonical form**: `export default requireConsoleAdmin(handler)` (from `netlify/lib/auth`; a deny-everything stand-in here), so the handler cannot run unless the guard passes, and the guard answers 404, 401 or 403 itself. The test imports the bare `handler` for its logic and checks that the default export is the wrapper and fails closed. Updated 2026-12-07: this replaces the console password session; the env list now has the publishable key and no secret key, and the GitHub token is `GITHUB_TOKEN` (renamed from `CONSOLE_GITHUB_TOKEN` by D28, 2026-12-08).
- **The server picks the run ID**, which is also the Blobs key.
- **Sets its own `no-store` and `nosniff` headers**: `netlify.toml` headers don't apply to functions.
- **Starts the 15-minute background worker** and returns `202` with a poll URL.

The test imports the handler and calls it with a web `Request`, the same way Netlify invokes it. `deps` stubs the env and the background start. No Netlify CLI or network is needed.

Run:

```bash
node --test knowledge/netlify-engineer/examples/02-function-handler-test/*.test.mjs
```

Verified 2026-12-07 on Node 22: 5 of 5 tests pass.

`netlify dev` was not run here. Before the first deploy, check routing (`config.path`) with `netlify dev`.
