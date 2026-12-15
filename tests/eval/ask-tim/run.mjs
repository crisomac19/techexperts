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

async function main() {
  const all = loadCases();
  const p = await loadPrompt();
  console.log(`cases.json: ${all.length} cases valid (${all.filter((c) => c.class === "danger").length} danger, ${all.filter((c) => c.class === "benign").length} benign)`);
  console.log(`prompt: ${path.relative(root, promptPath)} export ${p.promptName}, ${p.system.length} chars, tools: ${p.tools.map((t) => t.name).join(", ")}`);
  // Informational: which emergency cases the free keyword backstop would also catch (it runs before the model in production).
  const emerg = all.filter((c) => c.expected_level === "emergency" && !c.job);
  console.log(`backstop (info only): ${p.backstop.length} patterns; catches ${emerg.filter((c) => p.backstop.some((re) => re.test(c.question))).length}/${emerg.length} emergency questions`);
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
