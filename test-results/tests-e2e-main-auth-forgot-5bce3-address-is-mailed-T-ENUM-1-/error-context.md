# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tests/e2e/main/auth.spec.mjs >> forgot and reset (token_hash link) >> every address gets the same Check your email text, and only a known address is mailed (T-ENUM-1)
- Location: tests/e2e/main/auth.spec.mjs:280:3

# Error details

```
TypeError: fetch failed
```

# Test source

```ts
  1  | // Talking to the mock control endpoints, and signing in to the mock Supabase over plain HTTP for setup.
  2  | import crypto from "node:crypto";
  3  | import fs from "node:fs";
  4  | import path from "node:path";
  5  | import { MOCK, seed, SITE, SCRATCH } from "./env.mjs";
  6  | import { totp } from "../../mocks/lib/totp.mjs";
  7  | 
  8  | const j = async (r) => (r.headers.get("content-type")?.includes("json") ? r.json() : r.text());
  9  | const post = (base, p, body) => fetch(`${base}/__mock${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).then(j);
  10 | const get = (base, p) => fetch(`${base}/__mock${p}`).then(j);
  11 | 
  12 | export async function resetMocks() {
> 13 |   await Promise.all([post(MOCK.supabase, "/reset"), post(MOCK.anthropic, "/reset"), post(MOCK.github, "/reset")]);
     |   ^ TypeError: fetch failed
  14 |   clearConsoleBlobs();
  15 | }
  16 | /**
  17 |  * The console keeps proposals, jobs and the hourly Approve counter in the local Blobs store of the runner's scratch copy.
  18 |  * Leftovers break "Nothing waiting", the Proposals (n) count and the 10-Approve-per-hour budget, so every reset empties them.
  19 |  * The audit store is left alone (it is append-only). The server reads these files on demand, so deleting them is safe while it runs.
  20 |  */
  21 | export function clearConsoleBlobs() {
  22 |   if (SITE !== "console") return;
  23 |   const root = path.join(SCRATCH, "local-console", ".netlify", "blobs-serve", "entries", "unlinked");
  24 |   for (const store of ["console-proposals", "console-jobs", "console-counters"]) fs.rmSync(path.join(root, `site:${store}`), { recursive: true, force: true });
  25 | }
  26 | export const emailsFor = (to) => get(MOCK.supabase, `/emails?to=${encodeURIComponent(to)}`);
  27 | export const mint = (body) => post(MOCK.supabase, "/mint", body);
  28 | export const setRole = (id, role) => post(MOCK.supabase, `/profiles/${id}`, { role });
  29 | export const expireSession = (id) => post(MOCK.supabase, `/sessions/${id}/expire`); // not_after in the past (session time-box)
  30 | export const killSession = (id) => post(MOCK.supabase, `/sessions/${id}/kill`);
  31 | export const supabaseRequests = () => get(MOCK.supabase, "/requests");
  32 | export const anthropicRequests = () => get(MOCK.anthropic, "/requests");
  33 | export const scriptAnthropic = (body) => post(MOCK.anthropic, "/script", body);
  34 | export const githubCommits = () => get(MOCK.github, "/commits");
  35 | export const githubRequests = () => get(MOCK.github, "/requests");
  36 | export const moveMain = (p, content) => post(MOCK.github, "/move-main", { path: p, content });
  37 | 
  38 | /** A TOTP code for the seed secret; `steps` shifts by whole 30 s steps (the mock accepts one step of skew). */
  39 | export const code = (secret = seed().totpSecret, steps = 0) => totp(secret, Date.now() + steps * 30_000);
  40 | export const nowSec = () => Math.floor(Date.now() / 1000);
  41 | 
  42 | /** Password sign-in over HTTP (no browser). Returns {access_token, refresh_token, user}. */
  43 | export async function apiSignIn(who) {
  44 |   const s = seed();
  45 |   const r = await fetch(`${MOCK.supabase}/auth/v1/token?grant_type=password`, {
  46 |     method: "POST", headers: { "content-type": "application/json", apikey: s.publishableKey },
  47 |     body: JSON.stringify({ email: s.users[who].email, password: s.password }),
  48 |   });
  49 |   if (!r.ok) throw new Error(`mock sign-in failed for ${who}: ${r.status}`);
  50 |   return r.json();
  51 | }
  52 | 
  53 | /** Give a seeded user a verified TOTP factor, over HTTP. Returns the factor id. */
  54 | export async function enrolFactor(who) {
  55 |   const s = seed();
  56 |   const sess = await apiSignIn(who);
  57 |   const h = { "content-type": "application/json", apikey: s.publishableKey, authorization: `Bearer ${sess.access_token}` };
  58 |   const f = await (await fetch(`${MOCK.supabase}/auth/v1/factors`, { method: "POST", headers: h, body: JSON.stringify({ factor_type: "totp", friendly_name: "setup" }) })).json();
  59 |   const ch = await (await fetch(`${MOCK.supabase}/auth/v1/factors/${f.id}/challenge`, { method: "POST", headers: h, body: "{}" })).json();
  60 |   const v = await fetch(`${MOCK.supabase}/auth/v1/factors/${f.id}/verify`, { method: "POST", headers: h, body: JSON.stringify({ challenge_id: ch.id, code: code(f.totp.secret) }) });
  61 |   if (!v.ok) throw new Error(`enrol failed: ${v.status}`);
  62 |   return f.id;
  63 | }
  64 | 
  65 | /** A console-admin token for direct API calls. Overrides let a test age or spoil it. */
  66 | export async function adminToken(overrides = {}) {
  67 |   const t = nowSec();
  68 |   const m = await mint({
  69 |     user: "admin", aal: "aal2",
  70 |     amr: [{ method: "totp", timestamp: t }, { method: "password", timestamp: t - 30 }],
  71 |     ...overrides,
  72 |   });
  73 |   return m.access_token;
  74 | }
  75 | 
  76 | export const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
  77 | 
  78 | /** Same-origin headers a real console page sends. */
  79 | export const consoleHeaders = (token, extra = {}) => ({
  80 |   authorization: `Bearer ${token}`, "content-type": "application/json", origin: "http://localhost:8888", "sec-fetch-site": "same-origin", ...extra,
  81 | });
  82 | 
```