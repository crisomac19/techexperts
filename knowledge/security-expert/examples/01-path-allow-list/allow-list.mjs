// Server-side path allow-list for Agent Console proposals (agent-security skill, OWASP LLM agent defenses).
// The model's paths are untrusted input: normalize, then allow only known prefixes, deny guard files.
// Updated 2026-12-07 for docs/security/auth-and-console-review.md §17 (N5, V6, A41 to A43): agents can never touch the auth guard,
// the browser auth module, the email-link pages, decisions, reviews and the owner's runbooks, ANY console code (CSS included: hidden diff
// lines defeat the owner's review, A41), or anything under supabase/** (a regex cannot read a migration that runs as postgres, A42).
// 2026-12-07 (A52, A52b, D2, D4, Vera §19): sw.js, site/push/ and any vendor/ folder under site/ are denied; site/ content containing serviceWorker, importScripts or respondWith is refused.
// Those changes are made in a Claude Code session with security review, never proposed through the console.
import path from "node:path";

export const ALLOWED_PREFIXES = ["site/app/", "site/assets/", "docs/"];
// Deny wins over allow. Matched against the LOWER-CASED path, so `Site/App/JS/Auth/x.js` can't slip past.
export const DENIED = [
  /^\.claude\//, /^knowledge\//, /^netlify\//, /^netlify\.toml$/, /^\.github\//, /^\.env/, /(^|\/)\.env/,
  /^package(-lock)?\.json$/, /^site\/_headers$/, /^site\/_redirects$/,
  /^claude\.md$/, /\.(pem|key)$/, /secret/,
  /^docs\/decisions\.md$/, /^docs\/security\//,            // the owner's decision log and Vera's reviews
  /^netlify\/lib\/auth\//, /^site\/app\/js\/auth\//,        // the guards and the browser auth client config (also under netlify/ above)
  /^site\/app\/auth\//, /^site\/app\/reset\//,              // email-link pages: they exchange codes and verify tokens (A43)
  // A41: no console code at all, CSS included (Option A: console-site/ and netlify/functions-console/; the legacy site/console/ stays denied)
  /^console-site\//, /^netlify\/functions-console\//, /^site\/console\//,
  /^supabase\//,                                           // A42: schema, RLS, migrations, tests: never, no regex screen
  // A43: documents the owner follows or agents read as orders, and tests that guard the guards
  /^docs\/api\//, /^docs\/auth\//, /^docs\/adr\//, /^docs\/qa\//,
  /^docs\/(deployment-netlify|04-agent-console|03-architecture|expert-roster|chore-app-agent-build-plan)\.md$/, // D2, D4
  /^docs\/design\/flows\/auth\.md$/,                        // D4: the safeNext and console-screen rules the auth builder follows
  // A52: a service worker or vendored library could rewrite the denied auth pages from an allowed path
  /^site\/app\/sw\.js$/, /^site\/(.*\/)?vendor\//,
  /^site\/push\//,                                         // Vera §19 c: push service worker and its scripts (OneSignal worker files live here)
  /^tests\/auth\//, /^tests\/security\//,
  /(^|\/)(netlify\.toml|_headers|_redirects)$/,             // at any depth
];
// A52b content check (Vera §19): under site/, any file containing these words in any form is refused: serviceWorker (register, aliases, optional
// chaining), importScripts and respondWith (a fetch handler is a service worker even in a file with another name). Registration and worker code
// live only in denied files. Case-insensitive; no spacing tricks help because only the bare word is matched.
export const FORBIDDEN_CONTENT = [/serviceworker/i, /importscripts/i, /respondwith/i];
export const LIMITS = { maxFiles: 20, maxBytesPerFile: 200_000 };

export function normalizeRepoPath(input) {
  if (typeof input !== "string" || input.length === 0 || input.length > 300) return null;
  if (/[^\x20-\x7e]/.test(input) || input.includes("\\")) return null; // control chars, backslashes, any non-ASCII (look-alike slashes)
  if (/%[0-9a-f]{2}/i.test(input)) return null;                         // percent-encoded separators and dots
  if (input.startsWith("/") || /^[a-zA-Z]:/.test(input)) return null;  // absolute paths
  const n = path.posix.normalize(input);
  if (n.startsWith("../") || n === ".." || n.split("/").includes("..")) return null;
  if (n !== input) return null; // refuse anything that needed normalizing ("a/./b", "a//b")
  return n;
}

export function checkPath(input) {
  const p = normalizeRepoPath(input);
  if (!p) return { ok: false, reason: "invalid path" };
  if (DENIED.some((re) => re.test(p.toLowerCase()))) return { ok: false, reason: "protected path" };
  if (!ALLOWED_PREFIXES.some((pre) => p.startsWith(pre))) return { ok: false, reason: "outside allowed folders" };
  return { ok: true, path: p };
}

export function checkProposal(files) {
  if (!Array.isArray(files) || files.length === 0) return { ok: false, reason: "no files" };
  if (files.length > LIMITS.maxFiles) return { ok: false, reason: "too many files" };
  const seen = new Set();
  for (const f of files) {
    const r = checkPath(f?.path);
    if (!r.ok) return { ok: false, reason: `${f?.path}: ${r.reason}` };
    const key = r.path.toLowerCase();
    if (seen.has(key)) return { ok: false, reason: `${r.path}: duplicate` };
    seen.add(key);
    if (typeof f.content !== "string" || Buffer.byteLength(f.content) > LIMITS.maxBytesPerFile) return { ok: false, reason: `${r.path}: content too large or not text` };
    if (key.startsWith("site/") && FORBIDDEN_CONTENT.some((re) => re.test(f.content))) return { ok: false, reason: `${r.path}: service worker code is not allowed` };
  }
  return { ok: true };
}
