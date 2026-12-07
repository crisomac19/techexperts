# Example 3: a background job that reports progress through Netlify Blobs

`worker.mjs` is the Agent Console worker skeleton:
- **`config.background: true`.** The caller gets an empty 202. The worker has 15 minutes and budgets itself 13.
- **Idempotent.** Netlify retries a failed background invocation after 1 minute, then again 2 minutes later. The first invocation claims the run with `setJSON(..., { onlyIfNew: true })`, so a retry doesn't repeat the work.
- **Progress events go to `console-runs/runs/<id>/events`** with `consistency: "strong"`. The default eventual consistency can delay updates by up to 60 s, which would make 3-second polling look stuck.
- **Keys use a validated server-made UUID**, following the "don't allow arbitrary keys" advice in the Blobs docs.

The test swaps `@netlify/blobs` for an in-memory store with the same method shapes, so it runs offline. It checks:
- the event sequence the poller reads;
- that a retry doesn't redo the work;
- that errors become a `failed` event;
- that a path-like run ID is refused.

Run (the test doesn't load `@netlify/blobs`, but production code needs `npm i @netlify/blobs`):

```bash
npm i @netlify/blobs
node --test knowledge/netlify-engineer/examples/03-background-job-progress/*.test.mjs
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass. The `{ modified: false }` result of `onlyIfNew` was checked against the type definitions of `@netlify/blobs` 11.1.12.

Not verified: the real Blobs service, and real retry timing. Check both on a deploy preview.
