import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { sendEmail } from "./email.mjs";

// A fake Resend: answers from a script of statuses and remembers idempotency keys like the real API.
async function fakeResend(script) {
  const calls = [], sent = new Map();
  const server = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      const key = req.headers["idempotency-key"];
      calls.push({ auth: req.headers.authorization, key, body: JSON.parse(b) });
      const status = script.shift() ?? 200;
      if (status === "drop") return req.socket.destroy(); // connection lost after the API may have acted
      if (status !== 200) { res.statusCode = status; return res.end("{}"); }
      if (!sent.has(key)) sent.set(key, `em_${sent.size + 1}`);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: sent.get(key) }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  return { calls, sent, endpoint: `http://127.0.0.1:${server.address().port}/emails`,
    close: () => { server.closeAllConnections(); server.close(); } };
}
const msg = { from: "Hearthlist <reminders@example.com>", to: "owner@example.com", subject: "Gutters due", html: "<p>Hi</p>" };
const opts = (f, extra = {}) => ({ apiKey: "re_test", idempotencyKey: "reminder:r1:2026-12-07",
  endpoint: f.endpoint, sleep: async () => {}, ...extra });

test("success on first try sends bearer auth, idempotency key and an array 'to'", async () => {
  const f = await fakeResend([200]);
  try {
    const r = await sendEmail(msg, opts(f));
    assert.deepEqual(r, { ok: true, id: "em_1", attempts: 1 });
    assert.equal(f.calls[0].auth, "Bearer re_test");
    assert.deepEqual(f.calls[0].body.to, ["owner@example.com"]);
  } finally { f.close(); }
});

test("500, then a dropped connection, then success: one email, same key on every attempt", async () => {
  const f = await fakeResend([500, "drop", 200]);
  try {
    const r = await sendEmail(msg, opts(f));
    assert.equal(r.ok, true);
    assert.equal(r.attempts, 3);
    assert.equal(new Set(f.calls.map((c) => c.key)).size, 1);
    assert.equal(f.sent.size, 1);
  } finally { f.close(); }
});

test("a 422 is final (no retry); 429 three times gives up", async () => {
  const f = await fakeResend([422, 429, 429, 429]);
  try {
    assert.deepEqual(await sendEmail(msg, opts(f)), { ok: false, error: "http_422", attempts: 1 });
    assert.deepEqual(await sendEmail(msg, opts(f)), { ok: false, error: "http_429", attempts: 3 });
    assert.equal(f.calls.length, 4);
  } finally { f.close(); }
});

test("allow-list blocks real recipients before any request; missing key or idempotency key throws", async () => {
  const f = await fakeResend([]);
  try {
    const r = await sendEmail({ ...msg, to: ["neighbour@example.org"] }, opts(f, { allowList: ["owner@example.com"] }));
    assert.deepEqual(r, { ok: false, error: "recipient_not_allowed" });
    assert.equal(f.calls.length, 0);
    await assert.rejects(sendEmail(msg, opts(f, { apiKey: "" })));
    await assert.rejects(sendEmail(msg, opts(f, { idempotencyKey: "x".repeat(257) })));
  } finally { f.close(); }
});
