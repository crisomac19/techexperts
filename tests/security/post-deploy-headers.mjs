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
  const lines = r.stdout.split(/\r?\n/);
  const status = Number((lines[0].match(/\s(\d{3})/) ?? [])[1] ?? 0);
  const h = Object.fromEntries(lines.slice(1).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).toLowerCase(), l.slice(l.indexOf(":") + 1).trim()]));
  return { status, h };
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
