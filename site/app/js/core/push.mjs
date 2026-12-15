// Web push through OneSignal (D8, ADR 0007 section 5). The ONLY file that touches the OneSignal SDK and the ONLY one that names its CDN
// (security review NT-SEC-11: it lives in js/core/, which is never console-writable). Facts: docs/api/onesignal-notes.md section 3.
//   - The SDK is loaded lazily from OneSignal's CDN, only when the app ID is set AND an offer or the Notifications section is on screen, or this
//     person's opt-in marker or the device's link marker is set. Never on login, signup, forgot, reset, auth/** or join (NT-SEC-1 c). One script element, constant src.
//   - init: Custom Code, worker /push/onesignal/OneSignalSDKWorker.js with scope /push/onesignal/, no auto prompt, no bell, no welcome message.
//   - The permission is asked ONLY from a tap: turnOn() calls OneSignal.Notifications.requestPermission() before any other await.
//   - Identity: OneSignal.login(<user uuid>, <Identity Verification JWT from /api/notify/token>). The token lives in memory only (NT-SEC-6 g).
//   - Logout (NT-SEC-7 a, as amended by N9-5): the device marker hl.push.linked="1" (no user id, outside hl.data.) is set BEFORE login() is called and cleared only after logout() resolves.
//   - No email, phone or name ever goes to OneSignal. The device's "on" marker holds only the opaque user id, in localStorage.
// Everything the browser provides is injected, so tests run in Node with a fake SDK.
export const SDK_URL = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
export const WORKER_PATH = "push/onesignal/OneSignalSDKWorker.js"; // relative to the site root, no leading slash (OneSignal's rule)
export const WORKER_SCOPE = "/push/onesignal/";
export const MARKER_KEY = "hl.push.on";      // this person's opt-in on this device: their opaque user id. Cleared at sign-out.
export const LINKED_KEY = "hl.push.linked";  // "1" while OneSignal may still be linked to someone on this device. No id. Cleared only after logout() resolves.
const NO_SDK_PATHS = ["/app/login/", "/app/signup/", "/app/forgot/", "/app/reset/", "/app/auth/", "/app/join/", "/app/start/", "/app/tim/"]; // password and one-time-code pages: no third-party script
const SIGN_OUT_WAIT_MS = 4000;
export const TOKEN_BACKOFF_MS = 30000;   // after a failed token request, no new one for this long (a user tap may bypass it once)
export const LISTENER_MAX = 3;           // token refreshes the userJwtInvalidated listener may start per page lifetime; the next tap resets it
// Owner-test diagnostic: a short safe token for the failing step. Only these exact words (or token_<3 digits>) ever leave this module; a raw message or stack never does.
const CODE_RE = /^(sdk_timeout|sdk_load_failed|sdk_init_failed|sdk_auto_init|token_\d{3}|token_network|token_parse|token_empty|token_wait|not_signed_in|login_failed|not_here|not_live)$/;
export const codeOf = (err) => { const m = err && typeof err === "object" ? err.message : ""; return typeof m === "string" && CODE_RE.test(m) ? m : "unknown"; };          // sign-out is never held up longer than this by the SDK

/** The browser's own loader: a script element, then OneSignalDeferred. Resolves with the OneSignal object. */
const pendingLoads = new WeakMap(); // script element -> its load promise, so a second call reuses it instead of appending another element
export function loadSdkFromCdn({ doc = globalThis.document, win = globalThis.window, timeoutMs = 15000 } = {}) {
  const existing = [...(doc.head.querySelectorAll?.("script") ?? [])].find((el) => el.src === SDK_URL);
  if (existing && pendingLoads.has(existing)) return pendingLoads.get(existing);
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { fail(); reject(new Error("sdk_timeout")); }, timeoutMs);
    let s = existing;
    const fail = () => { clearTimeout(timer); if (s) { pendingLoads.delete(s); s.remove?.(); } }; // a failed element is removed so a later call can try afresh
    win.OneSignalDeferred = win.OneSignalDeferred || [];
    win.OneSignalDeferred.push((OneSignal) => { clearTimeout(timer); resolve(OneSignal); });
    if (s) return; // a script element for this URL is already on the page: wait for it, never append a second
    s = doc.createElement("script");
    s.src = SDK_URL; s.defer = true; // the only script element this app ever creates for a third party
    s.addEventListener("error", () => { fail(); reject(new Error("sdk_load_failed")); });
    doc.head.append(s);
  });
  const el = existing ?? [...(doc.head.querySelectorAll?.("script") ?? [])].find((e) => e.src === SDK_URL);
  if (el) pendingLoads.set(el, promise);
  return promise;
}

