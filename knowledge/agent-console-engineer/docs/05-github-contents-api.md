# GitHub REST: repository contents (single files)

Sources (fetched 2026-12-07, from GitHub's OpenAPI description `github/rest-api-description`, which generates the reference pages):
- Get repository content: https://docs.github.com/rest/repos/contents#get-repository-content
- Create or update file contents: https://docs.github.com/rest/repos/contents#create-or-update-file-contents
- Best practices: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api

## Get contents: `GET /repos/{owner}/{repo}/contents/{path}?ref=`

- Returns a file object (`type: "file"`, `encoding: "base64"`, `content`, `sha`) or a directory listing. Leave out `path` for the root.
- Media types:
  - `application/vnd.github.raw+json` returns the raw file bytes;
  - `application/vnd.github.html+json` returns rendered HTML;
  - `application/vnd.github.object+json` returns a consistent object for files and directories.
- Use `ref=main` to read the exact commit the agent is reasoning about.

## Create or update: `PUT /repos/{owner}/{repo}/contents/{path}`

- Body: `message` (required), `content` (required, **Base64**), `sha` (**required when updating**: the blob SHA of the file being replaced), `branch` (defaults to the default branch), `committer`, `author`.
- A stale `sha` fails with **409 Conflict**: the file changed since you read it. That's the optimistic-concurrency check.
- From the reference: using this endpoint and Delete-a-file **in parallel conflicts**, so call them **serially**. Changing files in `.github/workflows` also needs the `workflow` scope (classic) or Workflows permission (fine-grained).
- One call is one commit with one file. For multi-file proposals, use the Git database flow (`06-github-git-database-commits.md`).

## Headers to send

- `Authorization: Bearer <token>`
- `Accept: application/vnd.github+json`
- `X-GitHub-Api-Version: 2022-11-28` (the default and still supported until 2028-03-10; `2026-03-10` is the newer supported version. Checked 2026-12-07 at docs.github.com/en/rest/about-the-rest-api/api-versions. Moving needs the breaking-changes list and a re-run of the commit-flow example)
- `User-Agent: hearthlist-console`

## What this means for Hearthlist

- Reads for the agent use the contents API: list the allowed directories, then read files with `ref=<commit sha>`.
- Single-file Approves could use PUT with `sha`. The console uses the trees flow for every proposal, so one code path covers one file and many.

## Hearthlist base URL and token (ADR 0003, D28)
GitHub calls use `devBaseUrl("DEV_GITHUB_API_URL") ?? "https://api.github.com"` and the token `GITHUB_TOKEN` only (never `CONSOLE_GITHUB_TOKEN`, never both). Local GitHub mock: `http://127.0.0.1:54332`. `site/app/js/core/**` is never console-writable.
