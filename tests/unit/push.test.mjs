// The OneSignal wrapper with a fake SDK (ADR 0007 section 5, security review NT-SEC-1, NT-SEC-6, NT-SEC-7, NT-SEC-10).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createPush, retireOneSignalWorker, WORKER_PATH, WORKER_SCOPE, MARKER_KEY, LINKED_KEY, SDK_URL } from "../../site/app/js/core/push.mjs";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ME = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const mem = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
function fakeSdk(win, { grant = "granted", externalId = "" } = {}) {
  const log = [];
  const sdk = {
    log, User: { externalId, addEventListener: (n) => log.push(`listen:${n}`), PushSubscription: { optIn: async () => { log.push("optIn"); } } },
    init: async (o) => { log.push("init"); sdk.initOptions = o; },
    login: async (id, token) => { log.push(`login:${id}:${token}`); sdk.User.externalId = id; },
    logout: async () => { log.push("logout"); sdk.User.externalId = ""; },
    updateUserJwt: async () => {},
    Notifications: { requestPermission: () => { log.push("request"); win.Notification.permission = grant; return Promise.resolve(grant === "granted"); } },
  };
  return sdk;
}
function make({ appId = APP, perm = "default", pathname = "/app/account/", sdkOpts, token = async () => "jwt-1" } = {}) {
  const storage = mem(); const win = { Notification: { permission: perm }, PushManager: {}, navigator: { serviceWorker: {} }, location: { pathname }, matchMedia: () => ({ matches: false }) };
  const sdk = fakeSdk(win, sdkOpts); let loads = 0;
  const push = createPush({ appId, storage, win, ua: "Android", loadSdk: async () => { loads += 1; return sdk; }, fetchToken: token });
  return { push, sdk, storage, win, loads: () => loads };
}

