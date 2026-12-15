// Mutation check for the guard (run by hand: `node tests/auth/mutation-check.mjs`). It copies netlify/lib/auth and tests/auth to a scratch folder, breaks ONE guard
// step at a time, runs the guard tests there and requires at least one failure. A mutant that survives exits 1. The repo files are never touched.
import { cp, mkdtemp, readFile, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CORE = "netlify/lib/auth/guard-core.mjs", DEV = "netlify/lib/auth/dev-override.mjs", FLOWS = "site/app/js/auth/flows.js", INDEX = "site/app/js/auth/index.js", CONFIG = "site/app/js/auth/config.js";
const M = (name, file, find, replace) => ({ name, file, find, replace });
export const MUTATIONS = [
  M("A54: Sec-Fetch-Site ignored", CORE, "const fetchSiteOk = (req) => {", "const fetchSiteOk = (req) => { return true;"),
  M("A54: none allowed on POST", CORE, 'v === "none" && SAFE.has(req.method)', 'v === "none"'),
  M("A54: cross-site allowed", CORE, 'return v === "same-origin" ||', 'return v === "same-origin" || v === "cross-site" ||'),
  M("A16: Origin rule ignored", CORE, "const originOk = (req) => {", "const originOk = (req) => { return true;"),
  M("A16: missing Origin allowed on writes", CORE, ": SAFE.has(req.method);\n  };\n  // A54", ": true;\n  };\n  // A54"),
  M("A46: host check removed", CORE, "env.CONSOLE_ENABLED === \"true\" && own.includes(host)", "env.CONSOLE_ENABLED === \"true\""),
  M("A20: kill switch removed", CORE, "env.CONSOLE_ENABLED === \"true\" && own.includes(host)", "own.includes(host)"),
  M("A46: public console config gate removed", CORE, "if (isConsole && !consoleOpen(req)) return NOT_FOUND();\n        return requestOk", "return requestOk"),
  M("A1: token regex accepts anything", CORE, "/^Bearer ([A-Za-z0-9._~+/=-]{10,4096})$/", "/^Bearer ([A-Za-z0-9._~+/=-]{1,4096})$/"),
  M("claims: iss unchecked", CORE, "|| c.iss !== `${url}/auth/v1`", ""),
  M("claims: aud unchecked", CORE, '|| c.aud !== "authenticated"', ""),
  M("claims: role unchecked", CORE, 'c.role !== "authenticated" ||', ""),
  M("claims: is_anonymous unchecked", CORE, "|| c.is_anonymous === true", ""),
  M("claims: exp unchecked", CORE, "|| !(c.exp > now())", ""),
  M("claims: sub unchecked", CORE, "!c?.sub ||", ""),
  M("A49: aal2 never required", CORE, 'if (isConsole && c.aal !== "aal2") return FORBIDDEN("mfa_required");', ""),
  { name: "A49: aal2 checked after the role", file: CORE, custom: (src) => src.replace('if (isConsole && c.aal !== "aal2") return FORBIDDEN("mfa_required"); // A49: before the role is read\n', "")
    .replace("return FORBIDDEN();\n\n        if (isConsole) {\n          const ids", 'return FORBIDDEN();\n        if (isConsole && c.aal !== "aal2") return FORBIDDEN("mfa_required");\n        if (isConsole) {\n          const ids') },
  M("A25: role never checked", CORE, "!allowedRoles.includes(profile?.role)", "false"),
  M("A25: profile read without the caller's token", CORE, 'const db = mk(url, publishableKey, jwt);', 'const db = mk(url, publishableKey);'),
  M("A25: profile lookup error ignored", CORE, "profileError || ", ""),
  M("A33: allow-list skipped", CORE, "if (!ids.has(String(userId).toLowerCase())) return FORBIDDEN();", ""),
  M("A33: UUID filter dropped", CORE, ".filter((x) => UUID.test(x))", ""),
  M("A33: case-insensitive match dropped", CORE, ".map((x) => x.trim().toLowerCase())", ".map((x) => x.trim())"),
  M("A33: log line removed", CORE, 'if (ids.size === 0) log("console allow-list empty or invalid");', ""),
  M("A53: oauth never refused", CORE, '|| list.some((e) => e?.method === "oauth")', ""),
  M("A53: oauth refused only when newest", CORE, 'list.some((e) => e?.method === "oauth")', 'latest(list, ["oauth"]) > pw'),
  M("A53: password entry not required", CORE, "if (pw === 0 ||", "if ("),
  M("A3/A7: 12 h limit removed", CORE, 'if (now() - pw > MAX_SESSION_AGE_S) return FORBIDDEN("session_too_old");', ""),
  M("A3/A7: 12 h measured from newest of any method", CORE, "const pw = latest(list, [\"password\"]);", "const pw = latest(list, [\"password\", \"totp\"]);"),
  M("A24: liveness RPC skipped", CORE, "if (liveError || live !== true) return UNAUTHORIZED();", ""),
  M("A24: liveness error ignored", CORE, "liveError || live !== true", "live === false"),
  M("A8: fresh TOTP not required", CORE, 'if (now() - latest(list, ["totp"]) > FRESH_TOTP_S) return FORBIDDEN("fresh_mfa_required");', ""),
  M("A8: fresh TOTP window 1 hour", CORE, "export const FRESH_TOTP_S = 5 * 60;", "export const FRESH_TOTP_S = 3600;"),
  M("A9: getUser skipped on Approve", CORE, "if (uErr || u?.user?.id !== userId) return UNAUTHORIZED();", ""),
  M("A9: getUser id not compared", CORE, "uErr || u?.user?.id !== userId", "uErr"),
  M("A9: getUser on every console request", CORE, "if (approve) {\n            if (now()", "if (true) {\n            if (approve && now()"),
  M("approve flag lost", CORE, "approve: opts?.approve === true", "approve: false"),
  M("G1: guard mark not registered", CORE, "GUARDED.add(fn); return fn;", "return fn;"),
  M("G1: approve missing from the mark", CORE, 'mark(guarded, { kind: isConsole ? "console" : "user", approve });', 'mark(guarded, { kind: isConsole ? "console" : "user", approve: false });'),
  M("A51a: HMAC keyed with the hex text", CORE, 'createHmac("sha256", Buffer.from(secret, "hex"))', 'createHmac("sha256", secret)'),
  M("A51a: hook secret regex loosened", CORE, "/^[0-9a-fA-F]{64}$/", "/^[0-9a-fA-F]{32,}$/"),
  M("A51: hook skew unchecked", CORE, "Math.abs(now() - ts) > HOOK_MAX_SKEW_S ||", ""),
  M("A51: hook signature unchecked", CORE, "if (!timingSafeEqual(want, Buffer.from(sig, \"hex\"))) return UNAUTHORIZED();", ""),
  M("A50: no-store missing", CORE, '"cache-control": "no-store", ', ""),
  M("A50: nosniff missing", CORE, '"x-content-type-options": "nosniff", ', ""),
  M("A50: noindex missing", CORE, ', "x-robots-tag": "noindex"', ""),
  M("P1-1: publishable key pattern not enforced", CORE, "!PUBLISHABLE_KEY_RE.test(String(publishableKey ?? \"\"))", "!publishableKey"),
  M("P1-1/V4: only the sb_secret_ prefix refused", CORE, "!PUBLISHABLE_KEY_RE.test(String(publishableKey ?? \"\"))", "String(publishableKey ?? \"\").startsWith(\"sb_secret_\")"),
  M("P1-1: key pattern loosened to any sb_ key", CORE, "/^sb_publishable_[A-Za-z0-9_-]+$/", "/^sb_[A-Za-z0-9_-]+$/"),
  M("P1-2: a user with no profile row passes requireUser", CORE, "!allowedRoles.includes(profile?.role)", "!(allowedRoles.includes(profile?.role) || profile?.role === undefined)"),
  M("ADR 0003: guard reads SUPABASE_URL directly", CORE, "const url = supabaseUrl(), publishableKey", "const url = env.SUPABASE_URL, publishableKey"),
  M("ADR 0003: http allowed outside dev", DEV, 'if (env.CONTEXT !== "dev") { once("SUPABASE_URL", "http outside dev"); return undefined; }', ""),
  M("ADR 0003: non-loopback http allowed in dev", DEV, 'if (!loopback(u)) { once("SUPABASE_URL", "not loopback"); return undefined; }', ""),
  M("ADR 0003: devBaseUrl without the CONTEXT gate", DEV, 'if (env.CONTEXT !== "dev") { once(name, "not dev"); return undefined; }', ""),
  M("ADR 0003: devBaseUrl without the loopback gate", DEV, 'if (!loopback(u)) { once(name, "not loopback"); return undefined; }', ""),
  M("ADR 0003: devBaseUrl accepts other names", DEV, 'if (!DEV_NAMES.includes(name)) throw new TypeError("devBaseUrl: unknown override name");', ""),
  M("ADR 0006 P2: DEV_GOOGLE_PLACES_URL not in the allow-list", DEV, '"DEV_GITHUB_API_URL", "DEV_GOOGLE_PLACES_URL", "DEV_ONESIGNAL_URL"]', '"DEV_GITHUB_API_URL", "DEV_ONESIGNAL_URL"]'),
  M("ADR 0007 N2: DEV_ONESIGNAL_URL not in the allow-list", DEV, '"DEV_GOOGLE_PLACES_URL", "DEV_ONESIGNAL_URL"]', '"DEV_GOOGLE_PLACES_URL"]'),
  M("ADR 0003: loopback by prefix, not exact", DEV, "LOOPBACK.has(u.hostname) &&", "(u.hostname.startsWith(\"127.0.0.1\") || u.hostname.startsWith(\"localhost\")) &&"),
  M("ADR 0003: devBaseUrl logs the value", DEV, 'log(`${name} ignored: ${reason}`)', 'log(`${name} ignored: ${reason} ${env[name]}`)'),
  // browser module (tests/auth/browser.test.mjs)
  { ...M("ADR 0008: signOut never clears hl.tim. keys", FLOWS, "  clearTimKeys(storage); // first,", "  // first,"), browser: true },
  { ...M("ADR 0008: abandonRecovery never clears hl.tim. keys", FLOWS, "  clearTimKeys(storage);\n  try { await supabase.auth.signOut({ scope: \"local\" })", "  try { await supabase.auth.signOut({ scope: \"local\" })"), browser: true },
  { ...M("ADR 0008: SIGNED_OUT event never clears hl.tim. keys", INDEX, "flows.clearTimKeys(storage); runCleanups();", "runCleanups();"), browser: true },
  { ...M("ADR 0008: clearTimKeys matches any key containing tim", FLOWS, "k.startsWith(TIM_PREFIX)", 'k.includes("tim")'), browser: true },
  { ...M("ADR 0008: clearTimKeys removes while indexing (skips keys)", FLOWS, "for (const k of found) storage.removeItem(k);", "for (let i = 0; i < storage.length; i += 1) { const k = storage.key(i); if (k.startsWith(TIM_PREFIX)) storage.removeItem(k); }"), browser: true },
  { ...M("ADR 0008: askTimEnabled not type-checked", CONFIG, 'typeof cfg.askTimEnabled !== "boolean"', "false"), browser: true },
  { ...M("ADR 0008: askTimEnabled not exposed", CONFIG, "askTimEnabled: cfg.askTimEnabled === true", "askTimEnabled: false"), browser: true },
  { ...M("ADR 0008: any extra key accepted", CONFIG, '.filter((k) => k !== "askTimEnabled")', '.filter((k) => k === "publishableKey" || k === "supabaseUrl")'), browser: true },
  { ...M("recovery: sweep never signs out", FLOWS, 'if (!flagged || pathname === resetPath) return', 'return { status: "nothing_to_do" }; if (!flagged || pathname === resetPath) return'), browser: true },
  { ...M("recovery: sweep signs out on the reset page too", FLOWS, "if (!flagged || pathname === resetPath) return", "if (!flagged) return"), browser: true },
  { ...M("recovery: sweep signs out without the flag", FLOWS, "if (!flagged || pathname === resetPath) return", "if (pathname === resetPath) return"), browser: true },
  { ...M("recovery: flag set before the link is verified", FLOWS, '  if (error) return { status: "link_expired" };\n  try { storage?.setItem', '  try { storage?.setItem(RECOVERY_KEY, "1"); } catch {}\n  if (error) return { status: "link_expired" };\n  try { storage?.setItem'), browser: true },
  { ...M("recovery: flag kept after the password is saved", FLOWS, "try { storage?.removeItem(RECOVERY_KEY); } catch { /* nothing */ }\n  if (signOutOthers)", "if (signOutOthers)"), browser: true },
  { ...M("recovery: flag kept after abandon", FLOWS, "export async function abandonRecovery({ supabase, storage }) {\n  try { storage?.removeItem(RECOVERY_KEY); } catch { /* nothing */ }", "export async function abandonRecovery({ supabase, storage }) {"), browser: true },
  { ...M("signIn: rate_limited for any error", FLOWS, "error?.status === 429", "error"), browser: true },
  { ...M("signIn: 429 not told apart", FLOWS, 'if (error?.status === 429) return { status: "rate_limited", message: RATE_LIMITED_MESSAGE };', ""), browser: true },
  { ...M("signIn: provider message leaks", FLOWS, 'return error ? { status: "failed", message: GENERIC_SIGN_IN_ERROR } : { status: "signed_in" };\n}\n\n// "Send', 'return error ? { status: "failed", message: error.message } : { status: "signed_in" };\n}\n\n// "Send'), browser: true },
  { ...M("resend: provider error surfaces", FLOWS, 'options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } });\n  return error ? { status: "failed" } : { status: "sent" }', 'options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } });\n  return error ? { status: "failed", message: error.message } : { status: "sent" }'), browser: true },
  { ...M("resend: no redirect", FLOWS, 'auth.resend({ type: "signup", email: e, options: { emailRedirectTo: `${origin}${CALLBACK_PATH}` } })', 'auth.resend({ type: "signup", email: e })'), browser: true },
  { ...M("hasStoredSession: always true", INDEX, "if (!st || !key || typeof st.key", "return true; if (!st || !key || typeof st.key"), browser: true },
  { ...M("hasStoredSession: reads the value", INDEX, "if (st.key(i) === key) return true;", "if (st.getItem(key) !== null) return true;"), browser: true },
  { ...M("hasStoredSession: any sb- key counts", INDEX, "if (st.key(i) === key) return true;", 'if (String(st.key(i)).startsWith("sb-")) return true;'), browser: true },
  { ...M("hasStoredSession: wrong key name", INDEX, "const st = supabase.auth.storage, key = supabase.auth.storageKey;", 'const st = supabase.auth.storage, key = "sb-auth-token";'), browser: true },
  { ...M("config: a 404 is not told apart", CONFIG, 'if (res.status === 404) throw new Error("config_unavailable");', ""), browser: true },
  { ...M("config: every failure is config_unavailable", CONFIG, 'if (!res.ok) throw new Error("config_failed");', 'if (!res.ok) throw new Error("config_unavailable");'), browser: true },
  { ...M("config: a network failure is config_unavailable", CONFIG, 'catch { throw new Error("config_failed"); }', 'catch { throw new Error("config_unavailable"); }'), browser: true },
  { ...M("config: any non-ok status is config_unavailable", CONFIG, "res.status === 404", "!res.ok"), browser: true },
];
const TESTS = ["guard.test.mjs", "guard-extra.test.mjs", "real-supabase-js.test.mjs", "guard-static.test.mjs", "guard-runtime.test.mjs"].map((f) => `tests/auth/${f}`);
const only = process.argv[2];
const scratch = await mkdtemp(path.join(tmpdir(), "hl-mut-"));
try {
  for (const d of ["netlify/lib", "tests/auth", "site/app/js/auth"]) await cp(path.join(ROOT, d), path.join(scratch, d), { recursive: true });
  await cp(path.join(ROOT, "package.json"), path.join(scratch, "package.json"));
  await symlink(path.join(ROOT, "node_modules"), path.join(scratch, "node_modules"), "dir");
  await cp(path.join(ROOT, "netlify/functions"), path.join(scratch, "netlify/functions"), { recursive: true });
  const run = (tests = TESTS) => spawnSync(process.execPath, ["--test", "--experimental-test-module-mocks", ...tests], { cwd: scratch, encoding: "utf8" });
  const BROWSER = ["tests/auth/browser.test.mjs"];
  const base = run([...TESTS, ...BROWSER]);
  if (base.status !== 0) { console.error("the unmutated copy fails; fix the tests first"); process.exit(2); }
  let survived = 0, n = 0;
  for (const m of MUTATIONS) {
    if (only && !m.name.includes(only)) continue;
    const file = path.join(scratch, m.file);
    const original = await readFile(file, "utf8");
    let mutated;
    if (m.custom) mutated = m.custom(original);
    else { if (original.split(m.find).length !== 2) { console.log(`BAD MUTATION (find text not unique or missing): ${m.name}`); survived++; continue; } mutated = original.replace(m.find, () => m.replace); }
    if (mutated === original) { console.log(`BAD MUTATION (no change): ${m.name}`); survived++; continue; }
    await writeFile(file, mutated);
    const r = run(m.browser ? BROWSER : TESTS);
    await writeFile(file, original);
    n++;
    const failed = Number(/# fail (\d+)/.exec(r.stdout)?.[1] ?? 0);
    const ok = r.status !== 0;
    if (!ok) survived++;
    console.log(`${ok ? "caught  " : "SURVIVED"}  ${String(failed).padStart(2)} failing  ${m.name}`);
  }
  console.log(`\n${n} mutants run, ${survived} survived or were malformed`);
  process.exitCode = survived ? 1 : 0;
} finally { await rm(scratch, { recursive: true, force: true }); }
