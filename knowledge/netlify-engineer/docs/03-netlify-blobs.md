# Netlify Blobs

Source (fetched 2026-12-07): Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/

## What the docs say

- A key/value store for blobs and JSON, scoped to **one site**. A site has many named **stores** (namespaces). If two writes hit the same key, the last write wins.
- In functions, `siteID` and `token` are set automatically. `getStore(name)` creates site-wide stores (region `us-east-2` unless you pass one). `getDeployStore(name)` creates stores scoped to one deploy.
- Methods:
  - `set(key, value, { metadata, onlyIfMatch, onlyIfNew })`: conditional writes, using an ETag or "only if new";
  - `setJSON`;
  - `get(key, { type: "json" | "text" | "blob" | "arrayBuffer" | "stream", consistency })`;
  - `getWithMetadata`, `getMetadata`;
  - `list({ prefix })`;
  - `delete`.
- **Consistency.** The default is **eventual**: new blobs are visible at once, and updates and deletes reach every edge within **60 s**. You can opt into `consistency: "strong"` per store (`getStore({ name, consistency: "strong" })`) or per read. Strong reads are slower. The CLI always reads strongly.
- **Naming.** Store names can't contain `/` or `:` and are at most 64 bytes. Keys can't be empty, can't start with `/`, and are at most 600 bytes.
- **Sensitive data.** Blobs are encrypted at rest and in transit, and only your site can reach them. Still, "Do not allow incoming requests for arbitrary keys... scope your keys with something that callers cannot tamper with."

## What this means for Hearthlist

- Store `console-runs`, key `runs/<runId>/events`: progress events from the background function. Write with `setJSON`. The poller reads with `consistency: "strong"`, or it may miss updates for up to 60 s.
- Store `console-proposals`, key `proposals/<runId>`: the proposal plus its SHA-256. Approve checks the hash.
- Store `rate`, keys like `run/<user-id>/<minute>`: per-user counters for expensive console or app endpoints, written with `onlyIfMatch` to avoid lost updates. (Updated 2026-12-07: the old `login/<ip-hash>/<minute>` console login counter is gone; there is no console password. Sign-in abuse is limited by Supabase Auth.)
- Run IDs come from `crypto.randomUUID()` on the server. The client never picks a key; poll endpoints validate the run ID format.
- Example: `examples/03-background-job-progress/`.
