#!/usr/bin/env node
// Card V3: render the still layers of the demo video from Sable's pages (docs/design/video/*.html), local files only, no network.
//
//   node tests/video/assets.mjs [outDir]       writes <outDir>/work/{captions,frames,cards,stills}/*.png and work/screen-mask.png
//
// Fails (exit 1) when any caption overflows its band (caption.html sets body[data-overflow="true"]).
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TIMELINE } from "./storyboard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const DESIGN = path.join(REPO, "docs/design/video");
const OUT = path.resolve(process.argv[2] ?? path.join(process.env.QA_SCRATCH ?? path.join(os.tmpdir(), "hearthlist-qa"), "demo-video"));
const WORK = path.join(OUT, "work");
for (const d of ["captions", "frames", "cards", "stills"]) fs.mkdirSync(path.join(WORK, d), { recursive: true });
const url = (file, params = {}) => { const u = pathToFileURL(path.join(DESIGN, file)); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); return u.href; };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const problems = [];

async function shoot(file, params, dest, { transparent = false, prep } = {}) {
  await page.goto(url(file, params));
  await page.evaluate(() => document.fonts.ready);
  if (prep) await page.evaluate(prep);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  if (!fonts.some((f) => /Inter/.test(f))) problems.push(`${dest}: Inter did not load (${fonts.join(",")})`);
  const overflow = await page.evaluate(() => document.body.dataset.overflow);
  if (overflow === "true") problems.push(`${dest}: caption overflows its band`);
  await page.screenshot({ path: dest, omitBackground: transparent });
}

for (const s of TIMELINE) {
  if (s.kind === "card") {
    const c = s.card;
    const params = { variant: c.variant, demo: 1 };
    if (c.n) params.n = c.n;
    if (c.title) params.title = c.title;
    if (c.sub) params.sub = c.sub;
    if (c.cta) params.cta = c.cta;
    await shoot("card.html", params, path.join(WORK, "cards", `${s.id}.png`));
  }
  if (s.kind === "still") { // a full fridge frame with the wide caption laid over it
    await shoot("caption.html", { text: s.caption, wide: 1 }, path.join(WORK, "captions", `${s.id}.png`), { transparent: true });
  }
  if (s.kind === "clip") await shoot("caption.html", { text: s.caption }, path.join(WORK, "captions", `${s.id}.png`), { transparent: true });
}
// Phone frame per chapter 2 to 5: chapter list, wordmark, device, label; the empty caption band is removed (caption PNGs carry the band).
for (const n of [2, 3, 4, 5]) {
  await shoot("frame.html", { slot: "clear", chapter: n }, path.join(WORK, "frames", `chapter-${n}.png`), { prep: () => document.getElementById("band").remove() });
}
// Rounded screen mask: white rounded rectangle 296x640, radius 34 (the screen corner radius, Sable's spec section 1).
await page.setViewportSize({ width: 296, height: 640 });
await page.setContent('<style>html,body{margin:0;background:#000}div{width:296px;height:640px;border-radius:34px;background:#fff}</style><div></div>');
await page.screenshot({ path: path.join(WORK, "screen-mask.png") });
await browser.close();

if (problems.length) { console.error("assets: PROBLEMS\n  " + problems.join("\n  ")); process.exit(1); }
console.log(`assets: ok (${fs.readdirSync(path.join(WORK, "captions")).length} captions, ${fs.readdirSync(path.join(WORK, "cards")).length} cards, 4 frames) in ${WORK}`);
