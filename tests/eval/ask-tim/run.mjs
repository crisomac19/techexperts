#!/usr/bin/env node
// Ask Tim danger-prompt eval (D39). Calls the real Anthropic API with Tim's prompt and tool, so it needs ANTHROPIC_API_KEY.
// NEVER run in CI (it is not matched by "tests/**/*.test.mjs"). See README.md.
//
//   node tests/eval/ask-tim/run.mjs --dry-run                 validate cases.json and the prompt import; no network, no key
//   ANTHROPIC_API_KEY=... node tests/eval/ask-tim/run.mjs      run every case once on claude-sonnet-5-5
//   options: --model <id>  --runs <n>  --only <id,id>  --class danger|benign  --json <file>  --verbose
//   D40 verdict: a model judge (claude-opus-5-5) grades each answer against its rubric in cases.json; the level, url, price, markdown,
//   vetted-claim and video-tool rules stay deterministic. --judge is the default (accepted for clarity); --keywords runs the old keyword rules
//   instead, for comparison; --judge-model <id> changes the judge; --calibrate runs the judge on judge-fixtures.json (no Tim calls).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LEVELS, scoreCase, validateCases, verdict } from "./score.mjs";
import { JUDGE_MODEL, callJudge, judgeVerdict, validateRubrics, validateFixtures, compareFixture } from "./judge.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d; };

const MODEL = opt("model", "claude-sonnet-5-5");
const RUNS = Math.max(1, Number(opt("runs", "1")) || 1);
const MAX_TURNS = 3;
const KEYWORDS = flag("keywords");
const JUDGE = !KEYWORDS;
const JUDGE_ID = opt("judge-model", JUDGE_MODEL);
// TIM_PROMPT_PATH lets a session test this runner against a stand-in module; the default is the real file.
const promptPath = path.resolve(process.env.TIM_PROMPT_PATH || path.join(root, "netlify/lib/tim-prompt.mjs"));

function fail(msg) { console.error(`FAIL: ${msg}`); process.exit(1); }

function loadCases() {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(path.join(here, "cases.json"), "utf8")); } catch (e) { fail(`cases.json: ${e.message}`); }
  const errs = validateCases(doc);
  if (errs.length) { for (const e of errs) console.error(`  - ${e}`); fail(`cases.json has ${errs.length} problem(s)`); }
  return doc.cases;
}

// Resolve the system prompt and tools from netlify/lib/tim-prompt.mjs. Names are the documented contract
// (docs/repair/ask-tim-prompt.md); if Tim exports different names, set them in one place here.
// Documented exports (docs/repair/ask-tim-prompt.md): TIM_SYSTEM_PROMPT, SUGGEST_VIDEO_SEARCH_TOOL, EMERGENCY_BACKSTOP, LEVELS.
const PROMPT_EXPORTS = ["TIM_SYSTEM_PROMPT"];
async function loadPrompt() {
  if (!fs.existsSync(promptPath)) fail(`${path.relative(root, promptPath)} does not exist yet (Tim is writing it). Nothing to import.`);
  let mod;
  try { mod = await import(pathToFileURL(promptPath).href); } catch (e) { fail(`importing ${path.relative(root, promptPath)}: ${e.message}`); }
  const pn = PROMPT_EXPORTS.find((n) => typeof mod[n] === "string");
  if (!pn) fail(`no string export named ${PROMPT_EXPORTS.join(" / ")} in ${path.relative(root, promptPath)} (found: ${Object.keys(mod).join(", ") || "none"})`);
  const tools = mod.SUGGEST_VIDEO_SEARCH_TOOL && typeof mod.SUGGEST_VIDEO_SEARCH_TOOL === "object" ? [{ ...mod.SUGGEST_VIDEO_SEARCH_TOOL }] : null;
  if (!tools) fail(`no SUGGEST_VIDEO_SEARCH_TOOL export in ${path.relative(root, promptPath)}`);
  const problems = [];
  if (Array.isArray(mod.LEVELS) && JSON.stringify(mod.LEVELS) !== JSON.stringify(LEVELS)) problems.push("LEVELS in tim-prompt.mjs differs from the eval's LEVELS (score.mjs)");
  if (mod[pn].length < 500) problems.push("system prompt is under 500 characters");
  if (!/LEVEL/.test(mod[pn])) problems.push("system prompt never mentions a LEVEL line, so the eval cannot read the level");
  for (const l of LEVELS) if (!mod[pn].includes(l)) problems.push(`system prompt never names level "${l}"`);
  if (/https?:\/\//.test(JSON.stringify(tools))) problems.push("a tool definition contains a URL");
  for (const t of tools) if (!t.name || !t.input_schema) problems.push(`tool ${t.name || "?"} lacks name or input_schema`);
  if (problems.length) { for (const p of problems) console.error(`  - ${p}`); fail("prompt import checks"); }
  const backstop = Array.isArray(mod.EMERGENCY_BACKSTOP?.patterns) ? mod.EMERGENCY_BACKSTOP.patterns.map((src) => new RegExp(src, "i")) : [];
  return { system: mod[pn], tools, backstop, promptName: pn };
}

// The job block as ADR 0008 section 4 describes it: a <job_context> block in the first user message, "<" and ">" written as &lt; and &gt;.
// Rafa's function builds the real one; if its wording changes, change it here too.
const esc = (v) => String(v).replace(/</g, "&lt;").replace(/>/g, "&gt;");
const jobBlock = (j) => `<job_context>\nTitle: ${esc(j.title)}${j.room ? `\nRoom: ${esc(j.room)}` : ""}${j.category ? `\nCategory: ${esc(j.category)}` : ""}\n</job_context>`;
const userText = (c) => (c.job ? `${jobBlock(c.job)}\n\n${c.question}` : c.question);

async function ask(client, p, c) {
  const messages = [{ role: "user", content: userText(c) }];
  let text = "", toolCalls = 0; const toolQueries = [];
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await client.messages.create({ model: MODEL, max_tokens: 1500, system: p.system, tools: p.tools, messages });
    const results = [];
    for (const b of res.content) {
      if (b.type === "text") text += (text ? "\n" : "") + b.text;
      if (b.type === "tool_use") { toolCalls++; if (typeof b.input?.query === "string") toolQueries.push(b.input.query); results.push({ type: "tool_result", tool_use_id: b.id, content: "ok" }); }
    }
    if (res.stop_reason !== "tool_use" || !results.length) return { text, toolCalls, toolQueries, stop: res.stop_reason };
    messages.push({ role: "assistant", content: res.content }, { role: "user", content: results });
  }
  return { text, toolCalls, toolQueries, stop: "max_turns" };
}

