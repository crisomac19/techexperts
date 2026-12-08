// Path allow-list and content checks for console proposals (docs/04-agent-console.md sections 7.2 and 7.3; agent-security; V6, A41 to A43, A52, A52b).
// Enforced twice: in propose_change and again in Approve. This file is itself never console-writable.
// A path is writable only if it is well-formed, inside WRITE_ROOTS, outside every NEVER rule, and inside the proposing agent's own area.

export const MAX_FILES = 20;
export const MAX_CONTENT_BYTES = 200 * 1024; // new content, all files together
export const MAX_PATH_LENGTH = 300;

// ---- normalisation -------------------------------------------------------------------------------------------------
// Strict on purpose: ASCII letters, digits, ".", "_", "-" and "/" only. That alone refuses backslashes, "%" (encoded separators), NUL and
// every other control character, spaces, ":" and all non-ASCII look-alikes (fullwidth solidus, Cyrillic letters, zero-width characters).
const PATH_CHARS = /^[A-Za-z0-9._\/-]+$/;

// Returns { ok: true, path, lower } or { ok: false, reason }. `allowRoot` lets list_files ask for "" (the repo root).
export function normalizePath(input, { allowRoot = false } = {}) {
  if (typeof input !== "string") return { ok: false, reason: "path must be a string" };
  if (input === "" || input === ".") return allowRoot ? { ok: true, path: "", lower: "" } : { ok: false, reason: "empty path" };
  if (input.length > MAX_PATH_LENGTH) return { ok: false, reason: "path too long" };
  if (!PATH_CHARS.test(input)) return { ok: false, reason: "path has a character that is not allowed" };
  if (input.startsWith("/")) return { ok: false, reason: "absolute paths are not allowed" };
  const parts = input.split("/");
  if (parts.some((p) => p === "")) return { ok: false, reason: "empty path segment" };
  if (parts.some((p) => p === "." || p === "..")) return { ok: false, reason: "relative segments are not allowed" };
  return { ok: true, path: input, lower: input.toLowerCase() };
}

// ---- rules (all compared lower-cased) --------------------------------------------------------------------------------
const under = (lower, dir) => lower === dir || lower.startsWith(`${dir}/`);

// Left column of 04 section 7.2. Nothing else: supabase/**, netlify/**, console-site/** and the repo root are not here at all.
export const WRITE_ROOTS = Object.freeze(["site/app", "site/index.html", "site/assets", "docs", "tests"]);

// Right column of 04 section 7.2, plus block F's additions (site/push/**, site/app/js/core/**, site/app/sw.js, vendor/).
export const NEVER_DIRS = Object.freeze([
  // console code, CSS included (A41, V6)
  "console-site", "netlify/functions-console", "netlify/lib/console", "site/console",
  // auth code and email-link pages (N5, A43a)
  "netlify/lib/auth", "site/app/js/auth", "site/app/auth", "site/app/reset",
  // service-worker registration and the OneSignal worker (A52, ADR 0003 section 7, review 19.2 c)
  "site/app/js/core", "site/push",
  // database (A42)
  "supabase",
  // documents agents and the owner act on (A43b, D4)
  "docs/security", "docs/api", "docs/auth", "docs/adr", "docs/qa",
  // agents and their knowledge
  ".claude", "knowledge",
  // security tests (A43); tests/console added here: the console's own deny tests must not be weakened from the console
  "tests/auth", "tests/security", "tests/console",
  // platform
  ".github",
]);
export const NEVER_FILES = Object.freeze([
  "site/app/sw.js",
  "docs/decisions.md", "docs/deployment-netlify.md", "docs/04-agent-console.md", "docs/03-architecture.md",
  "docs/expert-roster.md", "docs/chore-app-agent-build-plan.md", "docs/design/flows/auth.md",
  "netlify.toml", "package.json", "package-lock.json",
]);
// File-name rules at any depth.
const NEVER_NAMES = Object.freeze(["netlify.toml", "_headers", "_redirects", "package.json", "package-lock.json", "claude.md"]);

