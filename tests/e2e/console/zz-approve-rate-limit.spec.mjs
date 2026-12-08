// Approve is limited to 10 authorised attempts per user per clock hour (docs/api/console.md). Named zz- so it runs last
// (one worker, alphabetical), because it spends whatever is left of the hour's budget. It asserts the 429, not a count.
import { test, expect } from "@playwright/test";
import { resetMocks, adminToken, consoleHeaders, githubRequests } from "../helpers/mock.mjs";
import { consoleLogin, askForProposal } from "../helpers/console.mjs";

test("the eleventh Approve attempt in an hour is 429 with Retry-After, and never reaches GitHub", async ({ page }) => {
  await resetMocks();
  await consoleLogin(page, "admin");
  const id = await askForProposal(page);
  const token = await adminToken();
  let limited;
  for (let i = 0; i < 12 && !limited; i++) {
    const r = await page.request.post(`/api/console/proposals/${id}/approve`, { headers: consoleHeaders(token), data: { sha256: "a".repeat(64) } });
    if (r.status() === 429) limited = r;
    else expect([409, 400]).toContain(r.status()); // hash_mismatch while under the limit
  }
  expect(limited, "no 429 within 12 attempts").toBeTruthy();
  expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
  expect((await githubRequests()).filter((q) => q.method !== "GET")).toEqual([]);
});
