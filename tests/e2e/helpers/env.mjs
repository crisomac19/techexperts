// Shared constants for the browser specs. The runner (tests/local/run.mjs) owns the mocks and netlify dev;
// specs only talk to them over HTTP, so nothing here starts a server.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SITE = process.env.SITE === "console" ? "console" : "main";
const OFF = Number.parseInt(process.env.QA_PORT_OFFSET ?? "0", 10) || 0; // see tests/mocks/start.mjs
export const ORIGIN = `http://localhost:${8888 + OFF}`;
export const MOCK = Object.freeze({
  supabase: `http://127.0.0.1:${54321 + OFF}`,
  anthropic: `http://127.0.0.1:${54331 + OFF}`,
  github: `http://127.0.0.1:${54332 + OFF}`,
  places: `http://127.0.0.1:${54333 + OFF}`,
  onesignal: `http://127.0.0.1:${54334 + OFF}`,
});
export const SCRATCH = path.resolve(process.env.QA_SCRATCH ?? path.join(os.tmpdir(), "hearthlist-qa"));

let cached;
/** Seed info written by the runner (includes this run's random password). Read lazily so listing tests works without a run. */
export function seed(site = SITE) {
  if (cached) return cached;
  const file = path.join(SCRATCH, `seed-${site}.json`);
  if (!fs.existsSync(file)) throw new Error(`seed file missing: ${file} (start the site with: node tests/local/run.mjs ${site})`);
  cached = JSON.parse(fs.readFileSync(file, "utf8"));
  return cached;
}