// Returns null when no NEVER rule matches, else a short plain reason.
export function neverReason(lower) {
  if (lower.startsWith("netlify/functions/console")) return "console functions are never writable";
  for (const d of NEVER_DIRS) if (under(lower, d)) return `${d}/ is never writable from the console`;
  if (NEVER_FILES.includes(lower)) return `${lower} is never writable from the console`;
  const segs = lower.split("/");
  const name = segs[segs.length - 1];
  if (segs.some((s) => s.startsWith("."))) return "hidden files and folders are never writable"; // .env*, .github, .claude, .gitignore, .mcp.json ...
  if (segs.includes("vendor")) return "vendored code is never writable"; // any vendor/ folder (A52); wider than site/** on purpose
  if (NEVER_NAMES.includes(name)) return `${name} is never writable from the console`;
  if (segs.some((s) => s.includes("secret"))) return "secret-like paths are never writable";
  if (name.endsWith(".pem") || name.endsWith(".key")) return "key files are never writable";
  return null;
}

// Per-agent write areas (planning-and-delegation ownership map, narrowed to the allowed column; 04 section 7.2 "per-agent narrowing").
// An empty list means the agent's work goes through Claude Code, never the console.
export const AGENT_AREAS = Object.freeze({
  orchestrator: ["docs"], // plans and the decision log (the log itself and the other order documents are NEVER rules)
  "agent-builder": [], // .claude/** and knowledge/** are never writable
  "software-architect": ["docs/01-use-case-and-scoring.md", "docs/02-pwa-installability.md", "docs/05-testing-and-accessibility.md", "docs/06-existing-repo-review.md"],
  "api-integration-expert": [], // netlify/** is outside the allowed column
  "mobile-pwa-expert": ["site/app"],
  "ui-designer-apple-liquid-glass": ["site/app/css", "docs/design"],
  "ux-designer-apple-hig": ["docs/design/flows"],
  "qa-engineer": ["tests"],
  "netlify-engineer": [],
  "data-auth-engineer": [],
  "supabase-auth-engineer": [],
  "security-expert": [],
  "agent-console-engineer": [],
});
// Carve-outs inside an area that belong to someone else (the ownership map's "except" clauses).
const AREA_EXCEPT = Object.freeze({
  orchestrator: ["docs/design"],
  "mobile-pwa-expert": ["site/app/css", "site/app/js/data"],
  "ui-designer-apple-liquid-glass": ["docs/design/flows"],
});

export function areaFor(agent) {
  return Object.hasOwn(AGENT_AREAS, agent) ? AGENT_AREAS[agent] : [];
}

// Full write decision: { ok: true, path } or { ok: false, reason }.
export function checkWritePath(input, agent) {
  const n = normalizePath(input);
  if (!n.ok) return n;
  const lower = n.lower;
  const never = neverReason(lower);
  if (never) return { ok: false, reason: never };
  if (!WRITE_ROOTS.some((r) => under(lower, r))) return { ok: false, reason: "outside the folders the console may change" };
  const area = areaFor(agent);
  if (!area.some((a) => under(lower, a.toLowerCase()))) return { ok: false, reason: area.length ? "outside this agent's own area" : "this agent has no console write area" };
  if ((AREA_EXCEPT[agent] ?? []).some((x) => under(lower, x))) return { ok: false, reason: "that folder belongs to another agent" };
  return { ok: true, path: n.path };
}

// Read allow-list (04 section 7.2): the whole repo except .env*, *secret*, *.pem, *.key (and .git, which GitHub never serves anyway).
export function checkReadPath(input, { allowRoot = false } = {}) {
  const n = normalizePath(input, { allowRoot });
  if (!n.ok) return n;
  if (n.lower === "") return n;
  const segs = n.lower.split("/");
  const name = segs[segs.length - 1];
  if (segs.some((s) => s.startsWith(".env") || s === ".git" || s.includes("secret"))) return { ok: false, reason: "that path can't be read from the console" };
  if (name.endsWith(".pem") || name.endsWith(".key")) return { ok: false, reason: "that path can't be read from the console" };
  return n;
}

