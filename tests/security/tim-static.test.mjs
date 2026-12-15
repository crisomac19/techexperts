// Ask Tim v2.4, static side (no server). Pins what the e2e specs cannot see in a diff: where model text can go, where the gate is read,
// that the page never touches the OneSignal SDK, and that Tim's files reach no storage but sessionStorage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
const TIM_FILES = ["site/app/js/pages/tim.mjs", "site/app/js/components/tim-parts.mjs", "site/app/js/lib/tim-model.mjs", "site/app/js/lib/tim-api.mjs", "site/app/js/lib/tim-copy.mjs"];

test("T-TIM-1: no HTML sink in any Ask Tim file: model text only reaches the page through textContent", () => {
  for (const f of TIM_FILES) assert.doesNotMatch(strip(read(f)), /\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\b|\beval\s*\(|new\s+Function\s*\(|\bsetAttribute\(\s*["']on/, f);
  const parts = strip(read("site/app/js/components/tim-parts.mjs"));
  assert.match(parts, /\.textContent\s*=\s*t\b/, "renderText writes list items with textContent");
  assert.match(parts, /el\.textContent = b\.text/, "renderText writes paragraphs with textContent");
});
test("T-TIM-2: the only link made from model output is the YouTube search link, built by youtubeUrl from a checked phrase", () => {
  const parts = strip(read("site/app/js/components/tim-parts.mjs")), page = strip(read("site/app/js/pages/tim.mjs"));
  const hrefs = [...(parts + page).matchAll(/href\s*:\s*([^,}]+)/g)].map((m) => m[1].trim());
  for (const h of hrefs) assert.match(h, /^(url|href|`\/app\/|"\/app\/|"tel:911"|jobUrl\(\)|prosUrl\(\)|f\.goto|"\/app\/|link\.href|jobId \? jobUrl\(\) : "\/app\/"|S\.hasPro \? jobUrl\(\) : prosUrl\(\))/, `href ${h} is not a fixed or checked address`);
  const model = strip(read("site/app/js/lib/tim-model.mjs"));
  assert.match(model, /YOUTUBE_SEARCH\s*=\s*"https:\/\/www\.youtube\.com\/results\?search_query="/);
  assert.match(model, /YOUTUBE_SEARCH \+ encodeURIComponent\(query\.trim\(\)\)/);
  assert.match(parts, /target: "_blank", rel: "noopener noreferrer"/);
});
test("T-TIM-3: the feature gate is exactly askTimEnabled === true, read in config.mjs, and every entry and the page go through getAskTimEnabled", () => {
  assert.equal([...strip(read("site/app/js/core/config.mjs")).matchAll(/cfg\.askTimEnabled === true/g)].length, 2);
  for (const f of ["site/app/js/pages/job.mjs", "site/app/js/pages/board.mjs", "site/app/js/pages/tim.mjs"]) assert.match(strip(read(f)), /getAskTimEnabled\(\)/, f);
  assert.match(strip(read("site/app/js/pages/job.mjs")), /getAskTimEnabled\(\) && ACTIVE\.has\(j\.status\)/);
  assert.match(strip(read("site/app/js/pages/tim.mjs")), /if \(!getAskTimEnabled\(\)\) \{/);
});
test("T-TIM-4: Ask Tim stores chats in sessionStorage only: no localStorage, IndexedDB, caches or cookies in its files; the SDK is never named", () => {
  for (const f of TIM_FILES) assert.doesNotMatch(strip(read(f)), /\blocalStorage\b|\bindexedDB\b|\bcaches\b|document\.cookie|onesignal|OneSignal/i, f);
});
test("T-TIM-5: the push module lists /app/tim/ as a no-SDK page", () => {
  assert.match(read("site/app/js/core/push.mjs"), /NO_SDK_PATHS = \[[^\]]*"\/app\/tim\/"/);
});
test("T-TIM-6: the page sends the token only in the Authorization header and never puts a question in a URL", () => {
  const api = strip(read("site/app/js/lib/tim-api.mjs"));
  assert.match(api, /Authorization: `Bearer \$\{token\}`/);
  assert.match(api, /fetchImpl\("\/api\/tim"/);
  assert.doesNotMatch(api, /\?q=|search_query|\$\{.*question/);
});
test("T-TIM-7: the service worker precaches the Tim page and never an /api/tim response", () => {
  const sw = strip(read("site/app/sw.js"));
  for (const f of ['"/app/tim/"', '"/app/css/tim.css"', '"/app/js/pages/tim.mjs"', '"/app/js/components/tim-parts.mjs"', '"/app/js/lib/tim-model.mjs"', '"/app/js/lib/tim-api.mjs"', '"/app/js/lib/tim-copy.mjs"']) assert.ok(sw.includes(f), `${f} is in the shell list`);
  assert.doesNotMatch(sw, /\/api\/tim/);
});
