// Design tokens meet WCAG 2.2 AA in light and dark (Sable's pairs, run as a test). Fails with the script's output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const script = new URL("./contrast-check.mjs", import.meta.url);
const tokens = new URL("../../site/app/css/tokens.css", import.meta.url);

test("design tokens: every text and non-text pair meets its WCAG 2.2 AA ratio in light and dark", { skip: !existsSync(tokens) && "site/app/css/tokens.css not built yet" }, () => {
  const r = spawnSync(process.execPath, [script.pathname], { encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.doesNotMatch(r.stdout, /^FAIL/m, r.stdout);
  assert.doesNotMatch(r.stdout, /PARITY MISMATCH/, r.stdout);
});
