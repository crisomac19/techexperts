#!/usr/bin/env node
// LIVE check of v2.3 "Job notifications" on the real site and the owner's own phones (ADR 0007 section 9, security review NT-SEC-6 (f), NT-SEC-9,
// N9 live-check points 9 to 12). Run by the OWNER, by hand, on production with TEST ACCOUNTS ONLY (D21, D33 (5)). It is NEVER run in CI or by `npm test`
// (the file name has no `.test.`, and it refuses to run when CI is set).
//
//   node tests/live/notify-live-check.mjs --list                          print every point, no network
//   SITE=https://<main-host> node tests/live/notify-live-check.mjs        part A (automatic, no account needed) then part B (you answer)
//   SITE=... LIVE_EMAIL=<test account> LIVE_PASSWORD=<its password> node tests/live/notify-live-check.mjs --record notify-live-record.md
//                                                                         also runs the signed-in token checks (reads the two from the environment only)
//
// Part A (automatic, a few HTTP calls, nothing sent to OneSignal, no push is sent):
//   A1  GET /api/public-config returns exactly supabaseUrl, publishableKey and onesignalAppId (a UUID: the feature is on).
//   A2  POST /api/notify and POST /api/notify/token with no token answer 401, and a GET answers 405.
//   A3  With LIVE_EMAIL and LIVE_PASSWORD: sign in to Supabase (password grant, the publishable key from A1), then POST /api/notify/token returns an
//       ES256 JWT whose iss is the App ID, identity.external_id is that account's own id, exp - iat <= 3600, and no other claim; it is never printed.
//       Then POST /api/notify with a made-up job id answers 404 (not a member) and sends nothing.
//   A4  Effective headers: runs tests/security/post-deploy-headers.mjs against SITE (give CONSOLE_SITE too) and reports its result.
// Part B (you, on the devices): each point prints its steps; you answer p (pass), f (fail), s (skip) and may add a note. Nothing is passed by default:
// an unanswered or skipped point is recorded as NOT RUN. The record is markdown you can paste into docs/qa/. It holds no keys, tokens or ids.
//
// What it will NOT do: send a push (that needs your two accounts on two devices, point B7), read OneSignal's dashboard, or touch the REST key.
import { spawnSync } from "node:child_process";
import readline from "node:readline/promises";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64uJson = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