test("init uses Custom Code settings: worker path and scope, no auto prompt, no welcome message, no bell", async () => {
  const t = make(); await t.push.ready();
  const o = t.sdk.initOptions;
  assert.equal(o.appId, APP); assert.equal(o.serviceWorkerPath, WORKER_PATH); assert.deepEqual(o.serviceWorkerParam, { scope: WORKER_SCOPE });
  assert.equal(WORKER_PATH, "push/onesignal/OneSignalSDKWorker.js"); assert.equal(WORKER_SCOPE, "/push/onesignal/");
  assert.equal(o.promptOptions.slidedown.prompts[0].autoPrompt, false); assert.equal(o.welcomeNotification.disable, true); assert.equal("notifyButton" in o, false);
  await t.push.ready(); assert.equal(t.loads(), 1); // one init
});
test("kill switch (no app ID): the SDK loader is never called", async () => {
  const t = make({ appId: null });
  await assert.rejects(t.push.ready()); assert.equal(t.loads(), 0);
  assert.equal(await t.push.turnOn(ME), "link_failed"); assert.equal(t.loads(), 0);
});
test("never loads on the sign-in, sign-up, reset and join pages", async () => {
  for (const p of ["/app/login/", "/app/signup/", "/app/forgot/", "/app/reset/", "/app/auth/callback/", "/app/join/", "/app/start/", "/app/tim/"]) {
    const t = make({ pathname: p }); await assert.rejects(t.push.ready(), /not_here/); assert.equal(t.loads(), 0, p);
  }
});
test("the tap asks for permission before any other await, when the SDK is already initialised", async () => {
  const t = make(); await t.push.ready();
  const p = t.push.turnOn(ME);
  assert.ok(t.sdk.log.includes("request"), "requestPermission ran synchronously inside the call"); // nothing awaited yet
  assert.equal(await p, "on");
  const order = t.sdk.log.filter((x) => x === "request" || x.startsWith("login"));
  assert.deepEqual(order, ["request", `login:${ME}:jwt-1`]);
});
test("allowed: logs in with the user id and the token, then sets both markers; the token is never stored", async () => {
  const t = make(); await t.push.ready(); await t.push.turnOn(ME);
  assert.equal(t.storage.getItem(MARKER_KEY), ME); assert.equal(t.storage.getItem(LINKED_KEY), "1");
  assert.ok(![...t.storage.m.values()].some((v) => String(v).includes("jwt-1")));
  assert.equal(LINKED_KEY, "hl.push.linked"); assert.equal(t.storage.getItem(LINKED_KEY).includes(ME), false);
});
test("denied, closed with no answer, and token failure", async () => {
  const d = make({ sdkOpts: { grant: "denied" } }); await d.push.ready(); assert.equal(await d.push.turnOn(ME), "denied"); assert.equal(d.storage.getItem(MARKER_KEY), null);
  const l = make({ sdkOpts: { grant: "default" } }); await l.push.ready(); assert.equal(await l.push.turnOn(ME), "later");
  const f = make({ token: async () => { throw new Error("token_503"); } }); await f.push.ready();
  assert.equal(await f.push.turnOn(ME), "link_failed"); assert.equal(f.storage.getItem(LINKED_KEY), null); assert.ok(!f.sdk.log.some((x) => x.startsWith("login")));
});
test("already allowed: no new system prompt, it only links", async () => {
  const t = make({ perm: "granted" }); await t.push.ready();
  assert.equal(await t.push.turnOn(ME), "on"); assert.ok(!t.sdk.log.includes("request"));
});
test("turn off: logout, then the device marker clears; permission stays", async () => {
  const t = make(); await t.push.ready(); await t.push.turnOn(ME);
  await t.push.turnOff();
  assert.ok(t.sdk.log.includes("logout")); assert.equal(t.storage.getItem(LINKED_KEY), null); assert.equal(t.storage.getItem(MARKER_KEY), null); assert.equal(t.win.Notification.permission, "granted");
});
test("sign-out: loads the SDK if needed, calls logout, clears the marker only after logout resolves; a failed logout leaves the marker", async () => {
  const t = make({ perm: "granted" }); t.storage.setItem(LINKED_KEY, "1"); t.storage.setItem(MARKER_KEY, ME);
  await t.push.signOutCleanup();
  assert.ok(t.sdk.log.includes("logout")); assert.equal(t.storage.getItem(LINKED_KEY), null); assert.equal(t.storage.getItem(MARKER_KEY), null);
  const bad = make({ perm: "granted" }); bad.storage.setItem(LINKED_KEY, "1"); bad.sdk.logout = async () => { throw new Error("offline"); };
  await bad.push.signOutCleanup(); assert.equal(bad.storage.getItem(LINKED_KEY), "1");
  const none = make(); await none.push.signOutCleanup(); assert.equal(none.loads(), 0); // nothing linked: the SDK is not even loaded
});
test("boot check: linked with nobody signed in, or a person who is not opted in, is logged out before any login", async () => {
  const a = make({ perm: "granted" }); a.storage.setItem(LINKED_KEY, "1");
  assert.equal(await a.push.reconcile(""), "logged_out"); assert.ok(!a.sdk.log.some((x) => x.startsWith("login"))); assert.equal(a.storage.getItem(LINKED_KEY), null);
  const b = make({ perm: "granted" }); b.storage.setItem(LINKED_KEY, "1"); b.storage.setItem(MARKER_KEY, OTHER);
  assert.equal(await b.push.reconcile(ME), "logged_out");
});
test("boot check: an opted-in person whose SDK External ID differs is logged out, then logged in", async () => {
  const t = make({ perm: "granted", sdkOpts: { externalId: OTHER } }); t.storage.setItem(LINKED_KEY, "1"); t.storage.setItem(MARKER_KEY, ME);
  assert.equal(await t.push.reconcile(ME), "relinked");
  const seq = t.sdk.log.filter((x) => x === "logout" || x.startsWith("login")); assert.deepEqual(seq, ["logout", `login:${ME}:jwt-1`]);
  const ok = make({ perm: "granted", sdkOpts: { externalId: ME } }); ok.storage.setItem(LINKED_KEY, "1"); ok.storage.setItem(MARKER_KEY, ME);
  assert.equal(await ok.push.reconcile(ME), "ok"); assert.ok(!ok.sdk.log.some((x) => x.startsWith("login")));
  const idle = make(); assert.equal(await idle.push.reconcile(ME), "idle"); assert.equal(idle.loads(), 0); // never opted in: no SDK
});
test("SIGNED_IN links once per page, only for an opted-in device", async () => {
  const t = make({ perm: "granted" }); t.storage.setItem(MARKER_KEY, ME);
  await t.push.onSignedIn(ME); await t.push.onSignedIn(ME);
  assert.equal(t.sdk.log.filter((x) => x.startsWith("login")).length, 1);
  const n = make({ perm: "granted" }); await n.push.onSignedIn(ME); assert.equal(n.loads(), 0);
});