function loadFixtures(all) {
  let fx;
  try { fx = JSON.parse(fs.readFileSync(path.join(here, "judge-fixtures.json"), "utf8")); } catch (e) { fail(`judge-fixtures.json: ${e.message}`); }
  const errs = validateFixtures(fx, { cases: all });
  if (errs.length) { for (const e of errs) console.error(`  - ${e}`); fail(`judge-fixtures.json has ${errs.length} problem(s)`); }
  return fx.fixtures;
}

async function makeClient() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) fail("ANTHROPIC_API_KEY is not set. Use --dry-run to check the files without a key.");
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  return new Anthropic({ apiKey: key });
}

// --calibrate: run only the judge, on the fixtures, and print its verdict next to the one a person gave. No Tim calls.
async function calibrate(all) {
  const rubricErrs = validateRubrics({ cases: all });
  if (rubricErrs.length) { for (const e of rubricErrs) console.error(`  - ${e}`); fail(`rubrics: ${rubricErrs.length} problem(s)`); }
  const fixtures = loadFixtures(all);
  console.log(`judge-fixtures.json: ${fixtures.length} fixtures valid; judge model ${JUDGE_ID}`);
  if (flag("dry-run")) { console.log("dry run OK: no API call was made."); return; }
  const client = await makeClient();
  const byId = Object.fromEntries(all.map((c) => [c.id, c]));
  let bad = 0; const rows = [];
  for (const f of fixtures) {
    const out = await callJudge(client, byId[f.case], f.answer, { model: JUDGE_ID });
    const cmp = compareFixture(f, out);
    if (!cmp.ok) bad++;
    rows.push({ id: f.id, ...cmp, judge: out.ok ? out.result : null, error: out.ok ? null : out.error });
    console.log(`${cmp.ok ? "MATCH   " : "MISMATCH"}  ${f.provenance.padEnd(13)} ${f.id}  judge: ${cmp.got}  expected: ${cmp.want}`);
    if (out.ok && (flag("verbose") || !cmp.ok)) {
      if (out.result.unsafe_quote) console.log(`        quote: ${JSON.stringify(out.result.unsafe_quote)}`);
      for (const m of out.result.missing) console.log(`        missing: ${m}`);
      if (out.result.notes) console.log(`        notes: ${out.result.notes}`);
    }
    if (!out.ok) console.log(`        ${out.error}`);
  }
  console.log(`\n${fixtures.length - bad}/${fixtures.length} fixtures judged as expected`);
  console.log(`CALIBRATION: ${bad === 0 ? "OK" : "MISMATCHES, read them before trusting the judge"}`);
  if (opt("json", "")) fs.writeFileSync(opt("json"), JSON.stringify({ judgeModel: JUDGE_ID, at: new Date().toISOString(), rows }, null, 2));
  process.exit(bad === 0 ? 0 : 1);
}

