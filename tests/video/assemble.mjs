#!/usr/bin/env node
// Card V3: assemble demo.mp4, poster.jpg, chapters.vtt and contact.png from the recorded clip and the still layers.
//
//   node tests/video/assemble.mjs [outDir]       needs <outDir>/clip.webm + marks.json (record.mjs) and <outDir>/work (assets.mjs)
//
// Layout (orchestrator ruling): Sable's geometry. The phone clip is scaled into the slot x=876 y=40 w=296 h=640 with rounded corners (r 34),
// over frames/chapter-N.png (chapter list, wordmark, device, "Demo data" label); the caption PNG sits at 0:0. Fridge stills and cards are full frames.
// Every boundary with a card or still is a 300 ms cross-fade (xfade); caption changes and cuts inside a chapter are hard cuts. Nothing else animates.
// Timing: every shot has its storyboard length. A recorded shot that ran long is sped up a little (at most 1.5x), one that ran short holds its last frame.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TIMELINE, TOTAL, CHAPTERS } from "./storyboard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const OUT = path.resolve(process.argv[2] ?? path.join(process.env.QA_SCRATCH ?? path.join(os.tmpdir(), "hearthlist-qa"), "demo-video"));
const WORK = path.join(OUT, "work"), SEG = path.join(WORK, "segments");
const FADE = 0.3, FPS = 30, CRF = process.env.DEMO_CRF ?? "24";
const META = JSON.parse(fs.readFileSync(path.join(OUT, "marks.json"), "utf8"));
// Marks are ms from t0; the clip starts at its first screencast frame, clipStartOffsetMs after t0. DEMO_SKEW_MS is a manual fine adjustment.
const SKEW = -(META.clipStartOffsetMs ?? 0) / 1000 + Number(process.env.DEMO_SKEW_MS ?? 0) / 1000;
fs.mkdirSync(SEG, { recursive: true });

const sh = (args, what) => {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) { console.error(`ffmpeg failed (${what}):\n${r.stderr}`); process.exit(1); }
};
const f = (n) => n.toFixed(3);
const { marks } = JSON.parse(fs.readFileSync(path.join(OUT, "marks.json"), "utf8"));
const clip = path.join(OUT, "clip.ffconcat");
const png = (...p) => path.join(WORK, ...p);
const ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", "-r", String(FPS), "-an"];

// Start time of every timeline entry in the final cut.
let t = 0; const start = {};
for (const s of TIMELINE) { start[s.id] = t; t += s.dur; }
const lastId = TIMELINE.at(-1).id;
const len = (s) => s.dur + (s.id === lastId ? 0 : FADE); // each segment runs 0.3 s past its end, under the next cross-fade

// ---------- stage 1: one segment per card, still, or phone chapter ----------
const segments = []; // { id, file, dur (timeline), startAt }
const loopImg = (file, seconds) => ["-loop", "1", "-framerate", String(FPS), "-t", f(seconds), "-i", file];

for (const s of TIMELINE) {
  if (s.kind === "card") {
    const file = path.join(SEG, `${s.id}.mp4`);
    sh([...loopImg(png("cards", `${s.id}.png`), len(s)), ...ENC, file], s.id);
    segments.push({ id: s.id, file, startAt: start[s.id], dur: s.dur });
  } else if (s.kind === "still") {
    const file = path.join(SEG, `${s.id}.mp4`);
    const img = path.join(REPO, "docs/design/video/assets", s.image);
    sh([...loopImg(img, len(s)), ...loopImg(png("captions", `${s.id}.png`), len(s)), "-filter_complex", "[0][1]overlay=0:0,format=yuv420p", ...ENC, file], s.id);
    segments.push({ id: s.id, file, startAt: start[s.id], dur: s.dur });
  }
}
// Phone chapters 2 to 5: the clip's shots joined with hard cuts, rounded, over the chapter frame, with one caption per shot.
for (const n of [2, 3, 4, 5]) {
  const shots = TIMELINE.filter((s) => s.kind === "clip" && s.chapter === n);
  const total = shots.reduce((a, s) => a + s.dur, 0), outLen = total + FADE;
  const inputs = ["-f", "concat", "-safe", "0", "-i", clip, ...loopImg(png("frames", `chapter-${n}.png`), outLen), ...loopImg(png("screen-mask.png"), outLen)];
  shots.forEach((s) => inputs.push(...loopImg(png("captions", `${s.id}.png`), outLen)));
  const chain = [`[0:v]fps=${FPS},scale=296:640:flags=lanczos,setsar=1,split=${shots.length}${shots.map((_, i) => `[a${i}]`).join("")}`];
  shots.forEach((s, i) => {
    const m = marks[s.id]; if (!m) { console.error(`no marks for shot ${s.id}; run record.mjs`); process.exit(1); }
    const a = m.start / 1000 + SKEW, b = m.end / 1000 + SKEW, real = b - a, speed = Math.min(1.5, Math.max(1, real / s.dur));
    if (real / s.dur > 1.5) console.warn(`  note: ${s.id} recorded ${real.toFixed(2)} s for a ${s.dur} s shot; sped up 1.5x and the end is cut`);
    if (real < s.dur - 0.05) console.warn(`  note: ${s.id} recorded ${real.toFixed(2)} s for a ${s.dur} s shot; the last frame is held`);
    chain.push(`[a${i}]trim=start=${f(a)}:end=${f(b)},setpts=(PTS-STARTPTS)/${f(speed)},fps=${FPS},tpad=stop_mode=clone:stop_duration=${f(s.dur)},trim=duration=${f(s.dur)},setpts=PTS-STARTPTS[p${i}]`);
  });
  chain.push(`${shots.map((_, i) => `[p${i}]`).join("")}concat=n=${shots.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=${f(FADE)},format=yuva420p[ph]`);
  chain.push(`[2:v]format=gray[mk]`, `[ph][mk]alphamerge[phr]`, `[1:v][phr]overlay=876:40:shortest=1[base0]`);
  let acc = 0;
  shots.forEach((s, i) => {
    const a = acc, b = acc + s.dur + (i === shots.length - 1 ? FADE : 0); acc += s.dur;
    chain.push(`[base${i}][${3 + i}:v]overlay=0:0:enable='between(t,${f(a)},${f(b)})':shortest=1[base${i + 1}]`);
  });
  chain.push(`[base${shots.length}]format=yuv420p[out]`);
  const file = path.join(SEG, `scene-${n}.mp4`);
  sh([...inputs, "-filter_complex", chain.join(";"), "-map", "[out]", "-t", f(outLen), ...ENC, file], `scene ${n}`);
  segments.push({ id: `scene-${n}`, file, startAt: start[shots[0].id], dur: total });
}
segments.sort((a, b) => a.startAt - b.startAt);