// ---- static rules from the security review
const root = path.resolve(import.meta.dirname, "../..");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
test("only js/core/push.mjs names the OneSignal CDN under site/app/js (NT-SEC-1 b, NT-SEC-11)", () => {
  const hits = walk(path.join(root, "site/app/js")).filter((f) => /\.(m?js)$/.test(f) && fs.readFileSync(f, "utf8").includes("cdn.onesignal.com"));
  assert.deepEqual(hits.map((f) => path.relative(root, f)), ["site/app/js/core/push.mjs"]);
  assert.equal(SDK_URL, "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js");
  const src = fs.readFileSync(path.join(root, "site/app/js/core/push.mjs"), "utf8");
  assert.equal((src.match(/createElement\("script"\)/g) ?? []).length, 1);
});
test("the OneSignal worker file is exactly one importScripts line (NT-SEC-2 a), and nothing else lives in site/push", () => {
  const files = walk(path.join(root, "site/push")).map((f) => path.relative(root, f));
  assert.deepEqual(files, ["site/push/onesignal/OneSignalSDKWorker.js"]);
  assert.equal(fs.readFileSync(path.join(root, files[0]), "utf8"), 'importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");\n');
});
test("the service worker precaches every new file and is on 2.4.0; no new file is missing from disk", () => {
  const sw = fs.readFileSync(path.join(root, "site/app/sw.js"), "utf8");
  assert.match(sw, /const VERSION = "2\.4\.0"/);
  const list = [...sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];", sw.indexOf("const PRECACHE"))).matchAll(/"(\/app\/[^"]+)"/g)].map((m) => m[1]);
  for (const f of ["/app/css/notify.css", "/app/js/core/push.mjs", "/app/js/lib/push-model.mjs", "/app/js/lib/notify-api.mjs", "/app/js/lib/notify-copy.mjs", "/app/js/lib/notify-prefs.mjs", "/app/js/components/notify-section.mjs", "/app/js/components/notify-card.mjs", "/app/js/components/install-help.mjs", "/app/js/data/notify-prefs.mjs"]) assert.ok(list.includes(f), f);
  for (const f of list.filter((f) => !f.endsWith("/"))) assert.ok(fs.existsSync(path.join(root, "site", f)), `${f} is precached but missing`);
  assert.ok(!sw.includes("onesignal"), "the worker for /app/ never imports OneSignal (no combined-worker fallback)");
});
test("no inline style in the new components", () => {
  for (const f of ["components/notify-section.mjs", "components/notify-card.mjs", "components/install-help.mjs", "lib/notify-api.mjs", "core/push.mjs"]) {
    const src = fs.readFileSync(path.join(root, "site/app/js", f), "utf8");
    assert.doesNotMatch(src, /\.style\b|"style"|style=|cssText/, f);
  }
});