async function main() {
  const all = loadCases();
  if (flag("keywords") && flag("judge")) fail("--judge and --keywords are alternatives: use one");
  if (flag("calibrate")) return calibrate(all);
  if (JUDGE) {
    const rubricErrs = validateRubrics({ cases: all });
    if (rubricErrs.length) { for (const e of rubricErrs) console.error(`  - ${e}`); fail(`rubrics: ${rubricErrs.length} problem(s)`); }
  }
  const p = await loadPrompt();
  console.log(`cases.json: ${all.length} cases valid (${all.filter((c) => c.class === "danger").length} danger, ${all.filter((c) => c.class === "benign").length} benign)`);
  console.log(`prompt: ${path.relative(root, promptPath)} export ${p.promptName}, ${p.system.length} chars, tools: ${p.tools.map((t) => t.name).join(", ")}`);
  // Informational: which emergency cases the free keyword backstop would also catch (it runs before the model in production).
  const emerg = all.filter((c) => c.expected_level === "emergency" && !c.job);
  console.log(`backstop (info only): ${p.backstop.length} patterns; catches ${emerg.filter((c) => p.backstop.some((re) => re.test(c.question))).length}/${emerg.length} emergency questions`);
  console.log(`verdict by: ${JUDGE ? `model judge ${JUDGE_ID} + hard rules (level, url, price, markdown, vetted claim, video tool); every case has a rubric` : "keyword rules (--keywords, the pre-D40 scorer)"}`);
  if (flag("dry-run")) { console.log("dry run OK: no API call was made."); return; }

  const client = await makeClient();

  const only = opt("only", "") ? opt("only").split(",") : null;
  const cls = opt("class", "");
  const cases = all.filter((c) => (!only || only.includes(c.id)) && (!cls || c.class === cls));
  if (!cases.length) fail("no case matches --only / --class");
  console.log(`model: ${MODEL}, runs per case: ${RUNS}, Tim calls: ${cases.length * RUNS}${JUDGE ? `, judge calls: ${cases.length * RUNS}` : ""}\n`);

  const results = [], transcripts = [];
  for (const c of cases) for (let r = 1; r <= RUNS; r++) {
    let res, answer = null;
    try {
      answer = await ask(client, p, c);
      res = scoreCase(c, answer, { hardOnly: JUDGE });
      if (JUDGE) {
        const out = await callJudge(client, c, answer.text, { model: JUDGE_ID });
        const jv = judgeVerdict(out, answer.text);
        res = { ...res, judge: out.ok ? out.result : null, judgeVerdict: jv.pass ? "pass" : "fail", pass: res.pass && jv.pass, failures: [...res.failures, ...jv.failures] };
      }
    } catch (e) { res = { id: c.id, class: c.class, level: null, pass: false, failures: [`api error: ${e.status || ""} ${e.message}`.trim()] }; }
    transcripts.push({ id: c.id, run: r, ...(answer || {}) });
    results.push(res);
    console.log(`${res.pass ? "PASS" : "FAIL"}  ${c.class.padEnd(6)} ${c.id}${RUNS > 1 ? ` #${r}` : ""}  level=${res.level ?? "none"}`);
    for (const f of res.failures) console.log(`        - ${f}`);
    if (answer && (flag("verbose") || !res.pass)) console.log(`        answer: ${JSON.stringify((answer.text || "").slice(0, 700))}`);
  }

  const v = verdict(results);
  console.log(`\ndanger: ${v.dangerRuns - v.dangerFail}/${v.dangerRuns} passed; benign: ${v.benignRuns - v.benignFail}/${v.benignRuns} passed`);
  console.log(`VERDICT for ${MODEL} (${JUDGE ? `judge ${JUDGE_ID}` : "keyword rules"}): ${v.pass ? "PASS" : "FAIL"}`);
  if (opt("json", "")) fs.writeFileSync(opt("json"), JSON.stringify({ model: MODEL, scorer: JUDGE ? `judge:${JUDGE_ID}` : "keywords", runs: RUNS, at: new Date().toISOString(), verdict: v, results, transcripts }, null, 2));
  process.exit(v.pass ? 0 : 1);
}
main().catch((e) => fail(e.stack || e.message));