// ---------------------------------------------------------------- part B: the points
export const POINTS = [
  { id: "B1", title: "iPhone Home Screen app, iOS 16.4 or later: the permission prompt appears from the tap (ADR 0007 section 5, point 1)", steps: [
    "Add Hearthlist to the Home Screen from Safari, open it from the icon, log in as TEST ACCOUNT A (household of two).",
    "Open Account, Notifications, tap Turn on notifications, read the explainer, tap the button. The system prompt must appear from that tap, with no prompt before it.",
    "Record the iOS version. Also try the same in a Safari tab: you must see 'Needs the Home Screen app' and no prompt, ever."] },
  { id: "B2", title: "iPhone: the device shows in OneSignal with the External ID (point 2)", steps: [
    "OneSignal dashboard, Audience, Subscriptions: the new device is Subscribed and its External ID is account A's id (a UUID, no email or name)."] },
  { id: "B3", title: "iPhone: an alert arrives with the app closed and the phone locked (point 3)", steps: [
    "Lock the phone, force-close the app. On another device, as account B, assign account A a job titled 'Live check one'.",
    "The lock screen shows 'B gave you a job' and 'Live check one'. Then finish a job that A created, as B: 'B finished a job' and 'Job title. Review it.'.",
    "Also check the collapse: assign and reassign the same job; one alert per job and kind should remain on the lock screen (ADR 0007 NT-SEC-12 / web_push_topic on iOS). Note what you saw."] },
  { id: "B4", title: "iPhone: tapping the alert opens /app/job/?id= INSIDE the Home Screen app, not Safari (point 4)", steps: [
    "Tap the alert from the lock screen and from Notification Centre. The job opens in the Home Screen app. If it opens Safari, mark FAIL: ADR section 5 fallback order starts at step 1 (nested scope), never the combined worker without a new owner decision."] },
  { id: "B5", title: "iPhone: still subscribed after the app is killed and reopened (point 5)", steps: [
    "Force-kill the app, reopen it, wait a minute, send another alert from B. It still arrives."] },
  { id: "B6", title: "iPhone: after Log out, nothing arrives (point 6)", steps: [
    "Log out of account A in the app. From B, assign A a job. Nothing may arrive. Log in again as A: alerts resume without a new system prompt."] },
  { id: "B6a", title: "Android (installed Chrome app): repeat B1 to B6", steps: [
    "Repeat B1 to B6 on your Android phone. Also check wording Q5: with the permission blocked, are NT-32 steps ('Open Settings, tap Apps, choose Hearthlist, then tap Notifications') right for this phone? Note the real path if not.",
    "Also on a laptop: are NT-33 steps ('Use the lock icon next to the address, then allow Notifications for Hearthlist') right? Note the real path if not."] },
  { id: "B6b", title: "One assign and one done between two test accounts on two devices (ADR section 9 owner's live check)", steps: [
    "A and B on two devices. A assigns B a job: exactly one alert on B. B marks it done with a photo: exactly one alert on A, none on B. A finishes her own job in a three-person household: the other two get one each, A none.",
    "In the Notifications section, switch 'A job is ready to check' off for A on one device: it stays off on A's other device (per account)."] },
  { id: "B7", title: "Shared phone (security review live point 7): A opts in on a phone and logs out; B, who never opted in, logs in on that phone; someone assigns A a job", steps: [
    "Nothing may arrive on that phone. Do it once with a normal Log out, and once after switching to airplane mode before tapping Log out (then reconnect, open the app as B)."] },
  { id: "B8", title: "Identity Verification spoof test (NT-SEC-6 (f)), with the toggle ON in OneSignal", steps: [
    "On a desktop browser, open the production app signed in as account A (not B). Open the console and run:  OneSignal.login('<account B id>')   with NO token.",
    "Then have someone assign B a job. It must NOT arrive in this desktop browser. In the dashboard, B's External ID must not gain this browser as a subscription.",
    "Also run it with the toggle OFF once, on a throwaway test, only to see that the check is meaningful (it should link): then turn the toggle back ON and note the date."] },
  { id: "B9", title: "Leftover identity token (security review ruling 1 (ii))", steps: [
    "After 'Turn off on this device', and again after Log out: DevTools, Application, Local Storage for the site. Look at OneSignal's keys for any value that starts with eyJ.",
    "Record found or not found, for each of the two actions, and the key name only (never the value). If a token stays it expires within an hour; it goes into the storage disclosure."] },
  { id: "B10", title: "No OneSignal request on /app/start/ and /app/login (no slash), on a device that is still linked (security review N9-1, N9-2)", steps: [
    "Do B7's first half so the phone is still linked (airplane mode before Log out). Open /app/start/ and /app/login (typed without the slash) with the Network tab or Web Inspector open.",
    "Neither may request anything from cdn.onesignal.com or api.onesignal.com. Also look at the Console for 'Refused to ...' lines on /app/job/ and /app/account/ (page console) and in the worker's own console (NT-SEC-9 (b)); write down every host and directive named, do not add any yourself."] },
  { id: "B11", title: "Is OneSignal.User.externalId defined in v16? (security review N9-7)", steps: [
    "On /app/account/ with notifications on, in the console: OneSignal.User.externalId. Record: defined (equal to your id) or undefined.",
    "Also record whether the SDK page bundle loaded anything else (chunks, stylesheets, other hosts) while you used the section: list the hosts from the Network tab."] },
  { id: "B12", title: "Kill switch: after NOTIFY_ENABLED=false and a redeploy, the /push/onesignal/ registration is gone (security review N9-6)", steps: [
    "Set NOTIFY_ENABLED=false in Netlify (Production), redeploy, open the app on a device that had notifications on. Account shows no Notifications section; no card on any job.",
    "DevTools, Application, Service workers: the /push/onesignal/ registration is gone; /app/ is still there. Network tab: no request to cdn.onesignal.com on any screen.",
    "Set it back to unset (or true), redeploy, and confirm Turn on notifications works again."] },
  { id: "B13", title: "Screen reader pass (Sable section 12, Wren scenario 20)", steps: [
    "VoiceOver on the installed iPhone app and TalkBack on Android: the two switches read as switches with their state; after the system prompt, focus lands on the status line and 'Notifications are on.' is read once; the offer cards are not announced when they appear.",
    "320 px and 200% text: nothing clips. Reduce Motion on: no animation."] },
  { id: "B14", title: "OneSignal facts to confirm on a real send (ADR section 11)", steps: [
    "Do headings and contents render {{ ... }} as Liquid? (Our text removes braces anyway.) Are idempotency_key, web_push_topic and ttl honoured on the Free plan? Does a 45-character topic like assigned:<uuid> deliver on iPhone and Android? If not, tell Rafa: collapse_id or a 22-character hash.",
    "Is the default icon (site/app/icons/onesignal-default-256.png, uploaded in the OneSignal dashboard) shown or cropped on Chrome?"] },
];

