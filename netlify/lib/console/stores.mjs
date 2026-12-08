// Netlify Blobs stores used by the console (docs/api/console.md section 12). Opened lazily, so importing a function never
// touches Blobs. Store objects follow @netlify/blobs 11.1.12: get(key, { type, consistency }), getWithMetadata (etag),
// set(key, value, { onlyIfNew | onlyIfMatch }) -> { modified, etag }, list({ prefix }) -> { blobs: [{ key, etag }] }.
import { getStore } from "@netlify/blobs";

export const STORE_NAMES = Object.freeze({ proposals: "console-proposals", jobs: "console-jobs", counters: "console-counters", audit: "console-audit" });

export function liveStores() {
  const cache = {};
  const open = (k) => (cache[k] ??= getStore({ name: STORE_NAMES[k], consistency: "strong" }));
  return {
    get proposals() { return open("proposals"); },
    get jobs() { return open("jobs"); },
    get counters() { return open("counters"); },
    get audit() { return open("audit"); },
  };
}
