import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, issueSession, readSession, refreshSession, setCookieHeader, checkRequestOrigin, IDLE_MS, ABSOLUTE_MS } from "./console-auth.mjs";

const SECRET = "test-secret-32-bytes-minimum-xxxxxxxx";
const ORIGIN = "https://hearthlist.netlify.app";

test("scrypt with OWASP parameters round-trips and rejects wrong passwords", async () => {
  const stored = await hashPassword("correct horse battery staple");
  assert.match(stored, /^scrypt\$131072\$8\$1\$/);
  assert.equal(await verifyPassword("correct horse battery staple", stored), true);
  assert.equal(await verifyPassword("Correct horse battery staple", stored), false);
});

test("session: valid, tampered, idle-expired, absolute-expired", () => {
  const t0 = 1_000_000;
  const tok = issueSession(SECRET, t0);
  assert.ok(readSession(tok, SECRET, t0 + 1000));
  const [p, m] = tok.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url")), exp: 9e15 })).toString("base64url");
  assert.equal(readSession(`${forged}.${m}`, SECRET, t0), null, "payload change breaks the HMAC");
  assert.equal(readSession(tok, "other-secret", t0), null, "rotating the secret logs everyone out");
  assert.equal(readSession(tok, SECRET, t0 + IDLE_MS + 1), null, "idle timeout");
  let t = t0, cur = tok;
  while (t < t0 + ABSOLUTE_MS - IDLE_MS) { t += IDLE_MS - 1000; cur = refreshSession(readSession(cur, SECRET, t), SECRET, t); }
  assert.equal(readSession(cur, SECRET, t0 + ABSOLUTE_MS + 1), null, "absolute timeout even when active");
});

test("cookie attributes follow the __Host- rules", () => {
  const h = setCookieHeader("v");
  for (const part of ["__Host-hl_console=v", "Path=/", "Secure", "HttpOnly", "SameSite=Strict"]) assert.ok(h.includes(part), part);
  assert.ok(!/Domain=/i.test(h));
});

test("CSRF checks: fetch metadata, origin fallback, custom header", () => {
  const req = (h, method = "POST") => new Request(`${ORIGIN}/api/console/approve`, { method, headers: h });
  const good = { origin: ORIGIN, "sec-fetch-site": "same-origin", "x-hearthlist-console": "1" };
  assert.equal(checkRequestOrigin(req(good), ORIGIN).ok, true);
  assert.equal(checkRequestOrigin(req({ ...good, "sec-fetch-site": "cross-site" }), ORIGIN).ok, false);
  assert.equal(checkRequestOrigin(req({ ...good, "sec-fetch-site": "same-site" }), ORIGIN).ok, false);
  const { "sec-fetch-site": _, ...legacy } = good; // older browser without Fetch Metadata
  assert.equal(checkRequestOrigin(req(legacy), ORIGIN).ok, true);
  assert.equal(checkRequestOrigin(req({ ...legacy, origin: "https://evil.example" }), ORIGIN).ok, false);
  assert.equal(checkRequestOrigin(req({ origin: ORIGIN, "sec-fetch-site": "same-origin" }), ORIGIN).ok, false);
  assert.equal(checkRequestOrigin(req({}, "GET"), ORIGIN).ok, true);
});
