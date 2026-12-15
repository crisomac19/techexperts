// Mutation check for the Ask Tim page (run by hand: `node tests/security/tim-mutation-check.mjs [name-filter]`).
// Copies the site and the tests to a scratch folder, breaks ONE thing at a time, runs the fast Tim tests there and requires a failure.
// A mutant that survives exits 1. The repo is never touched. The e2e specs catch the same mutants in a browser (see docs/qa/v2-verdict.md v2.4).
import { cp, mkdtemp, readFile, writeFile, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PARTS = "site/app/js/components/tim-parts.mjs", MODEL = "site/app/js/lib/tim-model.mjs", CFG = "site/app/js/core/config.mjs", JOB = "site/app/js/pages/job.mjs", PAGE = "site/app/js/pages/tim.mjs", PUSH = "site/app/js/core/push.mjs", SW = "site/app/sw.js", API = "site/app/js/lib/tim-api.mjs";
const CTX = "site/app/js/lib/context.mjs", SESS = "site/app/js/core/session.mjs";
const M = (name, file, find, replace) => ({ name, file, find, replace });
export const MUTATIONS = [
  M("renderer: paragraphs written with innerHTML", PARTS, "if (el.textContent !== b.text) el.textContent = b.text;", "if (el.textContent !== b.text) el.innerHTML = b.text;"),
  M("renderer: list items written with innerHTML", PARTS, "if (li.textContent !== t) li.textContent = t;", "if (li.textContent !== t) li.innerHTML = t;"),
  M("emergency message written with innerHTML", PARTS, 'card.append(h("p", { class: "tim-safe__message", text: message }));', 'card.append(Object.assign(h("p", { class: "tim-safe__message" }), { innerHTML: message }));'),
  M("gate: askTimEnabled only needs to be truthy", CFG, "askTim = cfg.askTimEnabled === true;\n", "askTim = !!cfg.askTimEnabled;\n"),
  M("gate: the job row shows with the feature off", JOB, "if (getAskTimEnabled() && ACTIVE.has(j.status))", "if (ACTIVE.has(j.status))"),
  M("gate: the job row shows on a Done job", JOB, "if (getAskTimEnabled() && ACTIVE.has(j.status))", "if (getAskTimEnabled())"),
  M("gate: the page opens with the feature off", PAGE, "if (!getAskTimEnabled()) {", "if (false) {"),
  M("the search phrase is not URL-encoded", MODEL, "YOUTUBE_SEARCH + encodeURIComponent(query.trim())", "YOUTUBE_SEARCH + query.trim()"),
  M("the search phrase check accepts angle brackets", MODEL, "const QUERY_RE = /^[\\p{L}\\p{N} '\\-,]+$/u;", "const QUERY_RE = /^[\\p{L}\\p{N} '\\-,<>\"]+$/u;"),
  M("the search link opens without noopener", PARTS, 'target: "_blank", rel: "noopener noreferrer"', 'target: "_blank"'),
  M("a pro level shows the search link", MODEL, "search: (level === \"diy\" || level === \"diy_careful\") && !fallback && a.video", "search: a.video"),
  M("an unreadable level is shown as DIY", MODEL, 'else { s.level = "pro"; s.fallback = true; }', 'else { s.level = "diy"; s.fallback = false; }'),
  M("a fallback level still gets a chip", MODEL, "chip: level && !fallback,", "chip: Boolean(level),"),
  M("a chat is kept in localStorage", PAGE, "window.sessionStorage", "window.localStorage"),
  M("the question limit is 601", MODEL, "question: 600,", "question: 601,"),
  M("the chat limit is 11", MODEL, "questions: 10,", "questions: 11,"),
  M("the 58 second give-up is gone", MODEL, "export const STREAM_GIVE_UP_MS = 58000;", "export const STREAM_GIVE_UP_MS = 580000;"),
  M("the push module loads the SDK on /app/tim/", PUSH, ', "/app/start/", "/app/tim/"];', ', "/app/start/"];'),
  M("the worker caches /api/tim", SW, '"/app/tim/", "/app/start/", "/app/account/", "/app/offline/"]);', '"/app/tim/", "/app/start/", "/app/account/", "/app/offline/", "/api/tim"]);'),
  M("the token goes in the address", API, 'fetchImpl("/api/tim", {', 'fetchImpl("/api/tim?t=" + token, {'),
  M("a missing done and error counts as finished", MODEL, 'if (!a.done) return "cut";', 'if (!a.done) return "ok";'),
  M("no household found: the chats are kept", CTX, "dropHousehold(me); clearTimKeys(globalThis.sessionStorage);", "dropHousehold(me);"),
  M("a dead session keeps the chats", SESS, "dropBoardCache(); clearTimKeys(sessionStorage); }", "dropBoardCache(); }"),
  M("a thread of another user is loaded", MODEL, "if (!ownsThread(t, uid)) { clearThread(storage, jobId); return emptyThread(uid); }", ""),
  M("send does not re-check the owner", PAGE, "if (!M.ownsThread(S.thread, now)) {", "if (false) {"),
];
const TESTS = ["tests/unit/tim-model.test.mjs", "tests/unit/load-household.test.mjs", "tests/unit/session-redirect.test.mjs", "tests/security/tim-static.test.mjs", "tests/security/v2-static.test.mjs"];
const only = process.argv[2];
const scratch = await mkdtemp(path.join(tmpdir(), "hl-tim-mut-"));
try {
  for (const d of ["netlify", "tests/unit", "tests/security", "tests/mocks", "tests/auth", "site", "supabase", "docs", "knowledge", "console-site", "netlify.toml", "package.json"]) {
    await mkdir(path.dirname(path.join(scratch, d)), { recursive: true });
    await cp(path.join(ROOT, d), path.join(scratch, d), { recursive: true }).catch(() => {});
  }
  await symlink(path.join(ROOT, "node_modules"), path.join(scratch, "node_modules"), "dir");
  const run = () => spawnSync(process.execPath, ["--test", "--experimental-test-module-mocks", ...TESTS], { cwd: scratch, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const base = run();
  if (base.status !== 0) { console.error(`the unmutated copy fails; fix the tests first\n${base.stdout.split("\n").filter((l) => /^\s*not ok/.test(l) || /^\s+(error|message):/.test(l)).join("\n")}`); process.exit(2); }
  let survived = 0, n = 0;
  for (const m of MUTATIONS) {
    if (only && !m.name.includes(only)) continue;
    const file = path.join(scratch, m.file);
    const original = await readFile(file, "utf8");
    if (original.split(m.find).length !== 2) { console.log(`BAD MUTATION (find text not unique or missing): ${m.name}`); survived++; continue; }
    await writeFile(file, original.replace(m.find, () => m.replace));
    const r = run();
    await writeFile(file, original);
    n++;
    const failed = Number(/# fail (\d+)/.exec(r.stdout)?.[1] ?? 0);
    const ok = r.status !== 0;
    if (!ok) survived++;
    console.log(`${ok ? "caught  " : "SURVIVED"}  ${String(failed).padStart(3)} failing  ${m.name}`);
  }
  console.log(`\n${n} mutants run, ${survived} survived or were malformed`);
  process.exitCode = survived ? 1 : 0;
} finally { await rm(scratch, { recursive: true, force: true }); }
