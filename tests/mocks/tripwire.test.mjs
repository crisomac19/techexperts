import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertDevOnly } from "./lib/tripwire.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (file, env) => {
  try {
    execFileSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(path.join(here, file))})`], { env: { PATH: process.env.PATH, ...env }, stdio: "pipe" });
    return { loaded: true };
  } catch (e) { return { loaded: false, err: String(e.stderr) }; }
};

test("assertDevOnly allows no context and CONTEXT=dev, and refuses a Lambda or any other context", () => {
  assertDevOnly({});
  assertDevOnly({ CONTEXT: "dev" });
  assert.throws(() => assertDevOnly({ AWS_LAMBDA_FUNCTION_NAME: "chat" }), /deployed function/);
  for (const c of ["production", "deploy-preview", "branch-deploy"]) assert.throws(() => assertDevOnly({ CONTEXT: c }), /not dev/);
});

for (const f of ["supabase.mjs", "anthropic.mjs", "github.mjs", "lib/http.mjs"]) {
  test(`${f} refuses to load in a deployed function or a non-dev context`, () => {
    assert.equal(load(f, {}).loaded, true, "loads normally");
    assert.equal(load(f, { CONTEXT: "dev" }).loaded, true);
    assert.match(load(f, { AWS_LAMBDA_FUNCTION_NAME: "chat" }).err, /refused to load/);
    assert.match(load(f, { CONTEXT: "production" }).err, /refused to load/);
  });
}
