import { test } from "node:test";
import assert from "node:assert/strict";
import { scanFiles } from "./secret-scan.mjs";

// Fake values built at runtime so this test file itself does not trip scanners.
const fake = {
  anthropic: "sk-ant-" + "api03-" + "A".repeat(40),
  github: "github_pat_" + "1".repeat(22) + "_" + "B".repeat(30),
  stripe: "sk_" + "test_" + "C".repeat(24),
  jwt: "eyJ" + "a".repeat(20) + ".eyJ" + "b".repeat(20) + "." + "c".repeat(20),
};

test("finds keys and masks them", () => {
  const files = [
    { path: "site/app/config.js", content: `export const KEY = "${fake.anthropic}";` },
    { path: "docs/setup.md", content: `token: ${fake.github}\nstripe ${fake.stripe}` },
    { path: "site/app/supa.js", content: `const service = "${fake.jwt}"` },
  ];
  const f = scanFiles(files);
  const kinds = new Set(f.map((x) => x.kind));
  for (const k of ["Anthropic API key", "GitHub token", "Stripe secret key", "JWT (e.g. Supabase service role)"]) assert.ok(kinds.has(k), k);
  assert.ok(f.some((x) => x.kind === "Anthropic API key" && x.path === "site/app/config.js" && x.line === 1));
  assert.ok(f.some((x) => x.kind === "GitHub token" && x.line === 1) && f.some((x) => x.kind === "Stripe secret key" && x.line === 2));
  assert.ok(f.every((x) => !x.match.includes("AAAAAAAA")), "values are masked");
});

test("ordinary code and env-var references pass", () => {
  const files = [{ path: "site/app/a.js", content: "const key = process.env.ANTHROPIC_API_KEY;\nconst label = 'password';\nfetch('/api/chat')" }];
  assert.deepEqual(scanFiles(files), []);
});

test("a Supabase secret key is blocked anywhere, while the publishable key and variable names are not", () => {
  const secret = "sb_" + "secret_" + "abcdEFGH1234ijklMNOP"; // built at runtime so this file isn't itself a hit
  const publishable = "sb_" + "publishable_" + "abcdEFGH1234ijklMNOP";
  const hits = scanFiles([{ path: "docs/x.md", content: `key: ${secret}` }]);
  assert.equal(hits.length, 1);
  assert.match(hits[0].kind, /Supabase secret key/);
  assert.ok(!hits[0].match.includes("abcdEFGH"), "the value is masked");
  assert.equal(scanFiles([{ path: "site/app/config.js", content: `const k = process.env.SUPABASE_PUBLISHABLE_KEY; // ${publishable}` }]).length, 0);
});
