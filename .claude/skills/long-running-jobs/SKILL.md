---
name: long-running-jobs
description: "Running Hearthlist work longer than Netlify's 60-second limit: background functions (15 min) writing progress events to Netlify Blobs, clients polling, time budgets, idempotency and resume. Use for multi-step agent runs, bulk notifications or any job that may exceed a synchronous function."
metadata:
  roster-id: S17
---

# Long-running jobs

## Pick the mechanism
| Work | Use | Limit |
|---|---|---|
| A reply that streams in under a minute | streaming sync function | 60 s, 20 MB |
| Multi-step agent run, bulk send | **background function** | 15 min (202 returned at once) |
| Periodic small batch | scheduled function | 30 s |

## Pattern
1. Client generates `jobId` (UUID) and `POST`s to the background function; gets 202.
2. The job appends events to Blobs store `console-jobs` (or `jobs`), one key per event: `"{jobId}/{seq:0000}"` with `{ type: "text" | "tool" | "proposal" | "progress" | "done" | "error", data, at }`. Separate keys: no write races, each far below 5 MB.
3. Client polls `GET …/jobs/{jobId}?after={seq}` **every 3 s** (Free plan invocations add up), reading with `consistency: "strong"`.
4. Budget: stop at 12 minutes, write `done` with `resumable: true` and state needed to continue.
5. Idempotent: on start, if a `done` event exists, exit; external sends carry idempotency keys.
6. Clean up old job keys with a scheduled function (e.g. older than 7 days).

## Don't
Hold a sync request open waiting for a background job; store app data in Blobs; exceed 15 minutes.
