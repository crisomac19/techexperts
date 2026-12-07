# GitHub REST: multi-file commits with the Git database API

Sources (fetched 2026-12-07, from GitHub's OpenAPI description):
- Get a reference: https://docs.github.com/rest/git/refs#get-a-reference
- Get a commit object: https://docs.github.com/rest/git/commits#get-a-commit-object
- Create a blob: https://docs.github.com/rest/git/blobs#create-a-blob
- Create a tree: https://docs.github.com/rest/git/trees#create-a-tree
- Create a commit: https://docs.github.com/rest/git/commits#create-a-commit
- Update a reference: https://docs.github.com/rest/git/refs#update-a-reference
- Rate limits: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

## The sequence (all under `/repos/{owner}/{repo}/git/`)

| # | Call | Notes |
|---|---|---|
| 1 | `GET ref/heads/main` | Gives `object.sha`, the head commit. The ref must be written `heads/<branch>`. A missing ref returns 404. |
| 2 | `GET commits/{head_sha}` | Gives `tree.sha`, the base tree. |
| 3 | `POST blobs` `{content, encoding: "utf-8" or "base64"}` | One per changed file. Optional: you can put `content` directly in tree entries for text. |
| 4 | `POST trees` `{base_tree, tree: [{path, mode: "100644", type: "blob", sha or content}]}` | Required: `tree`. Use `sha` **or** `content`, never both (error). `sha: null` **deletes** the path; deleting a path that does not exist is an error. With `base_tree`, unlisted files are kept. |
| 5 | `POST commits` `{message, tree, parents: [head_sha]}` | Required: `message` and `tree`. Leaving out `parents` makes a root commit, so always pass the head. |
| 6 | `PATCH refs/heads/main` `{sha: new_commit, force: false}` | "Leaving this out or setting it to `false` will make sure you're not overwriting work": a **fast-forward-only** update. If main moved since step 1, the reference lists `422` and `409` as its error responses. |

## Concurrency and failure

- A rejected step 6 is the expected "someone else committed first" case. Don't retry with `force: true`. Re-read main, rebuild the tree on the new head, and show the owner the new diff (decision D6).
- Steps 3 to 5 create objects nobody points to. If step 6 fails, they are harmless garbage.

## Rate limits (Rate limits page)

- Authenticated requests have a primary limit per hour, shown in the `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-used` and `x-ratelimit-reset` headers. Secondary limits apply to bursts and concurrent requests and return 403 or 429, sometimes with `retry-after`.
- Make requests **serially** for one proposal, and wait at least `retry-after` before retrying.

## Token

- A fine-grained PAT limited to the one repo, with **Contents: read and write**. Metadata read is included automatically. See `security-expert/docs/06-github-fine-grained-pat.md` (decision D7).
- Example: `examples/02-github-commit-flow/` runs this exact sequence against a mock GitHub server, including the non-fast-forward rejection.
