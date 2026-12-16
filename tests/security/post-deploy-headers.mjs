#!/usr/bin/env node
// Post-deploy header check (Vera P2-10). Uses `curl -sI`, so it needs only curl. Run after the owner deploys:
//   node tests/security/post-deploy-headers.mjs https://<main-host> https://<console-host>
// Exit 0 only if every check passes. Prints each check. It never sends credentials.
import { spawnSync } from "node:child_process";

const [main, consoleHost] = process.argv.slice(2).map((u) => u?.replace(/\/$/, ""));
if (!main || !consoleHost || /[<>]/.test(main + consoleHost) || !/^https:\/\//.test(main) || !/^https:\/\//.test(consoleHost)) {
  console.error("usage: post-deploy-headers.mjs https://MAIN-HOST https://CONSOLE-HOST   (real https hosts, no placeholders)");
  process.exit(2);
}
function head(url) {
  const r = spawnSync("curl", ["-sI", "--max-time", "20", url], { encoding: "utf8" });
  // Behind an HTTPS proxy curl -I prints the proxy's "HTTP/1.1 200 Connection Established" block first; only the LAST header block is the site's answer (T38).
  const blocks = r.stdout.split(/\r?\n\r?\n/).filter((b) => /^HTTP\//.test(b.trim()));
  const lines = (blocks.length ? blocks[blocks.length - 1].trim() : "").split(/\r?\n/);
  const status = Number((lines[0].match(/\s(\d{3})/) ?? [])[1] ?? 0);
  const pairs = lines.slice(1).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).toLowerCase(), l.slice(l.indexOf(":") + 1).trim()]);
  const h = Object.fromEntries(pairs);
  const all = (name) => pairs.filter(([k]) => k === name).map(([, v]) => v); // a header sent twice stays two values (v2.3 T-NT-10: the merge of overlapping CSP rules)
  return { status, h, all };
}
let fails = 0;
const check = (name, ok, detail = "") => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); };
const cache = {}; const get = (u) => (cache[u] ??= head(u));

for (const [label, base, paths] of [["main", main, ["/", "/app/"]], ["console", consoleHost, ["/", "/login/"]]]) {
  for (const p of paths) {
    const { status, h } = get(base + p);
    check(`${label} ${p} answers 200`, status === 200, `status ${status}`);
    check(`${label} ${p} HSTS`, /max-age=\d{7,}/.test(h["strict-transport-security"] ?? ""), JSON.stringify(h["strict-transport-security"]));
    check(`${label} ${p} nosniff`, h["x-content-type-options"] === "nosniff", h["x-content-type-options"]);
    check(`${label} ${p} no wildcard CORS`, h["access-control-allow-origin"] !== "*", h["access-control-allow-origin"]);
  }
}
const app = get(main + "/app/").h;
check("main /app/ CSP has script-src 'self' and a worker-src", /script-src 'self'/.test(app["content-security-policy"] ?? "") && /worker-src /.test(app["content-security-policy"] ?? ""), app["content-security-policy"]);
check("main /app/reset/ Referrer-Policy no-referrer", get(main + "/app/reset/").h["referrer-policy"] === "no-referrer", get(main + "/app/reset/").h["referrer-policy"]);
check("main /app/auth/callback/ Referrer-Policy no-referrer", get(main + "/app/auth/callback/").h["referrer-policy"] === "no-referrer", get(main + "/app/auth/callback/").h["referrer-policy"]);
check("main /app/sw.js Cache-Control no-cache", /no-cache/.test(get(main + "/app/sw.js").h["cache-control"] ?? ""), get(main + "/app/sw.js").h["cache-control"]);

