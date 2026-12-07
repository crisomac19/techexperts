// Server-side path allow-list for Agent Console proposals (agent-security skill, OWASP LLM agent defenses).
// The model's paths are untrusted input: normalize, then allow only known prefixes, deny guard files.
import path from "node:path";

export const ALLOWED_PREFIXES = ["site/app/", "site/console/", "site/assets/", "docs/"];
export const DENIED = [
  /^\.claude\//, /^knowledge\//, /^netlify\//, /^netlify\.toml$/, /^\.github\//, /^\.env/, /(^|\/)\.env/,
  /^package(-lock)?\.json$/, /^site\/_headers$/, /^site\/_redirects$/,
];
export const LIMITS = { maxFiles: 20, maxBytesPerFile: 200_000 };

export function normalizeRepoPath(input) {
  if (typeof input !== "string" || input.length === 0 || input.length > 300) return null;
  if (/[\u0000-\u001f\\]/.test(input)) return null;                   // control chars, backslashes
  if (input.startsWith("/") || /^[a-zA-Z]:/.test(input)) return null;  // absolute paths
  const n = path.posix.normalize(input);
  if (n.startsWith("../") || n === ".." || n.split("/").includes("..")) return null;
  if (n !== input) return null; // refuse anything that needed normalizing ("a/./b", "a//b")
  return n;
}

export function checkPath(input) {
  const p = normalizeRepoPath(input);
  if (!p) return { ok: false, reason: "invalid path" };
  if (DENIED.some((re) => re.test(p))) return { ok: false, reason: "protected path" };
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
    if (seen.has(r.path)) return { ok: false, reason: `${r.path}: duplicate` };
    seen.add(r.path);
    if (typeof f.content !== "string" || Buffer.byteLength(f.content) > LIMITS.maxBytesPerFile) return { ok: false, reason: `${r.path}: content too large or not text` };
  }
  return { ok: true };
}