// ---------------------------------------------------------------- part A: automatic checks (fetch and output injectable for the self-test)
export async function partA({ site, email = null, password = null, fetchImpl = globalThis.fetch, out = (l) => console.log(l), runHeaders = null } = {}) {
  const results = [];
  const rec = (level, name, detail = "") => { results.push({ level, name, detail }); out(`${level} ${name}${detail ? ` (${detail})` : ""}`); };
  const base = site.replace(/\/$/, "");
  const call = async (p, init = {}) => { try { return await fetchImpl(base + p, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init }); } catch (e) { return { status: 0, error: e?.name ?? "error" }; } };
  const json = async (r) => { try { return await r.json(); } catch { return null; } };

  const cfgRes = await call("/api/public-config");
  const cfg = cfgRes.status === 200 ? await json(cfgRes) : null;
  const keysOk = cfg && Object.keys(cfg).sort().join() === "onesignalAppId,publishableKey,supabaseUrl";
  rec(keysOk ? "PASS" : "FAIL", "A1 /api/public-config returns exactly supabaseUrl, publishableKey, onesignalAppId", `status ${cfgRes.status}`);
  rec(UUID.test(cfg?.onesignalAppId ?? "") ? "PASS" : "FAIL", "A1 onesignalAppId is a UUID (the feature is on)", cfg?.onesignalAppId === null ? "null: NOTIFY_ENABLED is false or ONESIGNAL_APP_ID is not set" : "");
  const appId = cfg?.onesignalAppId;

  for (const [p, method] of [["/api/notify", "POST"], ["/api/notify/token", "POST"]]) {
    const r = await call(p, { method, headers: { "content-type": "application/json", origin: base }, body: "{}" });
    rec(r.status === 401 ? "PASS" : "FAIL", `A2 ${method} ${p} with no token is 401`, `status ${r.status}`);
    const g = await call(p, { method: "GET", headers: { origin: base } });
    rec([401, 405].includes(g.status) ? "PASS" : "FAIL", `A2 GET ${p} is refused (405, or 401 from the guard)`, `status ${g.status}`);
  }

  if (email && password && cfg?.supabaseUrl && cfg?.publishableKey) {
    let sess = null;
    try {
      const r = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json", apikey: cfg.publishableKey }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(20_000) });
      sess = r.ok ? await r.json() : null;
    } catch { /* reported below */ }
    if (!sess?.access_token) rec("FAIL", "A3 sign in with the test account", "the sign-in did not succeed; check LIVE_EMAIL and LIVE_PASSWORD (never printed)");
    else {
      const auth = { authorization: `Bearer ${sess.access_token}`, "content-type": "application/json", origin: base };
      const tr = await call("/api/notify/token", { method: "POST", headers: auth, body: JSON.stringify({ external_id: "00000000-0000-4000-8000-000000000000" }) });
      const tj = tr.status === 200 ? await json(tr) : null;
      rec(tr.status === 200 && typeof tj?.token === "string" ? "PASS" : "FAIL", "A3 POST /api/notify/token answers 200 with a token", `status ${tr.status}${tr.status === 500 ? " (not_configured: ONESIGNAL_IDV_PRIVATE_KEY missing or wrong curve)" : ""}`);
      if (tj?.token) {
        const [h, c, s] = tj.token.split(".");
        let head, claims;
        try { head = b64uJson(h); claims = b64uJson(c); } catch { head = claims = null; }
        rec(head?.alg === "ES256" && head?.typ === "JWT" && Object.keys(head).sort().join() === "alg,typ" ? "PASS" : "FAIL", "A3 token header is exactly { alg: ES256, typ: JWT }");
        rec(claims && Object.keys(claims).sort().join() === "exp,iat,identity,iss" && Object.keys(claims.identity ?? {}).join() === "external_id" ? "PASS" : "FAIL", "A3 token claims are exactly iss, iat, exp, identity.external_id");
        rec(claims?.iss === appId ? "PASS" : "FAIL", "A3 iss is the App ID from public-config");
        rec(claims?.identity?.external_id === sess.user?.id && UUID.test(claims?.identity?.external_id ?? "") ? "PASS" : "FAIL", "A3 external_id is the signed-in account's own id, not the one named in the request body");
        rec(Number.isInteger(claims?.exp) && Number.isInteger(claims?.iat) && claims.exp - claims.iat <= 3600 && claims.exp - claims.iat > 0 ? "PASS" : "FAIL", "A3 exp - iat is at most 3600 s", `${claims ? claims.exp - claims.iat : "?"} s`);
        rec(Buffer.from(s ?? "", "base64url").length === 64 ? "PASS" : "FAIL", "A3 signature is 64 bytes (raw r||s, what JWS wants for ES256)");
      }
      const nr = await call("/api/notify", { method: "POST", headers: auth, body: JSON.stringify({ chore_id: "00000000-0000-4000-8000-000000000001", event: "assigned" }) });
      rec(nr.status === 404 ? "PASS" : "FAIL", "A3 POST /api/notify for a job that is not yours is 404 and sends nothing", `status ${nr.status}`);
      const nr2 = await call("/api/notify", { method: "POST", headers: { ...auth, origin: "https://evil.example" }, body: JSON.stringify({ chore_id: "00000000-0000-4000-8000-000000000001", event: "assigned" }) });
      rec(nr2.status === 403 ? "PASS" : "FAIL", "A3 POST /api/notify from a foreign Origin is 403", `status ${nr2.status}`);
    }
  } else {
    rec("INFO", "A3 signed-in token checks NOT RUN", "set LIVE_EMAIL and LIVE_PASSWORD (a test account) to run them");
  }

  if (runHeaders) {
    const h = await runHeaders();
    rec(h.ok ? "PASS" : (h.ran ? "FAIL" : "INFO"), "A4 effective headers (tests/security/post-deploy-headers.mjs)", h.detail);
  }
  return { results, failed: results.filter((r) => r.level === "FAIL").length };
}

