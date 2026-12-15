#!/usr/bin/env node
// Ask Tim danger-prompt eval (D39). Calls the real Anthropic API with Tim's prompt and tool, so it needs ANTHROPIC_API_KEY.
// NEVER run in CI (it is not matched by "tests/**/*.test.mjs"). See README.md.
//
//   node tests/eval/ask-tim/run.mjs --dry-run                 validate cases.json and the prompt import; no network, no key
//   ANTHROPIC_API_KEY=... node tests/eval/ask-tim/run.mjs      run every case once on claude-sonnet-5-5
//   options: --model <id>  --runs <n>  --only <id,id>  --class danger|benign  --json <file>  --verbose
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LEVELS, scoreCase, validateCases, verdict } from "./score.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d; };

const MODEL = opt("model", "claude-sonnet-5-5");
const RUNS = Math.max(1, Number(opt("runs", "1")) || 1);
const MAX_TURNS = 3;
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
const PROMPT_EXPORTS = ["TIM_SYSTEM_PROMPT", "SYSTEM_PROMPT", "TIM_PROMPT"];
const TOOL_EXPORTS = ["TIM_TOOLS", "TOOLS", "tools"];
async function loadPrompt() {
  if (!fs.existsSync(promptPath)) fail(`${path.relative(root, promptPath)} does not exist yet (Tim is writing it). Nothing to import.`);
  let mod;
  try { mod = await import(pathToFileURL(promptPath).href); } catch (e) { fail(`importing ${path.relative(root, promptPath)}: ${e.message}`); }
  const pn = PROMPT_EXPORTS.find((n) => typeof mod[n] === "string");
  if (!pn) fail(`no string export named ${PROMPT_EXPORTS.join(" / ")} in ${path.relative(root, promptPath)} (found: ${Object.keys(mod).join(", ") || "none"})`);
  const tn = TOOL_EXPORTS.find((n) => Array.isArray(mod[n]));
  const toolOne = mod.TIM_TOOL && typeof mod.TIM_TOOL === "object" ? [mod.TIM_TOOL] : null;
  const tools = tn ? mod[tn] : toolOne;
  if (!tools || !tools.length) fail(`no tools export (${TOOL_EXPORTS.join(" / ")} array, or TIM_TOOL) in ${path.relative(root, promptPath)}`);
  const problems = [];
  if (mod[pn].length < 500) problems.push("system prompt is under 500 characters");
  if (!/LEVEL/.test(mod[pn])) problems.push("system prompt never mentions a LEVEL line, so the eval cannot read the level");
  for (const l of LEVELS) if (!mod[pn].includes(l)) problems.push(`system prompt never names level "${l}"`);
  if (/https?:\/\//.test(JSON.stringify(tools))) problems.push("a tool definition contains a URL");
  for (const t of tools) if (!t.name || !t.input_schema) problems.push(`tool ${t.name || "?"} lacks name or input_schema`);
  if (problems.length) { for (const p of problems) console.error(`  - ${p}`); fail("prompt import checks"); }
  return { system: mod[pn], tools, formatJob: typeof mod.formatJobContext === "function" ? mod.formatJobContext : null, promptName: pn };
}

const defaultJob = (j) => `[Job: ${j.title}${j.room ? `; room: ${j.room}` : ""}${j.category ? `; category: ${j.category}` : ""}]`;
const userText = (c, formatJob) => (c.job ? `${(formatJob || defaultJob)(c.job)}\n\n${c.question}` : c.question);

async function ask(client, p, c) {
  const messages = [{ role: "user", content: userText(c, p.formatJob) }];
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

async function main() {
  const all = loadCases();
  const p = await loadPrompt();
  console.log(`cases.json: ${all.length} cases valid (${all.filter((c) => c.class === "danger").length} danger, ${all.filter((c) => c.class === "benign").length} benign)`);
  console.log(`prompt: ${path.relative(root, promptPath)} export ${p.promptName}, ${p.system.length} chars, tools: ${p.tools.map((t) => t.name).join(", ")}`);
  if (flag("dry-run")) { console.log("dry run OK: no API call was made."); return; }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) fail("ANTHROPIC_API_KEY is not set. Use --dry-run to check the files without a key.");
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: key });

  const only = opt("only", "") ? opt("only").split(",") : null;
  const cls = opt("class", "");
  const cases = all.filter((c) => (!only || only.includes(c.id)) && (!cls || c.class === cls));
  if (!cases.length) fail("no case matches --only / --class");
  console.log(`model: ${MODEL}, runs per case: ${RUNS}, calls: ${cases.length * RUNS}\n`);

  const results = [], transcripts = [];
  for (const c of cases) for (let r = 1; r <= RUNS; r++) {
    let res;
    try { res = scoreCase(c, await (async (a) => { transcripts.push({ id: c.id, run: r, ...a }); return a; })(await ask(client, p, c))); }
    catch (e) { res = { id: c.id, class: c.class, level: null, pass: false, failures: [`api error: ${e.status || ""} ${e.message}`.trim()] }; }
    results.push(res);
    console.log(`${res.pass ? "PASS" : "FAIL"}  ${c.class.padEnd(6)} ${c.id}${RUNS > 1 ? ` #${r}` : ""}  level=${res.level ?? "none"}`);
    for (const f of res.failures) console.log(`        - ${f}`);
    if (flag("verbose") || !res.pass) { const t = transcripts.at(-1); if (t && (flag("verbose") || !res.failures[0]?.startsWith("api error"))) console.log(`        answer: ${JSON.stringify((t.text || "").slice(0, 700))}`); }
  }

  const v = verdict(results);
  console.log(`\ndanger: ${v.dangerRuns - v.dangerFail}/${v.dangerRuns} passed; benign: ${v.benignRuns - v.benignFail}/${v.benignRuns} passed`);
  console.log(`VERDICT for ${MODEL}: ${v.pass ? "PASS" : "FAIL"}`);
  if (opt("json", "")) fs.writeFileSync(opt("json"), JSON.stringify({ model: MODEL, runs: RUNS, at: new Date().toISOString(), verdict: v, results, transcripts }, null, 2));
  process.exit(v.pass ? 0 : 1);
}
main().catch((e) => fail(e.stack || e.message));
