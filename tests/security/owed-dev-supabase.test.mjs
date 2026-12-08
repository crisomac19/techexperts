// OWED: these four need the owner's DEV Supabase project (Vera P2 section on T-SESS-1, T-MFA-2, T-TOK-4 and the amr shape).
// They are SKIPPED, not passed, until all variables below are set; a skip is reported as "not run".
//   QA_DEV_SUPABASE_URL, QA_DEV_PUBLISHABLE_KEY, QA_DEV_ADMIN_EMAIL, QA_DEV_ADMIN_PASSWORD, QA_DEV_TOTP_SECRET (base32 of the enrolled factor),
//   QA_DEV_CONSOLE_URL (a console deployed or `netlify dev` pointed at that project, with the account in CONSOLE_ADMIN_USER_IDS).
// Use a dedicated test super_admin on the dev project, never the owner's real account. Nothing here writes to GitHub: Approve
// is only called with a wrong hash, which the server refuses before any GitHub call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { totp } from "../mocks/lib/totp.mjs";

const E = process.env;
const NEED = ["QA_DEV_SUPABASE_URL", "QA_DEV_PUBLISHABLE_KEY", "QA_DEV_ADMIN_EMAIL", "QA_DEV_ADMIN_PASSWORD", "QA_DEV_TOTP_SECRET", "QA_DEV_CONSOLE_URL"];
const missing = NEED.filter((k) => !E[k]);
const skip = missing.length ? `OWED: needs the dev Supabase project (${missing.join(", ")})` : false;
const base = E.QA_DEV_SUPABASE_URL;
const gt = async (p, body, token) => {
  const r = await fetch(`${base}/auth/v1${p}`, { method: "POST", headers: { apikey: E.QA_DEV_PUBLISHABLE_KEY, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const payload = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
async function aal2Session(stepOffset = 0) {
  const pw = await gt("/token?grant_type=password", { email: E.QA_DEV_ADMIN_EMAIL, password: E.QA_DEV_ADMIN_PASSWORD });
  assert.equal(pw.status, 200);
  const t1 = pw.json.access_token;
  const factors = await (await fetch(`${base}/auth/v1/user`, { headers: { apikey: E.QA_DEV_PUBLISHABLE_KEY, authorization: `Bearer ${t1}` } })).json();
  const f = factors.factors.find((x) => x.factor_type === "totp" && x.status === "verified");
  const ch = await gt(`/factors/${f.id}/challenge`, {}, t1);
  const v = await gt(`/factors/${f.id}/verify`, { challenge_id: ch.json.id, code: totp(E.QA_DEV_TOTP_SECRET, Date.now() + stepOffset * 30_000) }, t1);
  assert.equal(v.status, 200, "TOTP verify");
  return { token: v.json.access_token, refresh: v.json.refresh_token, factorId: f.id };
}
const callConsole = (token, p = "/api/console/agents", init = {}) => fetch(E.QA_DEV_CONSOLE_URL + p, { ...init, headers: { authorization: `Bearer ${token}`, origin: new URL(E.QA_DEV_CONSOLE_URL).origin, "sec-fetch-site": "same-origin", "content-type": "application/json", ...init.headers } });

test("OWED amr shape: the real aal2 token carries a totp entry and a password entry, each with a numeric timestamp", { skip }, async () => {
  const { token } = await aal2Session();
  const p = payload(token);
  assert.equal(p.aal, "aal2");
  const methods = Object.fromEntries(p.amr.map((a) => [a.method, a.timestamp]));
  assert.equal(typeof methods.totp, "number"); assert.equal(typeof methods.password, "number");
  assert.ok(Math.abs(Date.now() / 1000 - methods.totp) < 120);
});
test("OWED T-MFA-2: a second verify() on an aal2 session refreshes the totp timestamp (else Approve needs a fresh primary sign-in)", { skip }, async () => {
  const s = await aal2Session();
  const before = payload(s.token).amr.find((a) => a.method === "totp").timestamp;
  await new Promise((r) => setTimeout(r, 2500));
  const ch = await gt(`/factors/${s.factorId}/challenge`, {}, s.token);
  const v = await gt(`/factors/${s.factorId}/verify`, { challenge_id: ch.json.id, code: totp(E.QA_DEV_TOTP_SECRET, Date.now() + 30_000) }, s.token);
  assert.equal(v.status, 200);
  const after = payload(v.json.access_token).amr.filter((a) => a.method === "totp").map((a) => a.timestamp);
  assert.ok(Math.max(...after) > before, "totp amr timestamp did not move: Approve must require a fresh sign-in, tell Ines and Vera");
});
test("OWED T-SESS-1: after a global sign-out the old access token is 401 on the console (liveness RPC), though its signature is still valid", { skip }, async () => {
  const s = await aal2Session();
  assert.equal((await callConsole(s.token)).status, 200);
  await gt("/logout?scope=global", {}, s.token);
  assert.equal((await callConsole(s.token)).status, 401);
});
test("OWED T-TOK-4: Approve re-checks the session with getUser: a signed-out session gets 401 even inside the liveness cache window", { skip }, async () => {
  const s = await aal2Session();
  await gt("/logout?scope=global", {}, s.token);
  const r = await callConsole(s.token, "/api/console/proposals/00000000-0000-4000-8000-000000000000/approve", { method: "POST", body: JSON.stringify({ sha256: "0".repeat(64) }) });
  assert.equal(r.status, 401);
});