// ---- v2.3 Job notifications (ADR 0007, security review NT-SEC-9 (d), N9-1, N9-2, N9-9). Effective headers on the deployed site.
// "Effective" = every Content-Security-Policy value the response carries (two enforced policies apply together; a comma-joined one is read as one).
// A page that must never load OneSignal passes when NO value names it, or when the bare path redirects (301, 302, 307, 308) to the slash form that passes.
const csps = (r) => r.all("content-security-policy");
const names = (r) => csps(r).some((v) => /onesignal/i.test(v));
const seenSwAllowed = [];
const trackSw = (label, r) => { if (r.all("service-worker-allowed").length) seenSwAllowed.push(label); };
const jobPage = get(main + "/app/job/");
trackSw("/app/job/", jobPage);
check("T-NT-10 main /app/job/ answers 200", jobPage.status === 200, `status ${jobPage.status}`);
const jobCsp = csps(jobPage).join(" ; ");
check("T-NT-10 main /app/job/ script-src names the path-scoped CDN source and nothing wider", /script-src 'self' https:\/\/cdn\.onesignal\.com\/sdks\/web\/v16\/(;|$|\s)/.test(jobCsp) && !/script-src[^;]*(unsafe-inline|unsafe-eval|strict-dynamic|https:\s|\*)/.test(jobCsp) && !/https:\/\/cdn\.onesignal\.com(\s|;|$)/.test(jobCsp), jobCsp);
check("T-NT-10 main /app/job/ connect-src has https://api.onesignal.com", /connect-src[^;]*https:\/\/api\.onesignal\.com/.test(jobCsp), jobCsp);
const accountPage = get(main + "/app/account/"); trackSw("/app/account/", accountPage);
check("T-NT-10 main /app/account/ carries the CDN source too (the Notifications section lives there)", /cdn\.onesignal\.com\/sdks\/web\/v16\//.test(csps(accountPage).join(" ; ")), csps(accountPage).join(" ; "));
const NO_SDK = ["login", "signup", "forgot", "reset", "join", "start", "auth/callback", "tim"]; // /app/tim/ (Ask Tim, D39) never loads the SDK: its question text must not sit beside a third-party script
for (const name of NO_SDK) {
  const slash = get(`${main}/app/${name}/`); trackSw(`/app/${name}/`, slash);
  check(`T-NT-10 main /app/${name}/ answers 200 and no CSP value names OneSignal`, slash.status === 200 && csps(slash).length > 0 && !names(slash), `status ${slash.status} ${csps(slash).join(" ; ")}`);
  check(`T-NT-10 main /app/${name}/ keeps script-src 'self' only`, csps(slash).every((v) => /script-src 'self'(;|$)/.test(v)), csps(slash).join(" ; "));
  check(`T-NT-10 main /app/${name}/ worker-src is /app/sw.js only (orchestrator ruling: these pages never register the push worker)`, csps(slash).every((v) => /worker-src https:\/\/[^ ;]+\/app\/sw\.js(;|$)/.test(v)), csps(slash).join(" ; "));
  const bare = get(`${main}/app/${name}`); trackSw(`/app/${name}`, bare);
  const redirected = [301, 302, 307, 308].includes(bare.status) && new URL(bare.h.location ?? "", `${main}/app/`).pathname === `/app/${name}/`;
  const safeBody = bare.status === 200 && csps(bare).length > 0 && !names(bare); // N9-2: a 200 without the slash must carry the stricter CSP
  check(`T-NT-10 main /app/${name} (no slash): redirects to the slash form, or answers with no OneSignal in any CSP`, redirected || safeBody || bare.status === 404, `status ${bare.status} location ${bare.h.location} ${csps(bare).join(" ; ")}`);
}
const worker = get(main + "/push/onesignal/OneSignalSDKWorker.js"); trackSw("worker", worker);
check("T-NT-10 main worker file answers 200 with no-cache", worker.status === 200 && /no-cache/.test(worker.h["cache-control"] ?? ""), `status ${worker.status} ${worker.h["cache-control"]}`);
check("T-NT-10 main worker CSP is the NT-SEC-2 policy (default-src 'none', path-scoped script-src, connect-src api.onesignal.com)", csps(worker).some((v) => v === "default-src 'none'; script-src https://cdn.onesignal.com/sdks/web/v16/; connect-src https://api.onesignal.com"), csps(worker).join(" ; "));
const wbody = spawnSync("curl", ["-s", "--max-time", "20", main + "/push/onesignal/OneSignalSDKWorker.js"], { encoding: "utf8" }).stdout ?? "";
check("T-NT-11 deployed worker file is exactly the one importScripts line", wbody.trim() === 'importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");' && !wbody.trim().includes("\n"), JSON.stringify(wbody.slice(0, 200)));
check("T-NT-10 the old worker scope list: every worker-src is the two full URLs (no path-only source)", [jobPage, accountPage].every((r) => csps(r).every((v) => !/worker-src/.test(v) || /worker-src https:\/\/[^ ;]+\/app\/sw\.js https:\/\/[^ ;]+\/push\/onesignal\/OneSignalSDKWorker\.js(;|$)/.test(v))), jobCsp);
check("T-NT-10 no checked response carries Service-Worker-Allowed", seenSwAllowed.length === 0, seenSwAllowed.join(", "));
check("T-NT-10 the SDK host is never in a CSP of the console site", !/onesignal/i.test(JSON.stringify(get(consoleHost + "/").all("content-security-policy"))), "");

const c = get(consoleHost + "/").h; const csp = c["content-security-policy"] ?? "";
check("console CSP worker-src 'none'", /worker-src 'none'/.test(csp), csp);
check("console CSP frame-ancestors 'none'", /frame-ancestors 'none'/.test(csp), csp);
check("console CSP script-src 'self' only", /script-src 'self'(;|$)/.test(csp), csp);
check("console CSP has no wildcard, http: or loopback", !/\*|http:|localhost|127\.0\.0\.1/.test(csp), csp);
check("console Cache-Control no-store", /no-store/.test(c["cache-control"] ?? ""), c["cache-control"]);
check("console X-Robots-Tag noindex", /noindex/.test(c["x-robots-tag"] ?? ""), c["x-robots-tag"]);
check("console /reset/ Referrer-Policy no-referrer", get(consoleHost + "/reset/").h["referrer-policy"] === "no-referrer", get(consoleHost + "/reset/").h["referrer-policy"]);
for (const p of ["/console/", "/api/console/agents"]) check(`main ${p} is 404 (kill switch, T-KILL-1)`, get(main + p).status === 404, `status ${get(main + p).status}`);
check("console API without a token is 401 or 404, never 200", [401, 404].includes(get(consoleHost + "/api/console/agents").status), `status ${get(consoleHost + "/api/console/agents").status}`);
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
