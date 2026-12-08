// Console settings from env (docs/api/console.md section 11). Secrets are read here and passed down; nothing else reads process.env.
// Base URLs: the dev override only through devBaseUrl() (ADR 0003 sections 2 and 3), else the real hosts.
export const DEFAULT_REPO = "crisomac19/techexperts";
export const DEFAULT_BRANCH = "main";
export const ANTHROPIC_API = "https://api.anthropic.com";
export const GITHUB_API = "https://api.github.com";
const REPO_RE = /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/;
const BRANCH_RE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

// Returns { ok: true, value } or { ok: false, missing: [names] } (names only, never values).
export function githubSettings(env, devBaseUrl) {
  const missing = [];
  const token = env.GITHUB_TOKEN; // D28: GITHUB_TOKEN only, never CONSOLE_GITHUB_TOKEN
  if (typeof token !== "string" || token.trim() === "") missing.push("GITHUB_TOKEN");
  const repo = (env.CONSOLE_GITHUB_REPO ?? "").trim() || DEFAULT_REPO;
  const m = REPO_RE.exec(repo);
  if (!m || repo.includes("..")) missing.push("CONSOLE_GITHUB_REPO");
  const branch = (env.CONSOLE_GITHUB_BRANCH ?? "").trim() || DEFAULT_BRANCH;
  if (!BRANCH_RE.test(branch) || branch.includes("..") || branch.length > 100) missing.push("CONSOLE_GITHUB_BRANCH");
  if (missing.length) return { ok: false, missing };
  return { ok: true, value: { token: token.trim(), owner: m[1], repo: m[2], branch, api: devBaseUrl("DEV_GITHUB_API_URL") ?? GITHUB_API } };
}

export function anthropicSettings(env, devBaseUrl) {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (typeof apiKey !== "string" || apiKey.trim() === "") return { ok: false, missing: ["ANTHROPIC_API_KEY"] };
  return { ok: true, value: { apiKey: apiKey.trim(), baseURL: devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? ANTHROPIC_API } };
}
