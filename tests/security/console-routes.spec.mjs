// P5-5: one real-guard success per console route. The real guard (requireConsoleAdmin) runs inside netlify dev, with the mock
// Supabase for the JWKS, the role read and the session-liveness RPC. Routes that need state are driven far enough to prove
// the guard let the caller through (the handler's own answer, never 401/403). Approve's 200 is covered by
// e2e/console/proposals.spec.mjs and is not repeated here, to keep the hourly Approve budget. SITE=console.
import { test, expect } from "@playwright/test";
import { resetMocks, adminToken, consoleHeaders, scriptAnthropic, githubRequests } from "../e2e/helpers/mock.mjs";

test.beforeEach(async () => { await resetMocks(); });

test("every console route lets a real aal2 super_admin on the list through, and the handler answers", async ({ request }) => {
  const token = await adminToken();
  const h = consoleHeaders(token);
  const got = {};
  const rec = async (name, p) => { const r = await p; got[name] = r.status(); return r; };

  // config is public: no token at all
  const cfg = await rec("GET config (no token)", request.get("/api/console/config"));
  expect(cfg.status()).toBe(200);
  expect(Object.keys(await cfg.json()).sort()).toHaveLength(2);

  const agents = await rec("GET agents", request.get("/api/console/agents", { headers: h }));
  expect(agents.status()).toBe(200);
  expect((await agents.json()).agents.length).toBe(13);

  const list = await rec("GET proposals", request.get("/api/console/proposals", { headers: h }));
  expect(list.status()).toBe(200);
  expect(Array.isArray((await list.json()).proposals)).toBe(true); // Blobs outlive the mock reset, so earlier proposals may be listed

  // chat: a real stream that ends in a proposal, so the next routes have something to read
  await scriptAnthropic({ proposal: { title: "Routes check", summary: "s", files: [{ path: "docs/design/flows/routes-check.md", action: "create", content: "x\n" }] } });
  const chat = await rec("POST chat", request.post("/api/console/chat", { headers: h, data: { agent: "ux-designer-apple-hig", messages: [{ role: "user", content: "Please add a note" }] } }));
  expect(chat.status()).toBe(200);
  expect(chat.headers()["content-type"]).toMatch(/ndjson/);
  const events = (await chat.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  expect(events.at(-1).type).toBe("done");
  const id = events.find((e) => e.type === "proposal")?.id;
  expect(id, "a proposal id in the stream").toBeTruthy();

  const one = await rec("GET proposals/:id", request.get(`/api/console/proposals/${id}`, { headers: h }));
  expect(one.status()).toBe(200);
  expect((await one.json()).status).toBe("pending");

  const rej = await rec("POST proposals/:id/reject", request.post(`/api/console/proposals/${id}/reject`, { headers: h, data: {} }));
  expect(rej.status()).toBe(200);
  expect(await rej.json()).toEqual({ status: "rejected" });

  // routes that need state the guard cannot give: the handler's own refusal proves the guard passed (404/400, never 401/403)
  // jobs: pinned statuses (Ines): unknown or foreign id with the default after=-1 is 200 with an empty list; after>=0 is 410; malformed id is 400
  const job = await rec("GET jobs/:id (unknown, after=-1)", request.get("/api/console/jobs/00000000-0000-4000-8000-000000000000", { headers: h }));
  expect(job.status()).toBe(200);
  expect(JSON.stringify(await job.json())).toMatch(/\[\]/); // an empty list of events
  expect((await rec("GET jobs/:id (unknown, after=0)", request.get("/api/console/jobs/00000000-0000-4000-8000-000000000000?after=0", { headers: h }))).status()).toBe(410);
  expect((await rec("GET jobs/x (malformed id)", request.get("/api/console/jobs/x", { headers: h }))).status()).toBe(400);
  // /run is a background function: Netlify answers 202 at once, whoever calls, and the guard runs afterwards in the background
  // invocation. The caller cannot see its verdict, so a 202 proves nothing here (see the Handoff).
  await rec("POST run (202 is not a verdict)", request.post("/api/console/run", { headers: h, data: {} }));

  for (const [name, status] of Object.entries(got)) expect([401, 403], name).not.toContain(status);
  // nothing reached GitHub with a write
  expect((await githubRequests()).filter((q) => q.method !== "GET")).toEqual([]);
});