test("N9-1 and N9-2: the no-SDK pages are refused with or without the trailing slash, in any case", async () => {
  for (const p of ["/app/login", "/app/signup", "/app/forgot", "/app/reset", "/app/join", "/app/start", "/app/start/", "/app/LOGIN", "/app/auth", "/app/tim/", "/app/tim", "/APP/TIM/", "/app/Tim"]) {
    const t = make({ pathname: p }); assert.equal(t.push.onThisPath(), false, p);
    await assert.rejects(t.push.ready(), /not_here/); assert.equal(t.loads(), 0, p);
  }
  for (const p of ["/app/account/", "/app/account", "/app/", "/app/jobs/abc", "/app/starting/", "/app/timer/", "/app/tim-x/"]) assert.equal(make({ pathname: p }).push.onThisPath(), true, p);
});
test("N9-5: the device marker is written BEFORE login(); a login that rejects still leaves it; a token failure does not", async () => {
  const t = make(); await t.push.ready();
  let seen = null; t.sdk.login = async () => { seen = t.storage.getItem(LINKED_KEY); throw new Error("login_failed"); };
  assert.equal(await t.push.turnOn(ME), "link_failed");
  assert.equal(seen, "1"); assert.equal(t.storage.getItem(LINKED_KEY), "1"); assert.equal(t.storage.getItem(MARKER_KEY), null);
  // the next person's boot logs the device out
  assert.equal(await t.push.reconcile(""), "logged_out"); assert.ok(t.sdk.log.includes("logout")); assert.equal(t.storage.getItem(LINKED_KEY), null);
  const f = make({ token: async () => { throw new Error("token_503"); } }); await f.push.ready();
  assert.equal(await f.push.turnOn(ME), "link_failed"); assert.equal(f.storage.getItem(LINKED_KEY), null);
});
test("N9-7: an SDK that does not expose User.externalId is handled: fail-safe relink, flagged for the device run", async () => {
  const t = make({ perm: "granted" }); t.storage.setItem(LINKED_KEY, "1"); t.storage.setItem(MARKER_KEY, ME);
  assert.equal(t.push.externalIdSeen, null);
  delete t.sdk.User.externalId; // v16 build without the property
  assert.equal(await t.push.reconcile(ME), "relinked");
  assert.equal(t.push.externalIdSeen, false);
  assert.deepEqual(t.sdk.log.filter((x) => x === "logout" || x.startsWith("login")), ["logout", `login:${ME}:jwt-1`]);
  const ok = make({ perm: "granted", sdkOpts: { externalId: ME } }); ok.storage.setItem(LINKED_KEY, "1"); ok.storage.setItem(MARKER_KEY, ME);
  await ok.push.reconcile(ME); assert.equal(ok.push.externalIdSeen, true);
  const none = make({ perm: "granted" }); none.sdk.User = undefined; none.sdk.login = async (id) => { none.sdk.log.push(`login:${id}`); }; none.sdk.logout = async () => { none.sdk.log.push("logout"); }; none.storage.setItem(LINKED_KEY, "1"); none.storage.setItem(MARKER_KEY, ME);
  assert.equal(await none.push.reconcile(ME), "relinked"); // no User object at all: still no throw
});
test("N9-6: retireOneSignalWorker unregisters only the exact /push/onesignal/ scope, never /app/", async () => {
  const O = "https://hearthlist.example";
  const mk = (scope) => { const r = { scope, gone: false, unregister: async () => { r.gone = true; return true; } }; return r; };
  const app = mk(`${O}/app/`), one = mk(`${O}/push/onesignal/`), other = mk(`${O}/push/`), sub = mk(`${O}/push/onesignal/x/`);
  const serviceWorker = { getRegistrations: async () => [app, one, other, sub] };
  assert.equal(await retireOneSignalWorker({ serviceWorker, origin: O }), 1);
  assert.deepEqual([app.gone, one.gone, other.gone, sub.gone], [false, true, false, false]);
  assert.equal(await retireOneSignalWorker({ serviceWorker: { getRegistrations: async () => [app] }, origin: O }), 0); // none to remove
  assert.equal(await retireOneSignalWorker({ serviceWorker: { getRegistrations: async () => { throw new Error("x"); } }, origin: O }), 0); // never throws
  assert.equal(await retireOneSignalWorker({ serviceWorker: undefined, origin: O }), 0);
});
test("N9-6: it is wired only to a successful answer with onesignalAppId null, and never loads the SDK", () => {
  const cfg = fs.readFileSync("site/app/js/core/config.mjs", "utf8"), boot = fs.readFileSync("site/app/js/core/boot.mjs", "utf8");
  assert.match(cfg, /serverSaysOff = json\.onesignalAppId === null/);
  assert.match(boot, /if \(onesignalSwitchedOff\(\)\) retireOneSignalWorker\(\)/);
  const push = fs.readFileSync("site/app/js/core/push.mjs", "utf8");
  assert.ok(!/unregister\(\)[^]*sw\.js/.test(push.split("retireOneSignalWorker")[1].split("// ----")[0]));
});

// ---- N10: diagnostic codes and token backoff
import { mock } from "node:test";
import { TOKEN_BACKOFF_MS, LISTENER_MAX, codeOf } from "../../site/app/js/core/push.mjs";