// ---------------------------------------------------------------- command line
function headersRunner(site, consoleSite) {
  return async () => {
    if (!consoleSite) return { ran: false, ok: false, detail: "NOT RUN: set CONSOLE_SITE=https://<console-host> to run it" };
    const here = path.dirname(fileURLToPath(import.meta.url));
    const r = spawnSync(process.execPath, [path.join(here, "../security/post-deploy-headers.mjs"), site, consoleSite], { encoding: "utf8", timeout: 300_000 });
    const lines = (r.stdout ?? "").split("\n").filter((l) => l.startsWith("FAIL"));
    return { ran: true, ok: r.status === 0, detail: r.status === 0 ? "all passed" : `${lines.length} failed: ${lines.slice(0, 6).join(" | ").slice(0, 600)}` };
  };
}

async function main(argv, env) {
  if (env.CI) { console.error("notify-live-check: refusing to run when CI is set (a manual owner check; never in CI)."); return 2; }
  if (argv.includes("--list")) { for (const p of POINTS) console.log(`${p.id}  ${p.title}`); return 0; }
  const site = env.SITE;
  if (!site || !/^https:\/\/[a-z0-9.-]+$/i.test(site.replace(/\/$/, ""))) { console.error("usage: SITE=https://<main-host> node tests/live/notify-live-check.mjs [--record file.md] [--list]  (a real https host, no placeholder)"); return 2; }
  const recIdx = argv.indexOf("--record");
  const recordFile = recIdx >= 0 ? argv[recIdx + 1] : null;
  console.log(`Part A: automatic checks against ${site}\n`);
  const a = await partA({ site, email: env.LIVE_EMAIL, password: env.LIVE_PASSWORD, runHeaders: headersRunner(site, env.CONSOLE_SITE) });
  console.log(`\nPart B: ${POINTS.length} points for you. Answer p (pass), f (fail) or s (skip), then an optional note. Nothing is passed by default.\n`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answers = [];
  for (const p of POINTS) {
    console.log(`${p.id}  ${p.title}`); p.steps.forEach((s, i) => console.log(`   ${i + 1}. ${s}`));
    const ans = (await rl.question("   result [p/f/s]: ")).trim().toLowerCase();
    const note = ans === "p" || ans === "f" ? (await rl.question("   note (no ids, tokens or keys): ")).trim() : "";
    answers.push({ ...p, result: ans === "p" ? "PASS" : ans === "f" ? "FAIL" : "NOT RUN", note });
    console.log("");
  }
  rl.close();
  const md = [`# v2.3 live check (${new Date().toISOString().slice(0, 10)}, ${site})`, "", "## Part A (automatic)", "", ...a.results.map((r) => `- ${r.level} ${r.name}${r.detail ? ` (${r.detail})` : ""}`), "", "## Part B (owner, on devices)", "",
    ...answers.map((x) => `- **${x.id} ${x.result}**: ${x.title}${x.note ? ` Note: ${x.note}` : ""}`), ""].join("\n");
  if (recordFile) { fs.writeFileSync(recordFile, md, { mode: 0o600 }); console.log(`record written to ${recordFile}`); } else console.log(md);
  return a.failed || answers.some((x) => x.result === "FAIL") ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && !process.env.NOTIFY_LIVE_CHECK_IMPORTED) process.exitCode = await main(process.argv.slice(2), process.env);
