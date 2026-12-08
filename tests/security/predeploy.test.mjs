// Pre-deploy static checks (Vera P2-11 and section 5). Run before the owner deploys; they read committed config only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");

// P2-11: a stray .netlify/ folder inside a publish folder would be uploaded (it holds bundled function code).
export function findDotNetlify(dir) {
  const out = [];
  const go = (d) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (!statSync(p).isDirectory()) continue; if (n === ".netlify") out.push(p); else if (n !== "node_modules" && n !== ".git") go(p); } };
  if (existsSync(dir)) go(dir);
  return out.map((p) => path.relative(ROOT, p));
}
test("P2-11: no .netlify/ folder inside site/ or console-site/ (the publish folders)", { skip: process.env.QA_ALLOW_DOT_NETLIFY === "1" && "local dev output present; remove it before a real deploy" }, () => {
  assert.deepEqual([...findDotNetlify(path.join(ROOT, "site")), ...findDotNetlify(path.join(ROOT, "console-site"))], []);
});
test("P2-11 scanner can fail", async () => {
  const fs = await import("node:fs"); const os = await import("node:os");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "q-")); fs.mkdirSync(path.join(d, "a/.netlify"), { recursive: true });
  assert.equal(findDotNetlify(d).length, 1); fs.rmSync(d, { recursive: true });
});

// Section 5: after the owner replaces the placeholders, every host in a CSP is exact. While placeholders remain, only the
// placeholder shapes are allowed; wildcards, http: and loopback are never allowed.
export function cspHosts(toml) {
  const lines = toml.split("\n").filter((l) => !l.trim().startsWith("#"));
  return lines.flatMap((l) => (/Content-Security-Policy\s*=/.test(l) ? [l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")] : []));
}
export function badSources(csp) {
  const bad = [];
  for (const dir of csp.split(";").map((d) => d.trim()).filter(Boolean)) {
    const [name, ...srcs] = dir.split(/\s+/);
    for (const s of srcs) {
      if (/^'.*'$/.test(s) || s === "data:" || s === "blob:") continue;
      if (/\*/.test(s)) bad.push(`${name}: wildcard ${s}`);
      else if (/^http:/i.test(s)) bad.push(`${name}: http ${s}`);
      else if (/localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0/i.test(s)) bad.push(`${name}: loopback ${s}`);
      else if (/^https:\/\/(<[a-z-]+>|<project-ref>)?[a-z0-9.<>-]+(\/[^\s]*)?$/i.test(s)) continue;
      else bad.push(`${name}: not an exact https host ${s}`);
    }
  }
  return bad;
}
for (const f of ["netlify.toml", "console-site/netlify.toml"]) {
  test(`CSP host shape: ${f} has only exact https hosts (no *, no http:, no loopback)`, () => {
    const csps = cspHosts(read(f));
    assert.ok(csps.length > 0, "no CSP found");
    assert.deepEqual(csps.flatMap(badSources), []);
  });
}
test("console CSP: worker-src 'none' and frame-ancestors 'none', object-src 'none'", () => {
  const csp = cspHosts(read("console-site/netlify.toml")).join(";");
  for (const d of ["worker-src 'none'", "frame-ancestors 'none'", "object-src 'none'"]) assert.ok(csp.includes(d), `missing ${d}`);
});
test("CSP host-shape scanner can fail", () => {
  for (const s of ["connect-src https://*.supabase.co", "connect-src http://x.example", "img-src https://localhost:8888", "script-src https://127.0.0.1", "connect-src x.example"]) assert.notDeepEqual(badSources(s), [], s);
  assert.deepEqual(badSources("default-src 'self'; img-src 'self' data: https://abc.supabase.co; worker-src https://<main-host>/app/sw.js"), []);
});
