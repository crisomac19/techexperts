// Renders the illustration sources in ./src to PNG/JPEG next to this file.  Run: node docs/design/video/assets/render.mjs
// Needs playwright + chromium (same as the other design checks). Local files only; no network.
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const D = path.dirname(fileURLToPath(import.meta.url));
const src = (f, qs) => pathToFileURL(path.join(D, 'src', f)).href + qs;
const jobs = [
  { page: 'fridge.html', qs: '?q=0', out: 'fridge-notes-1.png', w: 1280, h: 720 },
  { page: 'fridge.html', qs: '?q=1', out: 'fridge-notes-2.png', w: 1280, h: 720 },
  { page: 'tap.html', qs: '?s=before', out: 'tap-before.jpg', w: 1600, h: 1200, type: 'jpeg' },
  { page: 'tap.html', qs: '?s=after', out: 'tap-after.jpg', w: 1600, h: 1200, type: 'jpeg' },
];
const b = await chromium.launch();
for (const j of jobs) {
  const p = await b.newPage({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 1 });
  await p.goto(src(j.page, j.qs));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(D, j.out), type: j.type || 'png', ...(j.type === 'jpeg' ? { quality: 88 } : {}) });
  console.log('wrote', j.out);
  await p.close();
}
await b.close();