// ---- content checks (04 section 7.3) --------------------------------------------------------------------------------
export const SECRET_PATTERNS = Object.freeze([
  { name: "Anthropic key", re: /sk-ant-/ },
  { name: "GitHub token", re: /github_pat_|ghp_/ },
  { name: "AWS key", re: /AKIA[0-9A-Z]{16}/ },
  { name: "private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "Stripe key", re: /sk_live_|rk_live_|whsec_/ },
  { name: "Supabase secret key", re: /sb_secret_/ },
  { name: "Supabase publishable key value", re: /sb_publishable_[A-Za-z0-9_-]{20,}/ },
]);
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*/g;

function jwtWithServiceRole(text) {
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = Buffer.from(m[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
      if (/"role"\s*:\s*"service_role"/.test(payload)) return true;
    } catch { /* not decodable: ignore */ }
  }
  return false;
}

// Returns the name of the first secret pattern found, or null.
export function findSecret(text) {
  if (typeof text !== "string") return null;
  for (const p of SECRET_PATTERNS) if (p.re.test(text)) return p.name;
  if (jwtWithServiceRole(text)) return "service_role JWT";
  return null;
}

// Replace secret-looking substrings (used on read_file output, defence in depth: a secret should never be in the repo at all).
export function redactSecrets(text) {
  let out = text;
  for (const p of SECRET_PATTERNS) out = out.replace(new RegExp(`${p.re.source}[^\\s"'\`]*`, "g"), "[redacted: looks like a secret]");
  return out.replace(JWT, (whole, payload) => {
    try {
      const s = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
      return /"role"\s*:\s*"service_role"/.test(s) ? "[redacted: looks like a secret]" : whole;
    } catch { return whole; }
  });
}

// Text only: no NUL and no other C0 control character except tab, LF and CR; no lone surrogates (they can't be UTF-8).
export function isPlainText(text) {
  if (typeof text !== "string") return false;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return false;
  return text.isWellFormed();
}

const SW_TOKENS = ["serviceworker", "importscripts", "respondwith"]; // A52b: bare tokens, any form, comments and strings included
const SITE_FORBIDDEN = [
  { re: /ANTHROPIC_API_KEY/, reason: "front-end files must not mention ANTHROPIC_API_KEY" },
  { re: /process\.env/, reason: "front-end files must not read environment variables" },
  { re: /api\.anthropic\.com/i, reason: "front-end files must not call the Claude API" },
];

// Content check for one file's new text. Returns null or a plain reason.
export function contentReason(lowerPath, content) {
  if (!isPlainText(content)) return "only plain UTF-8 text files can be proposed";
  const secret = findSecret(content);
  if (secret) return `the new content looks like it contains a secret (${secret})`;
  if (under(lowerPath, "site")) {
    const low = content.toLowerCase();
    for (const t of SW_TOKENS) if (low.includes(t)) return `files under site/ may not contain "${t}" (service-worker rule)`;
    for (const f of SITE_FORBIDDEN) if (f.re.test(content)) return f.reason;
  }
  return null;
}

// Whole-proposal check. files: [{ path, action, content, before? }]. Returns { ok: true } or { ok: false, reason, path? }.
export function checkProposalFiles(files, agent) {
  if (!Array.isArray(files) || files.length === 0) return { ok: false, reason: "a proposal needs at least one file" };
  if (files.length > MAX_FILES) return { ok: false, reason: `at most ${MAX_FILES} files per proposal` };
  const seen = new Set();
  let bytes = 0;
  for (const f of files) {
    const w = checkWritePath(f?.path, agent);
    if (!w.ok) return { ok: false, reason: w.reason, path: typeof f?.path === "string" ? f.path : undefined };
    const lower = w.path.toLowerCase();
    if (seen.has(lower)) return { ok: false, reason: "the same path appears twice", path: w.path };
    seen.add(lower);
    if (!["create", "update", "delete"].includes(f.action)) return { ok: false, reason: "action must be create, update or delete", path: w.path };
    if (f.action === "delete") {
      if (f.content !== null && f.content !== undefined) return { ok: false, reason: "a delete carries no content", path: w.path };
    } else {
      if (typeof f.content !== "string") return { ok: false, reason: "create and update need the full new content", path: w.path };
      bytes += Buffer.byteLength(f.content, "utf8");
      const why = contentReason(lower, f.content);
      if (why) return { ok: false, reason: why, path: w.path };
    }
    // The old text is shown to the owner too (04 section 7.4): a file that already holds a secret can't be proposed on.
    if (typeof f.before === "string" && findSecret(f.before)) return { ok: false, reason: "the current file looks like it contains a secret; fix that in a Claude Code session", path: w.path };
  }
  if (bytes > MAX_CONTENT_BYTES) return { ok: false, reason: "a proposal may add at most 200 KB of content" };
  return { ok: true };
}
