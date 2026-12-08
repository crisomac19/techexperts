// T-GUARD-1 (static, a TRIPWIRE, not proof; review G1): it catches the usual slips fast. Three inputs still fool a regex (a string that eats the real
// export, a local wrapper of the same name, an import from another module): the first needs the runtime test T-GUARD-1b (check-runtime.mjs);
// the other two are refused here by the local-declaration rule and the optional pinned import specifier (T-GUARD-2).
// T-GUARD-1: every console function's default export is the return value of a guard wrapper (Vera review §17.4, F7a).
// Files live in netlify/functions-console/ (Option A). Only requireConsoleAdmin(...) is allowed, except the config file, which
// may use publicRoute(...) and must use it (GET /api/console/config, the one public console route).
// Approve-class files pass { approve: true } literally; a variable or any other value is refused, so the TOTP step cannot be skipped by accident.
export const CONFIG_FILE = "config.mjs";
export const APPROVE_FILE = "approve.mjs";

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const WRAPPERS = "requireConsoleAdmin|requireUser|requireRole|requireMachine|publicRoute";

export function checkConsoleFile(filename, source, { guardSpecifier } = {}) {
  const base = filename.split("/").pop();
  const code = stripComments(source);
  const problems = [];
  const defaults = code.match(/\bexport\s+default\b/g) ?? [];
  if (defaults.length !== 1) problems.push("needs exactly one default export");
  if (/\bexport\s*\{[^}]*\bas\s+default\b/.test(code)) problems.push("default export through an export list is not allowed");
  const wrapper = base === CONFIG_FILE ? "publicRoute" : "requireConsoleAdmin";
  if (!new RegExp(`\\bexport\\s+default\\s+${wrapper}\\s*\\(`).test(code)) problems.push(`default export must be ${wrapper}(...)`);
  if (base !== CONFIG_FILE && /\bpublicRoute\s*\(/.test(code)) problems.push("publicRoute is only for the config file");
  if (new RegExp(`\\b(?:const|let|var|function|class)\\s+(?:${WRAPPERS})\\b`).test(code)) problems.push("a local declaration of a guard wrapper name is not allowed");
  if (guardSpecifier) { // pin where the wrappers come from
    const imports = [...code.matchAll(new RegExp(`import\\s*\\{[^}]*\\b(?:${WRAPPERS})\\b[^}]*\\}\\s*from\\s*["']([^"']+)["']`, "g"))];
    if (imports.length === 0 || imports.some((m) => m[1] !== guardSpecifier)) problems.push(`guard wrappers must be imported from ${guardSpecifier}`);
  }
  const opts = [...code.matchAll(/\bapprove\s*:\s*([^,}\s]+)/g)].map((m) => m[1]);
  if (opts.some((v) => v !== "true")) problems.push("approve must be the literal true");
  if (base === APPROVE_FILE && !opts.includes("true")) problems.push("the Approve function must pass { approve: true }");
  return problems;
}

export function checkConsoleFiles(files, options) { // files: { "netlify/functions-console/x.mjs": "source", ... }
  return Object.entries(files).flatMap(([name, src]) => checkConsoleFile(name, src, options).map((p) => `${name}: ${p}`));
}