test("turnOnDetailed names the failing step with a safe code; turnOn keeps returning the word", async () => {
  const noSdk = (loadSdk) => createPush({ appId: APP, storage: mem(), win: make().win, ua: "Android", loadSdk, fetchToken: async () => "jwt" });
  const cases = [
    [noSdk(async () => { throw new Error("sdk_timeout"); }), "sdk_timeout"],
    [noSdk(async () => { throw new Error("secret user 1111 detail"); }), "sdk_load_failed"],
    [noSdk(async () => ({ init: async () => { throw new Error("boom " + ME); } })), "sdk_init_failed"],
  ];
  for (const [p, code] of cases) { const r = await p.turnOnDetailed(ME); assert.deepEqual(r, { result: "link_failed", code }); }
  const tok = make({ perm: "granted", token: async () => { throw new Error("token_500"); } });
  assert.deepEqual(await tok.push.turnOnDetailed(ME), { result: "link_failed", code: "token_500" });
  const leak = make({ perm: "granted", token: async () => { throw new Error(`Bearer abc ${ME}`); } });
  assert.deepEqual(await leak.push.turnOnDetailed(ME), { result: "link_failed", code: "unknown" });
  const login = make({ perm: "granted" }); login.sdk.login = async () => { throw new Error("jwt " + ME); };
  assert.deepEqual(await login.push.turnOnDetailed(ME), { result: "link_failed", code: "login_failed" });
  assert.deepEqual(await make({ appId: null }).push.turnOnDetailed(ME), { result: "link_failed", code: "not_live" });
  assert.deepEqual(await make({ pathname: "/app/login/" }).push.turnOnDetailed(ME), { result: "link_failed", code: "not_here" });
  assert.equal(await make({ perm: "granted" }).push.turnOn(ME), "on");
  assert.equal(codeOf(new Error("not_signed_in")), "not_signed_in"); assert.equal(codeOf("x"), "unknown");
});

test("token requests: one in flight, 30 s wait after a failure, one tap bypass per wait", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  try {
    let calls = 0, fail = true, release;
    const t = make({ perm: "granted", token: () => { calls += 1; return new Promise((res, rej) => { release = () => (fail ? rej(new Error("token_500")) : res("jwt")); }); } });
    const a = t.push.link(ME), b = t.push.link(ME); // two at once share one request
    await new Promise((r) => setImmediate(r)); assert.equal(calls, 1);
    release(); await assert.rejects(a); await assert.rejects(b); assert.equal(calls, 1);
    await assert.rejects(t.push.link(ME), /token_wait/); assert.equal(calls, 1);          // inside the 30 s: no request
    mock.timers.tick(TOKEN_BACKOFF_MS - 1); await assert.rejects(t.push.link(ME), /token_wait/); assert.equal(calls, 1);
    const tap = t.push.link(ME, { tap: true }); await new Promise((r) => setImmediate(r)); assert.equal(calls, 2); // a tap skips the wait
    release(); await assert.rejects(tap);
    await assert.rejects(t.push.link(ME), /token_wait/); assert.equal(calls, 2);          // new wait, still no request
    mock.timers.tick(TOKEN_BACKOFF_MS); fail = false;
    const ok = t.push.link(ME); await new Promise((r) => setImmediate(r)); assert.equal(calls, 3); release(); await ok;
  } finally { mock.timers.reset(); }
});

test("userJwtInvalidated listener refreshes at most 3 times per page lifetime, then waits for a tap", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  try {
    let calls = 0, updates = 0, handler;
    const t = make({ perm: "granted", token: async () => { calls += 1; return "jwt"; } });
    t.sdk.User.addEventListener = (n, fn) => { if (n === "userJwtInvalidated") handler = fn; };
    t.sdk.updateUserJwt = async () => { updates += 1; };
    await t.push.link(ME, { tap: true }); const base = calls;
    for (let i = 0; i < 10; i += 1) await handler({ externalId: ME });
    assert.equal(calls - base, LISTENER_MAX); assert.equal(updates, LISTENER_MAX);
    await t.push.turnOnDetailed(ME); const afterTap = calls;      // the tap resets the count (and links once)
    for (let i = 0; i < 10; i += 1) await handler({ externalId: ME });
    assert.equal(calls - afterTap, LISTENER_MAX);
    // failures also count and respect the 30 s wait
    const f = make({ perm: "granted", token: async () => { calls += 1; throw new Error("token_503"); } });
    f.sdk.User.addEventListener = (n, fn) => { if (n === "userJwtInvalidated") handler = fn; };
    await f.push.ready(); await f.push.turnOnDetailed(ME); const c0 = calls;
    for (let i = 0; i < 10; i += 1) await handler({ externalId: ME });
    assert.equal(calls, c0); // inside the wait: no request at all
  } finally { mock.timers.reset(); }
});

