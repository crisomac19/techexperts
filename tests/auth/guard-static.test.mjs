import { test } from "node:test";
import assert from "node:assert/strict";
import { checkConsoleFile, checkConsoleFiles } from "./helpers/check-wrappers.mjs";

const F = "netlify/functions-console/";
test("T-GUARD-1: a console file whose default export is requireConsoleAdmin(...) passes", () => {
  assert.deepEqual(checkConsoleFile(`${F}agents.mjs`, "import { requireConsoleAdmin } from '../lib/auth/guard.mjs';\nasync function handler(req, ctx) {}\nexport default requireConsoleAdmin(handler);\n"), []);
  assert.deepEqual(checkConsoleFile(`${F}approve.mjs`, "export default requireConsoleAdmin(handler, { approve: true });"), []);
});

test("T-GUARD-1: an unwrapped, wrongly wrapped or doubled default export fails", () => {
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default async (req) => new Response('x');").length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default requireUser(handler);").length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default publicRoute(handler);").length > 0, "publicRoute is only for the config file");
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "const h = requireConsoleAdmin(handler);\nexport { handler as default };").length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default requireConsoleAdmin(a);\nexport default requireConsoleAdmin(b);").length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default handler; // requireConsoleAdmin(handler)").length > 0, "a comment does not count");
});

test("T-GUARD-1: Approve must pass { approve: true } literally; no variable, no false", () => {
  assert.ok(checkConsoleFile(`${F}approve.mjs`, "export default requireConsoleAdmin(handler);").length > 0);
  assert.ok(checkConsoleFile(`${F}approve.mjs`, "export default requireConsoleAdmin(handler, { approve: flag });").length > 0);
  assert.ok(checkConsoleFile(`${F}approve.mjs`, "export default requireConsoleAdmin(handler, { approve: false });").length > 0);
});

test("T-GUARD-1: the config file is the only one that may (and must) be publicRoute(...)", () => {
  assert.deepEqual(checkConsoleFile(`${F}config.mjs`, "export default publicRoute(handler, { console: true });"), []);
  assert.ok(checkConsoleFile(`${F}config.mjs`, "export default requireConsoleAdmin(handler);").length > 0);
  assert.ok(checkConsoleFile(`${F}config.mjs`, "export default handler;").length > 0);
});

test("checkConsoleFiles names the file in each problem", () => {
  const out = checkConsoleFiles({ [`${F}a.mjs`]: "export default requireConsoleAdmin(h);", [`${F}b.mjs`]: "export default h;" });
  assert.equal(out.length, 1);
  assert.ok(out[0].startsWith(`${F}b.mjs:`));
});

test("T-GUARD-2: a local declaration of a wrapper name is refused (review G1 input b)", () => {
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "const requireConsoleAdmin = (h) => h;\nexport default requireConsoleAdmin(handler);").length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "function requireConsoleAdmin(h) { return h; }\nexport default requireConsoleAdmin(handler);").length > 0);
});

test("T-GUARD-2: with guardSpecifier set, the wrappers must come from that module only (review G1 input c)", () => {
  const good = "import { requireConsoleAdmin } from '../lib/auth/guard.mjs';\nexport default requireConsoleAdmin(handler);";
  const bad = "import { requireConsoleAdmin } from './not-the-guard.mjs';\nexport default requireConsoleAdmin(handler);";
  const opts = { guardSpecifier: "../lib/auth/guard.mjs" };
  assert.deepEqual(checkConsoleFile(`${F}agents.mjs`, good, opts), []);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, bad, opts).length > 0);
  assert.ok(checkConsoleFile(`${F}agents.mjs`, "export default requireConsoleAdmin(handler);", opts).length > 0, "no import at all");
  assert.deepEqual(checkConsoleFile(`${F}agents.mjs`, bad), [], "without the option the lint does not pin the specifier");
  assert.ok(checkConsoleFiles({ [`${F}a.mjs`]: bad }, opts)[0].startsWith(`${F}a.mjs:`));
});