export function createPush({
  appId = null,
  loadSdk = loadSdkFromCdn,
  fetchToken = async () => { throw new Error("no_token_source"); }, // () => Promise<string>: the Identity Verification JWT for the signed-in user
  storage = globalThis.localStorage,
  win = globalThis,
  now = () => Date.now(),
  ua = globalThis.navigator?.userAgent ?? "",
  maxTouchPoints = globalThis.navigator?.maxTouchPoints ?? 0,
} = {}) {
  let sdk = null;          // the OneSignal object once init has finished (the tap handler needs it synchronously)
  let readyPromise = null;
  let loaded = null;       // the OneSignal object once the script has loaded: never load the script again on this page
  let initFailure = null;  // the code init() failed with: init() is never called twice (the SDK refuses with "already initialized"); a reload retries
  let currentUser = "";    // the signed-in user id the listener may refresh a token for
  let loggedInFor = "";    // the last user id this page lifetime called login for
  let tokenInFlight = null; // at most one token request at a time: every caller shares it
  let tokenBlockedUntil = 0, bypassUsed = false, listenerRuns = 0;

  /** The one gate in front of fetchToken. tap: a person pressed the button (may skip the wait once per wait). */
  function getToken({ tap = false } = {}) {
    if (tokenInFlight) return tokenInFlight;
    if (now() < tokenBlockedUntil) {
      if (!tap || bypassUsed) return Promise.reject(new Error("token_wait"));
      bypassUsed = true;
    }
    tokenInFlight = Promise.resolve().then(() => fetchToken()).then(
      (tok) => { tokenBlockedUntil = 0; bypassUsed = false; return tok; },
      (err) => { tokenBlockedUntil = now() + TOKEN_BACKOFF_MS; bypassUsed = false; throw err; },
    ).finally(() => { tokenInFlight = null; });
    return tokenInFlight;
  }

  const read = (k) => { try { return storage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { storage.setItem(k, v); } catch { /* blocked */ } };
  const drop = (k) => { try { storage.removeItem(k); } catch { /* blocked */ } };

  const api = {
    get live() { return Boolean(appId); },
    get sdkReady() { return sdk !== null; },
    ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1),
    android: /Android/.test(ua),
    standalone: () => Boolean(win.matchMedia?.("(display-mode: standalone)").matches || win.navigator?.standalone === true),
    supported: () => "Notification" in win && "PushManager" in win && "serviceWorker" in (win.navigator ?? {}),
    permission: () => ("Notification" in win ? win.Notification.permission : "denied"), // "default" | "granted" | "denied"
    isLinked: (userId) => Boolean(userId) && read(MARKER_KEY) === userId && api.permission() === "granted",
    deviceLinked: () => read(LINKED_KEY) === "1",
    // N9-2: compare with a trailing slash added when missing, lower-cased, so /app/login (no slash) is refused like /app/login/.
    onThisPath: () => {
      let path = String(win.location?.pathname ?? "").toLowerCase();
      if (!path.endsWith("/")) path += "/";
      return !NO_SDK_PATHS.some((p) => path.startsWith(p));
    },
    /** N9-7: after reconcile reads the SDK, true if OneSignal.User.externalId was a string, false if the SDK did not expose it, null if not read yet. For the device run (NT-SEC-9 b). */
    externalIdSeen: null,

    /** Loads and initialises the SDK once. Call it only where push is offered or on. Rejects when it can't (offline, blocked, not live). */
    ready() {
      if (!appId) return Promise.reject(new Error("not_live"));            // kill switch on: no request to the CDN at all (NT-SEC-10 d)
      if (!api.onThisPath()) return Promise.reject(new Error("not_here")); // never on the sign-in pages (NT-SEC-1 c)
      if (initFailure) return Promise.reject(new Error(initFailure)); // same rejection, no network, no second init()
      readyPromise ??= (async () => {
        if (!loaded) { try { loaded = await loadSdk(); } catch (e) { throw new Error(codeOf(e) === "sdk_timeout" ? "sdk_timeout" : "sdk_load_failed"); } }
        const OneSignal = loaded;
        try { await OneSignal.init({
          appId,
          serviceWorkerPath: WORKER_PATH,
          serviceWorkerParam: { scope: WORKER_SCOPE },
          autoResubscribe: true,
          promptOptions: { slidedown: { prompts: [{ type: "push", autoPrompt: false }] } }, // no automatic prompt: only a tap asks
          welcomeNotification: { disable: true },                                           // no "Thanks for subscribing" push
          // no notifyButton: it is an always-visible prompt trigger
        }); } catch (e) {
          // "already initialized" means the dashboard is in Typical Site mode and the SDK auto-initialised. Only the code is kept, never the message.
          initFailure = /already initialized/i.test(String(e?.message ?? "")) ? "sdk_auto_init" : "sdk_init_failed";
          throw new Error(initFailure);
        }
        // Identity Verification: when OneSignal rejects or expires the token, fetch a new one and hand it over.
        OneSignal.User?.addEventListener?.("userJwtInvalidated", async (ev) => {
          const id = ev?.externalId || currentUser;
          if (!id || id !== currentUser) return; // only for the person who is signed in here (currentUser is cleared at sign-out)
          if (listenerRuns >= LISTENER_MAX) return; // a token OneSignal keeps rejecting must not loop: stop until the next tap
          listenerRuns += 1;
          try { await OneSignal.updateUserJwt(id, await getToken()); } catch { /* the next sign-in or tap retries */ }
        });
        sdk = OneSignal;
        return OneSignal;
      })().catch((err) => { readyPromise = null; sdk = null; throw err; });
      return readyPromise;
    },

    /** Links this device to the signed-in person: token first, then login. Throws on any failure (nothing is marked on a failure). */
    async link(userId, { tap = false } = {}) {
      const OneSignal = await api.ready();
      currentUser = userId;
      const token = await getToken({ tap });
      if (typeof token !== "string" || !token) throw new Error("token_empty");
      write(LINKED_KEY, "1"); // N9-5: BEFORE login(): if login() rejects after the SDK stored the External ID, the next boot still logs it out
      try { await OneSignal.login(userId, token); } catch { throw new Error("login_failed"); } // the token goes to the SDK and nowhere else: not stored, not logged
      loggedInFor = userId;
      try { await OneSignal.User?.PushSubscription?.optIn?.(); } catch { /* permission is already granted; a failure here is not a failure to link */ }
      write(MARKER_KEY, userId);
    },

    /**
     * The tap. Call it straight from the click handler. The system prompt is requested BEFORE any other await (iOS needs the tap's gesture);
     * that is possible when the SDK is already initialised, which the screens do as soon as the offer is on screen.
     * @returns {Promise<{ result: "on"|"denied"|"later"|"link_failed"|"unsupported", code?: string }>} code: the failing step, only with link_failed (and unsupported)
     */
    async turnOnDetailed(userId) {
      const fail = (code) => { console.warn("[push]", code); return { result: "link_failed", code }; };
      if (!api.supported()) return { result: "unsupported", code: "unsupported" };
      currentUser = userId;
      listenerRuns = 0; // a tap starts afresh: the listener may refresh tokens again
      let asked = null;
      if (api.permission() === "default") {
        if (sdk) asked = sdk.Notifications.requestPermission();        // synchronous with the tap
        else { try { await api.ready(); } catch (e) { return fail(codeOf(e)); } asked = sdk.Notifications.requestPermission(); } // the screen did not preload (slow network): best effort
      }
      if (asked) { try { await asked; } catch { /* read the result below */ } }
      const p = api.permission(); // not the return value: its type differs between SDK versions
      if (p === "denied") return { result: "denied" };
      if (p !== "granted") return { result: "later" };
      try { await api.link(userId, { tap: true }); } catch (e) { return fail(codeOf(e)); }
      return { result: "on" };
    },
    /** Same as turnOnDetailed, returning only the result word. @returns {Promise<"on"|"denied"|"later"|"link_failed"|"unsupported">} */
    async turnOn(userId) { return (await api.turnOnDetailed(userId)).result; },

    /** logout() through the one path used by "Turn off on this device", sign-out and the boot check. The device marker clears only after logout() resolves. */
    async unlink() {
      loggedInFor = "";
      const OneSignal = await api.ready();
      await OneSignal.logout();
      drop(LINKED_KEY);
    },

    /** "Turn off on this device": unlink, keep the system permission (a later turnOn needs no new prompt). */
    async turnOff() {
      drop(MARKER_KEY);
      try { await api.unlink(); } catch { /* offline: LINKED stays, so the next boot finishes the logout */ }
    },

    /** registerSignOutCleanup. Also runs when another tab signs out. Never holds sign-out for long, never throws, depends on no hl.data. key. */
    async signOutCleanup() {
      drop(MARKER_KEY); loggedInFor = ""; currentUser = "";
      if (!api.deviceLinked() || !appId) return; // with the kill switch on a pending logout waits (NT-SEC-7 e)
      await Promise.race([api.unlink().catch(() => {}), new Promise((r) => setTimeout(r, SIGN_OUT_WAIT_MS))]);
    },

    /**
     * Every page boot, BEFORE any login() (NT-SEC-7 c). userId is "" when nobody is signed in.
     *  - device linked, and nobody signed in or this person is not opted in here: logout().
     *  - this person is opted in: start the SDK, and if its External ID is not theirs, logout() then login().
     * Returns "idle" | "logged_out" | "relinked" | "ok" | "waiting" (the SDK can't load here or now).
     */
    async reconcile(userId) {
      currentUser = userId || "";
      const optedIn = Boolean(userId) && api.isLinked(userId);
      try {
        if (api.deviceLinked() && !optedIn) { await api.unlink(); return "logged_out"; }
        if (!optedIn) return "idle";
        const OneSignal = await api.ready();
        const rawId = OneSignal.User?.externalId;
        api.externalIdSeen = typeof rawId === "string"; // N9-7: false means this SDK build does not expose it; we then cannot tell who is linked
        const sdkId = api.externalIdSeen ? rawId : "";   // unknown is treated as "not them": fail-safe logout then login, one token call per page load
        if (sdkId !== userId) { try { await OneSignal.logout(); } catch { /* login below replaces it */ } await api.link(userId); return "relinked"; }
        loggedInFor = userId; // already linked to them: a SIGNED_IN on this page needs no second login
        return "ok";
      } catch { return "waiting"; }
    },

    /** SIGNED_IN (also fires on tab refocus): link once per page lifetime, only for a device already on for this person. */
    async onSignedIn(userId) {
      currentUser = userId;
      if (!userId || loggedInFor === userId || !api.isLinked(userId)) return;
      loggedInFor = userId;
      try { await api.link(userId); } catch { loggedInFor = ""; }
    },
  };
  return api;
}

