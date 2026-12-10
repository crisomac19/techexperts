# Local runner (Quinn, ADR 0003 section 5)

`NETLIFY_BIN=<path to netlify-cli 27> node tests/local/run.mjs main|console [--check] [--probe-context] [--keep]`

1. Refuses to start if 8888, 54321, 54331, 54332, 54333 (Places) or 54334 (OneSignal) is busy (one site at a time).
2. Starts the three mocks (`tests/mocks/start.mjs`, fixed ports).
3. Copies the repo to `$QA_SCRATCH/local-<site>/` (default `<tmpdir>/hearthlist-qa`), outside the repo, without `.git`, `.env*`, `.netlify`, `node_modules` (symlinked) and `tests/`. Not linked to any Netlify site. For `console`, the copy's root `netlify.toml` is `console-site/netlify.toml` (its paths are relative to the repo root).
4. Swaps, in the copy's `netlify.toml`, `_headers`, `_redirects` and published `.html` only: `https://<project-ref>.supabase.co` to `http://127.0.0.1:54321` (and `wss://` to `ws://`), `https://<main-host>` and `https://<console-host>` to `http://localhost:8888`. Exits 1 if a `<project-ref>` or `<...-host>` placeholder is left on a non-comment line.
5. Starts `netlify dev --offline` on 8888 with a whitelisted environment (nothing from the caller's own env except proxy and CA settings): `CONTEXT=dev`, `URL`, `SUPABASE_URL=http://127.0.0.1:54321`, a dummy `sb_publishable_` key, `DEV_ANTHROPIC_BASE_URL`, `DEV_GITHUB_API_URL`, dummy `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`, and for the console `CONSOLE_ENABLED=true` and `CONSOLE_ADMIN_USER_IDS=<seed admin id>`. Seed info (including the run's random password) goes to `$QA_SCRATCH/seed-<site>.json`, mode 600.
6. `--check`: waits for `GET /` to answer below 500, exits 0 on 200. `--probe-context`: starts without passing `CONTEXT`, asks a probe function in the copy what `CONTEXT` it sees, writes `$QA_SCRATCH/context-probe.json`. The copy is deleted at the end unless `--keep`.

Finding (netlify-cli 27.23.1): `netlify dev` sets `CONTEXT=dev` itself (probe saw `"dev"` with the runner not passing it, both sites). The runner passes it anyway.

Known limit: `netlify dev` fetches its edge-functions runtime from `dl.deno.land` at start. Where that host is blocked (this sandbox), `GET /` through port 8888 answers 500 ("fetch failed" in `prepareServer`) even though the server reports ready; the functions server still works (the probe uses `--functions-port 8889`). Run `--check` on a machine that can reach `dl.deno.land`, or have it allowed.
