// T-GUARD-1b (runtime, review G1): import every console function file and ask the guard module whether its default export is a handler
// that the guard wrapped. A regex cannot be fooled here: the guard registers what it returns in a module-private WeakSet, so a local
// `const requireConsoleAdmin = (h) => h`, an import from another module, or a string that fakes the export all come out as "not guarded".
// Keep check-wrappers.mjs next to it as a fast tripwire.
import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { guardInfo } from "../../../netlify/lib/auth/guard-core.mjs"; // in the repo: the real guard module under netlify/lib/auth/
import { CONFIG_FILE, APPROVE_FILE } from "./check-wrappers.mjs";

export async function loadConsoleModules(dir) { // { "x.mjs": module } for every .mjs file in dir
  const names = (await readdir(dir)).filter((n) => n.endsWith(".mjs")).sort();
  const out = {};
  for (const n of names) out[n] = await import(pathToFileURL(path.join(dir, n)).href);
  return out;
}

export function checkConsoleModules(mods) {
  const problems = [];
  for (const [name, mod] of Object.entries(mods)) {
    const info = guardInfo(mod?.default);
    if (!info) { problems.push(`${name}: default export is not a handler wrapped by the guard`); continue; }
    if (name === CONFIG_FILE) {
      if (info.kind !== "public" || info.console !== true) problems.push(`${name}: must be publicRoute(h, { console: true })`);
    } else if (info.kind !== "console") problems.push(`${name}: must be requireConsoleAdmin(...)`);
    else if (name === APPROVE_FILE && info.approve !== true) problems.push(`${name}: the Approve function must pass { approve: true }`);
  }
  return problems;
}

export async function checkConsoleDir(dir) { return checkConsoleModules(await loadConsoleModules(dir)); }
