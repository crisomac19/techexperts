// Server-side path allow-list for Agent Console proposals (agent-security skill, OWASP LLM agent defenses).
// The model's paths are untrusted input: normalize, then allow only known prefixes, deny guard files.
// Updated 2026-12-07 for docs/security/auth-and-console-review.md (findings N5, rule V6): agents can never touch the auth guard,
// the browser auth module, the auth callback pages, decisions or security reviews, and a migration that touches profiles,
// roles, grants, security definer functions or the auth schema is refused for review in a Claude Code session instead.
import path from "node:path";

// Only the CSS files directly in site/console/ are writable there (the console's own code is never a console proposal).
export const ALLOWED_PREFIXES = ["site/app/", "site/assets/", "docs/", "supabase/migrations/"];
export const ALLOWED_PATTERNS = [/^site\/console\/[^/]+\.css$/];
// Deny wins over allow. Matched against the LOWER-CASED path, so `Site/App/JS/Auth/x.js` can't slip past.
export const DENIED = [
  /^\.claude\//, /^knowledge\//, /^netlify\//, /^netlify\.toml$/, /^\.github\//, /^\.env/, /(^|\/)\.env/,
  /^package(-lock)?\.json$/, /^site\/_headers$/, /^site\/_redirects$/,
  /^claude\.md$/, /\.(pem|key)$/, /secret/,
  /^docs\/decisions\.md$/, /^docs\/security\//,            // the owner's decision log and Vera's reviews
  /^netlify\/lib\/auth\//, /^site\/app\/js\/auth\//,        // the guards and the browser auth client config (also under netlify/ above)
  /^site\/app\/auth\//, /^site\/app\/reset\//,              // callback pages: they exchange codes and verify email-link tokens
];
// A migration touching any of these changes who can do what. Refused here; made in Claude Code with security review (V6).
export const SENSITIVE_MIGRATION = /\b(profiles?|role|roles|grant|revoke|security\s+definer|search_path|policy|trigger)\b|\bauth\./i;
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
  if (!ALLOWED_PREFIXES.some((pre) => p.startsWith(pre)) && !ALLOWED_PATTERNS.some((re) => re.test(p))) return { ok: false, reason: "outside allowed folders" };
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
    if (r.path.startsWith("supabase/migrations/") && SENSITIVE_MIGRATION.test(f.content)) return { ok: false, reason: `${r.path}: touches roles, grants, policies, triggers, security definer or auth; needs a security review in a Claude Code session` };
  }
  return { ok: true };
}