/**
 * N9-6, dormant: only when /api/public-config answered and said onesignalAppId is null (the kill switch is on), unregister the
 * /push/onesignal/ registration if there is one. Never touches /app/sw.js or any other scope, never loads the SDK, never throws.
 * Leaves hl.push.linked alone: the pending logout still runs when the switch is back on. Returns the number of registrations removed.
 */
export async function retireOneSignalWorker({ serviceWorker = globalThis.navigator?.serviceWorker, origin = globalThis.location?.origin } = {}) {
  if (!serviceWorker?.getRegistrations || !origin) return 0;
  let removed = 0;
  try {
    for (const reg of await serviceWorker.getRegistrations()) {
      if (reg?.scope !== `${origin}${WORKER_SCOPE}`) continue; // exact match: never /app/, never a parent scope
      try { if (await reg.unregister()) removed += 1; } catch { /* try again at the next boot */ }
    }
  } catch { /* nothing to do */ }
  return removed;
}

// ---- the page's one instance, set up by core/boot.mjs.
let instance = createPush({});
export function configurePush({ auth, appId }) {
  instance = createPush({
    appId,
    fetchToken: async () => {
      let token = null;
      try { token = await auth.getAccessToken(); } catch { /* same as signed out */ }
      if (!token) throw new Error("not_signed_in");
      let res;
      try { res = await fetch("/api/notify/token", { method: "POST", cache: "no-store", credentials: "omit", headers: { Authorization: `Bearer ${token}`, accept: "application/json" } }); }
      catch { throw new Error("token_network"); }
      if (!res.ok) throw new Error(`token_${String(res.status).padStart(3, "0").slice(-3)}`); // 500 not_configured and 503 fail closed: the app does not call login
      let body;
      try { body = await res.json(); } catch { throw new Error("token_parse"); }
      return body?.token;
    },
  });
  return instance;
}
export const getPush = () => instance;
