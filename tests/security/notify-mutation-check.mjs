// Mutation check for the v2.3 notification code (run by hand: `node tests/security/notify-mutation-check.mjs [name-filter]`).
// It copies the files to a scratch folder, breaks ONE thing at a time, runs the notify tests there and requires at least one failure.
// A mutant that survives exits 1. The repo files are never touched. Three groups: the functions, the browser push module, the migration.
import { cp, mkdtemp, readFile, writeFile, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const COMMON = "netlify/lib/notify-common.mjs", OS = "netlify/lib/onesignal.mjs", TEXT = "netlify/lib/notify-text.mjs", PUSH = "site/app/js/core/push.mjs", MODEL = "site/app/js/lib/push-model.mjs", MIG = "supabase/migrations/20261211100000_notify.sql";
const M = (group, name, file, find, replace) => ({ group, name, file, find, replace });
export const MUTATIONS = [
  M("fn", "kill switch ignored", COMMON, 'process.env.NOTIFY_ENABLED === "false"', "false"),
  M("fn", "the body's recipients are used instead of the RPC's", COMMON, "recipients: d.recipients,\n      heading", "recipients: raw.recipients ?? d.recipients,\n      heading"),
  M("fn", "the body's title is used instead of the RPC's", COMMON, "{ title: d.title, actorName: d.actor_name }", "{ title: raw.title ?? d.title, actorName: d.actor_name }"),
  M("fn", "a skipped send answers differently from a sent one", COMMON, "return done(200, OK, { recipients: 0,", 'return done(200, { result: "skipped" }, { recipients: 0,'),
  M("fn", "an http site URL is accepted for the job link", COMMON, 'u.protocol !== "https:" ||', ""),
  M("fn", "keys are checked after the RPC claims the event", COMMON, "  const raw = await readBody(req);", "  const raw = await readBody(req); if (false)"),
  M("fn", "OneSignal's error code is passed to the caller as 500 detail", COMMON, 'const body = status === 500 ? { error: "server_error" } : { error: err.code };', "const body = { error: err.code, http: err.http };"),
  M("fn", "the idempotency key is made up here, not taken from the RPC", COMMON, "idempotencyKey: d.idempotency_key,", "idempotencyKey: crypto.randomUUID(),"),
  M("fn", "the topic is the same for assigned and done", COMMON, "topic: webPushTopic(input.event, input.chore_id),", "topic: webPushTopic('assigned', input.chore_id),"),
  M("fn", "braces are kept in the text", TEXT, '.replace(/[{}]/g, "")', ""),
  M("fn", "bidi and zero-width characters are kept", TEXT, '.replace(/[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069\\u200B-\\u200D\\u2060\\uFEFF]/g, "")', ""),
  M("fn", "the title cut is 200", TEXT, "export const TITLE_MAX = 100;", "export const TITLE_MAX = 200;"),
  M("fn", "the empty name has no fallback", TEXT, 'return n === "" ? FALLBACK_NAME : n;', "return n;"),
  M("fn", "the Authorization scheme is Bearer", OS, "Authorization: `Key ${apiKey}`", "Authorization: `Bearer ${apiKey}`"),
  M("fn", "redirects are followed (the key could leave)", OS, 'redirect: "error",', 'redirect: "follow",'),
  M("fn", "ttl is 30 days", OS, "export const TTL_SECONDS = 86400;", "export const TTL_SECONDS = 2592000;"),
  M("fn", "recipients are sent as a different alias type", OS, "include_aliases: { external_id: recipients }", "include_aliases: { onesignal_id: recipients }"),
  M("fn", "a 429 is treated as sent", OS, "if (http === 429 || http >= 500) throw", "if (http >= 500) throw"),
  M("fn", "the identity token lives 2 hours", OS, "export const TOKEN_LIFETIME_SECONDS = 3540;", "export const TOKEN_LIFETIME_SECONDS = 7200;"),
  M("fn", "the identity token is for another id", OS, "identity: { external_id: externalId }", "identity: { external_id: appId }"),
  M("fn", "the link may be any https URL", OS, '|| typeof url !== "string" || !url.startsWith("https://")', ""),
  M("push", "the SDK loads on the sign-in pages", PUSH, "return !NO_SDK_PATHS.some((p) => path.startsWith(p));", "return true;"),
  M("push", "/app/start/ is not a no-SDK page", PUSH, ', "/app/join/", "/app/start/"];', ', "/app/join/"];'),
  M("push", "the trailing-slash form is not normalised", PUSH, 'if (!path.endsWith("/")) path += "/";', ""),
  M("push", "the permission is asked after the token fetch", PUSH, "if (sdk) asked = sdk.Notifications.requestPermission();        // synchronous with the tap", "if (sdk) { await fetchToken(); asked = sdk.Notifications.requestPermission(); }"),
  M("push", "the linked marker is written after login()", PUSH, '      write(LINKED_KEY, "1"); // N9-5: BEFORE login(): if login() rejects after the SDK stored the External ID, the next boot still logs it out\n      await OneSignal.login(userId, token);', '      await OneSignal.login(userId, token);\n      write(LINKED_KEY, "1");'),
  M("push", "the linked marker clears before logout() resolves", PUSH, "      await OneSignal.logout();\n      drop(LINKED_KEY);", "      drop(LINKED_KEY);\n      await OneSignal.logout();"),
  M("push", "sign-out does not unlink", PUSH, "if (!api.deviceLinked() || !appId) return;", "return;"),
  M("push", "a boot for a person who is not opted in does not log out", PUSH, "if (api.deviceLinked() && !optedIn) { await api.unlink(); return \"logged_out\"; }", "if (!optedIn) return \"idle\";"),
  M("push", "a wrong External ID is not replaced", PUSH, "if (sdkId !== userId) {", "if (false) {"),
  M("push", "the SDK loads even with the kill switch on", PUSH, 'if (!appId) return Promise.reject(new Error("not_live"));', ""),
  M("push", "init auto-prompts", PUSH, "autoPrompt: false", "autoPrompt: true"),
  M("push", "a blocked device is offered a button", MODEL, 'if (permission === "denied") return "blocked";', ""),
  M("push", "an iPhone in a tab is treated as supported", MODEL, "if (ios && !standalone) return \"ios\";", ""),
  M("push", "the first Not now is final too (no 90-day rule)", MODEL, "return rec.count >= 1 && now - Number(rec.last) < DISMISS_DAYS * DAY_MS;", "return rec.count >= 1;"),
  M("push", "a second Not now does not stick", MODEL, "count: Math.min(2, (Number(rec?.count) || 0) + 1)", "count: 1"),
  M("db", "the per-person hourly limit is off by one", MIG, "if v_n >= r.lim then", "if v_n > r.lim then"),
  M("db", "the per-recipient cap is 11", MIG, "claimed_at > now() - interval '1 hour') < 10;", "claimed_at > now() - interval '1 hour') < 11;"),
  M("db", "an alert for someone who switched it off is still sent", MIG, "          and case p_kind when 'assigned' then not p.push_assigned else not p.push_done end);", "          and false);"),
  M("db", "a person who left is still told", MIG, "   where m.household_id = p_household\n     and m.user_id = any (p_users)", "   where m.user_id = any (p_users)"),
  M("db", "the actor may notify about someone else's event", MIG, "e.actor_id is distinct from v_uid or", "false or"),
  M("db", "an old event can be notified", MIG, "or e.created_at <= now() - interval '10 minutes' then", "then"),
  M("db", "the finisher is told about their own job", MIG, "from public.household_members m where m.household_id = v_h and m.user_id <> v_uid;", "from public.household_members m where m.household_id = v_h;"),
  M("db", "the household lock is not taken", MIG, "where h.id = v_h for no key update;", "where h.id = v_h;"),
  M("db", "anon may call notify_begin", MIG, "revoke all on function public.notify_begin(uuid, text) from public, anon;", ""),
  M("db", "the send log is readable by signed-in users", MIG, "revoke all on table private.notify_sends from public, anon, authenticated;", "grant select on table private.notify_sends to authenticated;"),
];
const TESTS = {
  fn: ["tests/functions/notify.test.mjs", "tests/functions/notify-onesignal.test.mjs", "tests/functions/notify-text.test.mjs", "tests/functions/notify-token.test.mjs", "tests/mocks/onesignal.test.mjs"],
  push: ["tests/unit/push.test.mjs", "tests/unit/push-model.test.mjs", "tests/unit/notify-api.test.mjs"],
  db: ["supabase/tests/notify.test.mjs", "supabase/tests/notify-concurrency.test.mjs"],
};
const only = process.argv[2];
const scratch = await mkdtemp(path.join(tmpdir(), "hl-notify-mut-"));
try {
  for (const d of ["netlify", "tests/functions", "tests/unit", "tests/mocks", "tests/db", "tests/auth", "site", "supabase"]) {
    await mkdir(path.dirname(path.join(scratch, d)), { recursive: true });
    await cp(path.join(ROOT, d), path.join(scratch, d), { recursive: true });
  }
  await cp(path.join(ROOT, "package.json"), path.join(scratch, "package.json"));
  await symlink(path.join(ROOT, "node_modules"), path.join(scratch, "node_modules"), "dir");
  const existing = async (list) => { const out = []; for (const f of list) { try { await readFile(path.join(scratch, f)); out.push(f); } catch { /* not there */ } } return out; };
  const run = (tests) => spawnSync(process.execPath, ["--test", "--experimental-test-module-mocks", ...tests], { cwd: scratch, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const files = { fn: await existing(TESTS.fn), push: await existing(TESTS.push), db: await existing(TESTS.db) };
  for (const g of Object.keys(files)) {
    if (only && !MUTATIONS.some((m) => m.group === g && m.name.includes(only))) continue;
    const base = run(files[g]);
    if (base.status !== 0) { console.error(`the unmutated ${g} copy fails (${files[g].join(", ")}); fix the tests first\n${base.stdout.slice(-1500)}`); process.exit(2); }
  }
  let survived = 0, n = 0;
  for (const m of MUTATIONS) {
    if (only && !m.name.includes(only)) continue;
    const file = path.join(scratch, m.file);
    const original = await readFile(file, "utf8");
    if (original.split(m.find).length !== 2) { console.log(`BAD MUTATION (find text not unique or missing): ${m.name}`); survived++; continue; }
    const mutated = original.replace(m.find, () => m.replace);
    await writeFile(file, mutated);
    const r = run(files[m.group]);
    await writeFile(file, original);
    n++;
    const failed = Number(/# fail (\d+)/.exec(r.stdout)?.[1] ?? 0);
    const ok = r.status !== 0;
    if (!ok) survived++;
    console.log(`${ok ? "caught  " : "SURVIVED"}  ${String(failed).padStart(3)} failing  [${m.group}] ${m.name}`);
  }
  console.log(`\n${n} mutants run, ${survived} survived or were malformed`);
  process.exitCode = survived ? 1 : 0;
} finally { await rm(scratch, { recursive: true, force: true }); }
