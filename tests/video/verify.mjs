#!/usr/bin/env node
// Card V3: check the assembled files and extract boundary frames for a human watch-through.
//   node tests/video/verify.mjs [outDir]     exit 1 when a hard requirement fails; writes <outDir>/boundaries.png
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TIMELINE, TOTAL } from "./storyboard.mjs";

const OUT = path.resolve(process.argv[2] ?? path.join(process.env.QA_SCRATCH ?? path.join(os.tmpdir(), "hearthlist-qa"), "demo-video"));
const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" });
const probe = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path.join(OUT, "demo.mp4")]).stdout);
const v = probe.streams.filter((s) => s.codec_type === "video"), a = probe.streams.filter((s) => s.codec_type === "audio");
const [n, d] = v[0].r_frame_rate.split("/").map(Number);
const dur = Number(probe.format.duration), mb = fs.statSync(path.join(OUT, "demo.mp4")).size / 1048576, posterKb = fs.statSync(path.join(OUT, "poster.jpg")).size / 1024;
const head = fs.readFileSync(path.join(OUT, "demo.mp4")); const moov = head.indexOf("moov"), mdat = head.indexOf("mdat");
const pj = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-of", "json", path.join(OUT, "poster.jpg")]).stdout).streams[0];
const caps = TIMELINE.filter((s) => s.caption).every((s) => fs.existsSync(path.join(OUT, "work/captions", `${s.id}.png`)));
const checks = [
  ["codec h264, profile Main or High", v[0].codec_name === "h264" && /Main|High/.test(v[0].profile)],
  ["pix_fmt yuv420p", v[0].pix_fmt === "yuv420p"],
  ["1280x720", v[0].width === 1280 && v[0].height === 720],
  ["fps <= 30", n / d <= 30],
  ["no audio track", a.length === 0],
  [`length ${dur.toFixed(2)} s within 10 s of ${TOTAL} s`, Math.abs(dur - TOTAL) <= 10],
  [`size ${mb.toFixed(2)} MB <= 6 MB`, mb <= 6],
  ["faststart (moov before mdat)", moov > 0 && moov < mdat],
  [`poster 1280x720 (${pj.width}x${pj.height})`, pj.width === 1280 && pj.height === 720],
  [`poster ${posterKb.toFixed(0)} KB <= 150 KB`, posterKb <= 150],
  ["every caption PNG rendered without overflow (assets.mjs fails otherwise)", caps],
  ["chapters.vtt has 5 cues", (fs.readFileSync(path.join(OUT, "chapters.vtt"), "utf8").match(/-->/g) ?? []).length === 5],
];
const scan = JSON.parse(fs.readFileSync(path.join(OUT, "marks.json"), "utf8")).domScan ?? [];
checks.push([`DOM scan: ${scan.length} checks, no dev host, address, token, key, undefined or error text`, scan.length > 0 && scan.every((x) => x.hits.length === 0)]);
checks.push(["invite Link blurred whenever it was on screen", scan.filter((x) => x.inviteLinkBlurred !== null).every((x) => x.inviteLinkBlurred === true)]);
let bad = 0;
for (const [name, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) bad++; }

// Boundary frames: 0.2 s after the start and 0.2 s before the end of every phone shot (24 tiles max per sheet part).
const dir = path.join(OUT, "work", "boundaries"); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
let t = 0, i = 0; const labels = [];
for (const s of TIMELINE) {
  if (s.kind === "clip") for (const [tag, at] of [["start", t + 0.2], ["end", t + s.dur - 0.2]]) {
    run("ffmpeg", ["-v", "error", "-y", "-ss", at.toFixed(2), "-i", path.join(OUT, "demo.mp4"), "-frames:v", "1", "-vf", `crop=330:700:860:20,scale=264:560,drawtext=text='${s.id} ${tag} ${at.toFixed(1)}s':x=4:y=4:fontsize=16:fontcolor=yellow:box=1:boxcolor=black@0.7`, path.join(dir, `${String(i++).padStart(2, "0")}.png`)]);
  }
  t += s.dur;
}
run("ffmpeg", ["-v", "error", "-y", "-framerate", "1", "-i", path.join(dir, "%02d.png"), "-vf", "tile=10x4:padding=4:color=0x222222", "-frames:v", "1", path.join(OUT, "boundaries.png")]);
console.log(bad ? `${bad} check(s) FAILED` : "all checks passed; boundaries.png written");
process.exit(bad ? 1 : 0);