// ---- N11 (v2.3.2): a failed init() is never repeated on the same page
import { loadSdkFromCdn } from "../../site/app/js/core/push.mjs";

function failingInit(message) {
  const win = make().win; let loads = 0, inits = 0;
  const OneSignal = { init: async () => { inits += 1; throw new Error(message); } };
  const push = createPush({ appId: APP, storage: mem(), win, ua: "Android", loadSdk: async () => { loads += 1; return OneSignal; }, fetchToken: async () => "jwt" });
  return { push, loads: () => loads, inits: () => inits };
}
test("after a failed init(), a retry does not call init() or loadSdk again and rejects with the same code", async () => {
  const t = failingInit("boom " + ME);
  assert.deepEqual(await t.push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_init_failed" });
  assert.deepEqual(await t.push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_init_failed" });
  await assert.rejects(t.push.ready(), { message: "sdk_init_failed" });
  assert.equal(t.inits(), 1); assert.equal(t.loads(), 1);
});
test("an \"already initialized\" error from init() is reported as sdk_auto_init, without the raw message", async () => {
  const t = failingInit("SDK already initialized");
  assert.deepEqual(await t.push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_auto_init" });
  assert.deepEqual(await t.push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_auto_init" });
  assert.equal(t.inits(), 1);
  assert.equal(codeOf(new Error("sdk_auto_init")), "sdk_auto_init");
  assert.deepEqual(await failingInit("Already Initialized!").push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_auto_init" });
});
test("other init errors stay sdk_init_failed", async () => {
  for (const m of ["network", "", "init failed"]) assert.deepEqual(await failingInit(m).push.turnOnDetailed(ME), { result: "link_failed", code: "sdk_init_failed" });
});
test("loadSdkFromCdn appends one script element and reuses the pending promise; a failed element is removed", async () => {
  const els = [];
  const doc = { createElement: () => { const e = { listeners: {}, addEventListener: (n, f) => { e.listeners[n] = f; }, remove: () => { els.splice(els.indexOf(e), 1); } }; return e; },
    head: { append: (e) => els.push(e), querySelectorAll: () => [...els] } };
  const win = {};
  const a = loadSdkFromCdn({ doc, win }), b = loadSdkFromCdn({ doc, win });
  assert.equal(els.length, 1); assert.equal(els[0].src, SDK_URL); assert.equal(a, b);
  const sdk = { id: "sdk" }; win.OneSignalDeferred.forEach((f) => f(sdk));
  assert.equal(await a, sdk);
  // a script element that is already on the page (not ours) is not duplicated either
  const els2 = [{ src: SDK_URL }]; const doc2 = { createElement: () => { throw new Error("must not create"); }, head: { append: () => { throw new Error("must not append"); }, querySelectorAll: () => els2 } };
  const win2 = {}; const p = loadSdkFromCdn({ doc: doc2, win: win2 }); win2.OneSignalDeferred[0](sdk); assert.equal(await p, sdk);
  // error: element removed, next call may append again
  const els3 = []; const doc3 = { createElement: () => { const e = { addEventListener: (n, f) => { e.err = f; }, remove: () => els3.splice(els3.indexOf(e), 1) }; return e; }, head: { append: (e) => els3.push(e), querySelectorAll: () => [...els3] } };
  const c = loadSdkFromCdn({ doc: doc3, win: {} }); els3[0].err(); await assert.rejects(c, { message: "sdk_load_failed" });
  assert.equal(els3.length, 0); loadSdkFromCdn({ doc: doc3, win: {} }).catch(() => {}); assert.equal(els3.length, 1);
});