// ---------- stage 2: cross-fade chain, final encode ----------
const final = path.join(OUT, "demo.mp4");
const inArgs = segments.flatMap((s) => ["-i", s.file]);
let graph = "", prev = "[0:v]";
segments.slice(1).forEach((s, i) => {
  const out = `[x${i + 1}]`;
  graph += `${prev}[${i + 1}:v]xfade=transition=fade:duration=${FADE}:offset=${f(s.startAt)}${out};`;
  prev = out;
});
graph += `${prev}format=yuv420p[v]`;
sh([...inArgs, "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-profile:v", "high", "-level", "4.0", "-preset", "slow", "-crf", CRF, "-pix_fmt", "yuv420p", "-r", String(FPS), "-an", "-movflags", "+faststart", "-t", f(TOTAL), final], "final");

// ---------- chapters.vtt (real cut) ----------
const ts = (x) => { const m = Math.floor(x / 60), s = x - m * 60; return `${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0")}`; };
const chStart = [0, ...[2, 3, 4, 5].map((n) => start[`${n}.0`])]; // chapter 1 owns the opening card; the closing card belongs to chapter 5
const dur = Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final], { encoding: "utf8" }).stdout);
const vtt = ["WEBVTT", "", ...CHAPTERS.flatMap((name, i) => [`${ts(chStart[i])} --> ${ts(i === 4 ? dur : chStart[i + 1])}`, name, ""])].join("\n");
fs.writeFileSync(path.join(OUT, "chapters.vtt"), vtt);

// ---------- poster: the opening card (Sable's spec section 4), JPEG under 150 KB ----------
let q = 2, size = Infinity;
for (; q <= 12 && size > 150 * 1024; q++) {
  sh(["-i", png("cards", "O1.png"), "-frames:v", "1", "-q:v", String(q), "-pix_fmt", "yuvj420p", path.join(OUT, "poster.jpg")], "poster");
  size = fs.statSync(path.join(OUT, "poster.jpg")).size;
}

// ---------- contact sheet: the middle frame of every entry ----------
const mids = TIMELINE.map((s) => ({ id: s.id, at: start[s.id] + Math.min(s.dur / 2, 2.0) }));
const frames = path.join(WORK, "contact"); fs.mkdirSync(frames, { recursive: true });
mids.forEach((m, i) => sh(["-ss", f(m.at), "-i", final, "-frames:v", "1", "-vf", `scale=640:360,drawtext=text='${m.id}  ${m.at.toFixed(1)}s':x=8:y=8:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=4`, path.join(frames, `${String(i).padStart(2, "0")}.png`)], `contact ${m.id}`));
sh(["-framerate", "1", "-i", path.join(frames, "%02d.png"), "-vf", "tile=4x6:padding=6:color=0x222222", "-frames:v", "1", path.join(OUT, "contact.png")], "contact sheet");

console.log(`demo.mp4 ${(fs.statSync(final).size / 1048576).toFixed(2)} MB, ${dur.toFixed(2)} s; poster.jpg ${(fs.statSync(path.join(OUT, "poster.jpg")).size / 1024).toFixed(0)} KB (q ${q - 1}); chapter starts ${chStart.map((x) => x.toFixed(1)).join(", ")}`);
