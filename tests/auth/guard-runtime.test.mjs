import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkConsoleModules, checkConsoleDir } from "./helpers/check-runtime.mjs";
import { checkConsoleFile } from "./helpers/check-wrappers.mjs";

// T-GUARD-1b: the fixtures are written to a temp folder and imported for real, like netlify/functions-console/*.mjs.
const GUARD_URL = pathToFileURL(path.resolve(import.meta.dirname, "../../netlify/lib/auth/guard-core.mjs")).href;
const SHIM = `import { createGuard } from ${JSON.stringify(GUARD_URL)};
const g = createGuard({ env: {}, createClient: () => ({}), allowedOrigins: ["https://console.example"] });
export const { requireConsoleAdmin, requireUser, publicRoute } = g;`;
const H = "async function handler() { return new Response('ok'); }\n";
const GOOD = {
  "agents.mjs": `import { requireConsoleAdmin } from "./guard.mjs";\n${H}export default requireConsoleAdmin(handler);`,
  "approve.mjs": `import { requireConsoleAdmin } from "./guard.mjs";\n${H}export default requireConsoleAdmin(handler, { approve: true });`,
  "config.mjs": `import { publicRoute } from "./guard.mjs";\n${H}export default publicRoute(handler, { console: true });`,
};
// The three review G1 inputs that pass the static lint (or did before T-GUARD-2) while the real default export is unguarded.
const G1 = {
  "a-string-eats-export.mjs": `import { requireConsoleAdmin } from "./guard.mjs";\n${H}const x = "//"; export default handler;\nconst t = \`\nexport default requireConsoleAdmin(h)\n\`;`,
  "b-local-wrapper.mjs": `${H}const requireConsoleAdmin = (h) => h;\nexport default requireConsoleAdmin(handler);`,
  "c-other-module.mjs": `import { requireConsoleAdmin } from "./not-the-guard.mjs";\n${H}export default requireConsoleAdmin(handler);`,
};

async function fixtureDir(files) {
  const dir = await mkdtemp(path.join(tmpdir(), "guard1b-"));
  await mkdir(dir, { recursive: true });
  const all = { "guard.mjs": SHIM, "not-the-guard.mjs": "export const requireConsoleAdmin = (h) => h;", ...files };
  for (const [n, src] of Object.entries(all)) await writeFile(path.join(dir, n), src);
  return dir;
}
// guard.mjs and not-the-guard.mjs are helper modules, so the check runs over a sub-folder that holds only the function files.
async function check(files) {
  const dir = await fixtureDir({});
  const fn = path.join(dir, "fn");
  await mkdir(fn);
  for (const [n, src] of Object.entries(files)) await writeFile(path.join(fn, n), src.replaceAll('"./', '"../'));
  try { return await checkConsoleDir(fn); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("T-GUARD-1b: files whose default export the guard wrapped pass (agents, approve with approve:true, config as public console route)", async () => {
  assert.deepEqual(await check(GOOD), []);
});

test("T-GUARD-1b: an unwrapped, wrongly classed or Approve-without-approve file fails", async () => {
  const p = await check({
    ...GOOD,
    "plain.mjs": `${H}export default handler;`,
    "user.mjs": `import { requireUser } from "./guard.mjs";\n${H}export default requireUser(handler);`,
    "pub.mjs": `import { publicRoute } from "./guard.mjs";\n${H}export default publicRoute(handler);`,
    "approve.mjs": `import { requireConsoleAdmin } from "./guard.mjs";\n${H}export default requireConsoleAdmin(handler);`,
    "config.mjs": `import { requireConsoleAdmin } from "./guard.mjs";\n${H}export default requireConsoleAdmin(handler);`,
  });
  assert.equal(p.length, 5, p.join("\n"));
  assert.ok(p.some((x) => x.startsWith("plain.mjs:")) && p.some((x) => x.startsWith("pub.mjs:")) && p.some((x) => x.startsWith("approve.mjs:") && /approve: true/.test(x)));
});

test("T-GUARD-1b (G1): the three bypass inputs are each caught by the runtime check", async () => {
  for (const [name, src] of Object.entries(G1)) {
    const p = await check({ ...GOOD, [name]: src });
    assert.equal(p.length, 1, `${name}: ${p.join("; ")}`);
    assert.ok(p[0].startsWith(`${name}:`), p[0]);
  }
});

test("T-GUARD-1 stays a tripwire: input (a) still passes the static lint (the known gap), (b) and (c) are refused by T-GUARD-2", () => {
  const F = "netlify/functions-console/";
  const opts = { guardSpecifier: "./guard.mjs" };
  assert.deepEqual(checkConsoleFile(`${F}a.mjs`, G1["a-string-eats-export.mjs"], opts), [], "why the runtime test exists");
  assert.ok(checkConsoleFile(`${F}b.mjs`, G1["b-local-wrapper.mjs"], opts).length > 0);
  assert.ok(checkConsoleFile(`${F}c.mjs`, G1["c-other-module.mjs"], opts).length > 0);
});

test("T-GUARD-1b: a module without a default export, or a forged mark, fails", () => {
  assert.deepEqual(checkConsoleModules({ "x.mjs": {} }), ["x.mjs: default export is not a handler wrapped by the guard"]);
  assert.equal(checkConsoleModules({ "x.mjs": { default: Object.assign(async () => {}, { [Symbol.for("hearthlist.guard")]: { kind: "console" } }) } }).length, 1);
});
