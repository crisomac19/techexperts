import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkManifest } from "./check-manifest.mjs";

const good = JSON.parse(readFileSync(new URL("./manifest.webmanifest", import.meta.url), "utf8"));

test("the Hearthlist manifest passes with no warnings", () => {
  assert.deepEqual(checkManifest(good), { ok: true, errors: [], warnings: [] });
});

test("missing 512px icon and browser display fail", () => {
  const bad = { ...good, display: "browser", icons: good.icons.slice(0, 1) };
  const r = checkManifest(bad);
  assert.equal(r.ok, false);
  assert.ok(r.errors.includes("icons must include 512x512"));
  assert.ok(r.errors.some((e) => e.startsWith("display must be")));
});

test("prefer_related_applications true blocks install", () => {
  assert.equal(checkManifest({ ...good, prefer_related_applications: true }).ok, false);
});
