// leave() lives inside the page's boot closure (no DOM seam), so this checks the wiring in source order.
// Behaviour of clearTimKeys itself is covered by the auth tests; Quinn covers the full flow in e2e.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../site/app/js/pages/household.mjs", import.meta.url), "utf8");

test("leave clears Ask Tim chats after leaveHousehold succeeds and before dropHousehold", () => {
  assert.match(src, /import \{ clearTimKeys \} from "\.\.\/auth\/index\.js";/);
  const a = src.indexOf("await leaveHousehold("), b = src.indexOf("clearTimKeys(window.sessionStorage)"), c = src.indexOf("dropHousehold(S.me)");
  assert.ok(a > 0 && b > a && c > b, "order: leaveHousehold, clearTimKeys, dropHousehold");
});
