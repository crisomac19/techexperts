import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// In-memory stand-in for @netlify/blobs with the documented method shapes (set/setJSON with onlyIfNew, get with type).
function memoryBlobs() {
  const stores = new Map();
  return (opts) => {
    const name = typeof opts === "string" ? opts : opts.name;
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      async setJSON(key, value, { onlyIfNew } = {}) {
        if (onlyIfNew && m.has(key)) return { modified: false };
        m.set(key, JSON.stringify(value));
        return { modified: true, etag: String(m.size) };
      },
      async get(key, { type } = {}) {
        const v = m.get(key);
        return v === undefined ? null : type === "json" ? JSON.parse(v) : v;
      },
    };
  };
}

const { default: worker, config, deps, readRun } = await import("./worker.mjs");
const runId = "3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b";
const req = (body) => new Request("https://x/api/console/worker", { method: "POST", body: JSON.stringify(body) });
let clock;
beforeEach(() => { clock = 0; deps.getStore = memoryBlobs(); deps.now = () => clock; });

test("config marks it as a background function", () => assert.equal(config.background, true));

test("writes started -> progress -> done events that the poller can read", async () => {
  deps.work = async ({ emit }) => { clock += 5000; await emit("progress", { step: "read 3 files" }); };
  await worker(req({ runId, task: "t" }));
  assert.deepEqual((await readRun(runId)).map((e) => e.type), ["started", "progress", "done"]);
});

test("a retried invocation does not redo the work", async () => {
  let calls = 0;
  deps.work = async () => { calls++; };
  await worker(req({ runId, task: "t" }));
  await worker(req({ runId, task: "t" })); // Netlify retry after an error
  assert.equal(calls, 1);
});

test("errors become a 'failed' event; bad run ids are ignored", async () => {
  deps.work = async () => { throw new Error("GitHub 502"); };
  await worker(req({ runId, task: "t" }));
  assert.deepEqual((await readRun(runId)).at(-1), { t: 0, type: "failed", message: "GitHub 502" });
  await worker(req({ runId: "../../secrets", task: "t" }));
  assert.equal(await readRun("../../secrets"), null);
});
