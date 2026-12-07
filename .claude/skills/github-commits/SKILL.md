---
name: github-commits
description: "Committing Agent Console proposals to GitHub from Netlify Functions: the fine-grained personal access token (one repo, Contents read and write), the Git trees, commits and refs flow for multi-file commits straight to main, fast-forward only, the contents API for single files, headers and rate limits. Use when building or changing the Approve flow or any GitHub call."
metadata:
  roster-id: S16
---

# GitHub commits from functions

Design: `docs/04-agent-console.md` §6–7. Decisions: **fine-grained personal access token**; **Approve commits straight to `main`**.

## Token (`CONSOLE_GITHUB_TOKEN`)
Fine-grained PAT, resource owner = the repo owner, **Only select repositories → `crisomac19/techexperts`**, Repository permissions: **Contents: Read and write** (Metadata read-only is included). No Workflows, Pull requests, Administration, Secrets or Actions. Expiry ≤ 90 days; rotate. Env var `CONSOLE_GITHUB_TOKEN` on the console site only, secret, **Production-context value only** (A48).

## Headers
`Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28` (GitHub's default, supported until 2028-03-10; `2026-03-10` is newer and also supported; read its breaking-changes list and re-run the commit-flow tests before moving; source: docs.github.com/en/rest/about-the-rest-api/api-versions, checked 2026-12-07).

## Multi-file commit to main (fast-forward only)
1. `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA.
2. head ≠ proposal base SHA → re-check each touched file; changed → mark proposal `stale`.
3. `GET /repos/{o}/{r}/git/commits/{head}` → tree SHA.
4. `POST /repos/{o}/{r}/git/trees` `{ base_tree, tree: [{ path, mode: "100644", type: "blob", content }] }`; delete = `sha: null`.
5. `POST /repos/{o}/{r}/git/commits` `{ message, tree, parents: [head] }`.
6. `PATCH /repos/{o}/{r}/git/refs/heads/main` `{ sha, force: false }`. **Never force.** A 422 here means main moved: mark `stale`.
Single file: `PUT /repos/{o}/{r}/contents/{path}` with `message`, base64 `content`, and the current `sha` for updates.

## Limits
5,000 requests/hour per user token; secondary limits about 80 content-creating requests/minute and 500/hour (403/429). One Approve ≈ 4–6 requests.

## Before calling GitHub
Session valid, Origin matches, proposal `pending` and < 24 h old, path allow-list and content checks passed again (`agent-security`). Then write an audit entry with the commit SHA.
